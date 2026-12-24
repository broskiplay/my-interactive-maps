// Общее ядро движка карт: код, который раньше был скопирован в js/app.js каждой игры дословно.
// Подключается перед js/app.js (классический скрипт): объявления попадают в общую глобальную область,
// поэтому функции видят state, mapCfg, ASSETS_ROOT и прочее, что объявляет app.js — оно нужно только при вызове.
// Правите здесь — меняется сразу на всех картах. Особенности игры (ключи localStorage, категории, окна меток) остаются в её app.js.


const popupImgUrl = p => /^https?:/.test(p) ? p : `${ASSETS_ROOT}/${p}`;

const LS = {
    read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } },
    write(key, value) { try { localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); } catch (e) { /* localStorage недоступен */ } }
};

function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function loadFound() {
    state.found = new Set(LS.read(foundKey(), []).map(String));
}

function saveFound() {
    LS.write(foundKey(), [...state.found]);
    cloudPush("mapProgress", { foundIds: [...state.found] });
}

// ---------- Облачный прогресс ----------
// Запись — js/cloud-store.js через cloudRef игры: локально всё сохранено сразу, отправка и повторы — его забота.
// Пока облачный документ не прочитан (cloudPull), не пишем: .set() заменил бы облачный прогресс локальным. Отметки, сделанные
// до этого (Firebase ещё грузится, нет сети), потом накладываются на облачную версию: точка отсчёта — cloudBase при запуске карты.
// Если облако так и не ответило, точка отсчёта остаётся в bp_cloud_base:<ключ карты>, и правки наложит следующий визит.
const unsyncedKey = () => "bp_cloud_base:" + foundKey();
const signedInBefore = () => { try { return localStorage.getItem("bp_signed_in") === "1"; } catch (e) { return false; } };
const mineSigns = () => state.markers.filter(m => m.user).map(m => [String(m.id), JSON.stringify([m.title, m.desc, m.cat, m.pos])]);

// Отметки в этом браузере, которых ещё нет в облаке: сделаны без входа (или карта здесь ни разу не синхронизировалась).
// Их объединяем с облачными, а не заменяем ими. Данные другого аккаунта не подмешиваем.
const syncedKey = () => "bp_synced:" + foundKey();
const guestKey = () => "bp_guest:" + foundKey(); // были правки без входа — в том числе после выхода из аккаунта
function localIsGuest() {
    if (!cloud.user) return false;
    const synced = LS.read(syncedKey(), ""), owner = synced || LS.read("bp_cloud_uid", "");
    if (owner && owner !== cloud.user.uid) return false;
    return !synced || !!LS.read(guestKey(), 0);
}

// Две вкладки одной карты: подхватываем записанное соседней, иначе следующее сохранение затрёт её отметки
window.addEventListener("storage", e => {
    if (typeof state === "undefined" || !state.loaded || !e.key) return;
    if (e.key === foundKey()) loadFound();
    else if (typeof userKey === "function" && e.key === userKey()) state.markers = state.markers.filter(m => !m.user).concat(loadUserMarkers());
    else return;
    buildMarkers();
    renderFilters();
    renderProgress();
});

/** Запомнить, что было на карте до правок этого визита. Вызывает app.js, когда метки готовы. */
function cloudBase() {
    const kept = signedInBefore() && LS.read(unsyncedKey(), null), ok = kept && Array.isArray(kept.found) && Array.isArray(kept.mine);
    cloud.base = new Set(ok ? kept.found : state.found);
    cloud.mine = new Map(ok ? kept.mine : mineSigns());
    cloud.baseUid = ok ? kept.uid : "";
    marks.snapshot(ok ? kept.marks : null);
    if (ok) markUnsynced(); else showCloudState();
}

function cloudPush(col, data) {
    if (!cloud.user && !signedInBefore()) LS.write(guestKey(), "1");
    if (!cloud.db || !cloud.user || cloud.synced !== cloud.user.uid) {
        if (!cloud.base || !(cloud.user || signedInBefore())) return; // гость: прогресс только в этом браузере
        if (!cloud.unsynced) {
            LS.write(unsyncedKey(), { uid: cloud.user ? cloud.user.uid : LS.read("bp_cloud_uid", ""), found: [...cloud.base], mine: [...cloud.mine], marks: marks.base() });
            markUnsynced();
        }
        repull();
        return;
    }
    cloudRef(col).set({ ...data, ...(col === "mapProgress" ? marks.cloudFields() : {}), updatedAt: firebase.firestore.FieldValue.serverTimestamp() })
        .catch(err => console.warn("Прогресс пока не в облаке, отправим позже:", err && err.code || err));
}

