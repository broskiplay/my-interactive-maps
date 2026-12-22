// Запуск данных карты — общий для всех игр: список тайлов и файлы качаются параллельно, с повторами и ожиданием сети;
// о подтверждённых этапах узнаёт загрузочный экран (js/map-screen.js). Нет экрана — карта запускается так же, просто без него.
//
// MapBoot.start({
//   map,                       // карта js/bp-map.js
//   manifest: url | null,      // список тайлов; null — у игры его нет, подложка добавляется сразу
//   manifestOptional: true,    // без списка подложка всё равно работает (addTiles получит null)
//   manifestFirst: true,       // подготовке меток нужен список тайлов; подложку prepare добавляет сама
//   files: { markers: url меток, ключ: url | { url, optional } },  // на метки накладываются правки автора (js/marker-edits.js); optional — не загрузился: prepare получит null вместо данных
//   addTiles(список),          // добавить подложку
//   prepare(файлы, список),    // метки, фильтры, ?cat= и ?marker= — сразу на место, без перелёта: экран ждёт тайлы этого вида
//   toast                      // показать всплывающую подпись (необязательно)
// })
// MapBoot.done() — страница без карты (выбор карты): просто закрыть экран.
(function () {
    "use strict";
    const wait = ms => new Promise(go => setTimeout(go, ms));
    const screen = !!window.MapLoader;
    const L = window.MapLoader || new Proxy({}, { get: (_, k) => k === "mapReady" ? () => Promise.resolve("ready") : k === "waitOnline" ? () => wait(4000) : () => {} });
    if (!screen) { const el = document.getElementById("map-loader"); if (el) el.remove(); }

    const ROUNDS = 3; // кругов по 4 попытки BPMap.fetchRetry, между кругами — пауза 1,5 и 3 с
    const httpError = status => Object.assign(new Error("HTTP " + status), { status });
    const failText = e => location.protocol === "file:" ? "Откройте страницу через веб-сервер, а не file://."
        : e instanceof SyntaxError ? "Файл карты пришёл повреждённым. Попробуйте ещё раз."
        : e && e.status ? `Сервер ответил ошибкой ${e.status}. Попробуйте ещё раз чуть позже.` : "Проверьте подключение к интернету и повторите попытку.";

    // Файл с повторами. Нет сети — ждём её возвращения, это не считается попыткой
    async function fetchJSON(url, onProgress) {
        for (let round = 1; ; round++) {
            try {
                const r = await BPMap.fetchRetry(url, { onProgress });
                if (!r.ok) throw httpError(r.status);
                return await r.json();
            } catch (e) {
                if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e; // файла нет — повторять нечего
                if (navigator.onLine === false) { await L.waitOnline(); round--; continue; }
                if (round >= ROUNDS) throw e;
                await wait(1500 * 2 ** (round - 1));
            }
        }
    }

    function noTiles() {
        L.tilesExpect(false);
        const el = document.getElementById("map-empty");
        if (!el) return;
        el.textContent = "Тайлы карты ещё не загружены: метки показаны без подложки";
        el.classList.add("is-note");
    }

    function start(cfg) {
        const files = Object.entries(cfg.files).map(([key, v]) => Object.assign({ key }, typeof v === "string" ? { url: v } : v));
        const edits = window.MarkerEdits ? MarkerEdits.load(files.find(f => f.key === "markers").url) : null; // правки автора поверх данных
        const got = {};   // уже полученное: «Повторить» не качает заново то, что есть
        const part = {};  // доля каждого файла данных; этап «данные» — среднее по всем
        let tilesAdded = false, prepared = false;

        L.watchMap(cfg.map.ml);
        if (!cfg.manifest) L.skip(["manifest"]);

        const load = (key, url, progress) => got[key] || (got[key] = fetchJSON(url, progress).catch(e => { delete got[key]; throw e; }));
        const filePart = (key, v) => { part[key] = v; L.set("markers", files.reduce((s, f) => s + (part[f.key] || 0), 0) / files.length); };
        const loadFile = f => load("file:" + f.key, f.url, (size, all, encoded) => {
            L.touch();
            // 90% файла — получение, остальное — разбор; сжатый размер с распакованным сравнивать нельзя
            if (all > 0 && !encoded && size <= all) filePart(f.key, Math.max(part[f.key] || 0, 0.9 * size / all));
        }).catch(e => { if (f.optional) return null; throw e; }).then(data => { filePart(f.key, 1); return data; });
        const loadManifest = () => !cfg.manifest ? Promise.resolve(null)
            : load("manifest", cfg.manifest, (size, all, encoded) => L.bytes("manifest", size, all, encoded))
                .catch(e => { if (cfg.manifestOptional) return null; throw e; })
                .then(list => { L.set("manifest", 1); return list; });

        function tiles(list) {
            if (tilesAdded) return;
            tilesAdded = true;
            cfg.addTiles(list);
            L.tilesExpect(true);
        }
        async function prepare(manifest) {
            if (prepared) return;
            const list = await Promise.all(files.map(loadFile));
            await edits;
            L.set("prep", 0.1);
            await wait(0); // подготовка занимает поток целиком: даём экрану показать «Размещаем метки…»
            prepared = true;
            const data = Object.fromEntries(files.map((f, i) => [f.key, list[i]]));
            if (edits) MarkerEdits.apply(data.markers);
            cfg.prepare(data, manifest);
            L.set("prep", 1);
        }
        async function ready() {
            // тайлы видимой области: при долгой тишине даём перезапросить их или открыть карту, пока они догружаются
            const open = () => { L.dismiss(); if (cfg.toast) cfg.toast("Часть карты ещё загружается — подложка появится сама, когда придут тайлы"); };
            L.actions({ retry: L.reloadTiles, open });
            if (await L.mapReady() === "partial") open();
            else L.finish();
        }
        function failed(e, title, open) {
            console.warn(title, e);
            if (!screen) { // экрана загрузки нет — открываем, что есть, или пишем на самой карте
                if (open) return open();
                const el = document.getElementById("map-empty");
                if (el) { el.textContent = title + ". " + failText(e); el.style.display = "grid"; }
                return;
            }
            // данные пришли, но подготовка сломалась — поможет только чистый запуск
            L.fail({ title, text: prepared && !open ? "Произошла ошибка при подготовке карты." : failText(e), retry: prepared && !open ? () => location.reload() : boot, open, openLabel: "Открыть без подложки" });
        }
        async function boot() {
            L.actions({ retry: () => location.reload() });
            let manifest = null, manifestError = null;
            const list = loadManifest().then(m => { manifest = m; if (!cfg.manifestFirst) tiles(m); }).catch(e => { manifestError = e; });
            if (cfg.manifestFirst) {
                files.forEach(f => loadFile(f).catch(() => {})); // файлы качаются параллельно со списком
                await list;
                if (manifestError) return failed(manifestError, "Не удалось загрузить подложку карты", () => { noTiles(); finishUp(null); });
            }
            return finishUp(manifest, list, () => manifestError);
        }
        async function finishUp(manifest, list, error) {
            try {
                await prepare(manifest);
            } catch (e) {
                return failed(e, "Не удалось загрузить карту"); // метки обязательны: без них карта бесполезна
            }
            if (cfg.manifestFirst && manifest) L.tilesExpect(true);
            await list;
            const e = error && error();
            // подложка для работы с метками необязательна: можно открыть без неё
            if (e) return failed(e, "Не удалось загрузить подложку карты", () => { noTiles(); ready(); });
            return ready();
        }
        boot();
    }

    window.MapBoot = { start, done: () => L.finish() };
})();
