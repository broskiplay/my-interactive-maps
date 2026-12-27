// Правки меток автором прямо на карте: название, описание, категория, место, скриншот, снятие с сайта, новые метки и свои категории —
// и показ всего этого всем. Новая метка — кнопка «Добавить метку на карту» в панели (только автору), id «bp-…».
// Сервер — api/markers.php; читают правки из статического снимка (api/lib/snapshot.php), PHP на это не тратится. Файлы *-map/data не меняются, правки накладываются поверх них. Формы — css/user-shots.css.
// На карте с планами зданий и подземелий (js/map-plans.js) у метки есть ещё уровень: автор ставит и меняет его, игрок предлагает.
// Остальные посетители, войдя через Google, видят «Предложить метку на карту»: та же форма уходит в очередь правок (a=suggest в api/shots.php),
// автор принимает предложение на /reports/. ?preview=… (страница /reports/, js/reports-page.js) показывает предложенную метку на карте без сервера.
//
// Карте настраивать нечего, модуль вызывают общие:
//   js/map-boot.js   — load(адрес файла меток) вместе с данными, затем apply(данные) перед prepare карты;
//   js/popup-card.js — fillMenu(меню «⋯», id) при открытии меню: пункты видит только автор (window.BPOwner, js/admin-reports.js).
//   js/user-shots.js — shots(): принятые скриншоты игроков, они лежат в том же снимке.
// Открытая карта узнаёт о новых правках сама: раз в минуту, пока вкладка на экране, запрашивает index.js снимка (обычно ответ 304)
// и только при новом номере — файл своей игры. Автор видит свою правку сразу, из ответа сервера. Нет сервера — карта работает по своим данным.
(function () {
    "use strict";
    const API = "/api/markers.php", STATIC = "/assets/user-assets/edits/", POLL = 60000, MAX = 20 * 1024 * 1024, TYPES = ["image/png", "image/jpeg", "image/webp"];
    const game = (location.pathname.match(/\/([a-z0-9-]+)-map\//) || [])[1] || "";
    const UID_CORNER = game === "silver-palace"; // место UID известно: сервер замажет его и без рамки (shot_uid_box в api/lib/shot-image.php)
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    let file = "", base = null, raw = null, rev = "", seq = 0, edits = {}, added = [], cats = [];

    // Предпросмотр предложенной метки на /reports/: ?preview=<base64 JSON {t, p: [a, b], c | n, g, k, i}> — название, место, категория или новая (название, группа, цвет, значок)
    const PREVIEW = (() => {
        try {
            const q = new URLSearchParams(location.search).get("preview");
            if (!q) return null;
            const v = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(q.replace(/-/g, "+").replace(/_/g, "/")), ch => ch.charCodeAt(0))));
            return v && Array.isArray(v.p) && v.p.every(Number.isFinite) ? v : null;
        } catch (e) { return null; }
    })();

    // Этажи и подземелья есть не на всех картах; там, где их нет, уровней нет и в формах
    const floors = () => window.MapPlans && MapPlans.current;
    const levelsAt = pos => floors() ? floors().levels(pos[0], pos[1]) : [];
    const levelField = list => list.length ? `<label class="us-field"><span>Уровень</span><select name="lvl">${list.map(l => `<option value="${esc(l.value)}">${esc(l.text)}</option>`).join("")}</select></label>` : "";

    // ---------- Наложение правок на данные карты ----------
    // Dimraeth хранит метки коротко: t — название, d — описание, x и y — место; у остальных title, desc, lat и lng
    const isShort = m => "x" in m && !("lat" in m);
    const titleOf = m => String((isShort(m) ? m.t : m.title) || "Без названия");
    function edited(m) {
        const e = edits[m.id];
        if (!e) return m;
        const out = Object.assign({}, m), short = isShort(m);
        if (e.title != null) { out[short ? "t" : "title"] = e.title; out.renamed = true; }
        if (e.desc != null) {
            delete out.text; delete out.d;   // ссылки на общий текст в файле данных (Palworld, DragonSword) больше не нужны
            out[short ? "d" : "desc"] = e.desc;
        }
        if (e.cat) { // c — Dimraeth, category — Tainted Grail
            if (short) out.c = e.cat;
            else { out.cat = e.cat; if ("category" in m) out.category = e.cat; }
        }
        if (e.lvl) putLevel(out, e.lvl);
        if (e.pos) { out[short ? "x" : "lat"] = e.pos[0]; out[short ? "y" : "lng"] = e.pos[1]; }
        if (e.img) { out.img = location.origin + e.img; if (out.imgs) out.imgs = [out.img]; }
        return out;
    }
    // Уровень «<id плана>:<этаж>» или "0" (улица) — в поля метки plan, floor, under
    function putLevel(m, lvl) {
        if (lvl === "0") { if (m.under) delete m.plan; delete m.under; delete m.floor; return; }
        const i = lvl.indexOf(":"), plan = (raw.plans || []).find(p => p.id === +lvl.slice(0, i));
        if (!plan) return;
        m.plan = plan.id; m.floor = lvl.slice(i + 1);
        if (plan.under) m.under = 1; else delete m.under;
    }
    // Новая метка автора — в формате файла данных этой карты
    function fresh(a) {
        const short = base.length ? isShort(base[0]) : false, img = a.img ? location.origin + a.img : undefined;
        const out = short ? { id: a.id, c: a.cat, t: a.title, d: a.desc, x: a.pos[0], y: a.pos[1], img }
            : { id: a.id, cat: a.cat, category: a.cat, title: a.title, desc: a.desc, lat: a.pos[0], lng: a.pos[1], img }; // category — Tainted Grail
        if (a.lvl) putLevel(out, a.lvl);
        return out;
    }
    // Свои категории автора — в CATEGORIES и CAT_BY_KEY игры (js/categories.js), в группу по названию; новая группа — в конец
    let mine = [];
    // Категории приходят от игроков и из ?preview=, а панель карты вставляет их в HTML без экранирования — чистим здесь, в одном месте
    const plain = s => String(s == null ? "" : s).replace(/[<>"'`]/g, "");
    const token = s => typeof s === "string" && /^[\w.:-]{1,60}$/.test(s);
    const safeCat = c => ({
        key: c.key, name: plain(c.name), group: plain(c.group), mine: true,
        color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#4f8fe6", /* sp-ok: цвет категории по умолчанию */
        icon: token(c.icon) || (Array.isArray(c.icon) && c.icon.every(Number.isFinite)) ? c.icon : ""
    });
    function placeCats() {
        if (typeof CATEGORIES === "undefined" || typeof CAT_BY_KEY === "undefined") return;
        mine.forEach(c => {
            delete CAT_BY_KEY[c.key];
            const g = CATEGORIES.find(x => x.items.includes(c));
            if (!g) return;
            g.items.splice(g.items.indexOf(c), 1);
            if (g.mine && !g.items.length) CATEGORIES.splice(CATEGORIES.indexOf(g), 1);
        });
        mine = cats.filter(c => token(c.key) && !CAT_BY_KEY[c.key]).map(safeCat);
        mine.forEach(c => {
            const title = c.group;
            let g = CATEGORIES.find(x => x.title === title);
            if (!g) { g = { title, items: [], mine: true }; CATEGORIES.push(g); }
            g.items.push(c);
            CAT_BY_KEY[c.key] = c;
        });
    }
    function merge() {
        placeCats();
        raw.markers = base.filter(m => !(edits[m.id] && edits[m.id].deleted)).map(edited).concat(added.map(fresh));
    }

    // ---------- Снимок правок ----------
    let snap = null;   // файл игры: { seq, maps: { файл: правки, "*": карты без своих правок }, shots }
    const none = { rev: "none", edits: {}, added: [], cats: [] };
    /** Свежий снимок: { seq, snap } | { missing: true } — на сервере его нет | null — нет связи. */
    async function fetchSnap(ms) {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
        const get = async (name, cache) => {
            const r = await fetch(STATIC + name, { credentials: "omit", cache, signal: stop.signal });
            return r.ok ? r.json() : null;
        };
        try {
            const index = await get("index.js", "no-cache"); // «no-cache» — спросить сервер, не изменился ли файл из кэша
            if (!index) return { missing: true };
            const want = index.games[game] || 0;
            if (!want) snap = { seq: 0, maps: {}, shots: {} };
            else if (!snap || snap.seq < want) {
                const name = game + ".js?v=" + want;
                let s = await get(name, "default");
                if (s && s.seq < want) s = await get(name, "reload"); // сервер успел отдать прежний файл под новым номером
                if (!s) return { missing: true };
                if (s.seq < want) return null;
                snap = s;
            }
            return { seq: index.seq, snap };
        } catch (e) { return null; /* нет сервера или сети */ } finally { clearTimeout(timer); }
    }
    // Снимка нет (первый визит после его потери) — правки даст сам сервер, он же создаст снимок
    async function viaServer() {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 2500);
        try {
            const r = await fetch(`${API}?g=${encodeURIComponent(game)}&f=${encodeURIComponent(file)}`, { credentials: "omit", cache: "no-store", signal: stop.signal });
            return r.ok ? await r.json() : null;
        } catch (e) { return null; } finally { clearTimeout(timer); }
    }
    let first = null, checked = 0;
    const firstSnap = () => first || (first = fetchSnap(2500));
    async function fetchEdits(starting) {
        const got = await (starting ? firstSnap() : fetchSnap(10000));
        // не ответили — карта показывает, что есть, а спросим снова пораньше
        checked = got ? Date.now() : Date.now() - POLL + 30000;
        if (!got) return null;
        return got.missing ? viaServer() : Object.assign({}, got.snap.maps[file] || got.snap.maps["*"] || none, { seq: got.seq });
    }
    function take(r) {
        if (!r || !r.edits || (r.seq || 0) < seq) return false; // ответ старше того, что уже показано (автор только что сохранил своё)
        seq = r.seq || 0;
        if (r.rev === rev) return false;
        rev = r.rev; edits = r.edits; added = r.added || []; cats = r.cats || [];
        return true;
    }
    async function load(url) {
        file = String(url).split("?")[0].split("/").pop();
        if (game) take(await fetchEdits(true));
        if (PREVIEW) {
            const c = PREVIEW.c || "bp_preview_cat";
            added = added.concat({ id: "bp-preview", cat: c, title: String(PREVIEW.t || "Новая метка"), desc: "", pos: PREVIEW.p, lvl: PREVIEW.l });
            if (!PREVIEW.c) cats = cats.concat({ key: c, name: String(PREVIEW.n || ""), icon: PREVIEW.i, color: PREVIEW.k || "#4f8fe6", group: String(PREVIEW.g || "Предложения") });
        }
    }
    function apply(data) {
        if (!data || !Array.isArray(data.markers)) return;
        raw = data; base = data.markers;
        merge();
        if (PREVIEW) { showPreview(); return; } // карта в окне очереди: чужих правок не ждём
        plan();
        document.addEventListener("visibilitychange", poll);
        watchOwner();
    }
    // Метку-предпросмотр сразу открываем: карта ещё строится, ждём её
    function showPreview() {
        let tries = 0;
        const t = setInterval(() => {
            let m = null;
            try { m = current("bp-preview"); } catch (e) { /* state ещё не создан */ }
            if (!m && ++tries < 80) return;
            clearInterval(t);
            if (m && m.floor && floors()) floors().reveal(m);
            if (m && state.pins && state.pins.has(m)) openMarkerPopup(m);
        }, 400);
    }
    let late = false; // правки пришли, но человек читает окно метки — обновим карту, когда он его закроет
    let planned = 0, asking = false;
    function plan() {
        clearTimeout(planned);
        planned = setTimeout(poll, Math.max(1000, checked + POLL - Date.now()));
    }
    // Скрытая вкладка не спрашивает вовсе, вернувшаяся на экран — только если прошла минута
    async function poll() {
        if (document.hidden || asking) return;
        if (Date.now() - checked >= POLL) {
            asking = true;
            if (take(await fetchEdits())) late = true;
            asking = false;
        }
        plan();
        showLate();
    }
    function showLate() {
        if (!late) return;
        if (document.querySelector(".bp-card, .bp-suggest, dialog[open]")) setTimeout(showLate, 3000);
        else redraw();
    }
    // state, buildBase и остальное — общие имена в app.js всех карт
    function redraw() {
        late = false;
        merge();
        state.markers = buildBase().concat(state.markers.filter(m => m.user));
        buildMarkers(); renderFilters(); renderProgress();
    }

    // ---------- Действия автора ----------
    const say = text => { if (typeof toast === "function") toast(text); };
    const current = id => state.markers.find(m => String(m.id) === String(id) && !m.user);
    async function send(id, fields) {
        const user = window.BPOwner;
        if (!user) throw new Error("Войдите через Google");
        const body = new FormData();
        Object.entries(Object.assign({ token: await user.getIdToken(), g: game, f: file, marker: id == null ? "" : id }, fields)).forEach(([k, v]) => body.append(k, v));
        let r, data = null;
        try { r = await fetch(API, { method: "POST", body }); data = await r.json(); } catch (e) { /* разберём ниже */ }
        if (!r) throw new Error("Нет связи с сервером — проверьте интернет");
        if (!r.ok || !data || !data.edits) throw new Error(data && data.text || "Сервер не ответил — попробуйте ещё раз");
        const had = new Set(added.map(a => a.id));
        take(data);
        if (id == null) id = (added.find(a => !had.has(a.id)) || {}).id; // новая метка: её id выдал сервер
        if (state.map) state.map.closePopup();
        redraw();
        const m = id != null && current(id);
        if (m && floors()) floors().reveal(m); // метка могла уйти на другой этаж
        if (m && state.pins && state.pins.has(m)) openMarkerPopup(m); // сразу видно, что получилось
    }

    /** Окно с формой. onSave(dlg) выполняет действие; вернёт false — окно остаётся; ошибка показывается под полями. */
    function dialog({ title, name, body, action, danger, onSave }) {
        const dlg = document.createElement("dialog");
        dlg.className = "us-dlg";
        dlg.setAttribute("aria-labelledby", "me-title");
        dlg.innerHTML = `<form class="us-form"><h2 id="me-title">${esc(title)}</h2>${name ? `<p class="us-marker">${esc(name)}</p>` : ""}${body}` +
            `<p class="us-msg" role="status" aria-live="polite"></p><div class="us-actions"><button type="button" class="us-btn us-cancel">${action ? "Отмена" : "Закрыть"}</button>` +
            (action ? `<button type="submit" class="us-btn ${danger ? "is-danger" : "is-main"}">${esc(action)}</button>` : "") + `</div></form>`;
        document.body.appendChild(dlg);
        const msg = dlg.querySelector(".us-msg");
        let busy = false;
        dlg.say = (text, bad) => { msg.textContent = text; msg.classList.toggle("is-bad", !!bad); };
        /** Выполнить действие, не давая нажать второй раз. */
        dlg.run = async fn => {
            if (busy) return;
            busy = true;
            const locked = [...dlg.querySelectorAll("button, input, textarea, select")].filter(el => !el.disabled);
            locked.forEach(el => { el.disabled = true; });
            dlg.say("Сохраняем…");
            try { if (await fn() !== false) dlg.close(); } catch (e) { dlg.say(e.message, true); }
            locked.forEach(el => { el.disabled = false; });
            busy = false;
        };
        dlg.addEventListener("keydown", e => e.stopPropagation()); // горячие клавиши карты в форме не нужны
        dlg.addEventListener("cancel", e => { if (busy) e.preventDefault(); });
        dlg.addEventListener("close", () => dlg.remove());
        dlg.querySelector(".us-cancel").addEventListener("click", () => dlg.close());
        dlg.querySelector("form").addEventListener("submit", e => { e.preventDefault(); if (onSave) dlg.run(onSave); });
        dlg.showModal();
        return dlg;
    }

    function editText(m) {
        const e = edits[m.id] || {}, was = { title: String(m.title || ""), desc: String(m.desc || "").replace(/\r\n?/g, "\n") };
        const dlg = dialog({
            title: "Правка метки", action: "Сохранить",
            body: `<label class="us-field"><span>Название</span><input type="text" name="title" maxlength="200" required autocomplete="off"></label>` +
                `<label class="us-field"><span>Описание</span><textarea name="desc" rows="9" maxlength="20000"></textarea></label>` +
                (e.title != null || e.desc != null || e.cat || e.lvl || e.pos ? `<button type="button" class="us-btn me-reset">Вернуть исходные текст, категорию и место</button>` : ""),
            async onSave() {
                const title = dlg.querySelector('[name="title"]').value.trim(), desc = dlg.querySelector('[name="desc"]').value, set = { a: "save" };
                if (!title) throw new Error("Напишите название");
                if (title !== was.title) set.title = title;
                if (desc !== was.desc) set.desc = desc;
                if (Object.keys(set).length === 1) return;
                await send(m.id, set);
                say("Метка изменена — у всех обновится в течение минуты");
            }
        });
        dlg.querySelector('[name="title"]').value = was.title;
        dlg.querySelector('[name="desc"]').value = was.desc;
        const reset = dlg.querySelector(".me-reset");
        if (reset) reset.addEventListener("click", () => dlg.run(async () => { await send(m.id, { a: "reset" }); say("Исходные текст, категория и место возвращены"); }));
    }

    const catOptions = () => CATEGORIES.map(g => `<optgroup label="${esc(g.title)}">${g.items.map(c => `<option value="${esc(c.key)}">${esc(c.name)}</option>`).join("")}</optgroup>`).join("");
    function changeCat(m) {
        const dlg = dialog({
            title: "Категория метки", name: m.title, action: "Сохранить",
            body: `<label class="us-field"><span>Категория</span><select name="cat">${catOptions()}</select></label>`,
            async onSave() {
                const cat = sel.value;
                if (cat === m.cat) return;
                await send(m.id, { a: "cat", cat });
                say("Категория изменена — у всех обновится в течение минуты");
            }
        });
        const sel = dlg.querySelector('[name="cat"]');
        sel.value = m.cat;
    }

    function changeLevel(m) {
        const was = floors().levelOf(m), list = levelsAt(m.pos);
        if (!list.some(l => l.value === was)) list.unshift({ value: was, text: floors().text(was) });
        const dlg = dialog({
            title: "Уровень метки", name: m.title, action: "Сохранить", body: levelField(list),
            async onSave() {
                if (sel.value === was) return;
                await send(m.id, { a: "level", lvl: sel.value });
                say("Уровень изменён — у всех обновится в течение минуты");
            }
        });
        const sel = dlg.querySelector('[name="lvl"]');
        sel.value = was;
    }

    const movePlace = m => MapExtras.pickPlace(m.id, {
        title: "Перенос метки", hint: "Нажмите на карте, куда поставить метку", action: "Перенести сюда", level: true,
        async onSave({ data, level }) {
            const p = "x" in data ? [data.x, data.y] : [data.lat, data.lng];
            try { await send(m.id, { a: "move", a1: p[0], b1: p[1] }); if (level) await send(m.id, { a: "level", lvl: level.value }); say("Метка перенесена — у всех обновится в течение минуты"); return true; } catch (e) { say(e.message); return false; }
        }
    });

    function changeShot(m, has, first) { // first — файл, который уже вставили из буфера
        let blob = null, url = "", point = null; // point — середина UID в долях кадра; null — обычное место игры
        // после редактора угол сам не замазываем: снимок мог быть обрезан, а рамка — уже запечена или снята намеренно
        let edited = false;
        const corner = () => UID_CORNER && !edited;
        const dlg = dialog({
            title: has ? "Сменить скриншот" : "Добавить скриншот", name: m.title, action: has ? "Заменить" : "Добавить",
            body: `<label class="us-drop"><input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"><span><b>Выбрать изображение</b><small>или вставить из буфера · PNG, JPG, WebP до 20 МБ</small></span></label>` +
                `<div class="us-shot" hidden><div class="us-frame"><img alt="Выбранный скриншот"><i hidden></i></div>` +
                `<label class="us-ok"><input type="checkbox"${UID_CORNER ? " checked" : ""}><span>Замазать UID. Нажмите на снимке, где он написан, — рамка встанет туда</span></label></div>` +
                `<p class="us-hint">Водяной знак добавится сам.${has ? " Прежний скриншот удалится." : ""}</p>`,
            async onSave() {
                if (!blob) throw new Error("Выберите изображение");
                if (hide.checked && !point && !corner()) throw new Error("Нажмите на снимке, где написан UID, или снимите галочку");
                const uid = !hide.checked ? "none" : point ? point.map(v => v.toFixed(4)).join(",") : "";
                await send(m.id, { a: "shot", uid, file: blob });
                say("Скриншот обновлён — у всех появится в течение минуты");
            }
        });
        const input = dlg.querySelector('input[type="file"]'), hide = dlg.querySelector('input[type="checkbox"]'), img = dlg.querySelector(".us-frame img"), box = dlg.querySelector(".us-frame i");
        // та же рамка, что посчитает shot_hide() на сервере
        function frame() {
            const W = img.naturalWidth, H = img.naturalHeight, s = Math.min(W / 1920, H / 1080);
            box.hidden = !W || !hide.checked || (!point && !corner());
            if (box.hidden) return;
            const r = point ? [point[0] * W - 90 * s, point[1] * H - 20 * s, 180 * s, 40 * s] : [34 * s, H - 38 * s, 160 * s + (W - 1920 * s) / 2, 38 * s];
            box.style.cssText = `left:${r[0] / W * 100}%;top:${r[1] / H * 100}%;width:${r[2] / W * 100}%;height:${r[3] / H * 100}%`;
        }
        function setFile(f, fromEditor) {
            if (!f) return;
            if (!TYPES.includes(f.type)) return dlg.say("Подходят только PNG, JPG и WebP", true);
            if (f.size > MAX) return dlg.say("Файл больше 20 МБ — выберите поменьше", true);
            URL.revokeObjectURL(url);
            // точка относилась к прежнему кадру: если она была, просим показать UID заново; новый файл — снова как при открытии формы
            if (UID_CORNER && fromEditor) hide.checked = !!point || edited && hide.checked;
            else if (UID_CORNER && edited) hide.checked = true;
            edited = !!fromEditor;
            blob = f; point = null; url = URL.createObjectURL(f); img.src = url;
            dlg.querySelector(".us-shot").hidden = false;
            dlg.querySelector(".us-drop b").textContent = "Выбрать другое";
            dlg.say(UID_CORNER && edited && hide.checked ? "Нажмите на снимке, где написан UID, или снимите галочку" : "");
        }
        // «Готово» без правок на Silver Palace — рамку редактора сняли
        function keptFile() {
            if (!corner()) return;
            edited = true;
            if (!point) hide.checked = false;
            dlg.say("");
            frame();
        }
        img.addEventListener("load", frame);
        img.addEventListener("error", () => { blob = null; dlg.querySelector(".us-shot").hidden = true; dlg.say("Файл не открывается как изображение", true); });
        img.addEventListener("click", e => {
            const r = img.getBoundingClientRect(), part = v => Math.min(1, Math.max(0, v));
            point = [part((e.clientX - r.left) / r.width), part((e.clientY - r.top) / r.height)];
            hide.checked = true;
            frame();
        });
        hide.addEventListener("change", () => {
            frame();
            if (hide.checked && box.hidden) dlg.say("Нажмите на снимке, где написан UID");
            else dlg.say("");
        });
        input.addEventListener("change", () => setFile(input.files[0]));
        if (window.UserShots) {
            UserShots.paste(input, setFile, text => dlg.say(text, true));
            UserShots.editButton(dlg.querySelector(".us-frame"), input, () => blob, f => setFile(f, true), text => dlg.say(text, true), keptFile);
        }
        dlg.addEventListener("close", () => URL.revokeObjectURL(url));
        setFile(first);
    }
    /** Автору: снимок к метке сразу на карту, мимо очереди (кнопки игроков — js/user-shots.js и js/map-extras.js). false — метки нет. */
    function addShot(id, has, first) {
        const m = window.BPOwner && base && current(id);
        if (m) changeShot(m, has, first);
        return !!m;
    }

    const removeMarker = m => dialog({
        title: "Удалить метку с сайта?", name: m.title, action: "Удалить", danger: true,
        body: `<p class="us-hint">Она пропадёт с карты у всех. Вернуть можно в меню «⋯» любой метки этой карты.</p>`,
        async onSave() { await send(m.id, { a: "delete" }); say("Метка удалена с сайта"); }
    });
    const removeAdded = m => dialog({
        title: "Удалить метку насовсем?", name: m.title, action: "Удалить", danger: true,
        body: `<p class="us-hint">Эту метку вы добавили сами — она пропадёт у всех без возврата, вместе со скриншотом.</p>`,
        async onSave() { await send(m.id, { a: "delete" }); say("Метка удалена"); }
    });

    const removed = () => base.filter(m => edits[m.id] && edits[m.id].deleted);
    function showRemoved() {
        const dlg = dialog({
            title: "Удалённые метки",
            body: `<ul class="us-list">${removed().map(m => `<li><span>${esc(titleOf(edited(m)))}</span><button type="button" class="us-btn" data-back="${esc(m.id)}">Вернуть</button></li>`).join("")}</ul>`
        });
        dlg.addEventListener("click", e => {
            const btn = e.target.closest("[data-back]");
            if (btn) dlg.run(async () => { await send(btn.dataset.back, { a: "restore" }); say("Метка снова на карте"); });
        });
    }

    /** Пункты автора в меню «⋯» окна метки. */
    function fillMenu(menu, id) {
        const m = window.BPOwner && base && !menu.querySelector(".bp-admin") && current(id);
        if (!m) return;
        const has = !!menu.closest(".bp-card").querySelector(".bp-card-img"), gone = removed().length;
        const items = [["Изменить название и описание", () => editText(m)], ["Изменить категорию", () => changeCat(m)], ["Переместить метку", () => movePlace(m)],
            [has ? "Сменить скриншот" : "Добавить скриншот", () => changeShot(m, has)],
            /^bp-/.test(m.id) ? ["Удалить насовсем", () => removeAdded(m), true] : ["Удалить с сайта", () => removeMarker(m), true]];
        if (floors() && levelsAt(m.pos).length) items.splice(2, 0, ["Изменить уровень", () => changeLevel(m)]);
        if (gone) items.push([`Удалённые метки (${gone})`, showRemoved]);
        const group = document.createElement("div");
        group.className = "bp-admin";
        items.forEach(([text, go, danger]) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = text;
            if (danger) btn.className = "is-danger";
            btn.addEventListener("click", go);
            group.appendChild(btn);
        });
        menu.prepend(group);
    }

    // ---------- Новая метка автора ----------
    // Значок своей категории — один из значков категорий этой игры; превью рисует сам движок карты (buildPinSprite в app.js)
    function iconChoices() {
        const seen = new Map();
        // значок — имя или место в атласе ([x, y]); различаем по JSON
        CATEGORIES.forEach(g => g.items.forEach(c => { const i = c.icon || c.key, k = JSON.stringify(i); if (!seen.has(k)) seen.set(k, [i, c.name]); }));
        return [...seen.values()];
    }
    function pinPreview(icon, color) {
        const key = "bp_preview";
        CAT_BY_KEY[key] = { key, name: "", icon, color, mine: true };
        try { const c = buildPinSprite(key, false); c.style.width = c.width / (window.devicePixelRatio > 1 ? 2 : 1) + "px"; return c; }
        catch (e) { return null; } finally { delete CAT_BY_KEY[key]; }
    }
    const player = () => !window.BPOwner && !!(window.UserShots && UserShots.current) && !!rev; // rev — сервер ответил: без него (GitHub Pages) предлагать некуда
    function addMarker() {
        if (!base) return;
        if (!window.BPOwner) {
            if (!player()) return;
            const us = UserShots.current;
            if (!us.signedIn()) return loginFirst(us);
        }
        if (typeof collapseOverMap === "function") collapseOverMap(); // на телефоне панель закрывает карту (js/map-core.js)
        MapExtras.pickPlace(null, {
            title: "Новая метка", hint: "Нажмите на карте, где поставить метку", action: "Дальше",
            picked: "Место отмечено. Можно нажать на карте ещё раз, чтобы поправить.",
            onSave({ data }) { addForm("x" in data ? [data.x, data.y] : [data.lat, data.lng]); }
        });
    }
    // Гостю — сначала вход; после входа продолжаем с выбора места
    function loginFirst(us) {
        const dlg = dialog({ title: "Предложить метку", body: `<p class="us-hint">Автор проверит предложение, и, если всё верно, метка появится у всех. Чтобы отправить его, войдите через Google.</p><button type="button" class="us-btn is-main me-login">Войти через Google</button>` });
        const off = us.onAuth(() => { if (us.signedIn()) { off(); dlg.close(); addMarker(); } });
        dlg.addEventListener("close", off);
        dlg.querySelector(".me-login").addEventListener("click", () => us.login());
    }
    // Предложение игрока: тот же набор полей, что у a=add, но уходит в очередь автора
    async function suggest(fields) {
        const us = UserShots.current, token = await us.token();
        if (!token) throw new Error("Войдите через Google");
        const body = new FormData();
        Object.entries(Object.assign({ token, g: game, f: file, a: "suggest", ok: "1" }, fields)).forEach(([k, v]) => body.append(k, v));
        let r, data = null;
        try { r = await fetch("/api/shots.php", { method: "POST", body }); data = await r.json(); } catch (e) { /* разберём ниже */ }
        if (!r) throw new Error("Нет связи с сервером — проверьте интернет");
        if (!r.ok || !data || !data.ok) throw new Error(data && data.text || "Сервер не ответил — попробуйте ещё раз");
    }
    function addForm(pos) {
        const mine = !window.BPOwner; // игрок: предложение, а не готовая метка
        let blob = null, url = "", icon = "", edited = false; // edited — снимок прошёл редактор: угол на сервере не замазываем
        const groups = CATEGORIES.map(g => g.title);
        const opts = catOptions(), levels = levelsAt(pos);
        const dlg = dialog({
            title: mine ? "Предложить метку" : "Новая метка на карте", action: mine ? "Отправить на проверку" : "Добавить",
            body: (mine ? `<p class="us-hint">Автор проверит предложение. Если всё верно, метка появится у всех — возможно, с правками.</p>` : "") +
                `<label class="us-field"><span>Название</span><input type="text" name="title" maxlength="200" required autocomplete="off"></label>` +
                `<label class="us-field"><span>Описание</span><textarea name="desc" rows="5" maxlength="20000"></textarea></label>` +
                `<div class="me-pick"><label class="us-field"><span>Категория — из категорий игры или своя</span><select name="cat"><option value="">＋ Новая категория…</option>${opts}</select></label>` +
                `<figure class="me-preview" aria-live="polite"><span class="me-pin"></span><figcaption>Так метка будет на карте</figcaption></figure></div>` +
                levelField(levels) +
                `<fieldset class="me-cat"><legend>Новая категория — появится в панели</legend>` +
                `<label class="us-field"><span>Название категории</span><input type="text" name="cat_name" maxlength="60" autocomplete="off"></label>` +
                `<div class="me-row"><label class="us-field"><span>Группа в панели</span><input type="text" name="cat_group" maxlength="60" list="me-groups" autocomplete="off" value="Дополнительно"></label>` +
                `<label class="us-field me-color"><span>Цвет</span><input type="color" name="cat_color" value="#4f8fe6"></label></div>` +
                `<datalist id="me-groups">${groups.map(t => `<option value="${esc(t)}">`).join("")}</datalist>` +
                `<p class="me-label">Значок</p><div class="me-icons" role="radiogroup" aria-label="Значок"></div></fieldset>` +
                `<label class="us-drop"><input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"><span><b>Скриншот (необязательно)</b><small>или вставить из буфера · PNG, JPG, WebP до 20 МБ · водяной знак добавится сам</small></span></label>` +
                `<div class="us-shot" hidden><div class="us-frame"><img alt="Выбранный скриншот"></div></div>` +
                (mine ? `<label class="us-ok"><input type="checkbox" name="ok"><span>Разрешаю опубликовать это на сайте. Если прикреплён скриншот — он мой. <a href="/privacy.html#screenshots" target="_blank" rel="noopener">Как это хранится</a></span></label>` : ""),
            async onSave() {
                const v = n => dlg.querySelector(`[name="${n}"]`).value.trim(), set = { a: "add", title: v("title"), desc: dlg.querySelector('[name="desc"]').value, a1: pos[0], b1: pos[1] };
                if (!set.title) throw new Error("Напишите название");
                if (v("cat")) set.cat = v("cat");
                else {
                    if (!v("cat_name")) throw new Error("Напишите название новой категории");
                    if (!v("cat_group")) throw new Error("Напишите группу для категории");
                    if (!icon) throw new Error("Выберите значок категории");
                    Object.assign(set, { cat_name: v("cat_name"), cat_group: v("cat_group"), cat_color: v("cat_color"), cat_icon: JSON.stringify(icon) });
                }
                if (lvlSel && lvlSel.value !== "0") {
                    set.lvl = lvlSel.value;
                    if (mine) set.lvl_label = lvlSel.selectedOptions[0].textContent;
                }
                if (mine) {
                    if (!dlg.querySelector('[name="ok"]').checked) throw new Error("Подтвердите, что разрешаете опубликовать");
                    delete set.a;
                    if (set.cat) set.cat_label = dlg.querySelector('[name="cat"]').selectedOptions[0].textContent;
                    if (blob) set.file = blob;
                    await suggest(set);
                    say("Спасибо! Предложение отправлено на проверку");
                    return;
                }
                if (blob) Object.assign(set, { file: blob, uid: UID_CORNER && !edited ? "" : "none" });
                await send(null, set);
                say("Метка добавлена — у всех появится в течение минуты");
            }
        });
        const sel = dlg.querySelector('[name="cat"]'), box = dlg.querySelector(".me-cat"), grid = dlg.querySelector(".me-icons"), color = dlg.querySelector('[name="cat_color"]');
        sel.selectedIndex = 1; // «Новая категория» стоит первой, но по умолчанию выбрана категория игры
        // уровень по умолчанию — тот, что открыт на экране
        const lvlSel = dlg.querySelector('[name="lvl"]');
        if (lvlSel) lvlSel.value = levels.some(l => l.value === floors().level()) ? floors().level() : "0";
        const choices = iconChoices();
        icon = choices.length ? choices[0][0] : ""; // своя категория сразу со значком — его видно в предпросмотре
        function drawIcons() {
            grid.innerHTML = "";
            choices.forEach(([name, label]) => {
                const b = document.createElement("button");
                b.type = "button"; b.className = "me-icon"; b.title = label; b.dataset.icon = JSON.stringify(name);
                b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(JSON.stringify(name) === JSON.stringify(icon))); b.setAttribute("aria-label", "Как у категории «" + label + "»");
                const pic = pinPreview(name, color.value);
                if (pic) b.appendChild(pic); else b.textContent = label.slice(0, 2);
                grid.appendChild(b);
            });
        }
        grid.addEventListener("click", e => {
            const b = e.target.closest(".me-icon");
            if (!b) return;
            icon = JSON.parse(b.dataset.icon);
            grid.querySelectorAll(".me-icon").forEach(x => x.setAttribute("aria-checked", String(x === b)));
        });
        // предпросмотр: метка выбранной категории игры или своей — с выбранными значком и цветом
        const pin = dlg.querySelector(".me-pin");
        function preview() {
            let pic = null;
            if (sel.value) { try { pic = buildPinSprite(sel.value, false); pic.style.width = pic.width / (window.devicePixelRatio > 1 ? 2 : 1) + "px"; } catch (e) { pic = null; } }
            else if (icon) pic = pinPreview(icon, color.value);
            pin.replaceChildren(...(pic ? [pic] : []));
            pin.dataset.empty = pic ? "" : "Выберите значок";
        }
        grid.addEventListener("click", preview);
        color.addEventListener("input", preview);
        color.addEventListener("change", drawIcons);
        const toggle = () => { box.hidden = !!sel.value; preview(); };
        sel.addEventListener("change", toggle);
        toggle(); drawIcons(); // значки рисуем сразу: «Новая категория» может понадобиться в любой момент
        const input = dlg.querySelector('input[type="file"]'), img = dlg.querySelector(".us-frame img");
        function setFile(f, fromEditor) {
            if (!f) return;
            if (!TYPES.includes(f.type)) return dlg.say("Подходят только PNG, JPG и WebP", true);
            if (f.size > MAX) return dlg.say("Файл больше 20 МБ — выберите поменьше", true);
            URL.revokeObjectURL(url);
            edited = !!fromEditor;
            blob = f; url = URL.createObjectURL(f); img.src = url;
            dlg.querySelector(".us-shot").hidden = false;
            dlg.querySelector(".us-drop b").textContent = "Выбрать другой скриншот";
            dlg.say("");
        }
        img.addEventListener("error", () => { blob = null; dlg.querySelector(".us-shot").hidden = true; dlg.say("Файл не открывается как изображение", true); });
        input.addEventListener("change", () => setFile(input.files[0]));
        if (window.UserShots) {
            UserShots.paste(input, setFile, text => dlg.say(text, true));
            UserShots.editButton(dlg.querySelector(".us-frame"), input, () => blob, f => setFile(f, true), text => dlg.say(text, true), () => { edited = true; });
        }
        dlg.addEventListener("close", () => URL.revokeObjectURL(url));
        dlg.querySelector('[name="title"]').focus();
    }
    // Кнопка в панели карты: у автора — «Добавить метку на карту» (window.BPOwner ставит js/admin-reports.js после проверки входа),
    // у остальных — «Предложить метку на карту», пока отвечает сервер
    function watchOwner() {
        let btn = null;
        const sync = () => {
            const anchor = document.querySelector("#sidebar .btn-group"), owner = !!window.BPOwner, show = owner || player();
            if (!btn && show && anchor) {
                btn = document.createElement("button");
                btn.type = "button"; btn.className = "add-marker-btn me-add-btn";
                btn.addEventListener("click", addMarker);
                anchor.after(btn);
            }
            if (!btn) return;
            btn.hidden = !show;
            btn.textContent = owner ? "Добавить метку на карту" : "Предложить метку на карту";
            btn.title = owner ? "Новая метка для всех посетителей (видна только автору)" : "Нет на карте метки? Предложите её — автор проверит";
        };
        sync();
        document.addEventListener("bp:owner", sync); // js/admin-reports.js — после проверки владельца
        const wait = setInterval(() => { if (window.UserShots && UserShots.current) { clearInterval(wait); sync(); } }, 500); // UserShots.init запускает app.js карты
        setTimeout(() => clearInterval(wait), 60000);
    }

    /** Принятые скриншоты игроков этой игры: {id: адрес}; null — снимка нет или он не загрузился. */
    const shots = async () => { const got = await firstSnap(); return got && got.snap ? got.snap.shots : null; };

    window.MarkerEdits = { load, apply, fillMenu, addShot, shots };
})();
