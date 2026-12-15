// Загрузочный экран карт (#map-loader) — общий для всех игр: настоящий взвешенный прогресс, статусы, обрыв связи, ошибки.
// Разметку, картинки и предзагрузку вставляет сборка (web/lib/map-loader.ts), вид — css/map-loader.css, этапы сообщает
// js/map-boot.js. Про игру модуль ничего не знает: на входе только подтверждённые этапы и карта MapLibre.
//
// Процент — сумма вкладов этапов, каждый этап засчитывается по фактам:
//   движок 5% · список тайлов 10% · данные карты 20% · подготовка меток и интерфейса 15% · тайлы видимой области 45% · первая отрисовка 5%.
// Этапа нет (skip) — его вес делится между остальными. Файлы — по реально полученным байтам (если размер известен достоверно),
// иначе по подтверждённому завершению. Тайлы — по событиям MapLibre, итог — по isSourceLoaded() и кадру render после него.
// Подтверждённое значение только растёт; на экране полоса догоняет его, но никогда не обгоняет.
(function () {
    "use strict";
    var root = document.getElementById("map-loader");
    if (!root) return;

    var W = { engine: 0.05, manifest: 0.10, markers: 0.20, prep: 0.15, tiles: 0.45, paint: 0.05 };
    var STALL_SLOW = 8000, STALL_SLOWER = 20000, STALL_ACTIONS = 30000, OFFLINE_SHOW = 1500;
    var TILE_SRC = /^bp-t\d+$/; // источники тайлов js/bp-map.js
    var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

    var f = { engine: 0, manifest: 0, markers: 0, prep: 0, tiles: 0, paint: 0 };
    var confirmed = 0, shown = 0, finishing = false, closed = false, failed = null;
    var lastProgress = performance.now(), offline = navigator.onLine === false;
    var actions = { retry: null, open: null };
    var raf = 0, rafAt = 0, tick = 0;

    var $ = function (s) { return root.querySelector(s); };
    var elStatus = $(".bpl-status"), elPct = $(".bpl-pct"), elBar = $(".bpl-bar");
    var elActs = $(".bpl-acts"), elRetry = $(".bpl-retry"), elOpen = $(".bpl-open");
    var elErr = $(".bpl-err"), elErrTitle = $(".bpl-err-title"), elErrText = $(".bpl-err-text");
    var elErrRetry = $(".bpl-err-retry"), elErrOpen = $(".bpl-err-open");

    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    function total() { var s = 0, all = 0; for (var k in W) { s += W[k] * f[k]; all += W[k]; } return s / all; }

    // ---------- Подтверждённый прогресс ----------
    function set(stage, v) {
        v = clamp(v);
        if (!(v > f[stage]) || closed) return;
        f[stage] = v;
        lastProgress = performance.now();
        var t = total();
        if (t > confirmed) confirmed = t;
        if (stage === "prep" && v === 1) { rendered = 0; if (ml) ml.triggerRepaint(); } // ссылка на метку могла сдвинуть карту: тайлы проверяем заново
        status();
        kick();
    }
    // Этапов на этой странице нет: их вес делится между оставшимися (засчитанное не уменьшается)
    function skip(stages) {
        stages.forEach(function (k) { delete W[k]; });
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
        if (confirmed === 0) return "init";
        if (f.prep > 0 && f.prep < 1) return "prep";
        if ((W.manifest && f.manifest < 1) || f.markers < 1) return "data";
        if (f.prep < 1) return "prep";
        if (W.tiles && f.tiles < 1) return "tiles";
        return "finish";
    }
    var TEXT = {
        init: "Подготавливаем карту…", data: "Загружаем данные…", prep: "Размещаем метки…",
        tiles: root.dataset.tilesText || "Загружаем карту…", finish: "Завершаем загрузку…"
    };
    var shownText = "", shownState = "";
    function status() {
        if (closed || closing || failed) return;
        if (document.hidden) lastProgress = performance.now(); // вкладка в фоне: браузер не рисует кадры и карта ждёт — это не зависание
        var idle = performance.now() - lastProgress, state = "load", text = TEXT[phase()];
        if (offline && idle >= OFFLINE_SHOW) { state = "offline"; text = "Нет подключения к интернету. Ожидаем восстановления…"; }
        else if (idle >= STALL_SLOWER) { state = "stall"; text = "Данные поступают медленно. Продолжаем загрузку…"; }
        else if (idle >= STALL_SLOW) { state = "stall"; text = "Загрузка занимает больше времени, чем обычно…"; }
        if (text !== shownText) { elStatus.textContent = text; shownText = text; }
        if (state !== shownState) { root.dataset.state = state; shownState = state; }
        // движок карты так и не запустился (скрипт не загрузился) — не ждём вечно
        if (!ml && !actions.retry && !offline && idle >= STALL_ACTIONS) return crash();
        if (tilesStuck(idle)) return settleReady("partial");
        // долгая тишина или обрыв связи: даём пользователю выход, а не заставляем ждать вечно
        var acts = (idle >= STALL_ACTIONS || (offline && idle >= STALL_SLOWER)) && !finishing && (actions.retry || actions.open);
        elActs.hidden = !acts;
        elRetry.hidden = !actions.retry || offline; // без сети повтор бесполезен: продолжим сами, когда она вернётся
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
        Object.keys(f).forEach(function (k) { f[k] = 1; });
        confirmed = 1;
        elActs.hidden = true;
        // вкладка в фоне: кадры не приходят, а экран закрывать надо — закрываем по таймеру
        setTimeout(function () { if (!closed) { shown = 1; paint(); closeUp(); } }, 700);
        kick();
        return done.promise;
    }
    // Открыть карту, не дожидаясь конца: экран растворяется с тем процентом, который есть, — 100% не рисуем
    function dismiss() {
        finishing = true;
        confirmed = shown;
        elActs.hidden = elErr.hidden = true;
        closeUp();
    }
    var closing = false;
    function closeUp() {
        if (closing) return;
        closing = true;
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
        window.removeEventListener("error", onError);
        unwatch();
        root.remove();
        if (done) done.res();
        delete window.MapLoader;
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
    function crash() {
        fail({ title: "Не удалось загрузить карту", text: "Карта не запустилась. Проверьте подключение и обновите страницу; если не поможет — обновите браузер.", retry: function () { location.reload(); } });
    }
    // Исключение при запуске карты (нет WebGL, битый скрипт): карта уже не появится — говорим об этом сразу
    function onError(e) {
        if (!ml && !failed && /\/js\/(app|bp-map|map-core|map-boot|maplibre-gl)\.js/.test(e.filename || "")) crash();
    }
    window.addEventListener("error", onError);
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

    // Ждать возвращения сети (или недолго — вдруг navigator.onLine врёт): для повторов запросов в js/map-boot.js
    function waitOnline() {
        return new Promise(function (go) {
            var iv = setInterval(function () { if (navigator.onLine !== false) end(); }, 4000);
            function end() { clearInterval(iv); window.removeEventListener("online", end); go(); }
            window.addEventListener("online", end);
        });
    }

    // ---------- Карта MapLibre: движок, тайлы видимой области, первая отрисовка ----------
    var ml = null, off = [], tilesExpected = null, srcSeen = false, rendered = 0, tilesOk = false;
    var started = {}, settled = {}, nStarted = 0, nSettled = 0;
    var readyRes = null;

    function listen(type, fn) { ml.on(type, fn); off.push(function () { ml.off(type, fn); }); }
    function unwatch() { off.splice(0).forEach(function (u) { u(); }); }

    function tileId(e) {
        var id = e.tile && e.tile.tileID;
        return id ? e.sourceId + "/" + id.key + "/" + id.overscaledZ : null;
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
    function tilesExpect(on) {
        tilesExpected = !!on;
        if (!on) skip(["manifest", "tiles"]);
        evaluate();
    }
    function tileSources() {
        var st = ml.getStyle && ml.getStyle();
        return Object.keys(st && st.sources || {}).filter(function (k) { return TILE_SRC.test(k); });
    }
    // Почти вся подложка на месте, а остаток долго не отвечает (битые тайлы, сбой CDN): держать экран незачем — движок повторяет их сам
    function tilesStuck(idle) {
        return tilesExpected && !tilesOk && f.prep === 1 && idle >= STALL_SLOW && nStarted > 0 && nSettled / nStarted >= 0.8 && nSettled < nStarted;
    }
    var paintWait = false;
    // Готовность: движок загружен, метки подготовлены (вид карты окончательный), тайловые слои добавлены и после этого был кадр
    // (тайлы видимой области запрошены), источники закончили загрузку — и после этого отрисован ещё один кадр
    function evaluate() {
        if (closed || finishing || !ml || tilesExpected === null) return;
        if (tilesExpected && !tilesOk) {
            var ids = tileSources();
            if (!ids.length) return;
            if (!srcSeen) { srcSeen = true; rendered = 0; ml.triggerRepaint(); return; } // первый кадр уже с источником
            if (f.prep < 1 || rendered < 1 || !ids.every(function (id) { return ml.isSourceLoaded(id); })) return;
            tilesOk = true;
            set("tiles", 1);
        }
        if ((tilesExpected && f.tiles < 1) || f.prep < 1 || f.engine < 1 || paintWait) return;
        // тайлы и метки готовы — ждём следующий отрисованный кадр: он и есть «карта показана»
        paintWait = true;
        var base = rendered;
        var ping = function () {
            if (closed || finishing) return;
            if (rendered > base) { set("paint", 1); settleReady("ready"); return; }
            ml.triggerRepaint();
            requestAnimationFrame(ping);
        };
        ml.triggerRepaint();
        requestAnimationFrame(ping);
    }
    // "ready" — карта показана целиком; "partial" — часть тайлов так и не пришла, но карту уже можно открыть
    var readyP = new Promise(function (r) { readyRes = r; });
    function settleReady(how) { readyRes(how); }
    function mapReady() { return readyP; }
    // Перезапрос тайлов видимой области (кнопка «Повторить» при зависании): источник перечитывает свои тайлы
    function reloadTiles() {
        if (!ml) return;
        started = {}; settled = {}; nStarted = nSettled = 0; srcSeen = true; rendered = 0; tilesOk = false; paintWait = false;
        tileSources().forEach(function (id) {
            var src = ml.getSource(id);
            try { if (src && typeof src.setTiles === "function") src.setTiles(src.tiles); } catch (e) { /* тайлы и так повторяются */ }
        });
        ml.triggerRepaint();
    }

    window.MapLoader = {
        set: set, skip: skip, bytes: bytes, touch: touch, finish: finish, dismiss: dismiss, fail: fail, resume: resume,
        watchMap: watchMap, tilesExpect: tilesExpect, mapReady: mapReady, reloadTiles: reloadTiles,
        waitOnline: waitOnline,
        actions: function (a) { actions.retry = a && a.retry || null; actions.open = a && a.open || null; status(); }
    };
    status();
})();