// Облако обычно отвечает за пару секунд; дольше 15 с — считаем, что связи нет
function markUnsynced() {
    cloud.unsynced = Date.now();
    showCloudState();
    setTimeout(showCloudState, 15100);
}

// Облако не прочиталось — пробуем снова: при возвращении сети и, пока есть несинхронизированные правки, раз в полминуты и реже
let repullTimer = 0, repullWait = 30000;
function repull(now) {
    if (repullTimer && !now) return;
    clearTimeout(repullTimer);
    repullTimer = setTimeout(async () => {
        repullTimer = 0;
        if (!cloud.user || cloud.synced === cloud.user.uid || !cloud.base) return;
        repullWait = Math.min(repullWait * 2, 300000);
        await cloudPull();
        if (cloud.unsynced) repull();
    }, now ? 0 : repullWait);
}
window.addEventListener("online", () => { repull(true); showCloudState(); });
window.addEventListener("offline", () => showCloudState());

// Отметки, сделанные до первой синхронизации, накладываем на облачную версию, а не теряем
function mergeLocalEdits(cloudSet) {
    if (cloud.baseUid && cloud.baseUid !== cloud.user.uid) { // правки прошлого визита — из другого аккаунта
        cloud.base = null; cloud.mine = null;
        marks.snapshot();
    }
    // без точки отсчёта (вышли и снова вошли, не перезагружая карту) отметки без входа только добавляются
    const guest = localIsGuest(), base = cloud.base || (guest ? new Set() : null);
    cloud.base = null;
    let changed = false;
    if (!base) return cloudSet;
    state.found.forEach(id => { if ((guest || !base.has(id)) && !cloudSet.has(id)) { cloudSet.add(id); changed = true; } });
    base.forEach(id => { if (!state.found.has(id) && cloudSet.delete(id)) changed = true; });
    if (changed) setTimeout(() => cloudPush("mapProgress", { foundIds: [...state.found] }), 0);
    return cloudSet;
}

/** То же для своих меток: list — метки из облака; добавленное, изменённое и удалённое здесь до синхронизации сильнее. */
function mergeLocalMine(list) {
    const guest = localIsGuest(), was = cloud.mine || (guest ? new Map(mineSigns()) : null);
    cloud.mine = null;
    // правки прошлого визита из другого аккаунта (документа отметок могло не быть, и mergeLocalEdits их не отбросил)
    if (!was || (cloud.baseUid && cloud.baseUid !== cloud.user.uid)) return list;
    const local = new Map(state.markers.filter(m => m.user).map(m => [String(m.id), m])), now = new Map(mineSigns()), out = new Map(list.map(m => [String(m.id), m]));
    let changed = false;
    now.forEach((sign, id) => { if (was.get(id) !== sign || (guest && !out.has(id))) { out.set(id, local.get(id)); changed = true; } });
    was.forEach((_, id) => { if (!now.has(id) && out.delete(id)) changed = true; });
    if (changed) setTimeout(() => saveUserMarkers(), 0);
    return [...out.values()];
}

function extrasAfterPull() {
    LS.write("bp_cloud_uid", JSON.stringify(cloud.user.uid));
    LS.write(syncedKey(), JSON.stringify(cloud.user.uid));
    cloud.mine = null;
    setTimeout(() => { // наложенные правки уже в очереди отправки
        try { localStorage.removeItem(guestKey()); localStorage.removeItem(unsyncedKey()); } catch (e) { /* localStorage недоступен */ }
        cloud.unsynced = 0;
        showCloudState();
    }, 50);
    settings.pull();
    if (regionProgress.pullCloud) regionProgress.pullCloud();
}

