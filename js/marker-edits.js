// Правки меток автором прямо на карте: название, описание, место, скриншот, снятие с сайта — и показ этих правок всем.
// Сервер — api/markers.php; файлы *-map/data не меняются, правки накладываются поверх них. Формы — css/user-shots.css.
//
// Карте настраивать нечего, модуль вызывают общие:
//   js/map-boot.js   — load(адрес файла меток) вместе с данными, затем apply(данные) перед prepare карты;
//   js/popup-card.js — fillMenu(меню «⋯», id) при открытии меню: пункты видит только автор (window.BPOwner, js/admin-reports.js).
// Открытая карта узнаёт о новых правках сама: раз в минуту и при возврате на вкладку. Нет сервера — карта работает по своим данным.
(function () {
    "use strict";
    const API = "/api/markers.php", POLL = 60000, MAX = 20 * 1024 * 1024, TYPES = ["image/png", "image/jpeg", "image/webp"];
    const game = (location.pathname.match(/\/([a-z0-9-]+)-map\//) || [])[1] || "";
    const UID_CORNER = game === "silver-palace"; // место UID известно: сервер замажет его и без рамки (shot_uid_box в api/lib/shot-image.php)
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    let file = "", base = null, raw = null, rev = "", edits = {};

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
        if (e.pos) { out[short ? "x" : "lat"] = e.pos[0]; out[short ? "y" : "lng"] = e.pos[1]; }
        if (e.img) { out.img = location.origin + e.img; if (out.imgs) out.imgs = [out.img]; }
        return out;
    }
    const merge = () => { raw.markers = base.filter(m => !(edits[m.id] && edits[m.id].deleted)).map(edited); };

    async function fetchEdits() {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 2500);
        try {
            const r = await fetch(`${API}?g=${encodeURIComponent(game)}&f=${encodeURIComponent(file)}`, { credentials: "omit", cache: "no-store", signal: stop.signal });
            return r.ok ? await r.json() : null;
        } catch (e) { return null; /* нет сервера или сети — показываем данные карты как есть */ } finally { clearTimeout(timer); }
    }
    function take(r) {
        if (!r || !r.edits || r.rev === rev) return false;
        rev = r.rev; edits = r.edits;
        return true;
    }
    async function load(url) {
        file = String(url).split("?")[0].split("/").pop();
        if (game) take(await fetchEdits());
    }
    function apply(data) {
        if (!data || !Array.isArray(data.markers)) return;
        raw = data; base = data.markers;
        merge();
        setInterval(poll, POLL);
        document.addEventListener("visibilitychange", poll);
    }
    let late = false; // правки пришли, но человек читает окно метки — обновим карту, когда он его закроет
    async function poll() {
        if (document.hidden) return;
        const asked = rev;
        const r = await fetchEdits();
        if (rev === asked && take(r)) late = true; // пока ждали ответ, автор мог сохранить своё — тогда ответ уже старый
        if (late && !document.querySelector(".bp-card, .bp-suggest, dialog[open]")) redraw();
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
        Object.entries(Object.assign({ token: await user.getIdToken(), g: game, f: file, marker: id }, fields)).forEach(([k, v]) => body.append(k, v));
        let r, data = null;
        try { r = await fetch(API, { method: "POST", body }); data = await r.json(); } catch (e) { /* разберём ниже */ }
        if (!r) throw new Error("Нет связи с сервером — проверьте интернет");
        if (!r.ok || !data || !data.edits) throw new Error(data && data.text || "Сервер не ответил — попробуйте ещё раз");
        take(data);
        if (state.map) state.map.closePopup();
        redraw();
        const m = current(id);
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
            const locked = [...dlg.querySelectorAll("button, input, textarea")].filter(el => !el.disabled);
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
                (e.title != null || e.desc != null || e.pos ? `<button type="button" class="us-btn me-reset">Вернуть исходные текст и место</button>` : ""),
            async onSave() {
                const title = dlg.querySelector('[name="title"]').value.trim(), desc = dlg.querySelector('[name="desc"]').value, set = { a: "save" };
                if (!title) throw new Error("Напишите название");
                if (title !== was.title) set.title = title;
                if (desc !== was.desc) set.desc = desc;
                if (Object.keys(set).length === 1) return;
                await send(m.id, set);
                say("Метка изменена — обновится у всех за минуту");
            }
        });
        dlg.querySelector('[name="title"]').value = was.title;
        dlg.querySelector('[name="desc"]').value = was.desc;
        const reset = dlg.querySelector(".me-reset");
        if (reset) reset.addEventListener("click", () => dlg.run(async () => { await send(m.id, { a: "reset" }); say("Исходные текст и место возвращены"); }));
    }

    const movePlace = m => MapExtras.pickPlace(m.id, {
        title: "Перенос метки", hint: "Нажмите на карте, куда поставить метку", action: "Перенести сюда",
        async onSave({ data }) {
            const p = "x" in data ? [data.x, data.y] : [data.lat, data.lng];
            try { await send(m.id, { a: "move", a1: p[0], b1: p[1] }); say("Метка перенесена — обновится у всех за минуту"); return true; } catch (e) { say(e.message); return false; }
        }
    });

    function changeShot(m, has) {
        let blob = null, url = "", point = null; // point — середина UID в долях кадра; null — обычное место игры
        const dlg = dialog({
            title: has ? "Сменить скриншот" : "Добавить скриншот", name: m.title, action: has ? "Заменить" : "Добавить",
            body: `<label class="us-drop"><input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"><span><b>Выбрать изображение</b><small>или вставить из буфера · PNG, JPG, WebP до 20 МБ</small></span></label>` +
                `<div class="us-shot" hidden><div class="us-frame"><img alt="Выбранный скриншот"><i hidden></i></div>` +
                `<label class="us-ok"><input type="checkbox"${UID_CORNER ? " checked" : ""}><span>Замазать UID. Нажмите на снимке, где он написан, — рамка встанет туда</span></label></div>` +
                `<p class="us-hint">Водяной знак добавится сам.${has ? " Прежний скриншот удалится." : ""}</p>`,
            async onSave() {
                if (!blob) throw new Error("Выберите изображение");
                if (hide.checked && !point && !UID_CORNER) throw new Error("Нажмите на снимке, где написан UID, или снимите галочку");
                const uid = !hide.checked ? "none" : point ? point.map(v => v.toFixed(4)).join(",") : "";
                await send(m.id, { a: "shot", uid, file: blob });
                say("Скриншот обновлён — появится у всех за минуту");
            }
        });
        const input = dlg.querySelector('input[type="file"]'), hide = dlg.querySelector('input[type="checkbox"]'), img = dlg.querySelector(".us-frame img"), box = dlg.querySelector(".us-frame i");
        // та же рамка, что посчитает shot_hide() на сервере
        function frame() {
            const W = img.naturalWidth, H = img.naturalHeight, s = Math.min(W / 1920, H / 1080);
            box.hidden = !W || !hide.checked || (!point && !UID_CORNER);
            if (box.hidden) return;
            const r = point ? [point[0] * W - 90 * s, point[1] * H - 20 * s, 180 * s, 40 * s] : [34 * s, H - 38 * s, 160 * s + (W - 1920 * s) / 2, 38 * s];
            box.style.cssText = `left:${r[0] / W * 100}%;top:${r[1] / H * 100}%;width:${r[2] / W * 100}%;height:${r[3] / H * 100}%`;
        }
        function setFile(f) {
            if (!f) return;
            if (!TYPES.includes(f.type)) return dlg.say("Подходят только PNG, JPG и WebP", true);
            if (f.size > MAX) return dlg.say("Файл больше 20 МБ — выберите поменьше", true);
            URL.revokeObjectURL(url);
            blob = f; point = null; url = URL.createObjectURL(f); img.src = url;
            dlg.querySelector(".us-shot").hidden = false;
            dlg.querySelector(".us-drop b").textContent = "Выбрать другое";
            dlg.say("");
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
        dlg.addEventListener("paste", e => setFile([...e.clipboardData.files][0]));
        dlg.addEventListener("close", () => URL.revokeObjectURL(url));
    }

    const removeMarker = m => dialog({
        title: "Удалить метку с сайта?", name: m.title, action: "Удалить", danger: true,
        body: `<p class="us-hint">Она пропадёт с карты у всех. Вернуть можно в меню «⋯» любой метки этой карты.</p>`,
        async onSave() { await send(m.id, { a: "delete" }); say("Метка удалена с сайта"); }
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
        const items = [["Изменить название и описание", () => editText(m)], ["Переместить метку", () => movePlace(m)],
            [has ? "Сменить скриншот" : "Добавить скриншот", () => changeShot(m, has)], ["Удалить с сайта", () => removeMarker(m), true]];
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

    window.MarkerEdits = { load, apply, fillMenu };
})();
