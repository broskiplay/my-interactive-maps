// Кнопки «Сообщить об ошибке» и «Неточное место?» в окне метки на всех картах.
// С js/map-extras.js обе открывают своё окошко и отправляют сообщение в очередь правок (Firestore reports,
// разбор на /reports/); «Неточное место?» даёт отметить правильное место на карте.
//
// Окна меток у карт устроены по-разному, но везде есть заголовок <h3> и кнопка
// «Отметить найденным» с data-id. Скрипт следит за появлением окон Leaflet и добавляет
// в конец каждого кнопки сообщения.
(function () {
    "use strict";

    var style = document.createElement("style");
    style.textContent =
        ".bp-report{display:block;margin:8px auto 0;padding:2px 4px;background:none;border:0;color:inherit;" +
        "font:inherit;font-size:12px;opacity:.6;text-decoration:underline;text-underline-offset:3px;cursor:pointer}" +
        ".bp-report:hover,.bp-report:focus-visible{opacity:1}" +
        ".bp-report-row{display:flex;justify-content:center;flex-wrap:wrap;gap:4px 14px;margin-top:8px}.bp-report-row .bp-report{margin:0}";
    document.head.appendChild(style);

    function icon(button, path) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const shape = document.createElementNS(svg.namespaceURI, "path");
        shape.setAttribute("d", path);
        svg.appendChild(shape);
        button.prepend(svg);
    }

    function decorate(content) {
        // у стопки меток первым идёт переключатель «‹ 1 из 3 ›» (js/marker-stack.js) — берём сам блок метки с заголовком
        var popup = null;
        for (var i = 0; i < content.children.length; i++) {
            if (content.children[i].querySelector("h3")) { popup = content.children[i]; break; }
        }
        if (!popup || popup.querySelector(".bp-report")) return;
        if (popup.querySelector('[class*="-del-btn"]')) return; // своя метка пользователя
        var doneBtn = popup.querySelector(".bp-card-done") || popup.querySelector("button[data-id]");
        var title = popup.querySelector("h3");
        if (!doneBtn || !title) return;

        var place = popup.querySelector(".bp-pop-foot") || popup;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bp-report";
        btn.textContent = "Сообщить об ошибке";
        btn.dataset.id = doneBtn.dataset.id;
        btn.dataset.title = title.textContent.trim();
        btn.title = "Неверное место или категория, ошибка в переводе, пропущенная метка";
        if (window.MapExtras && window.MapExtras.canSuggest()) {
            var row = document.createElement("div");
            row.className = "bp-report-row";
            var move = document.createElement("button");
            move.type = "button";
            move.className = "bp-report bp-report-move";
            move.textContent = "Неточное место?";
            move.dataset.id = doneBtn.dataset.id;
            move.title = "Показать на карте, где метка находится на самом деле";
            if (popup.classList.contains("bp-card")) {
                icon(btn, "M5 22V3q4-2 8 0t8 0v11q-4 2-8 0t-8 0");
                icon(move, "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0");
            }
            row.appendChild(btn);
            row.appendChild(move);
            place.appendChild(row);
        } else place.appendChild(btn);
        if (window.MapExtras && window.MapExtras.fitPopup) window.MapExtras.fitPopup(); // попап стал выше — вписать в карту
    }

    var scheduled = false;
    new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(function () {
            scheduled = false;
            document.querySelectorAll(".leaflet-popup-content").forEach(decorate);
        });
    }).observe(document.body, { childList: true, subtree: true });

    // Leaflet гасит всплытие кликов внутри окна метки, поэтому слушаем на фазе перехвата
    document.addEventListener("click", function (event) {
        var btn = event.target.closest && event.target.closest(".bp-report");
        if (!btn) return;
        event.preventDefault();
        if (btn.classList.contains("bp-report-move")) {
            if (!window.MapExtras || !window.MapExtras.suggestMove(btn.dataset.id)) btn.textContent = "Не получилось — откройте метку ещё раз";
            return;
        }
        // окошко с отправкой в очередь правок (js/map-extras.js)
        if (!window.MapExtras || !window.MapExtras.reportError || !window.MapExtras.reportError(btn.dataset.id)) btn.textContent = "Не получилось — откройте метку ещё раз";
    }, true);
})();