// ---------- Индикатор сохранения в шапке карты — только вошедшим ----------
// Значок в карточке входа, подпись — в подсказке и по нажатию; рядом со значком она видна, только когда сохранить не удаётся
// (на узком экране — нет). Вид — css/map-nm.css (.bp-cloud).
const CLOUD_TEXT = { saved: "Сохранено в облаке", saving: "Сохранение…", offline: "Нет соединения. Сохранено на устройстве" };
const CLOUD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.2A3.9 3.9 0 0 1 17.5 18.5z"/><path class="ok" d="m9.3 13.6 2 2 3.5-3.7"/><path class="off" d="M4 4l16 16"/></svg>';
let cloudShown = "";
function cloudState() {
    if (!cloud.user && !(cloud.unsynced && signedInBefore())) return "";
    if (cloud.unsynced) return navigator.onLine !== false && Date.now() - cloud.unsynced < 15000 ? "saving" : "offline";
    return window.BPCloud ? BPCloud.state() : "";
}
// встроенная в /reports/ карта (?embed=1) не спрашивает: правки ждут в localStorage до следующего захода на карту
function warnUnsynced(e) { if (document.documentElement.classList.contains("bp-embed")) return; e.preventDefault(); e.returnValue = ""; }
function showCloudState() {
    const s = cloudState(), btn = document.getElementById("auth-btn");
    window[s && cloud.unsynced ? "addEventListener" : "removeEventListener"]("beforeunload", warnUnsynced); // о своей очереди предупреждает js/cloud-store.js
    if (s === cloudShown || !btn) return;
    cloudShown = s;
    let el = document.getElementById("bp-cloud");
    if (!el) {
        el = document.createElement("button");
        el.type = "button"; el.id = "bp-cloud"; el.className = "bp-cloud";
        el.innerHTML = CLOUD_ICON + '<span class="bp-cloud-text"></span>';
        el.addEventListener("click", () => toast(CLOUD_TEXT[cloudShown]));
        btn.before(el);
    }
    el.hidden = !s;
    el.dataset.state = s;
    el.title = CLOUD_TEXT[s] || ""; el.setAttribute("aria-label", el.title);
    el.querySelector(".bp-cloud-text").textContent = CLOUD_TEXT[s] || "";
}
window.addEventListener("bp-cloud-state", () => showCloudState());
window.addEventListener("bp-auth-state", () => setTimeout(showCloudState, 0)); // app.js запоминает вошедшего сразу после события

// ---------- Подсветка категории (кнопка-лупа в сайдбаре) ----------
// Метки выбранных категорий (можно несколько) получают статичное золотое свечение под капелькой (без пульсации) и рисуются поверх остальных.
const locateCats = new Set();

const litRank = l => locateCats.size && locateCats.has(l.options.cat) && !l.options.found ? 1 : 0; // найденные метки не подсвечиваются

const glowSprites = new Map();

const GLOW_R = 28;

// Плотность спрайтов меток: на Retina вдвое больше пикселей, чтобы метки были чёткими
const SPRITE_K = (window.devicePixelRatio || 1) > 1 ? 2 : 1;

function glowSprite() {
    let s = glowSprites.get("g");
    if (!s) {
        const k = SPRITE_K, R = GLOW_R;
        s = document.createElement("canvas");
        s.width = s.height = R * 2 * k;
        const c = getCtx(s);
        c.scale(k, k);
        const grad = c.createRadialGradient(R, R, 0, R, R, R);
        grad.addColorStop(0, "rgba(255,213,74,.60)");
        grad.addColorStop(0.55, "rgba(255,213,74,.42)");
        grad.addColorStop(1, "rgba(255,213,74,0)");
        c.fillStyle = grad;
        c.fillRect(0, 0, R * 2, R * 2);
        c.beginPath();
        c.arc(R, R, R * 0.6, 0, Math.PI * 2);
        c.lineWidth = 2.5; c.strokeStyle = "rgba(255,236,150,.95)";
        c.stroke();
        glowSprites.set("g", s);
    }
    return s;
}

// Свечение центрируется на «головке» капельки (у точек-ресурсов она совпадает с координатой)
function drawGlow(ctx, x, y, g, k) {
    const R = GLOW_R * (g.r / 14 < 0.8 ? 0.72 : 1) * k, cy = y - (g.ay - g.cy) * k;
    ctx.drawImage(glowSprite(), x - R, cy - R, R * 2, R * 2);
}

function fitCategory(key, force) {
    const pts = state.markers.filter(m => m.cat === key && !markerHidden(m)).map(m => m.pos);
    if (!pts.length) return;
    const view = state.map.getBounds();
    if (!force && pts.some(p => view.contains(p))) return; // хоть одна метка уже на экране — карту не двигаем
    state.map.flyToBounds(pts, { padding: [60, 60], maxZoom: mapCfg.focusZoom || 13, duration: 0.7 });
}

