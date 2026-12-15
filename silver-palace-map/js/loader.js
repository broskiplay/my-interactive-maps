// Загрузочный экран Silver Palace (#map-loader): настоящий взвешенный прогресс, статусы, обрыв связи, ошибки.
// Только эта карта. Подключается раньше app.js; app.js сообщает о подтверждённых этапах, остальное экран определяет сам.
//
// Процент — сумма вкладов этапов, каждый этап засчитывается по фактам:
//   движок 5% · список тайлов 10% · метки (файл) 20% · подготовка меток и интерфейса 15% · тайлы видимой области 45% · первая отрисовка 5%.
// Файлы — по реально полученным байтам (если размер известен достоверно), иначе по подтверждённому завершению.
// Тайлы — по событиям MapLibre (тайл начал/закончил загрузку), итог — по isSourceLoaded() и кадру render после него.
// Подтверждённое значение только растёт; на экране полоса догоняет его, но никогда не обгоняет.
(function () {
    "use strict";
    var root = document.getElementById("map-loader");
    if (!root) return;

    var W = { engine: 0.05, manifest: 0.10, markers: 0.20, prep: 0.15, tiles: 0.45, paint: 0.05 };
    var STALL_SLOW = 8000, STALL_SLOWER = 20000, STALL_ACTIONS = 30000;
    var TILE_SRC = /^bp-t\d+$/;
    var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

    var f = { engine: 0, manifest: 0, markers: 0, prep: 0, tiles: 0, paint: 0 };
    var confirmed = 0, shown = 0, finishing = false, closed = false, failed = null;
    var lastProgress = performance.now(), offline = navigator.onLine === false;
    var actions = { retry: null, open: null };
    var raf = 0, rafAt = 0, tick = 0;

    var $ = function (s) { return root.querySelector(s); };
    var elStatus = $(".slv-ld-status"), elPct = $(".slv-ld-pct"), elBar = $(".slv-ld-bar");
    var elActs = $(".slv-ld-acts"), elRetry = $(".slv-ld-retry"), elOpen = $(".slv-ld-open");
    var elErr = $(".slv-ld-err"), elErrTitle = $(".slv-ld-err-title"), elErrText = $(".slv-ld-err-text");
    var elErrRetry = $(".slv-ld-err-retry"), elErrOpen = $(".slv-ld-err-open");

    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    function total() { var s = 0; for (var k in W) s += W[k] * f[k]; return s; }

    // ---------- Подтверждённый прогресс ----------
    function set(stage, v) {
        v = clamp(v);
        if (!(v > f[stage]) || closed) return;
        f[stage] = v;
        lastProgress = performance.now();
        var t = total();
        if (t > confirmed) confirmed = t;
        status();
        kick();
    }
    // Данные идут, но доля не изменилась (размер неизвестен): это тоже «жив», сбрасываем счётчик зависания
    function touch() { lastProgress = performance.now(); if (root.dataset.state === "stall") status(); }

    // Файл: доля по байтам, пока размер известен достоверно; 90% этапа — получение, остальные 10% — разбор и подтверждение
    function bytes(stage, got, all, encoded) {
        touch();
        if (all > 0 && !encoded && got <= all) set(stage, 0.9 * got / all);
    }

    // ---------- Статус ----------
    function phase() {
        if (failed) return "error";
        if (f.engine === 0 && f.manifest === 0 && f.markers === 0) return "init";
        if (f.prep > 0 && f.prep < 1) return "prep";
        if (f.manifest < 1 || f.markers < 1) return "data";
        if (f.prep < 1) return "prep";
        if (f.tiles < 1) return "tiles";
        return "finish";
    }
    var TEXT = {
        init: "Подготавливаем карту…", data: "Загружаем данные…", prep: "Размещаем метки…",
        tiles: "Загружаем карту города…", finish: "Завершаем загрузку…"
    };
    var shownText = "", shownState = "";
    function status() {
        if (closed || failed) return;
        var idle = performance.now() - lastProgress, state = "load", text = TEXT[phase()];
        if (offline) { state = "offline"; text = "Нет подключения к интернету. Ожидаем восстановления…"; }
        else if (idle >= STALL_SLOWER) { state = "stall"; text = "Данные поступают медленно. Продолжаем загрузку…"; }
        else if (idle >= STALL_SLOW) { state = "stall"; text = "Загрузка занимает больше времени, чем обычно…"; }
        if (text !== shownText) { elStatus.textContent = text; shownText = text; }
        if (state !== shownState) { root.dataset.state = state; shownState = state; }
        // долгая тишина или обрыв связи: даём пользователю выход, а не заставляем ждать вечно
        var acts = (idle >= STALL_ACTIONS || (offline && idle >= STALL_SLOWER)) && !finishing && (actions.retry || actions.open);
        elActs.hidden = !acts;
        elRetry.hidden = !actions.retry;
        elOpen.hidden = !actions.open;
    }

    // ---------- Полоса: догоняет подтверждённое значение ----------
    function paint() {
        root.style.setProperty("--p", shown.toFixed(4));
        var pct = finishing && shown >= 1 ? 100 : Math.min(99, Math.floor(shown * 100));
        if (String(pct) !== elPct.dataset.v) {
            elPct.dataset.v = String(pct);
            elPct.textContent = pct + "%";
            elBar.setAttribute("aria-valuenow", pct);
            elBar.setAttribute("aria-valuetext", pct + "%");
        }
    }
    function frame(now) {
        raf = 0;
        var dt = Math.max(1, Math.min(100, now - rafAt)); // метка кадра может оказаться раньше performance.now() из kick()
        rafAt = now;
        var gap = confirmed - shown;
        if (gap > 0) {
            // быстрее при большом отставании; при завершении — без раскачки
            var speed = Math.max(gap / (finishing ? 90 : 200), finishing ? 0.004 : 0.0012);
            shown = reduced ? confirmed : Math.min(confirmed, shown + speed * dt);
            paint();
        }
        if (shown < confirmed) raf = requestAnimationFrame(frame);
        else if (finishing && shown >= 1) closeUp();
    }
    function kick() {
        if (raf || closed) return;
        rafAt = performance.now();
        raf = requestAnimationFrame(frame);
    }

    // ---------- Завершение ----------
    var done = null;
    function finish() {
        if (done) return done.promise;
        var res;
        done = { promise: new Promise(function (r) { res = r; }), res: res };
        finishing = true;
        ["engine", "manifest", "markers", "prep", "tiles", "paint"].forEach(function (k) { f[k] = 1; });
        confirmed = 1;
        elActs.hidden = true;
        // вкладка в фоне: кадры не приходят, а экран закрывать надо — закрываем по таймеру
        setTimeout(function () { if (!closed) { shown = 1; paint(); closeUp(); } }, 700);
        kick();
        return done.promise;
    }
    var closing = false;
    function closeUp() {
        if (closing) return;
        closing = true;
        shown = 1;
        paint();
        root.dataset.state = "done";
        root.classList.add("is-done");
        root.setAttribute("aria-hidden", "true");
        var end = function () { if (!closed) teardown(); };
        root.addEventListener("transitionend", function (e) { if (e.target === root && e.propertyName === "opacity") end(); });
        setTimeout(end, reduced ? 250 : 800);
    }
    function teardown() {
        closed = true;
        cancelAnimationFrame(raf);
        clearInterval(tick);
        window.removeEventListener("online", onNet);
        window.removeEventListener("offline", onNet);
        unwatch();
        root.remove();
        if (done) done.res();
        delete window.SlvLoader;
    }

    // ---------- Ошибка ----------
    function fail(o) {
        if (closed || finishing) return;
        failed = o;
        root.dataset.state = shownState = "error";
        elErrTitle.textContent = o.title || "Не удалось загрузить карту";
        elErrText.textContent = o.text || "";
        elErrRetry.hidden = !o.retry;
        elErrOpen.hidden = !o.open;
        if (o.open) elErrOpen.textContent = o.openLabel || "Открыть так";
        actions.retry = o.retry || null;
        actions.open = o.open || null;
        elActs.hidden = true;
        elErr.hidden = false;
        elStatus.textContent = shownText = "";
        (elErrRetry.hidden ? elErrOpen : elErrRetry).focus({ preventScroll: true });
    }
    function resume() {
        if (closed || finishing) return;
        failed = null;
        elErr.hidden = true;
        lastProgress = performance.now();
        shownText = shownState = "";
        status();
    }
    elRetry.addEventListener("click", function () { if (actions.retry) { lastProgress = performance.now(); status(); actions.retry(); } });
    elErrRetry.addEventListener("click", function () { var r = actions.retry; if (r) { resume(); r(); } });
    elOpen.addEventListener("click", function () { if (actions.open) actions.open(); });
    elErrOpen.addEventListener("click", function () { var o = actions.open; if (o) { resume(); o(); } });

    // ---------- Сеть ----------
    function onNet() {
        offline = navigator.onLine === false;
        lastProgress = performance.now();
        shownText = "";
        status();
    }
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    tick = setInterval(status, 1000);

    // Ждать возвращения сети (или недолго — вдруг navigator.onLine врёт): для повторов запросов в app.js
    function waitOnline() {
        return new Promise(function (go) {
            var iv = setInterval(function () { if (navigator.onLine !== false) end(); }, 4000);
            function end() { clearInterval(iv); window.removeEventListener("online", end); go(); }
            window.addEventListener("online", end);
        });
    }
    function wait(ms) { return new Promise(function (go) { setTimeout(go, ms); }); }

    // ---------- Карта MapLibre: движок, тайлы видимой области, первая отрисовка ----------
    var ml = null, off = [], tileSrc = null, tilesExpected = null, srcSeen = false, rendered = 0, tilesOk = false;
    var started = {}, settled = {}, nStarted = 0, nSettled = 0;
    var readyRes = null, readyP = null;

    function listen(type, fn) { ml.on(type, fn); off.push(function () { ml.off(type, fn); }); }
    function unwatch() { off.splice(0).forEach(function (u) { u(); }); }

    function tileId(e) {
        var id = e.tile && e.tile.tileID;
        return id ? String(id.key) + "/" + id.overscaledZ : null;
    }
    function isOurTile(e) { return e.tile && typeof e.sourceId === "string" && TILE_SRC.test(e.sourceId); }

    function watchMap(map) {
        ml = map;
        set("engine", 0.5);
        listen("load", function () { set("engine", 1); evaluate(); });
        listen("sourcedataloading", function (e) {
            if (!isOurTile(e)) return;
            var k = tileId(e);
            if (k && !started[k]) { started[k] = 1; nStarted++; touch(); tileFraction(); }
        });
        function settle(e) {
            if (!isOurTile(e)) return;
            var k = tileId(e);
            if (k && !settled[k]) { settled[k] = 1; nSettled++; touch(); tileFraction(); }
        }
        listen("sourcedata", settle);
        listen("error", settle); // тайл с ошибкой — тоже «закончил»: итог всё равно решает isSourceLoaded()
        listen("render", function () { rendered++; evaluate(); });
    }
    // Доля тайлов: закончившиеся / начавшиеся; 100% — только после подтверждения готовности источника (evaluate)
    function tileFraction() {
        if (tilesOk || !nStarted) return;
        set("tiles", Math.min(0.97, nSettled / nStarted));
    }
    function tilesExpect(on, srcId) {
        tilesExpected = !!on;
        tileSrc = on ? (srcId || null) : null;
        if (!on) set("tiles", 1);
        evaluate();
    }
    function findTileSource() {
        if (tileSrc && ml.getSource(tileSrc)) return tileSrc;
        var st = ml.getStyle && ml.getStyle();
        var s = st && st.sources && Object.keys(st.sources).filter(function (k) { return TILE_SRC.test(k); })[0];
        return (tileSrc = s || null);
    }
    var paintWait = false;
    // Готовность: движок загружен, тайловый слой добавлен, после его добавления был кадр (тайлы видимой области запрошены),
    // источник закончил загрузку — и после этого отрисован ещё один кадр
    function evaluate() {
        if (closed || finishing || !ml || tilesExpected === null) return;
        if (tilesExpected && !tilesOk) {
            var id = findTileSource();
            if (!id) return;
            if (!srcSeen) { srcSeen = true; rendered = 0; ml.triggerRepaint(); return; } // первый кадр уже с источником
            if (rendered < 1 || !ml.isSourceLoaded(id)) return;
            tilesOk = true;
            set("tiles", 1);
        }
        if (f.tiles < 1 || f.prep < 1 || f.engine < 1 || paintWait) return;
        // тайлы и метки готовы — ждём следующий отрисованный кадр: он и есть «карта показана»
        paintWait = true;
        var base = rendered;
        var ping = function () {
            if (closed || finishing) return;
            if (rendered > base) { set("paint", 1); if (readyRes) readyRes(); return; }
            ml.triggerRepaint();
            requestAnimationFrame(ping);
        };
        ml.triggerRepaint();
        requestAnimationFrame(ping);
    }
    function mapReady() {
        if (!readyP) readyP = new Promise(function (r) { readyRes = r; });
        return f.paint >= 1 ? Promise.resolve() : readyP;
    }
    // Перезапрос тайлов видимой области (кнопка «Повторить» при зависании): источник перечитывает свои тайлы
    function reloadTiles() {
        var id = ml && findTileSource();
        if (!id) return;
        var src = ml.getSource(id);
        started = {}; settled = {}; nStarted = nSettled = 0; srcSeen = true; rendered = 0; tilesOk = false; paintWait = false;
        try {
            if (src && typeof src.setTiles === "function") src.setTiles(src.tiles);
            else if (typeof ml.refreshTiles === "function") ml.refreshTiles(id, []);
        } catch (e) { /* источник перезапустится сам: тайлы и так повторяются */ }
        ml.triggerRepaint();
    }

    window.SlvLoader = {
        set: set, bytes: bytes, touch: touch, finish: finish, fail: fail, resume: resume,
        watchMap: watchMap, tilesExpect: tilesExpect, mapReady: mapReady, reloadTiles: reloadTiles,
        waitOnline: waitOnline, wait: wait,
        isOffline: function () { return offline; },
        actions: function (a) { actions.retry = a && a.retry || null; actions.open = a && a.open || null; status(); },
        isOpen: function () { return !closed; }
    };
    status();
})();
