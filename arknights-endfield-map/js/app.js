// Интерактивная карта Arknights: Endfield (Hypergryph / GRYPHLINE): четыре карты — Долина IV, Улин, Отклонения Долины, Суймин.
// Метки, этажи и подложка — снимок endfieldtools.dev (tools/build_data.py, tools/build_tiles.py); названия — русская таблица текстов клиента игры.
// Участки одного региона собраны в одну карту (у источника — отдельные страницы), Межевой камень — интерьер Улина (план с этажами, js/map-plans.js).
// Этажи («+2 … −2», как в игре и у источника) — js/map-floors.js. Здесь: карта, метки, прогресс, облако. Движок — копия карты Silver Palace.

// ---------- Карта и координаты ----------
// Координаты меток — пиксели мозаики тайлов (lat = −y, lng = x): ячейка мира 128×128 = 600×600 px, пустоты источника обрезаны.
// Тайлы — endfield-assets (/assets/ на Beget): tiles/<карта>/<u>/<x>/<y>.webp, 256×256, u = zoomOffset — родной масштаб, u = 0 — вся карта.
// Список существующих тайлов — manifest.json в той же папке.
const ASSETS_ROOT = "/assets/endfield-assets";
const MAPS = {
    "valley-iv": {
        id: "valley-iv", name: "Долина IV", markersFile: "data/aef_valley-iv_markers.json?v=6", tiles: `${ASSETS_ROOT}/tiles/valley-iv`,
        tileExt: "webp", tileSize: 256, zoomOffset: 6,
        tileMinZ: -6, tileMaxZ: 0, minZoom: -3.75, maxZoom: 2.5, start: [-3986, 4500], startZoom: -3.0, pinFull: -0.5, focusZoom: -1,
        play: [[-7971, 0], [0, 8999]], tileBounds: [[-7971, 0], [0, 8999]], background: "#0b0c08", fit: true
    },
    "wuling": {
        id: "wuling", name: "Улин", markersFile: "data/aef_wuling_markers.json?v=6", tiles: `${ASSETS_ROOT}/tiles/wuling`,
        tileExt: "webp", tileSize: 256, zoomOffset: 7,
        tileMinZ: -7, tileMaxZ: 0, minZoom: -4.75, maxZoom: 2.5, start: [-8882, 9190], startZoom: -4.0, pinFull: -0.5, focusZoom: -1,
        play: [[-17764, 0], [0, 18379]], tileBounds: [[-17764, 0], [0, 18379]], background: "#0b0c08", fit: true
    },
    "valleys-aberrants": {
        id: "valleys-aberrants", name: "Отклонения Долины", markersFile: "data/aef_valleys-aberrants_markers.json?v=5", tiles: `${ASSETS_ROOT}/tiles/valleys-aberrants`,
        tileExt: "webp", tileSize: 256, zoomOffset: 4,
        tileMinZ: -4, tileMaxZ: 0, minZoom: -2.25, maxZoom: 2.5, start: [-1636, 1348], startZoom: -1.5, pinFull: -0.5, focusZoom: -1,
        play: [[-3272, 0], [0, 2697]], tileBounds: [[-3272, 0], [0, 2697]], background: "#0b0c08", fit: true
    },
    "suiming": {
        id: "suiming", name: "Суймин", markersFile: "data/aef_suiming_markers.json?v=5", tiles: `${ASSETS_ROOT}/tiles/suiming`,
        tileExt: "webp", tileSize: 256, zoomOffset: 4,
        tileMinZ: -4, tileMaxZ: 0, minZoom: -2.25, maxZoom: 2.5, start: [-1779, 1556], startZoom: -1.75, pinFull: -0.5, focusZoom: -1,
        play: [[-3558, 0], [0, 3113]], tileBounds: [[-3558, 0], [0, 3113]], background: "#0b0c08", fit: true
    }
};
const MAP_ORDER = ["valley-iv", "wuling", "valleys-aberrants", "suiming"];

// Страницы карт — /arknights-endfield-map/<карта>/
const mapHref = (id, marker) => `${MAP_HOME}${id}/` + (marker == null ? "" : `?marker=${encodeURIComponent(marker)}`);
function pickMapId() {
    const q = urlMapId();
    if (q && MAPS[q]) return q;
    try { const last = localStorage.getItem("aef_last_map"); if (last && MAPS[last]) return last; } catch (e) { /* localStorage недоступен */ }
    return MAP_ORDER[0];
}
const state = {
    loaded: false, raw: null, adding: false, map: null, mapId: pickMapId(), xlinks: {},
    hidden: new Set(), markers: [], found: new Set(), layers: null, pins: null, hideFound: false, query: ""
};
const mapCfg = MAPS[state.mapId];
try { state.hideFound = !!localStorage.getItem("aef_hide_found"); } catch (e) { /* localStorage недоступен */ }
// Первый запуск: скрыты категории с hidden (растения, враги, белые фрагменты…); дальше — выбор игрока.
state.hidden = new Set(LS.read("aef_hidden_cats", null) ? LS.read("aef_hidden_cats", []).filter(k => CAT_BY_KEY[k]) : Object.keys(CAT_BY_KEY).filter(k => CAT_BY_KEY[k].hidden));
LS.write("aef_last_map", state.mapId);
document.title = `Интерактивная карта Arknights: Endfield — ${mapCfg.name} — BroskiPlay`;

// ---------- Описания (markdown MapGenie): **жирный**, [названия], списки, таблицы ----------
function renderDesc(src) {
    // Ссылки вида [Название](loc:123) превращаются в переход к метке (на этой или соседней карте)
    const inline = s => escapeHtml(s)
        .replace(/\[([^\]]+)\]\(loc:([\w-]+)\)/g, '<a href="#" class="cp-link" data-goto="$2">$1</a>')
        .replace(/\[([^\]]+)\]\s*\(https?:[^)]*\)/g, "$1")
        .replace(/\s*\(https?:\/\/[^)]*\)/g, "")
        .replace(/\((основное|второстепенное) задание\)/g, (_, k) => `<span class="cp-qtag cp-qtag-${k === "основное" ? "main" : "side"}">${k} задание</span>`)
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\[([^\]]+)\]/g, "<i>$1</i>").replace(/\*\*/g, "");
    const lines = String(src || "").replace(/\r/g, "").split("\n");
    let out = "", para = [], list = [], rows = [];
    const flushPara = () => { if (para.length) { out += `<p>${para.join("<br>")}</p>`; para = []; } };
    const flushList = () => { while (list.length) { out += "</li></ul>"; list.pop(); } };
    const flushTable = () => {
        if (!rows.length) return;
        const [head, ...body] = rows;
        out += `<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>` +
            body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") + "</tbody></table>";
        rows = [];
    };
    for (const raw of lines) {
        const line = raw.replace(/\s+$/, "");
        if (!line.trim()) { flushPara(); flushList(); flushTable(); continue; }
        if (/^\s*\|/.test(line)) {
            flushPara(); flushList();
            if (/^\s*\|[\s:|-]+\|?\s*$/.test(line)) continue; // строка-разделитель |---|:--:|
            rows.push(line.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim()));
            continue;
        }
        flushTable();
        const li = /^(\s*)[-*]\s+(.*)$/.exec(line);
        if (li) {
            flushPara();
            const n = li[1].length;
            if (!list.length || n > list[list.length - 1]) { out += "<ul>"; list.push(n); }
            else {
                while (list.length > 1 && n < list[list.length - 1]) { out += "</li></ul>"; list.pop(); }
                out += "</li>";
            }
            out += `<li>${inline(li[2])}`;
            continue;
        }
        flushList();
        para.push(inline(line.trim()));
    }
    flushPara(); flushList(); flushTable();
    return out;
}

