// Подсказка гостю на карте: прогресс лежит только в этом браузере. Показывается на 5-й и 40-й найденной метке карты
// (один раз на каждый рубеж, bp_save_hint), только если человек не входил (bp_signed_in). «Войти» нажимает кнопку входа шапки.
(function () {
    "use strict";
    var map = document.querySelector(".bx-map");
    if (!map || document.documentElement.classList.contains("bp-embed")) return;
    var KEY = "bp_save_hint", STEPS = [5, 40];
    function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function guest() { return get("bp_signed_in") !== "1" && !(window.BPAuth && window.BPAuth.user); }
    function done() { return +get(KEY) || 0; }
    function show(step) {
        if (document.querySelector(".bx-save-hint")) return;
        try { localStorage.setItem(KEY, String(step)); } catch (e) { /* хранилище отключено */ }
        var box = document.createElement("aside");
        box.className = "bx-save-hint";
        box.setAttribute("role", "status");
        box.innerHTML = '<p><b>Прогресс хранится только в этом браузере.</b> Войдите через Google — отметки сохранятся в облаке и откроются на телефоне и других устройствах.</p>' +
            '<div><button type="button" class="is-main">Войти через Google</button><button type="button">Позже</button></div>';
        var b = box.querySelectorAll("button");
        b[0].onclick = function () { box.remove(); var a = document.getElementById("auth-btn"); if (a) a.click(); };
        b[1].onclick = function () { box.remove(); };
        map.appendChild(box);
        setTimeout(function () { box.remove(); }, 20000);
    }
    function check(n) {
        if (!guest()) return;
        var s = done();
        for (var i = STEPS.length - 1; i >= 0; i--) if (n >= STEPS[i]) { if (s < STEPS[i]) show(STEPS[i]); return; }
    }
    // найденные метки пишут игры через localStorage (<префикс>_found_<карта>): слушаем эти записи
    var set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
        set.apply(this, arguments);
        if (this === window.localStorage && /_found_/.test(k)) {
            try { var a = JSON.parse(v); if (Array.isArray(a)) setTimeout(function () { check(a.length); }, 600); } catch (e) { /* не список */ }
        }
    };
})();
