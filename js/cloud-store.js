// Облачный прогресс вошедших: основное хранилище — сервер сайта (api/cloud.php), резервная копия — Firestore.
// Грузится вместе с SDK из js/firebase-lazy.js; страницы берут базу через BPFirebase.db(firebase).
//   BPCloud.db(firebase) → тот же API, что у firebase.firestore() для users/{uid}/{mapProgress|customMarkers}/{id}:
//   .collection("users").doc(uid).collection(col).doc(id) → { get(), set(data, {merge}) }; прочее уходит в Firestore как было.
//   BPCloud.state() → "saved" | "saving" | "offline" — подтвердил ли сервер сайта прогресс этой вкладки; событие bp-cloud-state на window.
//
// Отправляются только изменения: set() сравнивает документ с последним известным и ставит в очередь разницу (у foundIds и
// markers — добавленные и убранные элементы), сервер накладывает её на свежий документ. Поэтому правка, пролежавшая в
// очереди, и вторая открытая вкладка или устройство не затирают чужие отметки. Нет изменений — нет запроса.
// На сервер — через 2 с после последней правки (не позже 10 с) и сразу при уходе со страницы (keepalive). Очередь лежит в
// localStorage (bp_cloud_q:<uid>), закрытая вкладка дошлёт её при следующем открытии; повтор уже принятой сервер узнаёт по id правки.
// Firestore:
//   обычно — копия серверного документа (bpCopy, bpAt — версия сервера) не чаще раза в 10 минут; время первой несохранённой
//     правки — bp_cloud_fs:<uid>, поэтому короткие визиты копию не учащают и не теряют. Более новая копия старой не заменяется;
//   сервер не отвечает — документ без bpCopy и накопленная разница bpOps, не чаще раза в минуту. Когда сервер вернётся, разница
//     накладывается на его документ. Нет PHP вовсе (GitHub Pages) — Firestore и есть хранилище.
//   Лимит Firestore исчерпан — пауза на полчаса (bp_cloud_fs_pause); сохранению на сервер это не мешает.
// Чтение — с сервера; Firestore читается, если сервер не ответил, документа на нём нет или сверки не было 12 ч (bp_cloud_chk:<uid>).
(function () {
    "use strict";
    var API = "/api/cloud.php";
    var SRV_DEBOUNCE = 2000, SRV_MAX_WAIT = 10000, SRV_RETRY = 30000, SRV_RETRY_MAX = 300000, BATCH = 60;
    var FS_EVERY = 600000, FS_URGENT = 60000, FS_PAUSE = 1800000, CHECK_EVERY = 12 * 3600e3, PAUSE_KEY = "bp_cloud_fs_pause";
    var COLS = { mapProgress: 1, customMarkers: 1 };
    var KEYED = { foundIds: 1, markers: 1 };   // списки, которые отправляются разницей: элементы — id или объекты с id
    // служебное (настройки показа, кабинет, уведомления) тоже сохраняется, но закрывать страницу не мешает и в индикаторе не видно
    var isProgress = function (path) { return !/^mapProgress\/(bp_|.*_settings$)/.test(path); };
    var stores = {}, last = null;

    var memory = {};   // хранилище браузера переполнено или закрыто — очередь живёт хотя бы до закрытия вкладки
    var lsRead = function (k) {
        if (memory[k]) return memory[k];
        try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
    };
    var lsWrite = function (k, v) {
        delete memory[k];
        try { if (Object.keys(v).length) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) { memory[k] = v; }
    };
    var isObj = function (v) { return v !== null && typeof v === "object" && !Array.isArray(v); };
    var isMark = function (v, kind) { return isObj(v) && v.__bp === kind && (kind === "arr" || Object.keys(v).length === 1); };
    var newId = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
    var copy = function (v) { return JSON.parse(JSON.stringify(v)); };
    var same = function (a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); };

    // ---------- разница списков: {__bp: "arr", add: [элементы], del: [ключи]} ----------
    var keyOf = function (x) { return isObj(x) ? (x.id == null ? "" : String(x.id)) : String(x); };
    function index(list) {   // Map ключ → элемент; null — у элементов нет id или они повторяются, такой список идёт целиком
        var m = new Map();
        for (var i = 0; i < list.length; i++) { var k = keyOf(list[i]); if (!k || m.has(k)) return null; m.set(k, list[i]); }
        return m;
    }
    function listDiff(was, now) {
        var a = index(was), b = index(now);
        if (!a || !b) return same(was, now) ? null : now;
        var d = { __bp: "arr", add: [], del: [] };
        b.forEach(function (x, k) { if (!a.has(k) || (isObj(x) && !same(a.get(k), x))) d.add.push(x); });
        a.forEach(function (x, k) { if (!b.has(k)) d.del.push(k); });
        return d.add.length || d.del.length ? d : null;
    }
    function listApply(list, d) {
        var m = new Map();
        (Array.isArray(list) ? list : []).forEach(function (x) { m.set(keyOf(x), x); });
        d.del.forEach(function (k) { m.delete(String(k)); });
        d.add.forEach(function (x) { m.set(keyOf(x), x); });
        return Array.from(m.values());
    }
    function listJoin(first, next) {   // две разницы подряд — одной
        var add = listApply(first.add, next), kept = {};
        add.forEach(function (x) { kept[keyOf(x)] = 1; });
        var del = first.del.concat(next.del).filter(function (k, i, all) { return !kept[k] && all.indexOf(k) === i; });
        return { __bp: "arr", add: add, del: del };
    }

    /** Чем документ now отличается от was: правка для слияния или null. partial — now содержит не все поля (set с merge). */
    function diff(was, now, partial) {
        var d = {}, real = false;
        var put = function (k, v) { d[k] = v; real = true; };
        Object.keys(now).forEach(function (k) {
            var x = now[k], b = was[k];
            if (isMark(x, "ts")) d[k] = x;   // одно только новое время — не изменение
            else if (isMark(x, "del")) { if (k in was) put(k, x); }
            else if (Array.isArray(x) && KEYED[k]) { var l = listDiff(Array.isArray(b) ? b : [], x); if (l) put(k, l); else if (!Array.isArray(b)) put(k, x); }
            else if (isObj(x) && isObj(b)) { var s = diff(b, x, partial); if (s) put(k, s); }
            else if (!same(b, x)) put(k, x);
        });
        if (!partial) Object.keys(was).forEach(function (k) { if (!(k in now)) put(k, { __bp: "del" }); });
        return real ? d : null;
    }

    // слияние как у Firestore set(…, {merge}): вложенные объекты сливаются, прочее заменяется; keepDel — складываем две правки,
    // метки удаления и разницы списков остаются для сервера
    function mergeData(base, patch, keepDel, ts) {
        var o = isObj(base) ? Object.assign({}, base) : {};
        Object.keys(patch).forEach(function (k) {
            var x = patch[k];
            if (isMark(x, "del")) { if (keepDel) o[k] = x; else delete o[k]; }
            else if (isMark(x, "arr")) o[k] = keepDel && isMark(o[k], "arr") ? listJoin(o[k], x) : keepDel && !(k in o) ? x : listApply(o[k], x);
            else if (isObj(x) && !isMark(x, "ts") && isObj(o[k]) && !isMark(o[k], "del")) o[k] = mergeData(o[k], x, keepDel, ts);
            else o[k] = ts == null ? x : resolve(x, ts);
        });
        return o;
    }
    function resolve(v, ts) {
        if (isMark(v, "ts")) return ts;
        if (isMark(v, "arr")) return listApply([], v);
        if (Array.isArray(v)) return v.map(function (x) { return resolve(x, ts); });
        if (!isObj(v)) return v;
        var o = {};
        Object.keys(v).forEach(function (k) { if (!isMark(v[k], "del")) o[k] = resolve(v[k], ts); });
        return o;
    }
    // наложить ещё не отправленную запись на прочитанный документ
    function applyOp(data, op) { return op.m && data ? mergeData(data, op.d, false, Date.now()) : resolve(op.d, Date.now()); }

    function store(fb) {
        var FV = fb.firestore.FieldValue, TS_FV = FV.serverTimestamp(), DEL_FV = FV.delete();
        var real = fb.firestore();
        var waiters = {};                    // путь → ждущие подтверждения записи
        var known = {};                      // путь → {d, at}: документ, каким его видит эта вкладка (со своими правками), и версия сервера
        var mine = {};                       // пути, за отправку которых отвечает эта вкладка
        var flying = {};                     // путь → id правки, уже отправленной при уходе со страницы
        var srvTimer = 0, srvFirst = 0, srvBusy = null, srvAgain = false, srvRush = false, batchMax = BATCH;
        var retryTimer = 0, retryDelay = SRV_RETRY, failing = false, noServer = false;
        var fsTimer = 0, urgent = {}, urgentAt = 0, urgentTimer = 0, uidNow = null, getQ = null, stash = {}, token = "", tokenExp = 0, shown = "";

        var user = function () { return fb.auth().currentUser; };
        if (user()) uidNow = user().uid;   // базу часто берут уже после входа: первое событие входа не должно сбросить начатое
        var qKey = function (uid) { return "bp_cloud_q:" + uid; };
        var dirtyKey = function (uid) { return "bp_cloud_fs:" + uid; };
        var chkKey = function (uid) { return "bp_cloud_chk:" + uid; };
        var realRef = function (uid, path) { var p = path.split("/"); return real.collection("users").doc(uid).collection(p[0]).doc(p[1]); };

        // Firestore-значения → JSON: метки времени и удаления — метками, Timestamp/Date — миллисекундами
        function enc(v) {
            if (v instanceof FV) return v.isEqual(TS_FV) ? { __bp: "ts" } : v.isEqual(DEL_FV) ? { __bp: "del" } : null;
            if (v && typeof v.toMillis === "function") return v.toMillis();
            if (v instanceof Date) return v.getTime();
            if (Array.isArray(v)) return v.map(enc);
            if (!isObj(v)) return v === undefined ? null : v;
            var o = {};
            Object.keys(v).forEach(function (k) { if (v[k] !== undefined) o[k] = enc(v[k]); });
            return o;
        }

        // ---------- очередь: {путь: {m, d, v}}; m — слияние, d — данные, v — id правки ----------
        // localStorage читаем и пишем каждый раз: вкладок может быть несколько
        function queue(uid, path, op) {
            var q = lsRead(qKey(uid)), prev = q[path];
            q[path] = prev && op.m ? { m: prev.m, d: mergeData(prev.d, op.d, prev.m), v: newId() } : { m: op.m, d: op.d, v: newId() };
            lsWrite(qKey(uid), q);
            mine[path] = true;
        }
        function done(uid, sent) {
            var q = lsRead(qKey(uid));
            Object.keys(sent).forEach(function (p) { if (q[p] && q[p].v === sent[p].v) delete q[p]; });
            lsWrite(qKey(uid), q);
        }
        // Очередь прошлой версии сайта (bp_cloud_out): {srv, fs}
        function adoptOld(uid) {
            var key = "bp_cloud_out:" + uid, old = lsRead(key);
            if (!Object.keys(old).length) return;
            var q = lsRead(qKey(uid));
            Object.keys(old.srv || {}).forEach(function (p) { if (!q[p]) q[p] = old.srv[p]; });
            lsWrite(qKey(uid), q);
            markDirty(uid, Object.keys(old.fs || {}));
            lsWrite(key, {});
        }
        // ждущие записи, отправленной сейчас: следующие правки ждут уже следующей отправки
        function take(paths) { var w = {}; paths.forEach(function (p) { if (waiters[p]) { w[p] = waiters[p]; delete waiters[p]; } }); return w; }
        function giveBack(w) { Object.keys(w).forEach(function (p) { waiters[p] = w[p].concat(waiters[p] || []); }); }
        function settle(w, err) { Object.keys(w).forEach(function (p) { w[p].forEach(function (f) { if (err) f.no(err); else f.ok(); }); }); }

        /** Пути этой вкладки, которые сервер ещё не подтвердил. Отправленное другой вкладкой тоже считается подтверждённым. */
        function pending() {
            var u = user(); if (!u) return [];
            var q = lsRead(qKey(u.uid));
            Object.keys(mine).forEach(function (p) { if (!q[p]) { delete mine[p]; settle(take([p])); } });
            return Object.keys(mine);
        }
        function state() { return !pending().some(isProgress) ? "saved" : failing || navigator.onLine === false ? "offline" : "saving"; }
        function notify() {
            var s = state();
            if (s === shown) return;
            // обработчик нужен только пока есть что терять: с ним браузер не кладёт страницу в кэш «назад-вперёд»
            if (s === "saved") removeEventListener("beforeunload", warn); else if (!shown || shown === "saved") addEventListener("beforeunload", warn);
            shown = s;
            dispatchEvent(new Event("bp-cloud-state"));
        }
        var EMBED = document.documentElement.classList.contains("bp-embed");
        function warn(e) {
            if (state() === "saved") return;
            flushSrv(true);   // пока человек читает вопрос браузера, правка обычно успевает сохраниться
            if (EMBED) return;  // карта внутри /reports/: не спрашиваем при уходе со страницы очереди, неотправленное ждёт в localStorage
            e.preventDefault();
            e.returnValue = "";
        }

        // ---------- запросы к серверу ----------
        function call(body) {
            var ctl = window.AbortController ? new AbortController() : null;
            var t = ctl && setTimeout(function () { ctl.abort(); }, 8000);
            var text = new URLSearchParams(body).toString();
            // keepalive: начатая запись переживает закрытие страницы; предел браузера — 64 КБ на тело
            return fetch(API, { method: "POST", body: text, headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, keepalive: body.a !== "get" && text.length < 60000, signal: ctl ? ctl.signal : undefined, credentials: "omit" })
                .then(function (r) {
                    return r.json().catch(function () { return {}; }).then(function (j) {
                        if (r.ok && j.error == null) return j;
                        // «отклонено» — только осознанный отказ api/cloud.php; лимиты хостинга, сбои и старая версия API — повод повторить
                        var refused = (r.status === 400 || r.status === 413) && j.error && j.error !== "action";
                        throw { code: r.status === 401 ? "auth" : refused ? "rejected" : "unavailable", none: r.status === 404 || r.status === 405, status: r.status, error: j.error };
                    });
                }, function () { throw { code: "unavailable" }; })
                .then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
        }
        function keepToken(tk) {
            token = tk; tokenExp = 0;
            try { tokenExp = JSON.parse(atob(tk.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000; } catch (e) { /* срок неизвестен — спросим снова */ }
            return tk;
        }
        var tokenOk = function () { return token && Date.now() < tokenExp - 60000; };
        function withToken(u, fn) {
            // готовый токен берём сразу: при закрытии страницы ждать некогда
            return (tokenOk() ? fn(token) : u.getIdToken().then(keepToken).then(fn)).then(null, function (e) {
                if (!e || e.code !== "auth") throw e;
                return u.getIdToken(true).then(keepToken).then(fn);   // токен истёк между запросами
            });
        }

        // ---------- запись на сервер ----------
        function scheduleSrv() {
            if (failing) return scheduleUrgent();   // сервер не отвечает: ждём повтора (retryTimer), а не дёргаем его каждой отметкой
            var now = Date.now();
            if (!srvFirst) srvFirst = now;
            clearTimeout(srvTimer);
            srvTimer = setTimeout(flushSrv, Math.max(0, Math.min(SRV_DEBOUNCE, srvFirst + SRV_MAX_WAIT - now)));
        }
        function retryLater() {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(flushSrv, retryDelay * (0.8 + Math.random() * 0.4));   // вразнобой, чтобы не прийти всем сразу
            retryDelay = Math.min(retryDelay * 2, SRV_RETRY_MAX);
        }
        function flushSrv(leaving) {
            leaving = leaving === true;
            clearTimeout(srvTimer); srvTimer = 0; srvFirst = 0;
            var u = user(); if (!u) return Promise.resolve();
            if (srvBusy && !leaving) { srvAgain = true; return srvBusy; }
            var uid = u.uid, q = lsRead(qKey(uid)), sent = {};
            var paths = pending().filter(function (p) { return !(leaving && flying[p] === q[p].v); }).slice(0, batchMax);
            if (!paths.length) { notify(); return Promise.resolve(); }
            var ops = paths.map(function (p) {
                sent[p] = q[p];
                if (leaving) flying[p] = q[p].v;
                var s = p.split("/"), op = { c: s[0], i: s[1], m: q[p].m ? 1 : 0, d: q[p].d, v: q[p].v };
                if (leaving) op.k = 1;   // ответа можем не дождаться: сервер запомнит id, и повтор при следующем визите ничего не изменит
                return op;
            });
            var w = take(paths);
            var run = withToken(u, function (tk) { return call({ a: "patch", token: tk, ops: JSON.stringify(ops) }); }).then(function (j) {
                done(uid, sent);
                paths.forEach(function (p) { if (known[p]) known[p].at = +j.at || known[p].at; });
                markDirty(uid, paths);
                failing = noServer = false; retryDelay = SRV_RETRY; clearTimeout(retryTimer); clearTimeout(urgentTimer); urgentTimer = 0;
                settle(w);
            }, function (e) {
                if (e && e.code === "rejected") {
                    if (paths.length > 1) { batchMax = 1; srvRush = true; giveBack(w); return; }   // виновата одна запись — остальные дойдут по одной
                    // не примет никогда (размер, формат): не повторять, резерв всё равно получит
                    console.warn("Облако сайта отклонило запись:", e.error || e.status);
                    done(uid, sent);
                    saveUrgent(uid, sent).then(null, function () {});
                    paths.forEach(function (p) { delete known[p]; });
                    settle(w, e);
                    return;
                }
                if (!failing) console.warn("Сервер сайта не принял прогресс, сохраняю в Firestore и повторю позже:", e && (e.status || e.code));
                failing = true; noServer = !!(e && e.none);
                paths.forEach(function (p) { delete flying[p]; });
                giveBack(w);
                retryLater();
                scheduleUrgent(true);
                return true;
            }).then(function (failed) {
                if (srvBusy === run) srvBusy = null;
                notify();
                var again = srvAgain, rush = srvRush, left = pending().length;
                srvAgain = srvRush = false;
                if (!left) batchMax = BATCH;
                else if (rush) flushSrv();
                else if (again || !failed) scheduleSrv();   // не вошло в эту отправку или изменилось, пока она шла
            });
            if (!srvBusy) srvBusy = run;
            notify();
            return run;
        }

        // ---------- Firestore: общее ----------
        var paused = function () { try { return Date.now() < +localStorage.getItem(PAUSE_KEY); } catch (e) { return false; } };
        function fsFailed(e) {
            if (e && e.code === "resource-exhausted") { try { localStorage.setItem(PAUSE_KEY, String(Date.now() + FS_PAUSE)); } catch (x) { /* нет хранилища */ } }
            console.warn("Резервная копия в Firestore не записана:", e && e.code || e);
            throw e;
        }
        var fsTime = function (d) { return d ? +d.updatedAt || +d.at || 0 : 0; };
        function strip(d) { var o = Object.assign({}, d); delete o.bpCopy; delete o.bpAt; delete o.bpOps; return o; }
        var timeout = function (p, ms) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no({ code: "timeout" }); }, ms); })]); };
        // Прочитать и записать одной транзакцией. Транзакция, в отличие от set(), не копится в SDK и не уходит с опозданием; build(документ) → новый или null
        function fsWrite(uid, path, build) {
            var ref = realRef(uid, path);
            return timeout(real.runTransaction(function (tx) {
                return tx.get(ref).then(function (snap) {
                    var next = build(snap.exists ? enc(snap.data()) : null);
                    if (next) tx.set(ref, next);
                });
            }), 20000);
        }
        function forgetCheck(uid, path) { var c = lsRead(chkKey(uid)); delete c[path]; lsWrite(chkKey(uid), c); }

        // ---------- резервная копия серверных документов ----------
        function markDirty(uid, paths) {
            if (!paths.length) return;
            var d = lsRead(dirtyKey(uid));
            paths.forEach(function (p) { if (!d[p]) d[p] = Date.now(); });
            lsWrite(dirtyKey(uid), d);
            scheduleFs();
        }
        function scheduleFs() {
            var u = user(); if (!u || fsTimer) return;
            var d = lsRead(dirtyKey(u.uid)), times = Object.keys(d).map(function (p) { return +d[p] || 0; });
            if (times.length) fsTimer = setTimeout(backup, Math.max(8000, Math.min.apply(null, times) + FS_EVERY - Date.now()));
        }
        function backup() {
            fsTimer = 0;
            var u = user(); if (!u) return;
            var uid = u.uid, now = Date.now(), all = lsRead(dirtyKey(uid)), paths = Object.keys(all);
            if (!paths.some(function (p) { return now - all[p] >= FS_EVERY - 1000; })) return scheduleFs();   // копию уже сделала другая вкладка
            paths = paths.slice(0, 100);
            paths.forEach(function (p) { all[p] = now; });   // занято этой вкладкой; не выйдет — следующая попытка через 10 минут
            lsWrite(dirtyKey(uid), all);
            if (paused()) return scheduleFs();
            readSrv(u, paths).then(function (docs) {
                return Promise.all(paths.map(function (p) {
                    var s = docs[p];
                    return (s ? fsWrite(uid, p, function (r) {
                        if (r && r.bpCopy && (r.bpAt || 0) >= s.at) return null;                              // там уже эта или более новая версия
                        if (r && !r.bpCopy && fsTime(r) > s.at + 1000) { forgetCheck(uid, p); return null; }   // запись в обход сервера: её заберёт get()
                        return Object.assign({}, s.data, { bpCopy: true, bpAt: s.at });
                    }) : Promise.resolve()).then(function () {
                        var d = lsRead(dirtyKey(uid));
                        if (d[p] === now) { delete d[p]; lsWrite(dirtyKey(uid), d); }
                    }, fsFailed);
                }));
            }).then(null, function () { /* сервер или Firestore не ответил — пути остались в списке */ }).then(scheduleFs);
        }

        // ---------- сервер не отвечает: сразу в Firestore ----------
        // Первый раз — сразу, дальше не чаще раза в минуту: лимит записей общий на весь сайт
        function scheduleUrgent(first) {
            if (urgentTimer && !first) return;
            clearTimeout(urgentTimer);
            urgentTimer = setTimeout(flushUrgent, Math.max(first ? 0 : SRV_DEBOUNCE, urgentAt + (noServer ? SRV_MAX_WAIT : FS_URGENT) - Date.now()));
        }
        function flushUrgent() {
            urgentTimer = 0;
            var u = user(); if (!u || !failing) return;
            var uid = u.uid, q = lsRead(qKey(uid)), ops = {};
            pending().forEach(function (p) { ops[p] = q[p]; });
            if (!Object.keys(ops).length) return;
            var w = take(Object.keys(ops));   // ждущим ответит Firestore
            saveUrgent(uid, ops).then(function () {
                if (noServer) done(uid, ops);   // PHP здесь нет: Firestore и есть хранилище
                settle(w); notify();
            }, function (e) { settle(w, e); });
        }
        function saveUrgent(uid, ops) {
            if (paused()) return Promise.reject({ code: "resource-exhausted" });
            urgentAt = Date.now();
            return Promise.all(Object.keys(ops).map(function (p) {
                var op = ops[p], kn = known[p] && copy(known[p]);
                if (urgent[p] === op.v) return null;   // эта правка там уже есть
                return fsWrite(uid, p, function (r) {
                    // у этой вкладки документ новее копии — пишем его целиком; иначе накладываем правку на то, что уже лежит
                    var own = kn && (!r || (r.bpCopy ? r.bpAt || 0 : fsTime(r)) <= kn.at);
                    var next = own ? copy(kn.d) : applyOp(r && strip(r), op);
                    next.updatedAt = TS_FV;
                    next.bpAt = own ? kn.at : r && r.bpAt || 0;
                    if (op.m && (own || !r || r.bpCopy || r.bpOps)) next.bpOps = JSON.stringify(!own && r && !r.bpCopy ? mergeData(JSON.parse(r.bpOps), op.d, true) : op.d);
                    return next;
                }).then(function () { urgent[p] = op.v; forgetCheck(uid, p); }, fsFailed);
            }));
        }

        // ---------- чтение ----------
        function readSrv(u, paths) {
            var chunks = [];
            for (var i = 0; i < paths.length; i += 100) chunks.push(paths.slice(i, i + 100));
            return Promise.all(chunks.map(function (c) {
                return withToken(u, function (tk) { return call({ a: "get", token: tk, docs: JSON.stringify(c.map(function (p) { return p.split("/"); })) }); })
                    .then(function (j) { return j.docs || {}; });
            })).then(function (parts) { return Object.assign.apply(null, [{}].concat(parts)); });
        }
        // Запросы одного момента — одним обращением. window.BPCloudWarm — пути, которые страница спросит следом (js/map-extras.js):
        // берём их заодно и держим минуту
        function srvGet(u, path) {
            var kept = stash[path];
            delete stash[path];
            if (kept && kept.uid === u.uid && Date.now() - kept.t < 60000) return Promise.resolve(kept.doc);
            if (!getQ) {
                getQ = { paths: [], p: null };
                var batch = getQ;
                batch.p = new Promise(function (r) { setTimeout(r, 0); }).then(function () {
                    getQ = null;
                    var warm = (window.BPCloudWarm || []).filter(function (p) { return batch.paths.indexOf(p) < 0; });
                    window.BPCloudWarm = [];
                    return readSrv(u, batch.paths.concat(warm)).then(function (docs) {
                        warm.forEach(function (p) { if (p in docs) stash[p] = { uid: u.uid, t: Date.now(), doc: docs[p] }; });
                        return docs;
                    });
                });
            }
            if (getQ.paths.indexOf(path) < 0) getQ.paths.push(path);
            return getQ.p.then(function (docs) {
                if (!(path in docs)) throw { code: "unavailable" };
                return docs[path];
            });
        }

        function get(uid, path) {
            var u = user();
            if (!u || u.uid !== uid) return realRef(uid, path).get();
            return srvGet(u, path).then(function (d) { return { ok: true, doc: d }; }, function () { return { ok: false, doc: null }; }).then(function (s) {
                var data = s.doc ? s.doc.data : null, at = s.doc ? +s.doc.at || 0 : 0;
                var res = { d: data, at: at };
                if (s.ok && Date.now() - (lsRead(chkKey(uid))[path] || 0) < CHECK_EVERY) return res;
                return timeout(realRef(uid, path).get(), s.ok ? 4000 : 15000).then(function (snap) {
                    if (s.ok) { var c = lsRead(chkKey(uid)); c[path] = Date.now(); lsWrite(chkKey(uid), c); }
                    var f = snap.exists ? enc(snap.data()) : null;
                    if (!f) return res;
                    if (!s.ok) return { d: strip(f), at: f.bpAt || 0 };
                    // Копия серверного документа не главнее его самого. Без bpCopy документ записан в обход сервера
                    // (сервер не отвечал или старая версия сайта) — тогда важно, что было позже.
                    if (data && (f.bpCopy || fsTime(f) <= at + 1000)) return res;
                    var q = lsRead(qKey(uid));
                    if (!q[path]) { queue(uid, path, data && f.bpOps ? { m: true, d: JSON.parse(f.bpOps) } : { m: false, d: strip(f) }); scheduleSrv(); notify(); }
                    return data && f.bpOps ? res : { d: strip(f), at: at };
                }, function (e) {
                    if (s.ok) return res;   // сервер ответил — его версии достаточно
                    throw e;
                });
            }).then(function (r) {
                var op = lsRead(qKey(uid))[path], data = op ? applyOp(r.d, op) : r.d;
                known[path] = { d: data ? copy(data) : {}, at: r.at };
                return { exists: !!data, id: path.split("/")[1], data: function () { return data || undefined; } };
            });
        }

        function set(uid, path, data, opts) {
            var u = user();
            if (!u || u.uid !== uid) return realRef(uid, path).set(data, opts);
            var merge = !!(opts && opts.merge), full = enc(data), base = known[path], op = { m: merge, d: full };
            delete stash[path];
            if (base) {
                var d = diff(base.d, full, merge);
                if (!d && !lsRead(qKey(uid))[path]) return Promise.resolve();   // всё это уже в облаке
                op = d && { m: true, d: d };
                if (d) base.d = mergeData(base.d, d, false, Date.now());
            } else if (!merge) known[path] = { d: resolve(full, Date.now()), at: 0 };
            if (op) queue(uid, path, op); else mine[path] = true;
            if (!tokenOk()) u.getIdToken().then(keepToken).then(null, function () { /* спросим при отправке */ });
            var p = new Promise(function (ok, no) { (waiters[path] || (waiters[path] = [])).push({ ok: ok, no: no }); });
            scheduleSrv(); notify();
            return p;
        }

        // ---------- события ----------
        addEventListener("pagehide", function () { if (user()) flushSrv(true); });
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState !== "hidden" || !user()) return;
            if (srvBusy) srvRush = true; else flushSrv(true);   // страница ещё жива: начатая запись дойдёт, остальное — сразу за ней
        });
        addEventListener("online", function () {
            failing = false; retryDelay = SRV_RETRY; clearTimeout(retryTimer);
            if (user()) flushSrv();
            notify();
        });
        addEventListener("offline", notify);
        addEventListener("storage", function (e) {   // очередь общая: правку могла отправить другая вкладка
            var u = user();
            if (u && e.key === qKey(u.uid)) notify();
        });
        // очередь прошлых визитов — после входа
        fb.auth().onAuthStateChanged(function (u) {
            if (uidNow !== (u ? u.uid : "")) {
                uidNow = u ? u.uid : "";
                known = {}; stash = {}; mine = {}; flying = {}; urgent = {}; token = ""; tokenExp = 0;
                clearTimeout(fsTimer); fsTimer = 0;
            }
            if (u) {
                adoptOld(u.uid);
                Object.keys(lsRead(qKey(u.uid))).forEach(function (p) { mine[p] = true; });
                if (Object.keys(mine).length) scheduleSrv();
                scheduleFs();
            }
            notify();
        });

        function doc(uid, col, id) {
            if (!COLS[col]) return real.collection("users").doc(uid).collection(col).doc(id);
            var path = col + "/" + id;
            return { id: id, get: function () { return get(uid, path); }, set: function (d, o) { return set(uid, path, d, o); } };
        }
        return {
            state: state,
            api: {
                collection: function (name) {
                    if (name !== "users") return real.collection(name);
                    return { doc: function (uid) {
                        return { collection: function (col) { return { doc: function (id) { return doc(uid, col, id); } }; } };
                    } };
                },
                flush: function () { return flushSrv(); }
            }
        };
    }

    window.BPCloud = {
        db: function (fb) {
            var name = fb.app().name;
            last = stores[name] || (stores[name] = store(fb));
            return last.api;
        },
        state: function () { return last ? last.state() : "saved"; }
    };
})();