// ---------- Прогресс (найдено) ----------
const foundKey = () => "aef_found_" + state.mapId;

// ---------- Облако: users/{uid}/mapProgress|customMarkers/aef_<карта> ----------
// Если документ в облаке есть — он главный (так удаления не «воскресают» со старых устройств).
const cloud = { db: null, user: null };
const cloudRef = (col, uid = cloud.user.uid) => cloud.db.collection("users").doc(uid).collection(col).doc("aef_" + state.mapId);

async function cloudPull() {
    if (!cloud.db || !cloud.user || !state.loaded) return;
    const uid = cloud.user.uid;
    try {
        const [prog, cm] = await Promise.all([cloudRef("mapProgress", uid).get(), cloudRef("customMarkers", uid).get()]);
        if (!cloud.user || cloud.user.uid !== uid) return;
        cloud.synced = uid; // облако прочитано: с этого момента можно писать (до этого .set() затёр бы облачный прогресс)
        if (prog.exists && Array.isArray(prog.data().foundIds)) {
            state.found = mergeLocalEdits(new Set(prog.data().foundIds.map(String)));
            LS.write(foundKey(), [...state.found]);
        } else if (state.found.size) cloudPush("mapProgress", { foundIds: [...state.found] });
        if (marks.fromCloud(prog.exists ? prog.data() : null)) setTimeout(() => cloudPush("mapProgress", { foundIds: [...state.found] }), 0);
        if (cm.exists && Array.isArray(cm.data().markers)) {
            const mine = mergeLocalMine(cm.data().markers.filter(m => m && m.pos && CAT_BY_KEY[m.cat]).map(m => ({ ...m, user: true })));
            state.markers = state.markers.filter(m => !m.user).concat(mine);
            saveUserMarkers(false);
        } else if (state.markers.some(m => m.user)) saveUserMarkers();
        buildMarkers();
        renderFilters();
        renderProgress();
        cloud.base = null;
        extrasAfterPull();
    } catch (err) { console.warn("Не удалось загрузить из Firestore:", err); }
}

// ---------- Прогресс и фильтры ----------
function counts() {
    const total = {}, done = {};
    state.markers.forEach(m => {
        total[m.cat] = (total[m.cat] || 0) + 1;
        if (state.found.has(String(m.id))) done[m.cat] = (done[m.cat] || 0) + 1;
    });
    return { total, done };
}

// В общий прогресс не входят услуги (категории с track: false)
const tracked = m => CAT_BY_KEY[m.cat] && CAT_BY_KEY[m.cat].track !== false;

function renderProgress() {
    marks.refresh();
    const list = state.markers.filter(tracked);
    const total = list.length;
    const found = list.reduce((n, m) => n + (state.found.has(String(m.id)) ? 1 : 0), 0);
    const pct = total ? Math.round(found / total * 100) : 0;
    document.getElementById("progress-value").textContent = pct + "%";
    document.getElementById("progress-fill").style.width = pct + "%";
    document.getElementById("progress-bar").setAttribute("aria-valuenow", String(pct));
    document.getElementById("progress-count").textContent = total ? `${found} из ${total} меток (без врагов и услуг)` : "";
    // Ороберил в сундуках и у дельта-ботов: сколько уже собрано на этой карте (как счётчик у источника)
    let orb = 0, orbDone = 0;
    state.markers.forEach(m => { if (m.orb) { orb += m.orb; if (state.found.has(String(m.id))) orbDone += m.orb; } });
    const oe = document.getElementById("orb-count");
    if (oe) { oe.hidden = !orb; oe.innerHTML = `<i aria-hidden="true"></i><span>Ороберил</span><b>${orbDone.toLocaleString("ru")} / ${orb.toLocaleString("ru")}</b>`; }
    renderRegionProgress(found, total);
}

function renderFilters() {
    const q = state.query;
    const { total, done } = counts();
    pruneLocate(total);
    document.getElementById("filters-container").innerHTML = locateClearBtn() + CATEGORIES.map(group => {
        // Категории, которых нет на текущей карте, в меню не показываем
        const items = group.items.filter(c => total[c.key] && (!q || c.name.toLowerCase().includes(q)));
        if (!items.length) return "";
        const gTotal = items.reduce((n, c) => n + (total[c.key] || 0), 0);
        const gDone = items.reduce((n, c) => n + (done[c.key] || 0), 0);
        const anyShown = items.some(c => !state.hidden.has(c.key));
        return `<div class="filter-group"><div class="filter-group-head"><div class="filter-group-title">${group.title} <span class="filter-hint">${gDone}/${gTotal}</span></div>` +
            `<button type="button" class="group-toggle" data-group="${escapeHtml(group.title)}">${anyShown ? "скрыть" : "показать"}</button></div>` +
            items.map(c => `<div class="filter-row"><button type="button" class="filter-item${state.hidden.has(c.key) ? " disabled" : ""}${total[c.key] ? "" : " is-empty"}" data-cat="${c.key}"><span class="filter-name"><i class="cp-filter-icon" style="--c:${c.color}">${iconSvg(c.icon, c.ink)}</i>${c.name}</span><span class="filter-count">${done[c.key] || 0}/${total[c.key] || 0}</span></button>${locateBtn(c, total)}</div>`).join("") +
            `</div>`;
    }).join("") + `<p class="filters-note">Двойной клик по категории — показать только её.</p>`;
}

// ---------- Метки на canvas ----------
// Тысяча DOM-элементов с тенями и поворотом перерисовывается при каждом сдвиге и зуме, поэтому карта
// дёргалась. Метки рисуются одним canvas из готовых спрайтов: панорамирование — это сдвиг одного слоя.
// Спрайт: размер w×h, остриё капельки в точке (ax, ay) — она совпадает с координатой метки.
const PIN = { w: 48, h: 64, cx: 24, cy: 26, r: 15, ax: 24, ay: 26, hover: 1.15 }; // круг, как у endfieldtools: координата — центр
// Меток тысячи, и стоят они густо: рисуем их мельче, а при приближении (с z14) — крупнее
const pinScale = z => z >= mapCfg.pinFull ? 1.3 : z <= mapCfg.minZoom ? 0.78 : 0.78 + 0.52 * (z - mapCfg.minZoom) / (mapCfg.pinFull - mapCfg.minZoom);

