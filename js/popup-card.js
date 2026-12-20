// Игровая карточка метки. Заголовок и снимки общие для всех вкладок.
// Вид — css/popup-card.css, размер и место на экране — js/bp-map.js (класс окна bp-card-wrap: на смартфоне окно прижато к низу).
//
// Подключение: popupHtml(m) возвращает PopupCard.html({...}), окно открывается с className "<pfx>-popup-wrap bp-card-wrap".
// Нажатия обрабатывает сама карта по прежним классам: .<pfx>-done-btn, .<pfx>-del-btn, .<pfx>-popup-img, [data-copy];
// «Сообщить об ошибке» и «Неточное место?» добавляет в подвал js/report-marker.js, правку в меню «⋯» для автора — js/marker-edits.js.
(function () {
    "use strict";
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    const ICON = {
        check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
        link: svg('<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
        zoom: svg('<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'),
        down: svg('<path d="M6 9.5l6 6 6-6"/>'),
        more: svg('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>')
    };
    let expandedId = null; // метка, у которой раскрыт текст: отметка «Найдено» перерисовывает окно, и он не должен сворачиваться

    // «Сейфы» и «Сейф», «Монеты душ» и «Монета души» — одно и то же слово: слова совпадают с точностью до окончания
    const words = s => String(s || "").toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}+]+/gu) || [];
    function sameWord(a, b) {
        const short = Math.min(a.length, b.length);
        let i = 0;
        while (i < short && a[i] === b[i]) i++;
        return a === b || (!/\d/.test(a + b) && i >= Math.max(3, short - 2) && Math.abs(a.length - b.length) <= 2);
    }
    function sameName(a, b) {
        const x = words(a), y = words(b);
        return x.length > 0 && x.length === y.length && x.every((w, i) => sameWord(w, y[i]));
    }

    // Отделяем только явно подписанный список. Вложенные списки и ссылки сохраняются.
    function sections(text, loot) {
        if (loot || !text || !/<b>(Лут|Добыча):?<\/b>/i.test(text)) return { text, loot };
        const box = document.createElement("template");
        box.innerHTML = text;
        for (const heading of box.content.querySelectorAll("p")) {
            const list = heading.nextElementSibling;
            if (!/^(Лут|Добыча):?$/i.test(heading.textContent.trim()) || !list?.matches("ul, ol")) continue;
            heading.remove();
            list.remove();
            return { text: box.innerHTML.trim(), loot: list.outerHTML };
        }
        return { text, loot };
    }

    function panels(description, loot, note) {
        const items = [["description", "Описание", description], ["loot", "Добыча", loot], ["note", "Заметка", note]]
            .filter(item => item[2]);
        if (!items.length) return "";
        if (items.length === 1 && note) return `<div class="bp-card-panel">${note}</div>`;
        const active = items[0][0];
        const tabs = items.map(([key, label]) =>
            `<button type="button" data-section="${key}" aria-pressed="${key === active}">${label}</button>`).join("");
        return `<div class="bp-card-tabs">${tabs}</div>` + items.map(([key, , content]) =>
            `<div class="bp-card-panel" data-panel="${key}"${key === active ? "" : " hidden"}>${content}</div>`).join("");
    }

    function selectSection(button) {
        const card = button.closest(".bp-card");
        const key = button.dataset.section;
        card.querySelectorAll("[data-section]").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
        card.querySelectorAll("[data-panel]").forEach(p => p.hidden = p.dataset.panel !== key);
        refit();
    }

    // Значок в окне один и название одно: повтор категории, района или описания с названием не показываем.
    // pfx — префикс классов игры; cat: { name, color, icon } (icon — готовый HTML); pic — картинка предмета вместо значка категории (HTML);
    // title — название текстом, titleHtml — то же со ссылкой; sub — строка под ним (район, карта, название в оригинале); tags — бирки (HTML);
    // shots — адреса снимков; text — описание (HTML), длинное сворачивается; loot — добыча; extra — HTML под вкладками; links — ссылки на базу и кнопки (HTML);
    // marks — MapExtras.marks().html(id); doneText — подпись главной кнопки; own — своя метка игрока
    function html({ pfx, id, cat, pic, title, titleHtml, sub, tags, shots = [], text, loot, extra, links, marks, done, doneText = "Найдено", own }) {
        const open = expandedId === String(id), mid = esc(id);
        // на снимке картинка уже есть — значок маленький; без снимка он крупный, вместо категории — рисунок предмета, если есть
        const icon = shots.length ? `<span class="bp-card-icon" style="--c:${esc(cat.color)}">${cat.icon}</span>`
            : `<span class="bp-card-pic${pic ? "" : " is-cat"}" style="--c:${esc(cat.color)}">${pic || cat.icon}</span>`;
        if (sub && sameName(sub.slice(sub.indexOf(": ") + 1), title)) sub = "";
        const plain = text && text.replace(/<[^>]*>/g, " ").trim();
        if (plain && !/<(img|a)\b/.test(text) && words(plain).join(" ") === words(title).join(" ")) text = "";
        const head = `<div class="bp-card-head"><h3>${titleHtml || esc(title)}</h3>${sub ? `<div class="bp-card-sub">${esc(sub)}</div>` : ""}</div>`;
        ({ text, loot } = sections(text, loot));
        const description = text ? `<div class="${pfx}-desc bp-card-text${open ? "" : " is-clamped"}">${text}</div>` +
                `<button type="button" class="bp-card-expand" data-expand="${mid}" aria-expanded="${open}"><span>${open ? "Свернуть" : "Читать полностью"}</span>${ICON.down}</button>` : "";
        const label = done || doneText !== "Найдено" ? doneText : "Отметить найденным";
        return `<div class="${pfx}-popup bp-card bp-pop-root">` +
            `<button type="button" class="bp-card-btn bp-card-link" data-copy="${mid}" aria-label="Скопировать ссылку на метку" title="Скопировать ссылку на метку">${ICON.link}</button>` +
            `<div class="bp-pop-body">` +
            (sameName(cat.name, title) ? `<div class="bp-card-cat">${icon}${head}</div>` : `<div class="bp-card-cat">${icon}<span class="bp-card-category">${esc(cat.name)}</span></div>${head}`) +
            (tags ? `<div class="bp-card-tags">${tags}</div>` : "") +
            (shots.length ? `<div class="bp-card-media"><div class="bp-card-shots">${shots.map(s =>
                `<img class="${pfx}-popup-img bp-card-img" src="${esc(s)}" data-full="${esc(s)}" referrerpolicy="no-referrer" alt="Снимок места: ${esc(title)}" title="Открыть снимок" onerror="this.remove()">`).join("")}</div>` +
                `<button type="button" class="bp-card-btn bp-card-zoom" aria-label="Открыть снимок" title="Открыть снимок">${ICON.zoom}</button></div>` : "") +
            panels(description, loot, marks?.note) +
            (extra || "") + (links ? `<div class="bp-card-links">${links}</div>` : "") + `</div>` +
            `<div class="bp-pop-foot"><button type="button" class="${pfx}-done-btn bp-card-done${done ? " is-done" : ""}" data-id="${mid}" aria-pressed="${!!done}" title="${done ? "Снять отметку" : "Отметить: " + doneText.toLowerCase()}">${ICON.check}<span>${esc(label)}</span></button>` +
            (marks ? `<div class="bp-marks">${marks.flags}</div>` : "") +
            `<button type="button" class="bp-card-btn bp-card-more"${own || window.BPOwner ? "" : " hidden"} aria-label="Ещё" title="Ещё" aria-expanded="false">${ICON.more}</button>` +
            `<div class="bp-card-menu" hidden>${own ? `<button type="button" class="${pfx}-del-btn" data-id="${mid}">Удалить свою метку</button>` : ""}</div></div></div>`;
    }

    const refit = () => { if (window.MapExtras) MapExtras.fitPopup(); };

    // Название рядом со значком и кнопками: длинное слово («Представление») не рвём, а уменьшаем шрифт
    function fitTitle(h) {
        const before = h.style.fontSize;
        h.style.fontSize = "";
        h.style.overflowWrap = "normal";
        let size = 21;
        while (h.scrollWidth > h.clientWidth && size > 15) h.style.fontSize = --size + "px";
        h.classList.toggle("is-hyphen", h.scrollWidth > h.clientWidth);
        h.style.overflowWrap = "";
        if (h.style.fontSize !== before) refit();
    }
    // сразу после вставки ширина окна и шрифт игры могут быть ещё не готовы — меряем и после них
    function watchTitle(h) {
        h.dataset.measured = "1";
        const fit = () => { if (h.isConnected) fitTitle(h); };
        fit();
        requestAnimationFrame(fit);
        if (document.fonts) document.fonts.ready.then(fit);
    }

    // Короткому описанию «Читать полностью» не нужно: кнопка ради одной строки только мешает
    function measure() {
        document.querySelectorAll(".bp-card-cat h3:not([data-measured])").forEach(watchTitle);
        document.querySelectorAll(".bp-card-text:not([data-measured])").forEach(t => {
            t.dataset.measured = "1";
            if (!t.classList.contains("is-clamped")) return;
            const line = parseFloat(getComputedStyle(t).lineHeight) || 24;
            if (t.scrollHeight - t.clientHeight > line * 1.2) return;
            t.classList.remove("is-clamped");
            t.nextElementSibling.remove();
            refit();
        });
    }
    new MutationObserver(measure).observe(document.body, { childList: true, subtree: true });

    // меню раскрывается вверх от кнопок; если сверху не хватает карты — опускаем его на недостающее
    function keepInMap(menu) {
        menu.style.bottom = menu.style.maxHeight = "";
        const card = menu.closest(".bp-card");
        const bounds = card.scrollHeight > card.clientHeight ? card : menu.closest(".leaflet-container");
        const map = bounds.getBoundingClientRect();
        menu.style.maxHeight = map.height - 16 + "px";
        const over = map.top + 8 - menu.getBoundingClientRect().top;
        if (over > 0) menu.style.bottom = parseFloat(getComputedStyle(menu).bottom) - over + "px";
    }

    function setMenu(open) {
        const btn = document.querySelector(".bp-card-more"), menu = document.querySelector(".bp-card-menu");
        if (!btn || menu.hidden === !open) return false;
        if (open && window.MarkerEdits) MarkerEdits.fillMenu(menu, menu.parentElement.querySelector(".bp-card-done").dataset.id);
        menu.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        if (open) keepInMap(menu);
        const first = menu.querySelector("button");
        if (open && first) first.focus({ preventScroll: true });
        return true;
    }

    document.addEventListener("bp:owner", () => {
        const more = document.querySelector(".bp-card-more");
        if (more) { more.hidden = false; refit(); }
    });

    document.addEventListener("click", e => {
        const more = e.target.closest(".bp-card-more");
        if (more) { setMenu(more.getAttribute("aria-expanded") !== "true"); return; }
        setMenu(false);
        const tab = e.target.closest(".bp-card-tabs button");
        if (tab) {
            selectSection(tab);
            if (tab.dataset.section === "note") {
                const panel = tab.closest(".bp-card").querySelector('[data-panel="note"]');
                panel.querySelector(".bp-note-add")?.click();
                panel.querySelector("textarea")?.focus();
            }
            return;
        }
        // Горячая клавиша N вызывает кнопку редактора даже из другой вкладки.
        const note = e.target.closest('[data-panel="note"][hidden]');
        if (note) selectSection(note.closest(".bp-card").querySelector('[data-section="note"]'));
        const zoom = e.target.closest(".bp-card-zoom");
        if (zoom) {
            const row = zoom.parentElement.querySelector(".bp-card-shots"), imgs = row.children;
            // открываем тот снимок, который сейчас пролистан на вид
            const at = [...imgs].findIndex(i => i.offsetLeft + i.offsetWidth / 2 > row.scrollLeft);
            if (imgs.length) imgs[Math.max(0, at)].click();
            return;
        }
        const exp = e.target.closest(".bp-card-expand");
        if (exp) {
            const open = exp.getAttribute("aria-expanded") !== "true";
            expandedId = open ? exp.dataset.expand : null;
            exp.setAttribute("aria-expanded", String(open));
            exp.firstElementChild.textContent = open ? "Свернуть" : "Читать полностью";
            exp.previousElementSibling.classList.toggle("is-clamped", !open);
            refit();
        }
    });
    // Escape сначала закрывает меню «⋯», а уже потом — окно метки (js/map-extras.js)
    document.addEventListener("keydown", e => {
        if (e.key !== "Escape" || !setMenu(false)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        document.querySelector(".bp-card-more").focus({ preventScroll: true });
    }, true);

    window.PopupCard = { html };
})();
