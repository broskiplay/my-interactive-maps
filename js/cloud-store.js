// Облачный прогресс вошедших: основное хранилище — сервер сайта (api/cloud.php), резервная копия — Firestore.
// Грузится вместе с SDK из js/firebase-lazy.js; страницы берут базу через BPFirebase.db(firebase).
//   BPCloud.db(firebase) → тот же API, что у firebase.firestore() для users/{uid}/{mapProgress|customMarkers}/{id}:
//   .collection("users").doc(uid).collection(col).doc(id) → { get(), set(data, {merge}) }; прочее уходит в Firestore как было.
// Запись копится: на сервер — через 2 с после последней правки (не позже 10 с), в Firestore — раз в минуту и при уходе
// со страницы. Сервер не ответил — запись сразу идёт в Firestore, на сервер повторится позже. Очередь лежит в
// localStorage (bp_cloud_out:<uid>), поэтому закрытая вкладка дошлёт её при следующем открытии сайта.
// Чтение — с сервера; Firestore читается, если сервер не ответил, если документа на сервере ещё нет (перенос старых данных)
// или если сверки не было 12 ч. Побеждает более поздняя версия; более поздняя из Firestore копируется на сервер.
// Ещё не отправленные правки накладываются на прочитанное — своя запись не «откатывается».
(function () {
    "use strict";
    var API = "/api/cloud.php";
    var SRV_DEBOUNCE = 2000, SRV_MAX_WAIT = 10000, FS_DELAY = 60000, CHECK_EVERY = 12 * 3600e3, SRV_RETRY = 30000;
    var COLS = { mapProgress: 1, customMarkers: 1 };
    var stores = {};

    var lsRead = function (k) { try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } };
    var lsWrite = function (k, v) { try { if (Object.keys(v).length) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) { /* хранилище недоступно */ } };
    var isObj = function (v) { return v !== null && typeof v === "object" && !Array.isArray(v); };
    var isMark = function (v, kind) { return isObj(v) && v.__bp === kind && Object.keys(v).length === 1; };
    var newId = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };

    // слияние как у Firestore set(…, {merge}): вложенные объекты сливаются, прочее заменяется; keepDel — оставить метку удаления
    function mergeData(base, patch, keepDel, ts) {
        var o = isObj(base) ? Object.assign({}, base) : {};
        Object.keys(patch).forEach(function (k) {
            var x = patch[k];
            if (isMark(x, "del")) { if (keepDel) o[k] = x; else delete o[k]; }
            else if (isObj(x) && !isMark(x, "ts") && isObj(o[k]) && !isMark(o[k], "del")) o[k] = mergeData(o[k], x, keepDel, ts);
            else o[k] = ts == null ? x : resolve(x, ts);
        });
        return o;
    }
    function resolve(v, ts) {
        if (isMark(v, "ts")) return ts;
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
        var waiters = {}, srvTimer = 0, srvFirst = 0, srvBusy = null, srvAgain = false, fsTimer = 0, fsBusy = {}, getQ = null, token = "";

        var user = function () { return fb.auth().currentUser; };
        var outKey = function (uid) { return "bp_cloud_out:" + uid; };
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
        function dec(v, merge) {
            if (isMark(v, "ts")) return TS_FV;
            if (Array.isArray(v)) return v.map(function (x) { return dec(x, false); });
            if (!isObj(v)) return v;
            var o = {};
            Object.keys(v).forEach(function (k) {
                if (isMark(v[k], "del")) { if (merge) o[k] = DEL_FV; }
                else o[k] = dec(v[k], merge);
            });
            return o;
        }

        // очередь: {srv: {путь: op}, fs: {путь: op}}, op = {m, d, v}; читаем и пишем localStorage каждый раз — вкладок может быть несколько
        function queue(uid, path, op) {
            var out = lsRead(outKey(uid));
            ["srv", "fs"].forEach(function (t) {
                var q = out[t] || (out[t] = {}), prev = q[path];
                q[path] = prev && op.m ? { m: prev.m, d: mergeData(prev.d, op.d, prev.m), v: newId() } : { m: op.m, d: op.d, v: newId() };
            });
            lsWrite(outKey(uid), out);
        }
        function done(uid, t, sent) {
            var out = lsRead(outKey(uid)), q = out[t] || {};
            Object.keys(sent).forEach(function (p) { if (q[p] && q[p].v === sent[p].v) delete q[p]; });
            if (!Object.keys(q).length) delete out[t];
            lsWrite(outKey(uid), out);
        }
        // ждущие записи, отправленной сейчас: следующие правки ждут уже следующей отправки
        function take(paths) { var w = {}; paths.forEach(function (p) { if (waiters[p]) { w[p] = waiters[p]; delete waiters[p]; } }); return w; }
        function settle(w, err) { Object.keys(w).forEach(function (p) { w[p].forEach(function (f) { if (err) f.no(err); else f.ok(); }); }); }

        function call(body, keepalive) {
            var ctl = window.AbortController ? new AbortController() : null;
            var t = ctl && setTimeout(function () { ctl.abort(); }, 8000);
            return fetch(API, { method: "POST", body: new URLSearchParams(body), keepalive: !!keepalive, signal: ctl ? ctl.signal : undefined, credentials: "omit" })
                .then(function (r) {
                    return r.json().catch(function () { return {}; }).then(function (j) {
                        if (!r.ok) throw { code: r.status === 401 ? "auth" : r.status >= 500 || r.status === 404 || r.status === 405 ? "unavailable" : "rejected", status: r.status, error: j.error };
                        return j;
                    });
                }, function () { throw { code: "unavailable" }; })
                .then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
        }
        function withToken(u, fn) {
            return u.getIdToken().then(function (tk) { token = tk; return fn(tk); }).then(null, function (e) {
                if (!e || e.code !== "auth") throw e;
                return u.getIdToken(true).then(function (tk) { token = tk; return fn(tk); });   // токен истёк между запросами
            });
        }

        // ---------- запись на сервер ----------
        function scheduleSrv() {
            var now = Date.now();
            if (!srvFirst) srvFirst = now;
            clearTimeout(srvTimer);
            srvTimer = setTimeout(flushSrv, Math.max(0, Math.min(SRV_DEBOUNCE, srvFirst + SRV_MAX_WAIT - now)));
        }
        function flushSrv(keepalive) {
            clearTimeout(srvTimer); srvTimer = 0; srvFirst = 0;
            var u = user(); if (!u) return Promise.resolve();
            if (srvBusy && !keepalive) { srvAgain = true; return srvBusy; }
            var uid = u.uid, q = lsRead(outKey(uid)).srv || {}, paths = Object.keys(q).slice(0, 60);
            if (!paths.length) return Promise.resolve();
            var sent = {}, ops = paths.map(function (p) { sent[p] = q[p]; var s = p.split("/"); return { c: s[0], i: s[1], m: q[p].m ? 1 : 0, d: q[p].d }; });
            var body = function (tk) { return { a: "set", token: tk, ops: JSON.stringify(ops) }; };
            var w = take(paths);
            if (keepalive) { if (token) call(body(token), JSON.stringify(ops).length < 60000).then(function () { done(uid, "srv", sent); settle(w); }, function () {}); return Promise.resolve(); }
            srvBusy = withToken(u, function (tk) { return call(body(tk)); }).then(function () {
                done(uid, "srv", sent); settle(w);
            }, function (e) {
                if (e && e.code === "rejected") {   // запись не примет никогда (размер, формат): не повторять, резерв всё равно получит
                    console.warn("Облако сайта отклонило запись:", e.error || e.status);
                    done(uid, "srv", sent); flushFs(); settle(w, e);
                    return;
                }
                console.warn("Сервер сайта не принял прогресс, сохраняю в Firestore и повторю позже:", e && e.code);
                Object.keys(w).forEach(function (p) { fsWait[p] = (fsWait[p] || []).concat(w[p]); });   // результат скажет Firestore
                flushFs();
                setTimeout(function () { if (user() && user().uid === uid) flushSrv(); }, SRV_RETRY);
            }).then(function () {
                srvBusy = null;
                if (srvAgain || Object.keys(lsRead(outKey(uid)).srv || {}).length > paths.length) { srvAgain = false; scheduleSrv(); }
            });
            return srvBusy;
        }

        // ---------- резервная копия в Firestore ----------
        var fsWait = {};   // путь → ждущие, переданные от сервера при его сбое
        function scheduleFs() { if (!fsTimer) fsTimer = setTimeout(flushFs, FS_DELAY); }
        function flushFs() {
            clearTimeout(fsTimer); fsTimer = 0;
            var u = user(); if (!u) return;
            var uid = u.uid, q = lsRead(outKey(uid)).fs || {};
            Object.keys(q).forEach(function (p) {
                if (fsBusy[p]) return;   // предыдущая запись ещё идёт (Firestore сам повторяет, в том числе при исчерпанном лимите)
                var op = q[p], sent = {}; sent[p] = op; fsBusy[p] = true;
                var d = dec(op.d, op.m); d.bpCopy = true;   // копия: главная версия на сервере (см. get)
                realRef(uid, p).set(d, op.m ? { merge: true } : undefined).then(function () {
                    fsBusy[p] = false; done(uid, "fs", sent);
                    (fsWait[p] || []).forEach(function (f) { f.ok(); }); delete fsWait[p];
                    var again = (lsRead(outKey(uid)).fs || {})[p]; if (again) scheduleFs();
                }, function (e) {
                    fsBusy[p] = false;
                    console.warn("Резервная копия в Firestore не записана:", e && e.code);
                    (fsWait[p] || []).forEach(function (f) { f.no(e); }); delete fsWait[p];
                });
            });
        }

        // ---------- чтение ----------
        function srvGet(u, path) {
            if (!getQ) {
                getQ = { paths: [], p: null };
                var batch = getQ;
                batch.p = new Promise(function (r) { setTimeout(r, 0); }).then(function () {
                    getQ = null;
                    var chunks = [];
                    for (var i = 0; i < batch.paths.length; i += 100) chunks.push(batch.paths.slice(i, i + 100));
                    return Promise.all(chunks.map(function (c) {
                        return withToken(u, function (tk) { return call({ a: "get", token: tk, docs: JSON.stringify(c.map(function (p) { return p.split("/"); })) }); })
                            .then(function (j) { return j.docs || {}; });
                    })).then(function (parts) { return Object.assign.apply(null, [{}].concat(parts)); });
                });
            }
            if (getQ.paths.indexOf(path) < 0) getQ.paths.push(path);
            return getQ.p.then(function (docs) {
                if (!(path in docs)) throw { code: "unavailable" };
                return docs[path];
            });
        }
        var fsTime = function (d) { return d ? (d.updatedAt && typeof d.updatedAt.toMillis === "function" ? d.updatedAt.toMillis() : +d.updatedAt || +d.at || 0) : 0; };
        var timeout = function (p, ms) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no({ code: "timeout" }); }, ms); })]); };

        function get(uid, path) {
            var u = user();
            if (!u || u.uid !== uid) return realRef(uid, path).get();
            var srv = srvGet(u, path).then(function (d) { return { ok: true, doc: d }; }, function (e) { return { ok: false, err: e }; });
            return srv.then(function (s) {
                var chk = lsRead(chkKey(uid));
                var needFs = !s.ok || !(Date.now() - (chk[path] || 0) < CHECK_EVERY);
                var data = s.ok && s.doc ? s.doc.data : null;
                if (!needFs) return data;
                return timeout(realRef(uid, path).get(), s.ok ? 4000 : 15000).then(function (snap) {
                    var c = lsRead(chkKey(uid)); c[path] = Date.now(); lsWrite(chkKey(uid), c);
                    var fd = snap.exists ? snap.data() : null;
                    // копия, сделанная этим модулем, не главнее сервера: она могла задержаться (лимит Firestore) и быть старше.
                    // Без пометки документ записан старой версией сайта — тогда побеждает более поздний.
                    if (!fd || (data && (fd.bpCopy || fsTime(fd) <= (s.doc.at || 0) + 1000))) return data;
                    var copy = enc(fd); delete copy.bpCopy;
                    if (s.ok) {   // в Firestore новее (старые данные или запись при недоступном сервере) — переносим на сервер
                        var out = lsRead(outKey(uid)), q = out.srv || (out.srv = {});
                        if (!q[path]) { q[path] = { m: false, d: copy, v: newId() }; lsWrite(outKey(uid), out); scheduleSrv(); }
                    }
                    return copy;
                }, function (e) {
                    if (s.ok) return data;   // сервер ответил — его версии достаточно
                    throw e;
                }).then(function (d) {
                    if (d && d.bpCopy) { d = Object.assign({}, d); delete d.bpCopy; }
                    return d;
                });
            }).then(function (data) {
                var op = (lsRead(outKey(uid)).srv || {})[path];
                if (op) data = applyOp(data, op);
                var id = path.split("/")[1];
                return { exists: !!data, id: id, data: function () { return data || undefined; } };
            });
        }

        function set(uid, path, data, opts) {
            var u = user();
            if (!u || u.uid !== uid) return realRef(uid, path).set(data, opts);
            var op = { m: !!(opts && opts.merge), d: enc(data) };
            queue(uid, path, op);
            scheduleSrv(); scheduleFs();
            return new Promise(function (ok, no) { (waiters[path] || (waiters[path] = [])).push({ ok: ok, no: no }); });
        }

        // уход со страницы: сервер — keepalive-запросом, Firestore — сколько успеет (остальное дошлётся из очереди)
        function leave() { if (!user()) return; flushSrv(true); flushFs(); }
        addEventListener("pagehide", leave);
        document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") leave(); });
        addEventListener("online", function () { if (user()) { flushSrv(); flushFs(); } });
        // очередь прошлых визитов — после входа
        fb.auth().onAuthStateChanged(function (u) {
            if (!u) return;
            var out = lsRead(outKey(u.uid));
            if (out.srv) scheduleSrv();
            if (out.fs) scheduleFs();
        });

        function doc(uid, col, id) {
            if (!COLS[col]) return real.collection("users").doc(uid).collection(col).doc(id);
            var path = col + "/" + id;
            return { id: id, get: function () { return get(uid, path); }, set: function (d, o) { return set(uid, path, d, o); } };
        }
        return {
            collection: function (name) {
                if (name !== "users") return real.collection(name);
                return { doc: function (uid) {
                    return { collection: function (col) { return { doc: function (id) { return doc(uid, col, id); } }; } };
                } };
            },
            flush: function () { return flushSrv(); }
        };
    }

    window.BPCloud = {
        db: function (fb) {
            var name = fb.app().name;
            return stores[name] || (stores[name] = store(fb));
        }
    };
})();