// Окна и фильтры (.cp-glyph) берут тот же файл, что и метки на карте: версия спрайта — только в categories.js
document.documentElement.style.setProperty("--icon-sheet", `url("${ICON_IMG.src}")`);
document.documentElement.style.setProperty("--icon-sheet-size", `${ICON_SHEET.w / ICON_SHEET.cell * 100}% ${ICON_SHEET.h / ICON_SHEET.cell * 100}%`);

// Иконки — цветной спрайт icons.webp (categories.js: ICON_IMG), рисуются как есть.
// после загрузки кэш спрайтов пинов сбрасывается и слой перерисовывается.
function drawIcon(ctx, icon, cx, cy, size) {
    if (!Array.isArray(icon) || !ICON_IMG.complete || !ICON_IMG.naturalWidth) return;
    const n = ICON_SHEET.cell;
    ctx.drawImage(ICON_IMG, icon[0], icon[1], n, n, cx - size / 2, cy - size / 2, size, size);
}
// спрайты уже лежат в WebGL — после загрузки иконок перерисовываем их там
if (!ICON_IMG.complete) ICON_IMG.addEventListener("load", () => { pinSprites.clear(); if (state.pins) state.pins.redrawSprites(); });

// Диск метки: тёмная середина, кольцо цвета группы, снаружи чёрная и светлая кромки — край виден и на снегу, и на тёмной подложке
function disc(ctx, cx, cy, r, color, core = "#3b3e34", ring = 1.7) {
    const circle = (rr, fill) => { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
    circle(r + 3, "rgba(255,255,255,.55)");
    circle(r + 2, "#090a07");
    circle(r, color);
    circle(r - ring, core);
}

// Значок со светлым ореолом по контуру: тёмные сундуки не сливаются с диском
function drawGlyph(ctx, icon, cx, cy, size, k) {
    ctx.save();
    ctx.shadowColor = "rgba(255,255,255,.9)"; ctx.shadowBlur = 2 * k;
    drawIcon(ctx, icon, cx, cy, size);
    ctx.restore();
}

// Пин метки. o.orb — ороберил в сундуке (подпись под пином, как у источника); o.dir — метка с другого этажа:
// приглушена, стрелка вверх (1) или вниз (−1) — на каком этаже её искать (js/map-floors.js)
function buildPinSprite(cat, found, o = {}) {
    const k = SPRITE_K;
    const def = CAT_BY_KEY[cat], icon = def.icon;
    const g = geom(cat);
    const canvas = document.createElement("canvas");
    canvas.width = g.w * k; canvas.height = g.h * k;
    const ctx = getCtx(canvas);
    ctx.scale(k, k);

    if (g === DOT) {
        if (cat === "aurylene") {
            // значок сам круглый: без цветного диска, во всю ширину до чёрной кромки (в ячейке спрайта он занимает 50 из 64)
            disc(ctx, g.cx, g.cy, g.r, "#090a07", "#090a07");
            drawIcon(ctx, icon, g.cx, g.cy, 2 * g.r * ICON_SHEET.cell / 50);
        } else {
            disc(ctx, g.cx, g.cy, g.r, def.color);
            drawGlyph(ctx, icon, g.cx, g.cy, 15, k);
        }
        if (found) { ctx.font = "700 10px sans-serif"; ctx.fillStyle = "#9be29b"; ctx.fillText("✓", g.cx, g.cy - 14); }
    } else {
        disc(ctx, PIN.cx, PIN.cy, PIN.r, def.color);
        drawGlyph(ctx, icon, PIN.cx, PIN.cy, 26, k);
        if (o.orb) {
            // плашка «◆ 30» под остриём: тёмная, цифры цветом игры
            const t = String(o.orb);
            ctx.font = "800 10px Manrope, system-ui, sans-serif";
            const w = Math.min(46, ctx.measureText(t).width + 16), x = PIN.ax - w / 2, y = PIN.cy + PIN.r + 2;
            ctx.beginPath(); ctx.roundRect(x, y, w, 13, 6.5);
            ctx.fillStyle = "rgba(11,12,8,.92)"; ctx.fill();
            ctx.lineWidth = 1; ctx.strokeStyle = "rgba(254,240,27,.75)"; ctx.stroke();
            ctx.save(); ctx.translate(x + 7, y + 6.5); ctx.rotate(Math.PI / 4);
            ctx.fillStyle = "#e0569a"; ctx.fillRect(-2.6, -2.6, 5.2, 5.2); ctx.restore();
            ctx.fillStyle = "#fef01b"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
            ctx.fillText(t, x + 12, y + 7);
        }
        if (found) {
            ctx.font = "700 11px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
            ctx.shadowColor = "#000"; ctx.shadowBlur = 3 * k;
            ctx.fillStyle = "#9be29b";
            ctx.fillText("✓", PIN.cx, PIN.cy - 20);
            ctx.shadowBlur = 0;
        }
    }
    if (!found && !o.dir) return canvas;
    // Найденные и метки других этажей — полупрозрачные целиком
    const out = document.createElement("canvas");
    out.width = canvas.width; out.height = canvas.height;
    const fctx = getCtx(out);
    fctx.globalAlpha = o.dir ? 0.38 : 0.45;
    fctx.drawImage(canvas, 0, 0);
    if (o.dir) {
        fctx.globalAlpha = 1;
        fctx.scale(k, k);
        const cx = g.cx + g.r * 0.85, cy = g.cy - g.r * 0.85, R = 6;
        fctx.beginPath(); fctx.arc(cx, cy, R, 0, Math.PI * 2);
        fctx.fillStyle = "#0b0c08"; fctx.fill(); fctx.lineWidth = 1.2; fctx.strokeStyle = "#fef01b"; fctx.stroke();
        fctx.beginPath();
        const d = o.dir > 0 ? 1 : -1; // 1 — остриё вверх
        fctx.moveTo(cx, cy + 3 * d); fctx.lineTo(cx, cy - 3.2 * d);
        fctx.moveTo(cx - 2.6, cy - 0.6 * d); fctx.lineTo(cx, cy - 3.2 * d); fctx.lineTo(cx + 2.6, cy - 0.6 * d);
        fctx.lineWidth = 1.5; fctx.lineCap = "round"; fctx.lineJoin = "round"; fctx.strokeStyle = "#fef01b"; fctx.stroke();
    }
    return out;
}

// Окно метки — общая карточка «фото-шапка» (../js/popup-card.js)
const ITEM_ICON = id => `${ASSETS_ROOT}/items/${encodeURIComponent(id)}.webp`;
const titleOf = m => m.title || (CAT_BY_KEY[m.cat] ? CAT_BY_KEY[m.cat].name : "Метка");
function popupHtml(m) {
    const c = CAT_BY_KEY[m.cat];
    const own = (m.imgs || (m.img ? [m.img] : [])).map(popupImgUrl), shots = own.length ? own : userShots.of(m.id);
    // награда: ороберил первым (его же видно на пине), значки предметов — из клиента игры
    const loot = m.loot && m.loot.length ? `<p class="aef-loot-head">Награда</p><ul class="aef-loot">${m.loot.map(i => `<li${i.id === "item_diamond" ? ' class="is-orb"' : ""}><img src="${ITEM_ICON(i.id)}" alt="" width="28" height="28" loading="lazy" onerror="this.style.visibility='hidden'"><span>${escapeHtml(i.n)}</span><b>×${i.q.toLocaleString("ru")}</b></li>`).join("")}</ul>` : "";
    const sub = [m.title && m.title !== c.name ? c.name : "", m.region || "", floors ? floors.caption(m) : "", plans ? plans.caption(m) : ""].filter(Boolean);
    return PopupCard.html({
        pfx: "cp", id: m.id, title: titleOf(m), sub: [...new Set(sub)].join(" · "),
        cat: { name: c.name, color: c.color, icon: iconSvg(c.icon) },
        links: m.plan && !m.floor && plans && plans.has(m.plan) ? `<button type="button" class="cp-plan-btn" data-plan="${m.plan}">Открыть интерьер</button>` : "",
        shots,
        text: m.desc ? renderDesc(m.desc) : "", loot, extra: (c.about && !m.user ? `<div class="bp-card-note">${escapeHtml(c.about)}</div>` : "") + userShots.slot(m, shots.length > 0),
        marks: marks.html(m.id), done: state.found.has(String(m.id)), own: m.user
    });
}

function toast(text) {
    const el = document.getElementById("cp-toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("show"), 2200);
}

// Метки, стоящие «друг в друге» (при сильном сближении на карте): в попапе появляются стрелки для переключения между ними (../js/marker-stack.js)
const markerStack = MarkerStack.init({
    map: () => state.map, markers: () => state.markers, render: popupHtml, radius: m => 1.6 * geom(m.cat).r * pinScale(state.map.getZoom()),
    // как _point у Leaflet: мировые пиксели текущего зума, округлённые — та же граница «рядом», что на старой карте
    point: m => {
        if (!state.pins || !state.pins.has(m)) return null;
        const p = state.map.project(m.pos);
        return { x: Math.round(p.x), y: Math.round(p.y) };
    }
});

// Скриншоты игроков: принятые снимки и кнопка «Добавить скриншот» у меток без изображения (../js/user-shots.js)
const userShots = UserShots.init({
    game: "arknights-endfield", marker: id => state.markers.find(m => String(m.id) === id), refresh: m => markerStack.refresh(m), toast
});

function toggleFound(id) {
    id = String(id);
    state.found.has(id) ? state.found.delete(id) : state.found.add(id);
    saveFound();
    if (state.found.has(id)) window.dispatchEvent(new CustomEvent("bp:found", { detail: { map: state.mapId, count: state.found.size } })); // окошко «Поддержать» (js/support-toast.js)
    const m = state.markers.find(x => String(x.id) === id);
    applyFoundVisibility(); // перестраивает метки на карте (state.pins.refresh)
    if (m) markerStack.refresh(m);
    renderFilters();
    renderProgress();
    renderSearchResults({ open: false });
}

// ---------- Метки на карте (../js/bp-map.js: символы WebGL) ----------
// Показываются метки видимых категорий, кроме скрытых фильтрами «Скрыть отмеченные» / «Мои отметки»
// Открыт план (js/map-plans.js) — какие метки видны на этом этаже, решает он
// Этажи (js/map-floors.js): метки других этажей приглушены или скрыты
let plans = null, floors = null;
const planOk = m => !plans || plans.shows(m);
const floorOk = m => !floors || floors.state(m) !== "hide";
const shownMarkers = () => state.markers.filter(m => !catHidden(m.cat) && !markerHidden(m) && planOk(m) && floorOk(m));
const pinAnchor = m => () => [0, (geom(m.cat) === PIN ? -36 : -14) * pinScale(state.map.getZoom())];
// Кольцо вокруг открытой метки: по «головке» капельки или по точке
const pinFocus = m => () => { const g = geom(m.cat), k = pinScale(state.map.getZoom()); return { dy: (g.cy - g.ay) * k, r: g.r * k + 6 }; };
// Окно метки — над остриём; markerStack добавляет полоску «‹ 1 из 3 ›», если метки стоят друг в друге
const openMarkerPopup = m => state.map.openPopup({ latlng: m.pos, content: () => markerStack.html(m), className: "cp-popup-wrap bp-card-wrap", source: m, anchor: pinAnchor(m), focus: pinFocus(m) });

function initPins() {
    state.pins = state.map.addPins({
        geoms: [PIN, DOT], geom: m => geom(m.cat), scale: pinScale, ratio: SPRITE_K,
        list: shownMarkers, pos: m => m.pos,
        sprite: m => {
            const found = state.found.has(String(m.id));
            const dir = floors ? floors.dir(m) : 0, orb = m.orb || 0;
            const key = "cp-" + m.cat + (orb ? "@" + orb : "") + (dir ? "^" + dir : "") + (found ? "|1" : "|0");
            return { key, draw: () => orb || dir ? buildPinSprite(m.cat, found, { orb, dir }) : pinSprite(m.cat, found) };
        },
        // подсвеченные категории (кнопка с лупой): над остальными и со свечением; найденные не подсвечиваются
        lit: m => locateCats.size > 0 && locateCats.has(m.cat) && !state.found.has(String(m.id)),
        glow: glowSprite, glowScale: g => g.r / 14 < 0.8 ? 0.72 : 1,
        badges: m => { const k = MapExtras.markOf(String(m.id)); return m.under ? { ...k, under: true } : k; }, badgeSprite: MapExtras.badgeSprite, badgeR: 7, badgeRatio: 3,
        // круг по «головке» капельки (или по самой точке) с запасом под палец — как было на Leaflet
        hit: g => ({ dy: 0, r: g.r + 1 }), tol: BPMap.Browser.touch ? 8 : 0
    });
    // Подземная метка и метка на этаже: нажатие само открывает план на нужном уровне (камера остаётся на месте)
    // Метка на этаже интерьера открывает план; метка с другого этажа — переключает этаж (как у источника)
    state.pins.on("click", m => { if (plans) { if (m.under || m.floor) plans.reveal(m); else if (m.fl) plans.close(true); } if (floors) floors.reveal(m); openMarkerPopup(m); });
    // Подсказка с названием метки; на тач-экранах не нужна
    state.pins.on("mouseover", m => { if (m.title && !BPMap.Browser.mobile) state.map.showTip(escapeHtml(m.title), m.pos, pinAnchor(m), "cp-tip"); });
    state.pins.on("mouseout", () => state.map.hideTip());
    // Правая кнопка мыши — быстро отметить найденным
    state.pins.on("contextmenu", m => {
        const wasFound = state.found.has(String(m.id));
        toggleFound(m.id);
        toast(wasFound ? "Отметка снята" : "Отмечено найденным: " + (m.title || "метка"));
    });
}

function refreshVisibility() { if (state.pins) state.pins.refresh(); }

function applyVisibility() {
    refreshVisibility();
    LS.write("aef_hidden_cats", [...state.hidden]);
    settings.touch();
}

function buildMarkers() {
    if (!state.pins) initPins();
    applyVisibility();
    searchIndex = null;
}

// ---------- Поиск по меткам ----------
let searchIndex = null;
function buildSearchIndex() {
    return searchIndex = state.markers.map(m => ({ m, title: String(m.title || "").toLowerCase(), hay: (String(m.title || "") + " " + String(m.titleEn || "") + " " + (CAT_BY_KEY[m.cat] ? CAT_BY_KEY[m.cat].name : "") + " " + (m.loot || []).map(i => i.n).join(" ") + " " + String(m.region || "")).toLowerCase(), desc: String(m.desc || "").toLowerCase() }));
}
function renderSearchResults({ open = true } = {}) {
    const box = document.getElementById("search-results");
    const q = state.query;
    if (q.length < 2) { box.classList.remove("open"); box.innerHTML = ""; return; }
    const words = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const it of searchIndex || buildSearchIndex()) {
        if (!words.every(w => it.hay.includes(w) || it.desc.includes(w))) continue;
        const inTitle = words.every(w => it.title.includes(w));
        scored.push({ it, score: (it.title === q ? 0 : it.title.startsWith(q) ? 1 : inTitle ? 2 : words.every(w => it.hay.includes(w)) ? 3 : 4) });
    }
    scored.sort((a, b) => a.score - b.score || a.it.title.localeCompare(b.it.title));
    const shown = scored.slice(0, 40);
    if (open) box.classList.add("open");
    box.innerHTML = shown.length
        ? shown.map(({ it }) => {
            const m = it.m, c = CAT_BY_KEY[m.cat];
            return `<button type="button" class="search-item${state.found.has(String(m.id)) ? " is-done" : ""}" data-marker="${escapeHtml(m.id)}" role="option"><i class="cp-filter-icon" style="--c:${c.color}">${iconSvg(c.icon, c.ink)}</i><span class="si-title">${escapeHtml(titleOf(m))}</span><span class="si-zone">${escapeHtml(c.name)}</span></button>`;
        }).join("") + (scored.length > shown.length ? `<div class="search-empty">Показано ${shown.length} из ${scored.length}. Уточните запрос.</div>` : "")
        : `<div class="search-empty">Ничего не найдено</div>`;
}

function focusMarker(id, { fly = true } = {}) {
    const m = state.markers.find(x => String(x.id) === String(id));
    if (!m) return false;
    if (state.hidden.has(m.cat)) { state.hidden.delete(m.cat); renderFilters(); applyVisibility(); }
    if (plans) plans.reveal(m); // метку интерьера показываем вместе с планом
    if (floors) floors.reveal(m); // и на её этаже
    const open = () => {
        if (state.pins && state.pins.has(m)) openMarkerPopup(m);
        else state.map.openPopup({ latlng: m.pos, content: popupHtml(m), className: "cp-popup-wrap bp-card-wrap", offset: [0, -4] });
    };
    const zoom = Math.max(state.map.getZoom(), mapCfg.focusZoom);
    if (!fly) { state.map.setView(m.pos, zoom, { animate: false }); open(); return true; }
    state.map.once("moveend", open);
    state.map.flyTo(m.pos, zoom, { duration: 0.7 });
    return true;
}

// Метка может быть на другой карте (например, «Дверь в Сиродил» на Дрожащих островах): тогда переключаем карту
function goToMarker(id) {
    if (focusMarker(id)) return;
    const other = state.xlinks[String(id)];
    if (other && MAPS[other]) { location.href = mapHref(other, id); return; }
    toast("Эта метка не найдена на карте");
}

function closeLightbox() { const lb = document.getElementById("cp-lightbox"); if (lb) lb.remove(); }
// srcs — все снимки метки: если их несколько, листаются кнопками и стрелками клавиатуры
function openLightbox(srcs, at = 0) {
    closeLightbox();
    const lb = document.createElement("div");
    lb.id = "cp-lightbox";
    const nav = (dir, label, path) => `<button type="button" class="aef-lb-nav" data-dir="${dir}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
    lb.innerHTML = `<img src="${escapeHtml(srcs[at])}" alt=""><button type="button" aria-label="Закрыть">×</button>` +
        (srcs.length > 1 ? nav(-1, "Предыдущее изображение", "M15 5l-7 7 7 7") + nav(1, "Следующее изображение", "M9 5l7 7-7 7") : "");
    lb.step = dir => {
        at = (at + dir + srcs.length) % srcs.length;
        lb.querySelector("img").src = srcs[at];
    };
    lb.addEventListener("click", e => {
        const btn = e.target.closest(".aef-lb-nav");
        btn ? lb.step(+btn.dataset.dir) : closeLightbox();
    });
    document.body.appendChild(lb);
}
document.addEventListener("keydown", e => {
    if (e.key === "Escape") { closeLightbox(); return; }
    const lb = document.getElementById("cp-lightbox");
    if (!lb || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    e.stopPropagation(); // иначе стрелка заодно сдвинет карту
    lb.step(e.key === "ArrowLeft" ? -1 : 1);
}, true);

document.addEventListener("click", async e => {
    const img = e.target.closest(".cp-popup-img");
    if (img) {
        const all = [...img.parentElement.querySelectorAll(":scope > .cp-popup-img")];
        openLightbox(all.map(i => i.src), all.indexOf(img));
        return;
    }
    const del = e.target.closest(".cp-del-btn");
    if (del) { deleteUserMarker(del.dataset.id); return; }
    if (e.target.closest("#cp-add-save")) { saveNewMarker(); return; }
    const btn = e.target.closest(".cp-done-btn");
    if (btn) { toggleFound(btn.dataset.id); return; }
    const pb = e.target.closest(".cp-plan-btn");
    if (pb && plans) { plans.open(pb.dataset.plan, { fit: true }); return; }
    const go = e.target.closest(".cp-link");
    if (go) { e.preventDefault(); goToMarker(go.dataset.goto); return; }
    const copy = e.target.closest("[data-copy]");
    if (copy) { copyMarkerLink(copy.dataset.copy); return; }
    const hit = e.target.closest(".search-item");
    if (hit) { focusMarker(hit.dataset.marker); collapseOverMap(); return; }
    const gt = e.target.closest(".group-toggle");
    if (gt) {
        const group = CATEGORIES.find(g => g.title === gt.dataset.group);
        const anyShown = group.items.some(c => !state.hidden.has(c.key));
        group.items.forEach(c => anyShown ? state.hidden.add(c.key) : state.hidden.delete(c.key));
        renderFilters();
        applyVisibility();
        return;
    }
    if (e.target.closest(".locate-clear")) { clearLocate(); return; }
    const loc = e.target.closest(".filter-locate");
    if (loc) { locateCategory(loc.dataset.locate); return; }
    const item = e.target.closest(".filter-item");
    if (!item) return;
    const n = item.dataset.cat;
    state.hidden.has(n) ? state.hidden.delete(n) : state.hidden.add(n);
    item.classList.toggle("disabled");
    applyVisibility();
});
document.addEventListener("dblclick", e => {
    const item = e.target.closest(".filter-item");
    if (!item) return;
    state.hidden = new Set(Object.keys(CAT_BY_KEY).filter(k => k !== item.dataset.cat));
    renderFilters();
    applyVisibility();
});
document.getElementById("show-all-btn").addEventListener("click", () => setAll(true));
document.getElementById("hide-all-btn").addEventListener("click", () => setAll(false));
if (state.hideFound) {
    const b = document.getElementById("hide-found-btn");
    b.setAttribute("aria-pressed", "true");
    b.textContent = "Показать отмеченные";
}
document.getElementById("hide-found-btn").addEventListener("click", e => {
    state.hideFound = !state.hideFound;
    e.currentTarget.setAttribute("aria-pressed", state.hideFound);
    e.currentTarget.textContent = state.hideFound ? "Показать отмеченные" : "Скрыть отмеченные";
    LS.write("aef_hide_found", state.hideFound ? "1" : "");
    settings.touch();
    applyFoundVisibility();
});
document.getElementById("search-input").addEventListener("input", e => {
    state.query = e.target.value.trim().toLowerCase();
    renderFilters();
    renderSearchResults();
});

document.getElementById("sidebar-toggle-btn").addEventListener("click", toggleSidebar);
document.getElementById("sidebar-collapse-mobile").addEventListener("click", toggleSidebar);

// ---------- Карта ----------
// Запас вокруг игровой области: иначе maxBounds ограничивает автопрокрутку попапа и карта «отпрыгивает» назад
const padLat = 700, padLng = 900;
state.map = BPMap.create("map", {
    crs: "simple", // как L.CRS.Simple: координаты — пиксели мозаики тайлов
    minZoom: mapCfg.minZoom, maxZoom: mapCfg.maxZoom, zoomSnap: 0.25,
    maxBounds: [[mapCfg.play[0][0] - padLat, mapCfg.play[0][1] - padLng], [mapCfg.play[1][0] + padLat, mapCfg.play[1][1] + padLng]]
});

// Положение карты запоминаем отдельно для каждой карты: при следующем открытии продолжаем с того же места
const VIEW_KEY = "aef_view_" + state.mapId;
function restoreView() {
    const v = LS.read(VIEW_KEY, null);
    if (v && isFinite(v.lat) && isFinite(v.lng) && isFinite(v.zoom) && v.zoom >= mapCfg.minZoom) state.map.setView([v.lat, v.lng], v.zoom, { animate: false });
    // Маленькие карты (до сотни меток) целиком вписываем в окно, большие открываем в центре
    else if (mapCfg.fit) state.map.fitBounds(mapCfg.play, { padding: [30, 30], animate: false, cover: true });
    else state.map.setView(mapCfg.start, mapCfg.startZoom, { animate: false });
}
state.map.on("moveend", () => {
    const c = state.map.getCenter();
    LS.write(VIEW_KEY, { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), zoom: state.map.getZoom() });
});
restoreView();

// Переключатель карт: выпадающий список, переход на страницу /<игра>/<карта>/
{
    const box = document.getElementById("map-switch");
    box.innerHTML = `<select class="map-select" aria-label="Выбор карты">${MAP_ORDER.map(id =>
        `<option value="${id}"${id === state.mapId ? " selected" : ""}>${escapeHtml(MAPS[id].name)}</option>`).join("")}</select>`;
    box.querySelector("select").addEventListener("change", e => { location.href = mapHref(e.target.value); });
}

// Локальные тайлы (экспорт tools/export-tiles.js). Список существующих лежит в manifest.json
function addTiles(tileSet) {
    // Глубже tileMaxZ тайлов нет — картинка просто увеличивается. В адресе тайла уровень сдвинут на zoomOffset (u = z + 3)
    state.map.addTiles({
        url: (z, x, y) => tileSet.has(`${z + mapCfg.zoomOffset}/${x}/${y}`) ? `${mapCfg.tiles}/${z + mapCfg.zoomOffset}/${x}/${y}.${mapCfg.tileExt}` : null,
        tileSize: mapCfg.tileSize, minNative: mapCfg.tileMinZ, maxNative: mapCfg.tileMaxZ, bounds: mapCfg.tileBounds
    });
}

function copyMarkerLink(id) {
    const url = location.origin + mapHref(state.mapId, id);
    const done = () => toast("Ссылка на метку скопирована");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => prompt("Ссылка на метку:", url));
    else prompt("Ссылка на метку:", url);
}

// ---------- Свои метки (хранятся в браузере пользователя) ----------
const userKey = () => "aef_user_" + state.mapId;
function loadUserMarkers() {
    return LS.read(userKey(), []).filter(m => m && m.pos && CAT_BY_KEY[m.cat]).map(m => ({ ...m, user: true }));
}
function saveUserMarkers(push = true) {
    const list = state.markers.filter(m => m.user).map(({ id, title, desc, cat, pos }) => ({ id, title, desc, cat, pos }));
    LS.write(userKey(), list);
    if (push) cloudPush("customMarkers", { markers: list });
}

state.map.on("click", e => {
    if (!state.adding) return;
    pendingPos = [e.latlng.lat, e.latlng.lng];
    const opts = CATEGORIES.map(g => `<optgroup label="${g.title}">${g.items.map(c => `<option value="${c.key}">${c.name}</option>`).join("")}</optgroup>`).join("");
    state.map.openPopup({ latlng: e.latlng, className: "cp-popup-wrap", closeOnClick: false, content: `<div class="cp-popup cp-add-form">
            <h3>Новая метка</h3>
            <select id="cp-add-cat">${opts}</select>
            <input type="text" id="cp-add-title" placeholder="Название" maxlength="80">
            <textarea id="cp-add-desc" placeholder="Описание (необязательно)" maxlength="500" rows="3"></textarea>
            <button type="button" class="cp-done-btn" id="cp-add-save">Сохранить</button>
        </div>` });
});

function saveNewMarker() {
    if (!pendingPos) return;
    const m = {
        id: "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        title: document.getElementById("cp-add-title").value.trim() || "Моя метка",
        desc: document.getElementById("cp-add-desc").value.trim(),
        cat: document.getElementById("cp-add-cat").value,
        pos: pendingPos, user: true
    };
    pendingPos = null;
    state.markers.push(m);
    saveUserMarkers();
    state.map.closePopup();
    setAddMode(false);
    buildMarkers();
    renderFilters();
    renderProgress();
}

function deleteUserMarker(id) {
    const m = state.markers.find(x => String(x.id) === String(id) && x.user);
    if (!m || !confirm("Удалить эту метку?")) return;
    state.map.closePopup();
    state.markers = state.markers.filter(x => x !== m);
    state.found.delete(String(m.id));
    saveFound();
    saveUserMarkers();
    buildMarkers();
    renderFilters();
    renderProgress();
}
document.getElementById("add-marker-btn").addEventListener("click", () => setAddMode(!state.adding));
document.addEventListener("keydown", e => { if (e.key === "Escape" && state.adding) setAddMode(false); });

function exportProgress() {
    const payload = {
        app: "endfield_map_progress",
        map: state.mapId,
        updatedAt: new Date().toISOString(),
        foundCount: state.found.size,
        found: [...state.found],
        ...marks.exportFields(),
        customMarkers: state.markers.filter(m => m.user).map(({ id, title, desc, cat, pos }) => ({ id, title, desc, cat, pos }))
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    a.download = `endfield_progress_${state.mapId}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setIoStatus(`Сохранено: ${payload.found.length} отметок, ${payload.customMarkers.length} своих меток.`);
}
async function importProgress(file) {
    try {
        const data = JSON.parse(await file.text());
        if (!data || data.app !== "endfield_map_progress" || !Array.isArray(data.found)) throw new Error("это не файл прогресса карты Arknights: Endfield");
        if (data.map && data.map !== state.mapId) throw new Error("файл от другой карты — откройте её и импортируйте там");
        const known = new Set(state.markers.map(m => String(m.id)));
        const before = state.found.size;
        data.found.map(String).forEach(id => state.found.add(id));
        const notesAdded = marks.merge(data);
        let added = 0;
        (Array.isArray(data.customMarkers) ? data.customMarkers : []).forEach(m => {
            if (!m || !m.pos || !CAT_BY_KEY[m.cat] || !isFinite(m.pos[0]) || !isFinite(m.pos[1]) || known.has(String(m.id))) return;
            state.markers.push({ id: String(m.id), title: String(m.title || "Моя метка").slice(0, 80), desc: String(m.desc || "").slice(0, 500), cat: m.cat, pos: [+m.pos[0], +m.pos[1]], user: true });
            added++;
        });
        saveFound();
        if (added) saveUserMarkers();
        buildMarkers();
        renderFilters();
        renderProgress();
        setIoStatus(`Импортировано: +${state.found.size - before} отметок, +${added} своих меток${notesAdded ? `, +${notesAdded} заметок и флажков` : ""}.`);
    } catch (err) {
        setIoStatus("Ошибка импорта: " + (err.message || "неверный файл"));
    }
}
document.getElementById("export-progress-btn").addEventListener("click", exportProgress);
document.getElementById("import-progress-btn").addEventListener("click", () => document.getElementById("import-progress-input").click());
document.getElementById("import-progress-input").addEventListener("change", e => {
    const f = e.target.files && e.target.files[0];
    if (f) importProgress(f);
    e.target.value = "";
});

// Основные метки карты: тексты уже на русском, английское название лежит в titleEn (для поиска)
function buildBase() {
    return ((state.raw && state.raw.markers) || [])
        .filter(m => isFinite(m.lat) && isFinite(m.lng) && CAT_BY_KEY[m.cat])
        .map(m => ({ ...m, id: String(m.id), pos: [m.lat, m.lng] }));
}

// ---------- Заметки к меткам, настройки показа в облаке, прогресс по регионам (../js/map-extras.js) ----------
const marks = MapExtras.marks({
    key: kind => "aef_" + kind + "_" + state.mapId, map: () => state.map, markers: () => state.markers,
    onSave: () => cloudPush("mapProgress", { foundIds: [...state.found] }),
    onChange: () => redrawPins(),
    onFilter: () => { applyVisibility(); applyFoundVisibility(); redrawPins(); }
});
const settings = MapExtras.settingsSync({
    pfx: "aef", cloud: () => cloud,
    read: () => ({ hidden: [...state.hidden], hideFound: state.hideFound }),
    apply: applySettings
});
// Выбор категорий и «Скрыть отмеченные», пришедшие с другого устройства
function applySettings(s) {
    state.hidden = new Set(s.hidden.filter(k => CAT_BY_KEY[k]));
    state.hideFound = s.hideFound;
    try { localStorage.setItem("aef_hide_found", state.hideFound ? "1" : ""); } catch (e) { /* localStorage недоступен */ }
    const b = document.getElementById("hide-found-btn");
    b.setAttribute("aria-pressed", String(state.hideFound));
    b.textContent = state.hideFound ? "Показать отмеченные" : "Скрыть отмеченные";
    renderFilters();
    applyVisibility();
    applyFoundVisibility();
}
// «По районам»: район метки — из данных источника (поле region), рамка района — data.regions (для перелёта по клику)
const regionProgress = MapExtras.progressCard({
    anchor: document.querySelector(".progress-card"), title: "По районам", storeKey: "aef_regions_open",
    onPick: r => {
        const b = state.raw && state.raw.regions && state.raw.regions[r.id];
        if (b) state.map.flyToBounds(b, { padding: [30, 30], duration: 0.7 });
        collapseOverMap();
    }
});
function renderRegionProgress() {
    const by = new Map();
    state.markers.filter(tracked).forEach(m => {
        const id = m.region || "_";
        let r = by.get(id);
        if (!r) by.set(id, r = { id, name: m.region || "Без района", found: 0, total: 0 });
        r.total++;
        if (state.found.has(String(m.id))) r.found++;
    });
    regionProgress.render([...by.values()].sort((a, b) => (a.id === "_") - (b.id === "_") || a.name.localeCompare(b.name, "ru")));
}

// Подписи районов на карте (как у источника): крупные — на общем плане, мелкие — при приближении
let regionLabels = [];
function buildRegionLabels(list) {
    regionLabels.forEach(t => t.remove());
    regionLabels = (list || []).map(l => {
        const el = document.createElement("div");
        el.className = "cp-region-label is-" + (l.lvl || "minor");
        el.innerHTML = `<span>${escapeHtml(l.name)}</span>`;
        return state.map.addLabel([l.lat, l.lng], el);
    });
    updateRegionLabels();
}
function updateRegionLabels() {
    const z = state.map.getZoom(), el = state.map.getContainer();
    el.classList.toggle("cp-labels-major", z < -0.75);
    el.classList.toggle("cp-labels-minor", z >= -0.75 && z < 1.5);
    el.classList.toggle("cp-labels-poi", z >= -1.5);
}
state.map.on("zoomend", updateRegionLabels);
// Фильтр «Мои отметки», режим «только карта», горячие клавиши, правка места метки, последняя карта для главной
marks.filterUI(document.getElementById("hide-found-btn").closest(".btn-group"));
MapExtras.hotkeys({ map: () => state.map, focus: focusView });
MapExtras.recordVisit("endfield", state.mapId);
MapExtras.setContext({
    map: () => state.map, toast,
    marker: id => state.markers.find(x => String(x.id) === String(id) && !x.user),
});

loadFound();
renderFilters();
renderProgress();

// ---------- Загрузка данных ----------
// Повторы, ожидание сети и загрузочный экран — js/map-boot.js; здесь только то, что делать с готовыми данными
MapBoot.start({
    map: state.map, toast,
    manifest: `${mapCfg.tiles}/manifest.json`,
    files: { markers: mapCfg.markersFile },
    addTiles: list => addTiles(new Set(list)),
    prepare({ markers: data }) {
        state.raw = data;
        state.xlinks = data.xlinks || {};
        plans = MapPlans.init({ map: state.map, plans: data.plans, base: ASSETS_ROOT, busy: () => state.adding, onChange: cur => { state.map.closePopup(); if (floors) floors.suspend(!!cur); refreshVisibility(); } });
        buildRegionLabels(data.labels);
        state.markers = buildBase().concat(loadUserMarkers());
        // этажи — после меток: переключатель показывает, сколько меток на каждом этаже
        floors = MapFloors.init({ map: state.map, floors: data.floors, base: ASSETS_ROOT, markers: () => state.markers.filter(m => !m.user), busy: () => state.adding, onChange: () => { pinSprites.clear(); refreshVisibility(); } });
        state.loaded = true;
        cloudBase();
        buildMarkers();
        renderFilters();
        renderProgress();
        cloudPull();
        applyUrlCategory(); // ?cat=<категория>
        // Ссылка на метку: /<игра>/<карта>/?marker=<id>
        const wanted = new URLSearchParams(location.search).get("marker");
        if (wanted) collapseOverMap(); // на смартфоне меню закрыло бы метку
        if (wanted && !focusMarker(wanted, { fly: false })) toast("Метка по ссылке не найдена");
    },
});

// ---------- Вход через Google (тот же Firebase-проект, что и у остальных карт) ----------
const GOOGLE_BTN_HTML = '<svg class="google-icon" width="14" height="14" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Войти с Google</span>';

function initAuth() {
    const btn = document.getElementById("auth-btn");
    const statusEl = document.getElementById("auth-status");
    const avatar = document.getElementById("auth-avatar");
    btn.innerHTML = GOOGLE_BTN_HTML;
    const lazy = window.BPFirebase; // ../js/firebase-lazy.js: Firebase грузится по требованию, а не в <head>
    if (!lazy) return;
    let auth = null, ready = null;

    function start() {
        if (ready) return ready;
        ready = lazy.load().then(firebase => {
            if (!firebase.apps.length) firebase.initializeApp({
                apiKey: "AIzaSyBZ29h18Z1k0gE4dAEca5JH8yePQgxhaII",
                authDomain: "broskiplaymaps.firebaseapp.com",
                projectId: "broskiplaymaps",
                appId: "1:418362476965:web:59ce4e677b1a0a84d7404c"
            });
            auth = firebase.auth();
            if (typeof firebase.firestore === "function") cloud.db = window.BPFirebase.db(firebase);
            auth.onAuthStateChanged(onUser);
            return auth;
        }).catch(err => {
            console.warn("Firebase не загружен — вход через Google недоступен, карта работает локально.", err);
            ready = null;
            return null;
        });
        return ready;
    }

    function onUser(user) {
        lazy.setSignedIn(!!user);
        cloud.user = user;
        if (user) {
            cloudPull();
            statusEl.innerHTML = `<b>${escapeHtml(user.displayName || user.email || "Google")}</b><br><span class="auth-online">● Личный кабинет</span>`;
            btn.innerHTML = '<svg class="logout-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg><span>Выйти</span>'; // как на главной: на телефоне видна только иконка
            btn.classList.add("logout");
            if (user.photoURL) {
                avatar.referrerPolicy = "no-referrer";
                avatar.onload = () => { avatar.style.display = "block"; avatar.parentElement.classList.add("has-avatar"); };
                avatar.onerror = () => { avatar.style.display = "none"; avatar.parentElement.classList.remove("has-avatar"); };
                avatar.src = user.photoURL;
            }
        } else {
            statusEl.innerHTML = "<b>Кабинет</b><br><span>Войдите через Google для синхронизации меток</span>";
            btn.innerHTML = GOOGLE_BTN_HTML;
            btn.classList.remove("logout");
            avatar.style.display = "none";
            avatar.parentElement.classList.remove("has-avatar");
        }
    }

    btn.addEventListener("click", async () => {
        if (auth && auth.currentUser) { auth.signOut(); return; }
        if (!auth) btn.classList.add("is-loading");
        const a = auth || await start();
        btn.classList.remove("is-loading");
        if (!a) { alert("Вход через Google сейчас недоступен: Firebase не загрузился. Проверьте интернет и попробуйте ещё раз."); return; }
        if (a.currentUser) return; // сессия восстановилась сама, пока грузился Firebase
        a.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(err => {
            // Окно могли заблокировать, если Firebase догружался дольше, чем браузер помнит нажатие
            if (err && (err.code === "auth/popup-blocked" || err.code === "auth/cancelled-popup-request")) {
                const label = btn.querySelector("span");
                if (label) label.textContent = "Ещё раз";
                return;
            }
            if (err && err.code === "auth/popup-closed-by-user") return;
            alert("Ошибка входа через Google: " + err.message);
        });
    });
    // Намерение войти: качаем Firebase заранее, чтобы к клику он был готов
    ["pointerenter", "touchstart", "focus"].forEach(type => btn.addEventListener(type, () => { start(); }, { once: true, passive: true }));
    // Уже входил — поднимаем сессию и облако после загрузки карты
    lazy.afterLoad(() => lazy.hasSavedSession().then(saved => { if (saved) start(); }));
}
initAuth();
