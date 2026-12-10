// Колокольчик «Что нового» (#tb-new в шапке) — на всех страницах: виден, пока посетитель не открыл /updates/ после свежего обновления.
// Внешний файл, а не строка в разметке: из шаблона базы и категорий сборщик вырезает встроенные скрипты (web/scripts/assemble.mjs).
(function () {
    "use strict";
    var bell = document.getElementById("tb-new");
    if (!bell) return;
    var KEY = "bp_updates_seen", latest = bell.getAttribute("data-latest"), seen = null;
    if (/^\/updates\//.test(location.pathname)) {
        try { localStorage.setItem(KEY, latest); } catch (e) { /* localStorage недоступен */ }
        return;
    }
    try { seen = localStorage.getItem(KEY); } catch (e) { /* localStorage недоступен */ }
    if (latest && seen !== latest) bell.hidden = false;
})();