// Подсветка запоминается и переезжает на другие устройства вместе с настройками показа (MapExtras.settingsSync):
// locateSaved — выбор целиком (по всем картам игры), locateCats — то, что подсвечено на этой карте
// (категории, которых здесь нет, pruneLocate убирает только отсюда, из сохранённого выбора они не пропадают).
const locateSaved = new Set();
const getLocate = () => [...locateSaved];
function setLocate(list) {
    locateSaved.clear(); locateCats.clear();
    (Array.isArray(list) ? list : []).forEach(k => { if (CAT_BY_KEY[k]) { locateSaved.add(k); locateCats.add(k); } });
}
const saveLocate = () => { if (typeof settings !== "undefined") settings.touch(); };

function locateCategory(key) {
    const add = !locateCats.has(key);
    add ? (locateCats.add(key), locateSaved.add(key)) : (locateCats.delete(key), locateSaved.delete(key));
    if (add && state.hidden.has(key)) {
        const solo = soloState(); // подсветка скрытой категории показывает её, но режим «Только» не прерывает
        state.hidden.delete(key);
        if (solo) saveSolo(solo.key, solo.prev);
        applyVisibility();
    }
    renderFilters();
    redrawPins();
    if (add) fitCategory(key);
    saveLocate();
}

function clearLocate() {
    locateCats.clear(); locateSaved.clear();
    renderFilters();
    redrawPins();
    saveLocate();
}

// Категории, которых нет на этой карте, в сайдбаре не показываются — подсветку с них снимаем
function pruneLocate(total) {
    if (state.loaded) for (const k of [...locateCats]) if (!total[k]) locateCats.delete(k);
}

// ---------- «Только / Вернуть»: на карте одна категория, прежний набор фильтров запоминается ----------
// Единая логика для кнопки в строке, двойного нажатия, выбора категории в поиске (js/map-ux.js) и ссылки ?cat=.
// Запись bp_sb_solo:<папка игры> = { key, prev, now }: prev — скрытые категории до входа в режим (при переходе
// между категориями остаётся первоначальный), now — набор, который поставил режим. Игрок изменил фильтры сам —
// now не совпадает с state.hidden, и режим считается выключенным. Переживает перезагрузку вместе с фильтрами.
const soloKey = () => "bp_sb_solo:" + MAP_HOME.split("/").filter(Boolean).pop();
const hiddenSig = () => [...state.hidden].sort().join("|");
function soloState() {
    const s = LS.read(soloKey(), null);
    return s && CAT_BY_KEY[s.key] && Array.isArray(s.prev) && s.now === hiddenSig() ? s : null;
}
function saveSolo(key, prev) { LS.write(soloKey(), { key, prev, now: hiddenSig() }); }
function dropSolo() { try { localStorage.removeItem(soloKey()); } catch (e) { /* localStorage недоступен */ } }

function isolateCategory(key) {
    const solo = soloState(), prev = solo ? solo.prev : [...state.hidden];
    state.hidden = new Set(Object.keys(CAT_BY_KEY).filter(k => k !== key));
    saveSolo(key, prev);
    renderFilters();
    applyVisibility();
}

function leaveSolo() {
    const solo = soloState();
    if (!solo) return;
    state.hidden = new Set(solo.prev.filter(k => CAT_BY_KEY[k]));
    dropSolo();
    renderFilters();
    applyVisibility();
}

function toggleSolo(key) {
    const solo = soloState();
    if (solo && solo.key === key) leaveSolo(); else isolateCategory(key);
}

const locateClearBtn = () => locateCats.size ? `<button type="button" class="locate-clear">Сбросить подсветку (${locateCats.size})</button>` : "";

const locateBtn = (c, total) => `<button type="button" class="filter-locate${locateCats.has(c.key) ? " is-on" : ""}" data-locate="${c.key}" aria-pressed="${locateCats.has(c.key)}" title="${locateCats.has(c.key) ? "Снять подсветку" : "Подсветить на карте"}" aria-label="Подсветить на карте: ${escapeHtml(c.name)}"${total[c.key] ? "" : " disabled"}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg></button>`;

// В Firefox ускоренный canvas может молча не рисовать часть содержимого (на Android — тайлы и метки остаются
// пустыми). willReadFrequently включает программный canvas (CPU) — он рисует надёжно.
// ?canvas=cpu / ?canvas=gpu принудительно выбирают режим для проверки.
const SOFTWARE_CANVAS = (() => {
    const query = location.search;
    if (/[?&]canvas=cpu\b/.test(query)) return true;
    if (/[?&]canvas=gpu\b/.test(query)) return false;
    return /\bFirefox\//.test(navigator.userAgent || "");
})();

