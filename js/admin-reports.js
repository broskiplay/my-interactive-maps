// Кнопка «Очередь правок» (#admin-reports в шапке) — на всех страницах, только аккаунту автора.
// Firebase здесь не грузится: страницы подключают его сами (главная — script.js, карты — app.js, прочие — auth-lite.js),
// модуль ждёт готовое приложение и слушает вход. Автор узнаётся по SHA-256 e-mail (как режим создателя в кабинете),
// число новых сообщений — запросом к reports, который правила Firestore разрешают только ему,
// плюс скриншоты игроков на проверке (api/shots.php).
(function () {
    "use strict";
    var link = document.getElementById("admin-reports");
    if (!link) return;
    var badge = document.getElementById("admin-reports-count");
    var OWNER = "86d410ddae79a275fd5e9a7b1ef2803640f0af29747a13803f8e192c2074caa0";
    var uid = null;

    function hex(buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    }
    function isOwner(user) {
        if (!user || !user.email || !window.crypto || !crypto.subtle) return Promise.resolve(false);
        return crypto.subtle.digest("SHA-256", new TextEncoder().encode(user.email.trim().toLowerCase()))
            .then(function (b) { return hex(b) === OWNER; }, function () { return false; });
    }
    function newReports(fb) {
        if (typeof fb.firestore !== "function") return Promise.resolve(0);
        return fb.firestore().collection("reports").where("status", "==", "new").limit(99).get().then(function (snap) { return snap.size; });
    }
    function newShots(user) {
        return user.getIdToken().then(function (token) {
            var body = new FormData();
            body.append("a", "count");
            body.append("token", token);
            return fetch("/api/shots.php", { method: "POST", body: body });
        }).then(function (r) { return r.ok ? r.json() : { count: 0 }; }).then(function (r) { return r.count; });
    }
    function count(fb, user) {
        // нет доступа или сети — считаем, что новых нет: кнопка остаётся без счётчика
        var none = function () { return 0; };
        Promise.all([newReports(fb).catch(none), newShots(user).catch(none)]).then(function (r) {
            if (uid !== user.uid) return;
            var n = r[0] + r[1];
            if (badge) { badge.textContent = n >= 99 ? "99+" : String(n); badge.hidden = !n; }
            link.title = n ? "Новых сообщений: " + r[0] + ", скриншотов: " + r[1] : "Новых сообщений нет";
        });
    }
    function check(fb, user) {
        uid = user ? user.uid : null;
        var was = window.BPOwner;
        window.BPOwner = null;
        if (was) document.dispatchEvent(new Event("bp:owner"));
        if (!user) { link.hidden = true; return; }
        isOwner(user).then(function (ok) {
            if (uid !== user.uid) return;   // за время проверки вошёл другой
            link.hidden = !ok;
            if (ok) { window.BPOwner = user; document.dispatchEvent(new Event("bp:owner")); }   // правка меток на карте — js/marker-edits.js
            if (ok) count(fb, user);
        });
    }
    // Firebase появляется, когда страница его загрузила (сразу при сохранённом входе или по кнопке «Войти»)
    var tries = 0;
    (function wait() {
        var fb = window.firebase;
        if (fb && fb.apps && fb.apps.length && typeof fb.auth === "function") {
            fb.auth().onAuthStateChanged(function (user) { check(fb, user); });
            return;
        }
        if (++tries < 300) setTimeout(wait, tries < 20 ? 500 : 2000);
    })();
})();
