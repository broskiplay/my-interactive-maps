// Избранное и «последние открытые карты» вошедших — общие на всех устройствах и на всех страницах с входом.
// Грузится из js/firebase-lazy.js (в кабинете — тегом перед cabinet.js).
//   localStorage: bp_fav, bp_recent, bp_recent_del; bp_fav_sync:<uid> — снимок избранного прошлой синхронизации.
//   Облако: users/{uid}/mapProgress/bp_cabinet (поля fav, recent, recentDel; остальные поля ведёт js/cabinet.js).
//   BPLib.merge(local, remote, base) → {fav, recent, recentDel} — это же слияние использует кабинет (там своя синхронизация).
//   События bp:fav и bp:recent: получили — отправляем в облако; прислали из облака — страницы перерисовывают.
(function () {
    "use strict";
    if (window.BPLib) return;

    var read = function (k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
    var write = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* нет хранилища */ } };
    var list = function (v) { return Array.isArray(v) ? v : []; };

    // убранные крестиком карты: {"игра/карта": время}
    function mergeDel(a, b) {
        var d = {}, now = Date.now();
        [a, b].forEach(function (x) { if (x && typeof x === "object") Object.keys(x).forEach(function (k) { var t = +x[k] || 0; if (now - t < 180 * 864e5 && (!d[k] || t > d[k])) d[k] = t; }); });
        return d;
    }
    // Избранное — трёхстороннее: к облачному добавляем то, что добавили здесь, и убираем то, что здесь удалили после прошлой
    // синхронизации; без снимка (первая на устройстве) — объединение. Последние карты — запись с большей меткой времени.
    function merge(local, remote, base) {
        var lf = list(local.fav), fav = list(remote.fav).slice();
        lf.forEach(function (g) { if (fav.indexOf(g) < 0 && (!base || base.indexOf(g) < 0)) fav.push(g); });
        if (base) fav = fav.filter(function (g) { return !(base.indexOf(g) >= 0 && lf.indexOf(g) < 0); });
        var del = mergeDel(local.recentDel, remote.recentDel), seen = {};
        var recent = list(local.recent).concat(list(remote.recent))
            .filter(function (r) { return r && r.game && r.map && !(del[r.game + "/" + r.map] >= (r.at || 0)); })
            .sort(function (x, y) { return (y.at || 0) - (x.at || 0); })
            .filter(function (r) { var k = r.game + "/" + r.map; return seen[k] ? false : (seen[k] = true); }).slice(0, 8);
        return { fav: fav, recent: recent, recentDel: del };
    }
    window.BPLib = { merge: merge, mergeDel: mergeDel };

    // в кабинете синхронизирует js/cabinet.js; карта внутри /reports/ ничего не пишет
    if (document.documentElement.classList.contains("bp-embed")) return;
    var inCabinet = function () { return !!document.getElementById("cab"); };

    var uid = null, busy = false, again = false, timer = 0, last = 0, applying = false;
    var user = function () { var f = window.firebase; return f && f.apps.length ? f.auth().currentUser : null; };
    var timeout = function (p) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no({ code: "timeout" }); }, 15000); })]); };
    // порядок ключей из облака не гарантирован — сравниваем по значениям
    var sign = function (s) {
        var del = s.recentDel || {};
        return JSON.stringify([list(s.fav), list(s.recent).map(function (r) { return r && [r.game, r.map, r.at || 0]; }), Object.keys(del).sort().map(function (k) { return [k, del[k]]; })]);
    };

    function sync() {
        clearTimeout(timer);
        var u = user();
        if (!u || inCabinet()) return;
        if (busy) { again = true; return; }
        busy = true; last = Date.now();
        var id = u.uid, f = window.firebase;
        var ref = window.BPFirebase.db(f).collection("users").doc(id).collection("mapProgress").doc("bp_cabinet");
        timeout(ref.get()).then(function (snap) {
            if (!user() || user().uid !== id) return;
            var remote = snap.exists ? snap.data() || {} : {};
            var local = { fav: list(read("bp_fav", [])), recent: list(read("bp_recent", [])), recentDel: read("bp_recent_del", {}) };
            var base = snap.exists ? read("bp_fav_sync:" + id, null) : null;
            var m = merge(local, remote, Array.isArray(base) ? base : null);
            var was = JSON.parse(sign(local)), now = JSON.parse(sign(m));
            write("bp_fav", m.fav); write("bp_recent", m.recent); write("bp_recent_del", m.recentDel);
            applying = true;
            if (JSON.stringify(was[0]) !== JSON.stringify(now[0])) dispatchEvent(new Event("bp:fav"));
            if (JSON.stringify(was[1]) !== JSON.stringify(now[1])) dispatchEvent(new Event("bp:recent"));
            applying = false;
            if (sign(m) === sign(remote)) { write("bp_fav_sync:" + id, m.fav); return; }
            return timeout(ref.set({ fav: m.fav, recent: m.recent, recentDel: m.recentDel, updatedAt: f.firestore.FieldValue.serverTimestamp() }, { merge: true }))
                .then(function () { write("bp_fav_sync:" + id, m.fav); });
        }).catch(function (e) {
            applying = false;
            console.warn("Избранное и последние карты не синхронизированы:", e && e.code || e);
        }).then(function () {
            busy = false;
            if (again) { again = false; sync(); }
        });
    }
    function soon() { if (applying) return; clearTimeout(timer); timer = setTimeout(sync, 1000); }

    function onAuth() {
        var u = user(), next = u ? u.uid : null;
        if (next === uid) return;
        uid = next;
        if (uid) sync();
    }
    addEventListener("bp-auth-state", onAuth);
    addEventListener("bp:fav", soon);
    addEventListener("bp:recent", soon);
    addEventListener("online", soon);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && Date.now() - last > 60000) soon(); });
    onAuth();
})();