const getCtx = canvas => canvas.getContext("2d", { willReadFrequently: SOFTWARE_CANVAS });

// Ресурсные узлы (категории с dot) — маленькие круглые точки: их тысячи, капельки закрыли бы карту. Центр точки = координата
const DOT = { w: 28, h: 28, cx: 14, cy: 14, r: 9, ax: 14, ay: 14, hover: 1.25 };

const geom = cat => CAT_BY_KEY[cat] && CAT_BY_KEY[cat].dot ? DOT : PIN;

const mapZoom = map => map._animatingZoom && map._animateToZoom != null ? map._animateToZoom : map.getZoom();

const ZOOM_ANIM_MS = 250; // длительность зума в Leaflet (transition у тайлов)

// cubic-bezier(0, 0, .25, 1) — кривая зума Leaflet: по x ищем параметр t делением пополам, возвращаем y
function easeZoom(x) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
        const t = (lo + hi) / 2;
        (0.75 * t * t * (1 - t) + t * t * t < x ? lo = t : hi = t);
    }
    const t = (lo + hi) / 2;
    return 3 * (1 - t) * t * t + t * t * t;
}

const pinSprites = new Map();

const glyphs = new Map();

// Символ иконки берём из CSS (icons.css: .icon-<name>:before { content }), чтобы не дублировать таблицу кодов
function iconGlyph(name) {
    if (!glyphs.has(name)) {
        const el = document.createElement("i");
        el.className = "icon-" + name;
        el.style.cssText = "position:absolute;visibility:hidden";
        document.body.appendChild(el);
        const content = getComputedStyle(el, "::before").content;
        el.remove();
        glyphs.set(name, !content || content === "none" ? "" : content.replace(/^["']|["']$/g, ""));
    }
    return glyphs.get(name);
}

// Повёрнутый на -45° квадрат: три скруглённых угла и один острый (остриё смотрит вниз)
function teardropPath(ctx, h) {
    ctx.beginPath();
    ctx.moveTo(-h, h);
    ctx.lineTo(-h, 0);
    ctx.arc(0, 0, h, Math.PI, Math.PI * 2.5);
    ctx.closePath();
}

function pinSprite(cat, found) {
    const key = cat + (found ? "|1" : "|0");
    let s = pinSprites.get(key);
    if (!s) { s = buildPinSprite(cat, found); pinSprites.set(key, s); }
    return s;
}

function redrawPins() {
    if (state.pins) { state.pins.refresh(); return; } // карта на MapLibre (js/bp-map.js)
    if (typeof pinRenderer !== "undefined" && pinRenderer && pinRenderer._map) {
        pinRenderer._redrawBounds = null;
        pinRenderer._redraw();
    }
}

function applyFoundVisibility() {
    // Движок без слоёв по категориям (Dimraeth: один общий слой) сам решает, что показывать
    if (!state.layers) { refreshVisibility(); return; }
    state.markers.forEach(m => {
        const layer = state.layers[m.cat];
        if (!m._leaflet || !layer) return;
        const hide = markerHidden(m);
        if (hide) layer.removeLayer(m._leaflet);
        else if (!layer.hasLayer(m._leaflet)) layer.addLayer(m._leaflet);
    });
}

function setAll(visible) {
    dropSolo();
    state.hidden = visible ? new Set() : new Set(Object.keys(CAT_BY_KEY));
    renderFilters();
    applyVisibility();
}

// e — только от нажатия кнопки: на узком экране запоминаем выбор игрока, чтобы панель не закрывала карту при каждом заходе
const SIDEBAR_KEY = "bp_sidebar_closed";
const narrowScreen = () => window.matchMedia("(max-width: 700px)").matches;
const toggleSidebar = e => {
    const collapsed = document.getElementById("sidebar").classList.toggle("collapsed");
    document.getElementById("sidebar-toggle-btn").textContent = collapsed ? "▶" : "◀";
    if (e && e.type === "click" && narrowScreen()) LS.write(SIDEBAR_KEY, collapsed ? "1" : "0");
};
if (document.getElementById("sidebar") && narrowScreen() && LS.read(SIDEBAR_KEY, 0) === 1 && !document.getElementById("sidebar").classList.contains("collapsed")) toggleSidebar();

// Узкое окно: открытая панель закрывает карту целиком (до 480 px) или оставляет полосу уже окна метки (до 700 px,
// те же границы в css/map-base.css) — после перехода к метке или району сворачиваем её. Смотрим на ширину, а не на тип устройства.
function collapseOverMap() {
    const sb = document.getElementById("sidebar");
    if (!sb || sb.classList.contains("collapsed") || !window.matchMedia("(max-width: 700px)").matches) return;
    if (sb.contains(document.activeElement)) document.activeElement.blur();
    toggleSidebar();
}

function setAddMode(on) {
    state.adding = on;
    const b = document.getElementById("add-marker-btn");
    b.classList.toggle("active", on);
    b.textContent = on ? "Кликните по карте… (отмена)" : "Добавить свою метку";
    document.getElementById("map").classList.toggle("adding", on);
    if (!on) state.map.closePopup();
    // на телефоне панель во всю ширину закрывает карту — сворачиваем, чтобы было куда кликнуть
    const sb = document.getElementById("sidebar");
    if (on && sb && !sb.classList.contains("collapsed") && window.matchMedia("(max-width: 480px)").matches) toggleSidebar();
}

let pendingPos = null;

// ---------- Экспорт и импорт прогресса ----------
function setIoStatus(text) { document.getElementById("io-status").textContent = text; }

// Метка скрыта как найденная или не проходит фильтр «только мои отметки»; категория видна с учётом этого фильтра
function markerHidden(m) {
    const id = String(m.id), done = state.found.has(id);
    return (state.hideFound && done) || !marks.pass(m.id);
}

function catHidden(key) { return marks.filterActive() ? !marks.catShown(key) : state.hidden.has(key); }

const focusView = MapExtras.focusMode({ map: () => state.map });

// Адрес карты — /<игра>/<карта>/ (страницы локаций создаёт scripts/map_pages.py, у них <base href="../">).
// MAP_HOME — папка игры; старые ссылки ?map=<id> ещё в <head> перенаправляются на новый адрес (early-data).
const MAP_HOME = new URL(".", document.baseURI).pathname;

function urlMapId() {
    const seg = decodeURIComponent(location.pathname.slice(MAP_HOME.length).split("/")[0] || "");
    return seg && seg !== "index.html" ? seg : new URLSearchParams(location.search).get("map");
}

// Ссылка на категорию: ?cat=<ключ> — на карте остаётся только она, вид приближается к её меткам.
// Сюда ведут статические страницы категорий /<игра>/c/<ключ>/ (scripts/category_pages.py).
// Это тот же режим «Только»: «Вернуть» в строке категории возвращает прежний набор фильтров.
// Если в ссылке есть ?marker=, приоритет у метки. Вызывать после buildMarkers() и renderFilters().
//
// Гайды сняты с сайта 2026-11-12 (архив: github.com/broskiplay/guides-games). Кто ушёл из режима гайда, не закрыв его,
// получает обратно набор скрытых категорий, сохранённый до входа в гайд (bp_guide_prev_<папка><карта>).
function guideRestorePrev() {
    const k = "bp_guide_prev_" + MAP_HOME + (urlMapId() || "");
    let s = null;
    try { s = JSON.parse(localStorage.getItem(k)); localStorage.removeItem(k); } catch (e) {}
    if (!s || !Array.isArray(s.hidden)) return false;
    state.hidden = new Set(s.hidden.filter(k => CAT_BY_KEY[k]));
    renderFilters();
    applyVisibility();
    return true;
}

function applyUrlCategory() {
    const q = new URLSearchParams(location.search), key = q.get("cat");
    guideRestorePrev();
    if (!key || q.get("marker") || !CAT_BY_KEY[key]) return false;
    isolateCategory(key);
    if (typeof fitCategory === "function") fitCategory(key);
    return true;
}

// Долговременный кэш тайлов и картинок меток (см. /sw.js): после первого показа они берутся с диска,
// а не из хранилища на GitHub Pages. persist() просит браузер не вытеснять кэш при нехватке места;
// в Firefox он показывает запрос разрешения, поэтому там не вызываем.
if ("serviceWorker" in navigator && location.protocol === "https:") { // на localhost SW снимает js/pwa.js
    // страницу собирает Next.js: скрипты карты могут подключиться уже после события load
    const onLoad = (fn) => (document.readyState === "complete" ? setTimeout(fn, 0) : window.addEventListener("load", fn));
    onLoad(() => {
        navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { /* без кэша карта работает как раньше */ });
        try {
            if (navigator.storage && navigator.storage.persist && !/Firefox\//.test(navigator.userAgent)) {
                navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
            }
        } catch (e) { /* не критично */ }
    });
}
