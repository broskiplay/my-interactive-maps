// Экран «Очередь правок» (/reports/), виден только автору: слева общий список сообщений и скриншотов, справа разбор.
// Данные — js/reports-source.js (Firestore) и js/shots-review.js (api/shots.php), вид элементов у них одинаковый.
// Заявки по одной метке (одного вида и состояния) собраны в одну карточку: все варианты видны сразу, выбранный — в рамке.
// Отмена: решение по сообщению пишется сразу, «Отменить» возвращает прежнее состояние обратной записью. Удаление и решения
// по скриншотам необратимы на сервере, поэтому уходят через HOLD мс (или сразу, если начали следующее действие или ушли со страницы).
(function () {
    "use strict";
    const CONFIG = {
        apiKey: "AIzaSyBZ29h18Z1k0gE4dAEca5JH8yePQgxhaII",
        authDomain: "broskiplaymaps.firebaseapp.com",
        projectId: "broskiplaymaps",
        appId: "1:418362476965:web:59ce4e677b1a0a84d7404c"
    };
    const HOLD = 7000;
    const TABS = { new: "Новые", work: "В работе", done: "Выполнено", declined: "Отказ", rejected: "Отклонённые", all: "Все" };
    const STATE = { new: "Новое", work: "В работе", done: "Выполнено", declined: "Отказ", rejected: "Отклонено" };
    const KINDS = { all: "Всё", move: "Переносы", error: "Ошибки", shot: "Скриншоты", marker: "Новые метки" };
    const KIND = { move: "Перенос", error: "Ошибка", shot: "Скриншот", marker: "Новая метка" };
    const PHRASES = ["Перенесено", "Название исправлено", "Метка добавлена", "Не подтвердилось"];
    const BUTTON = {
        acceptonly: "Принять выбранное, остальные отклонить", rejectall: "Отклонить все", doneall: "Выполнено у всех",
        accept: "Принять", reject: "Отклонить", done: "Выполнено", declined: "Отказ", work: "Снова в работу", renew: "Вернуть в новые",
        open: "Открыть на карте", skip: "Пропустить", remove: "Удалить", block: "Заблокировать игрока"
    };
    // Что можно сделать: main — крупные кнопки (клавиши A и D), more — остальные (на телефоне в меню «⋯»)
    const ACTIONS = {
        new: { main: ["accept", "reject"], more: ["open", "skip", "remove"] },
        work: { main: ["done", "declined"], more: ["open", "skip", "renew", "remove"] },
        done: { main: ["work"], more: ["open", "skip", "renew", "remove"] },
        declined: { main: ["work"], more: ["open", "skip", "renew", "remove"] },
        rejected: { main: ["accept"], more: ["open", "skip", "renew", "remove"] },
        shot: { main: ["accept", "reject"], more: ["open", "skip", "block"] },
        marker: { main: ["accept", "reject"], more: ["open", "skip", "block"] }
    };
    const DECISION = {   // действие с сообщением → новое состояние и подпись
        accept: ["work", "Принято, правка в работе"], reject: ["rejected", "Отклонено"], done: ["done", "Выполнено"],
        declined: ["declined", "Отказ записан в журнал"], work: ["work", "Снова в работе"], renew: ["new", "Возвращено в новые"]
    };

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const errText = e => e && e.message || String(e);
    const phone = matchMedia("(max-width: 860px)");
    const root = $("rq"), rows = $("rq-rows"), view = $("rq-view");

    let fb = null, catalog = null, source = null, shots = null, run = 0;
    let items = [], tab = "new", kind = "all", game = "", query = "", sel = "";   // sel — ключ карточки (группы заявок)
    let toast = null, held = null, frameTimer = 0;
    const drafts = new Map();   // ключ карточки → недописанный комментарий
    const picks = new Map();    // ключ карточки → ключ выбранного в ней варианта

    // ---------- каталог игр и карт ----------
    async function loadCatalog() {
        let games = [];
        try { games = (await (await fetch("/data/progress-maps.json")).json()).games; } catch (e) { /* без каталога покажем ключи игр */ }
        const by = new Map(games.map(g => [g.key, g]));
        const folder = g => g.maps[0].href.split("/")[1];
        return {
            title: k => by.has(k) ? by.get(k).title : k || "Неизвестная игра",
            place: (k, map) => { const g = by.get(k), m = g && g.maps.length > 1 && g.maps.find(x => x.id === map); return m ? m.name : g ? "" : map || ""; },
            byHref: href => { const g = games.find(x => folder(x) === href.split("/")[1]); return g ? g.key : ""; },
            art: k => by.has(k) ? "/" + folder(by.get(k)) + "/logo-card-720.webp" : ""
        };
    }

    // ---------- выборка ----------
    const inGame = it => !game || it.game === game;
    const inTab = it => tab === "all" || it.state.tab === tab;
    const inKind = it => kind === "all" || it.kind === kind;
    const found = it => !query || [it.title, it.marker, it.text, it.gameTitle, it.place].join("\n").toLowerCase().includes(query);
    // Карточка — заявки одного вида по одной метке в одном состоянии (у скриншотов карта не важна: сервер принимает один на метку)
    const gk = it => [it.kind, it.game, it.kind === "shot" ? "" : it.map, it.marker, it.state.tab].join("|");
    const count = list => new Set(list.map(gk)).size;
    function visible() {
        const by = new Map();
        items.filter(it => inGame(it) && inTab(it) && inKind(it) && found(it)).forEach(it => { const k = gk(it); if (!by.has(k)) by.set(k, []); by.get(k).push(it); });
        return [...by].map(([key, list]) => ({ key, items: list }));
    }
    const group = () => visible().find(g => g.key === sel);
    const chosen = g => g.items.find(x => x.key === picks.get(g.key)) || g.items[0];
    const isOpen = () => root.classList.contains("is-open");

    function when(d) {
        if (!d) return "";
        const min = Math.round((Date.now() - d) / 60000);
        if (min < 1) return "только что";
        if (min < 60) return min + " мин назад";
        if (min < 1440) return Math.round(min / 60) + " ч назад";
        return d.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    }
    const size = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " МБ" : Math.max(1, Math.round(n / 1024)) + " КБ";
    const kindName = it => it.replace ? "Замена изображения" : KIND[it.kind];
    const author = it => it.kind === "shot" ? "игрок " + it.uid.slice(0, 6) + " · " + size(it.bytes) : it.kind === "marker" ? "игрок " + it.uid.slice(0, 6) : it.uid ? "вошедший игрок" : "гость";
    const player = it => it.kind === "shot" || it.kind === "marker";   // заявки из api/shots.php: решения необратимы

    // ---------- отрисовка ----------
    const pill = (attr, key, name, n, on) => `<button type="button" class="rq-b" data-${attr}="${key}" aria-pressed="${on}">${name} <span>${n}</span></button>`;

    function renderFilters() {
        const pool = items.filter(inGame), inside = pool.filter(inTab);
        $("rq-tabs").innerHTML = Object.keys(TABS).map(k => pill("tab", k, TABS[k], k === "all" ? count(pool) : count(pool.filter(it => it.state.tab === k)), k === tab)).join("");
        $("rq-kinds").innerHTML = Object.keys(KINDS).map(k => pill("kind", k, KINDS[k], k === "all" ? count(inside) : count(inside.filter(it => it.kind === k)), k === kind)).join("");
        const keys = [...new Set(items.map(it => it.game))].sort((a, b) => catalog.title(a).localeCompare(catalog.title(b), "ru"));
        $("rq-game").hidden = keys.length < 2 && !game;
        $("rq-game").innerHTML = '<option value="">Все игры</option>' + keys.map(k => `<option value="${esc(k)}"${k === game ? " selected" : ""}>${esc(catalog.title(k))} (${count(items.filter(it => it.game === k && inTab(it)))})</option>`).join("");
    }

    function row(g) {
        const it = g.items[0], art = catalog.art(it.game);
        return `<button type="button" class="rq-row" data-key="${esc(g.key)}" data-kind="${it.kind}"${g.key === sel ? ' aria-current="true"' : ""}>` +
            `<span class="rq-thumb">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async">` : ""}</span>` +
            `<span class="rq-row-text"><span class="rq-row-head"><b class="rq-kind">${kindName(it)}${g.items.length > 1 ? " ×" + g.items.length : ""}</b><span>${esc(when(it.at))}</span></span>` +
            `<b class="rq-row-title">${esc(it.title)}</b><span class="rq-row-place">${esc([it.gameTitle, it.place].filter(Boolean).join(" · "))}${tab === "all" ? " · " + STATE[it.state.tab].toLowerCase() : ""}</span></span></button>`;
    }

    function renderList(list) {
        const focused = rows.contains(document.activeElement), top = rows.scrollTop;
        rows.innerHTML = list.map(row).join("") || `<p class="rq-empty">${query ? "Ничего не нашлось" : "Здесь всё разобрано"}</p>`;
        rows.scrollTop = top;
        const on = rows.querySelector('[aria-current="true"]');
        if (!on) return;
        if (!phone.matches) {   // прокручиваем только сам список, не страницу
            const a = on.getBoundingClientRect(), b = rows.getBoundingClientRect();
            if (a.top < b.top) rows.scrollTop -= b.top - a.top; else if (a.bottom > b.bottom) rows.scrollTop += a.bottom - b.bottom;
        }
        if (focused) on.focus({ preventScroll: true });
    }

    // Что можно сделать с карточкой: у нескольких вариантов добавляются действия «для всех»
    function actionsOf(g) {
        const it = g.items[0], base = ACTIONS[player(it) ? it.kind : it.state.tab], many = g.items.length > 1;
        let more = base.more;
        if (many && it.kind === "shot") more = ["open", "skip", "rejectall", "block"];
        else if (many && it.state.tab === "new") more = ["acceptonly", "rejectall"].concat(more);
        else if (many && it.state.tab === "work") more = ["doneall"].concat(more);
        return { main: base.main, more };
    }
    function button(act, i, main, it) {
        const key = main ? ["A", "D"][i] : act === "open" ? "M" : "";
        const cls = "rq-b rq-act-" + act + (main && !i ? " is-main" : "") + (/^(remove|block|rejectall)$/.test(act) ? " is-danger" : "");
        return act === "open"
            ? `<a class="${cls}" data-act="open" href="${esc(it.href)}" target="_blank" rel="noopener">${BUTTON.open} <kbd>M</kbd></a>`
            : `<button type="button" class="${cls}" data-act="${act}">${BUTTON[act]}${key ? ` <kbd>${key}</kbd>` : ""}</button>`;
    }

    // Варианты сообщений в карточке: у каждого свой текст и автор, выбранный — в рамке
    function variants(g, it) {
        return '<div class="rq-vars" role="group" aria-label="Варианты">' + g.items.map((x, i) =>
            `<button type="button" class="rq-var" data-pick="${esc(x.key)}" aria-pressed="${x.key === it.key}">` +
            `<span class="rq-var-head"><b>${i + 1}</b> ${esc([when(x.at), author(x)].filter(Boolean).join(" · "))}</span>` +
            (x.text ? `<span class="rq-var-text">${esc(x.text)}</span>` : "") +
            (x.kind === "move" ? `<span class="rq-sub">Сейчас: ${esc(x.was)}<br>Предлагает игрок: ${esc(x.now)}</span>` : "") + "</button>").join("") + "</div>";
    }

    // Предложение новой метки: автор может поправить текст (и название новой категории) до решения; место и значок — на карте выше, их правят после принятия
    function markerForm(it) {
        const e = it.edit || {}, v = (k, d) => esc(e[k] != null ? e[k] : d), sg = it.sg;
        const cat = sg.cat ? `<p class="rq-sub">Категория: ${esc(sg.catLabel || sg.cat)}</p>`
            : `<fieldset class="rq-cat"><legend>Новая категория игрока (значок и цвет видны на карте)</legend>` +
              `<label>Название<input class="rq-field" data-edit="cat_name" maxlength="60" value="${v("cat_name", sg.catName)}"></label>` +
              `<label>Группа в панели<input class="rq-field" data-edit="cat_group" maxlength="60" value="${v("cat_group", sg.catGroup)}"></label>` +
              `<label>Цвет<input class="rq-field" type="color" data-edit="cat_color" value="${v("cat_color", sg.catColor)}"></label></fieldset>`;
        return `<div class="rq-edit"><label>Название<input class="rq-field" data-edit="title" maxlength="200" value="${v("title", it.title)}"></label>` +
            `<label>Описание<textarea class="rq-field" data-edit="desc" rows="4" maxlength="20000">${v("desc", sg.desc)}</textarea></label>${cat}` +
            (sg.lvl ? `<p class="rq-sub">Уровень: ${esc(sg.lvlLabel || sg.lvl)}</p>` : "") +
            (it.shot ? '<figure class="rq-pic"><img alt="Скриншот игрока" hidden><button type="button" class="rq-b" data-reveal-pic disabled>Загрузка…</button></figure>' : '<p class="rq-sub">Скриншота нет.</p>') +
            '<p class="rq-sub">Место отмечено на карте выше. Поправить место или значок можно после принятия: «⋯» в окне метки.</p></div>';
    }
    // Скриншот предложения под формой: размыт, пока не нажать «Показать»
    function fillPic(it) {
        const box = view.querySelector(".rq-pic");
        if (!box) return;
        const img = box.querySelector("img"), btn = box.querySelector("button");
        shots.image(it).then(src => {
            if (!box.isConnected) return;
            img.src = src; img.hidden = false; btn.disabled = false;
            btn.textContent = box.classList.contains("is-clear") ? "Скрыть" : "Показать скриншот";
        }, e => { if (box.isConnected) btn.textContent = "Не загрузилось: " + errText(e); });
    }

    function details(g, it) {
        const many = g.items.length > 1, st = it.state, acts = actionsOf(g);
        const more = acts.more.filter(a => a !== "open" || it.href);
        return `<div class="rq-info"><p class="rq-meta"><b class="rq-kind">${kindName(it)}</b> ${esc([when(it.at), author(it)].filter(Boolean).join(" · "))}</p>` +
            `<h2>${esc(it.title)}</h2><p class="rq-sub">${esc([it.gameTitle, it.place, it.kind === "marker" ? "" : "id " + it.marker].filter(Boolean).join(" · "))}</p>` +
            (it.kind === "marker" ? markerForm(it) : "") +
            (it.replace ? `<p class="rq-sub">Игрок считает, что у метки неправильное изображение, и прислал своё. Сравните с тем, что на карте (M): «Принять» — прежнее изображение заменится этим.</p>` : "") +
            (it.text && !many ? `<p class="rq-text">${esc(it.text)}</p>` : "") +
            (it.kind === "move" && !many ? `<p class="rq-sub">Сейчас: ${esc(it.was)}<br>Предлагает игрок: ${esc(it.now)}</p>` : "") +
            (many && it.kind === "shot" ? `<p class="rq-sub">К этой метке скриншотов: ${g.items.length}. Выберите лучший в ленте под картинкой (клавиши ← → и 1–9): он будет принят, остальные удалятся.</p>` : "") +
            (many && it.kind !== "shot" ? `<p class="rq-sub">Сообщений по этой метке: ${g.items.length}. Выберите нужное — кнопки действуют на выбранное.</p>${variants(g, it)}` : "") +
            (st.tab === "work" ? `<div class="rq-note"><label for="rq-note">Комментарий в журнал исправлений</label><div class="rq-phrases">${PHRASES.map(p => `<button type="button" class="rq-b" data-phrase="${p}">${p}</button>`).join("")}</div>` +
                `<input class="rq-field" id="rq-note" maxlength="200" placeholder="Необязательно" autocomplete="off" value="${esc(drafts.get(g.key) || "")}"></div>` : "") +
            (st.tab !== "new" && st.tab !== "work" ? `<p class="rq-sub">${STATE[st.tab]}${st.note ? " · в журнале: " + esc(st.note) : ""}</p>` : "") + "</div>" +
            `<div class="rq-acts"><div class="rq-main">${acts.main.map((a, i) => button(a, i, true, it)).join("")}</div><div class="rq-more" id="rq-more">${more.map(a => button(a, 0, false, it)).join("")}</div></div>`;
    }

    // Скриншоты: крупно выбранный, под ним лента всех (если их несколько). Лента и картинка размыты, пока не нажать «Показать»
    function fillShots(box, g) {
        const many = g.items.length > 1, tok = box._tok = {}, srcs = new Map(), errs = new Map();
        box.classList.add("is-shot");
        box.innerHTML = '<div class="rq-big"><img alt="Скриншот игрока" hidden><button type="button" class="rq-b rq-reveal" data-reveal disabled>Загрузка…</button></div>' +
            (many ? '<div class="rq-strip">' + g.items.map((x, i) => `<button type="button" class="rq-shot" data-pick="${esc(x.key)}" aria-label="Скриншот ${i + 1} из ${g.items.length}"><img alt="" hidden><i>${i + 1}</i></button>`).join("") + "</div>" : "");
        const big = box.querySelector(".rq-big img"), btn = box.querySelector(".rq-reveal"), tiles = [...box.querySelectorAll(".rq-shot")];
        box._sync = key => {
            tiles.forEach(t => t.setAttribute("aria-pressed", String(t.dataset.pick === key)));
            const src = srcs.get(key);
            big.hidden = !src;
            if (src) big.src = src;
            btn.disabled = !src;
            btn.textContent = src ? (box.classList.contains("is-clear") ? "Скрыть" : "Показать скриншот") : errs.has(key) ? "Не загрузилось: " + errs.get(key) : "Загрузка…";
        };
        const now = () => box._tok === tok && box._sync(chosen(g).key);
        const get = x => shots.image(x).then(src => {
            srcs.set(x.key, src);
            const t = tiles.find(y => y.dataset.pick === x.key);
            if (t) { const im = t.querySelector("img"); im.src = src; im.hidden = false; }
            now();
        }, e => { errs.set(x.key, errText(e)); now(); });
        // сначала выбранный, остальные миниатюры — по одной: все разом тормозят и его
        const first = chosen(g);
        g.items.filter(x => x !== first).reduce((p, x) => p.then(() => box._tok === tok && get(x)), get(first));
        now();
    }

    function fillMedia(box, g, it) {
        clearTimeout(frameTimer);
        if (it.kind === "shot") { fillShots(box, g); return; }
        if (!it.href) { box.innerHTML = '<p class="rq-empty">Карту показать нельзя: в сообщении нет верной ссылки</p>'; return; }
        box.innerHTML = it.kind === "move" ? '<p class="rq-legend"><span class="is-was">Сейчас на карте</span><span class="is-now">Предлагает игрок</span></p>' : "";
        // настоящая карта игры без меню; пауза — чтобы при быстром листании не запускать каждую
        frameTimer = setTimeout(() => {
            const f = document.createElement("iframe");
            f.title = "Карта: " + it.title;
            f.src = it.href + "&embed=1";
            f.addEventListener("mouseleave", () => f.blur());   // после карты горячие клавиши снова у страницы
            box.prepend(f);
        }, 250);
    }

    // Что в верхней части справа: при смене выбранного варианта перерисовываем только то, что от него зависит
    const mediaKey = (g, it) => g.key + (it.kind === "shot" ? "|" + g.items.map(x => x.key).join() : it.kind === "move" ? "|" + it.key : "");

    function renderView(list) {
        const g = list.find(x => x.key === sel);
        view.classList.remove("is-menu");
        if (!g) {
            clearTimeout(frameTimer);
            view.dataset.key = view.dataset.media = "";
            view.innerHTML = `<p class="rq-empty">${list.length ? "Выберите правку в списке" : "Выберите другую вкладку: тут правок нет"}</p>`;
            return;
        }
        const it = chosen(g);
        if (view.dataset.key !== g.key) {
            view.dataset.key = g.key;
            view.dataset.media = "";
            view.dataset.kind = it.kind;
            view.innerHTML = '<div class="rq-head"><button type="button" class="rq-b rq-ico" data-close aria-label="Назад к списку"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><span class="rq-pos"></span>' +
                '<button type="button" class="rq-b rq-ico" data-menu aria-label="Другие действия" aria-expanded="false" aria-controls="rq-more"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg></button></div><div class="rq-media"></div><div class="rq-body"></div>';
            view.scrollTop = 0;
        }
        const box = view.querySelector(".rq-media"), mk = mediaKey(g, it);
        if (view.dataset.media !== mk) { view.dataset.media = mk; fillMedia(box, g, it); }
        if (box._sync) box._sync(it.key);
        view.querySelector(".rq-pos").textContent = list.includes(g) ? list.indexOf(g) + 1 + " из " + list.length : "";
        view.querySelector("[data-menu]").setAttribute("aria-expanded", "false");
        view.querySelector(".rq-body").innerHTML = details(g, it);
        if (it.kind === "marker" && it.shot) fillPic(it);
    }

    function render() {
        const list = visible();
        // на компьютере справа всегда что-то открыто; на телефоне — только то, что выбрали
        if (!list.some(g => g.key === sel)) sel = !phone.matches && list.length ? list[0].key : "";
        renderFilters();
        renderList(list);
        if (phone.matches && !sel && isOpen()) closeView();
        renderView(list);
    }

    // ---------- открыть и закрыть правку (на телефоне — отдельный экран с работающей кнопкой «Назад») ----------
    function openView(key) {
        sel = key;
        if (phone.matches && !isOpen()) {
            root.classList.add("is-open");
            document.documentElement.classList.add("rq-lock");
            history.pushState({ rq: true }, "");
            render();
            view.querySelector("[data-close]").focus({ preventScroll: true });
        } else render();
    }
    function hideView() {
        root.classList.remove("is-open");
        document.documentElement.classList.remove("rq-lock");
    }
    function closeView() {
        if (!isOpen()) return;
        hideView();
        history.back();
    }
    addEventListener("popstate", () => { if (isOpen()) { hideView(); sel = ""; render(); } });
    phone.addEventListener("change", () => { closeView(); if (catalog) render(); });

    function step(d) {
        const list = visible(), i = list.findIndex(g => g.key === sel), next = list[i + d];
        if (next) openView(next.key);
    }
    function pick(d, index) {   // выбрать вариант в открытой карточке: сдвиг d или номер index
        const g = group();
        if (!g || g.items.length < 2) return;
        const n = g.items.length, to = index != null ? index : (g.items.indexOf(chosen(g)) + d + n) % n;
        if (!g.items[to]) return;
        picks.set(g.key, g.items[to].key);
        renderView(visible());
    }

    // ---------- подпись с «Отменить» ----------
    function say(text, undo) {
        if (toast) clearTimeout(toast.timer);
        const box = $("rq-toast");
        toast = text ? { undo, timer: setTimeout(() => say(""), HOLD) } : null;
        box.hidden = !text;
        box.innerHTML = text ? `<span>${esc(text)}</span>${undo ? '<button type="button" class="rq-b" data-undo>Отменить <kbd>Z</kbd></button>' : ""}` : "";
    }
    function undo() {
        if (!toast || !toast.undo) return;
        const back = toast.undo;
        say("");
        back();
    }

    // ---------- решения ----------
    // Изменить список: если в карточке остались варианты — остаёмся в ней, иначе открываем следующую
    function advance(g, change) {
        const before = visible(), i = before.findIndex(x => x.key === g.key);
        change();
        const after = new Set(visible().map(x => x.key));
        const next = before.slice(i + 1).find(x => after.has(x.key)) || before.slice(0, Math.max(i, 0)).reverse().find(x => after.has(x.key));
        sel = after.has(g.key) ? g.key : next ? next.key : "";
        render();
    }
    function comeBack(it) {   // показать возвращённую правку, даже если её прячут фильтры
        if (!visible().some(g => g.items.includes(it))) { tab = it.state.tab; kind = "all"; game = ""; query = ""; $("rq-q").value = ""; }
        picks.set(gk(it), it.key);
        openView(gk(it));
    }
    const byTime = (a, b) => (b.at || 0) - (a.at || 0);

    function save(it, from, to) {
        it.saving = (it.saving || Promise.resolve()).catch(() => {}).then(() => source.save(it, from, to));
        it.saving.catch(e => {
            if (it.state === to) it.state = from;
            render();
            say("Не сохранилось: " + errText(e) + (/permission/i.test(errText(e)) ? " — проверьте правила Firestore для коллекции fixes" : ""));
        });
    }
    // pairs — пары [заявка, действие]: одно решение или сразу несколько («остальные отклонить», «у всех»)
    function decide(g, pairs, label) {
        flush();
        const moves = pairs.map(([it, act]) => {
            const next = DECISION[act][0], from = it.state, closed = next === "done" || next === "declined", logged = /^(work|done|declined)$/.test(from.tab);
            return { it, from, to: { tab: next, note: closed ? (drafts.get(g.key) || "").trim().slice(0, 200) : "", date: logged ? from.date : source.today() } };
        });
        advance(g, () => moves.forEach(m => { m.it.state = m.to; }));
        moves.forEach(m => save(m.it, m.from, m.to));
        say(label || DECISION[pairs[0][1]][1] + (moves.length > 1 ? ": " + moves.length : ""), () => {
            moves.forEach(m => { m.it.state = m.from; save(m.it, m.to, m.from); });
            comeBack(moves[0].it);
        });
    }

    // Необратимое: сначала убираем с экрана, на сервер отправляем позже
    function hold(g, gone, text, send) {
        flush();
        advance(g, () => { items = items.filter(x => !gone.includes(x)); });
        const restore = () => { items = items.concat(gone.filter(x => !items.some(y => y.key === x.key))).sort(byTime); };
        const mine = held = { send, restore, timer: setTimeout(flush, HOLD) };
        say(text, () => { if (held !== mine) return; clearTimeout(mine.timer); held = null; restore(); comeBack(gone[0]); });
    }
    function flush() {
        if (!held) return Promise.resolve();
        const h = held;
        held = null;
        clearTimeout(h.timer);
        if (toast && toast.undo) say("");
        sending++;
        return h.send().catch(e => {
            if (e.code === "gone" || e.code === "marker") load(); else { h.restore(); render(); }
            say("Не получилось: " + errText(e));
        }).finally(() => { sending--; });
    }
    // Запись Firestore живёт только в памяти страницы: при уходе, пока она не дошла, браузер спросит «Покинуть?» — за это время она уйдёт
    let sending = 0;
    addEventListener("beforeunload", e => { if (!held && !sending) return; flush(); e.preventDefault(); e.returnValue = ""; });
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });

    function shotAction(g, name) {
        const it = chosen(g);
        if (name === "accept") hold(g, g.items, g.items.length > 1 ? "Скриншот принят, остальные удалены: " + (g.items.length - 1) : it.replace ? "Изображение заменено" : "Скриншот принят", () => shots.send("accept", it));
        else if (name === "rejectall") hold(g, g.items, "Скриншоты отклонены: " + g.items.length, () => g.items.reduce((p, x) => p.then(() => shots.send("reject", x)), Promise.resolve()));
        else hold(g, [it], "Скриншот отклонён", () => shots.send("reject", it));
    }
    // Поля принятия предложения метки: что прислал игрок плюс правки автора из карточки
    function markerFields(it) {
        const e = it.edit || {}, sg = it.sg, f = { title: (e.title != null ? e.title : it.title).trim(), desc: e.desc != null ? e.desc : sg.desc, a1: sg.a, b1: sg.b };
        if (sg.lvl) f.lvl = sg.lvl;
        if (sg.cat) f.cat = sg.cat;
        else Object.assign(f, { cat_name: (e.cat_name != null ? e.cat_name : sg.catName).trim(), cat_group: (e.cat_group != null ? e.cat_group : sg.catGroup).trim(), cat_color: e.cat_color || sg.catColor, cat_icon: JSON.stringify(sg.catIcon) });
        return f;
    }
    function markerAction(it, g, name) {
        if (name !== "accept") { hold(g, [it], "Предложение отклонено", () => shots.send("reject", it)); return; }
        const f = markerFields(it);
        if (!f.title || (!f.cat && (!f.cat_name || !f.cat_group))) { say("Заполните название и категорию"); return; }
        hold(g, [it], "Метка добавлена на карту", () => shots.send("accept", it, f));
    }
    async function block(g, it) {
        if (!confirm("Заблокировать игрока? Он больше не сможет присылать скриншоты и предложения, всё, что он прислал, удалится.")) return;
        await flush();
        try {
            await shots.send("block", it);
            advance(g, () => { items = items.filter(x => !player(x) || x.uid !== it.uid); });
            say("Игрок заблокирован, его заявки удалены");
        } catch (e) { say("Не получилось: " + errText(e)); }
    }
    function act(name) {
        const g = group();
        if (!g) return;
        const it = chosen(g), others = g.items.filter(x => x !== it);
        if (name === "skip") step(1);
        else if (name === "open") { if (it.href) window.open(it.href, "_blank", "noopener"); }
        else if (name === "block") block(g, it);
        else if (name === "remove") hold(g, [it], "Сообщение удалено", () => source.remove(it));
        else if (it.kind === "shot") shotAction(g, name);
        else if (it.kind === "marker") markerAction(it, g, name);
        else if (name === "rejectall") decide(g, g.items.map(x => [x, "reject"]));
        else if (name === "doneall") decide(g, g.items.map(x => [x, "done"]));
        else if (name === "acceptonly") decide(g, [[it, "accept"]].concat(others.map(x => [x, "reject"])), "Принято выбранное, остальные отклонены: " + others.length);
        else decide(g, [[it, name]]);
    }

    function copyWork() {
        const list = items.filter(it => it.state.tab === "work" && inGame(it));
        if (!list.length) { say("Правок в работе нет"); return; }
        const text = list.map((it, i) => `${i + 1}. ${it.gameTitle} / ${it.map} / ${it.kind === "move" ? "перенос" : "ошибка"} / id ${it.marker} «${it.title}»` +
            (it.kind === "move" ? `\n   было: ${it.was}\n   стало: ${it.now}` : "") + (it.text ? "\n   " + it.text.replace(/\n/g, "\n   ") : "")).join("\n");
        navigator.clipboard.writeText(text).then(() => say("Скопировано правок: " + list.length), () => say("Не удалось скопировать"));
    }

    // ---------- события ----------
    $("rq-tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; kind = "all"; render(); $("rq-tabs").querySelector('[aria-pressed="true"]').focus(); } });
    $("rq-kinds").addEventListener("click", e => { const b = e.target.closest("[data-kind]"); if (b) { kind = b.dataset.kind; render(); $("rq-kinds").querySelector('[aria-pressed="true"]').focus(); } });
    $("rq-game").addEventListener("change", e => { game = e.target.value; render(); });
    $("rq-q").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); render(); });
    $("rq-copy").addEventListener("click", copyWork);
    $("rq-reload").addEventListener("click", () => flush().then(load));
    rows.addEventListener("click", e => { const b = e.target.closest("[data-key]"); if (b) openView(b.dataset.key); });
    $("rq-toast").addEventListener("click", e => { if (e.target.closest("[data-undo]")) undo(); });
    view.addEventListener("input", e => {
        if (e.target.id === "rq-note") drafts.set(sel, e.target.value);
        const k = e.target.dataset.edit, g = k && group();
        if (g) { const it = chosen(g); it.edit = Object.assign(it.edit || {}, { [k]: e.target.value }); }
    });
    view.addEventListener("click", e => {
        const b = e.target.closest("button, a");
        const menu = !!b && b.hasAttribute("data-menu") && !view.classList.contains("is-menu");
        view.classList.toggle("is-menu", menu);
        const dots = view.querySelector("[data-menu]");
        if (dots) dots.setAttribute("aria-expanded", String(menu));
        if (!b) return;
        if (b.hasAttribute("data-close")) closeView();
        else if (b.dataset.pick) { picks.set(sel, b.dataset.pick); renderView(visible()); }
        else if (b.dataset.phrase) { const n = $("rq-note"); n.value = b.dataset.phrase; drafts.set(sel, n.value); }
        else if (b.hasAttribute("data-reveal-pic")) b.textContent = b.closest(".rq-pic").classList.toggle("is-clear") ? "Скрыть" : "Показать скриншот";
        else if (b.hasAttribute("data-reveal")) b.textContent = view.querySelector(".rq-media").classList.toggle("is-clear") ? "Скрыть" : "Показать скриншот";
        else if (b.dataset.act && b.dataset.act !== "open") act(b.dataset.act);
    });
    // Клавиши по положению, а не по букве: работают и в русской раскладке
    document.addEventListener("keydown", e => {
        if ($("rq-app").hidden || e.ctrlKey || e.metaKey || e.altKey || e.repeat && !/^Arrow/.test(e.code)) return;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { if (e.key === "Escape") e.target.blur(); return; }
        const g = group(), main = g ? actionsOf(g).main : [];
        const todo = {
            KeyA: () => main[0] && act(main[0]), KeyD: () => main[1] && act(main[1]), KeyM: () => act("open"), KeyZ: undo,
            ArrowDown: () => step(1), ArrowUp: () => step(-1), ArrowLeft: () => pick(-1), ArrowRight: () => pick(1), Slash: () => $("rq-q").focus(), Escape: closeView
        }[e.code] || (/^Digit[1-9]$/.test(e.code) && (() => pick(0, +e.code.slice(5) - 1)));
        if (!todo) return;
        e.preventDefault();
        todo();
    });

    // ---------- загрузка и вход ----------
    function gate(html) {
        $("rq-gate").hidden = !html;
        $("rq-gate").innerHTML = html;
        $("rq-app").hidden = $("rq-tools").hidden = !!html;
        if (html && isOpen()) closeView();
    }
    function warn(text) {
        $("rq-warn").hidden = !text;
        $("rq-warn").textContent = text;
    }
    // Сообщения показываются сразу, скриншоты добавляются, когда ответит сервер (он ходит на Яндекс Диск и заметно медленнее)
    const isPic = x => x.kind === "shot" || x.kind === "marker";
    async function load() {
        const my = ++run, pics = shots.load();
        pics.catch(() => {});   // разбираем ниже, после сообщений
        let texts;
        try {
            texts = await source.load();
        } catch (e) {
            if (my !== run) return;
            const user = fb.auth().currentUser;
            gate(e.code === "permission-denied" || /permission/i.test(errText(e))
                ? `<p>У этого аккаунта нет доступа к очереди. Доступ задаётся правилами Firestore. Идентификатор аккаунта: <code>${esc(user ? user.uid : "—")}</code></p><button type="button" class="rq-b" data-auth="out">Выйти</button>`
                : `<p>Очередь не загрузилась: ${esc(errText(e))}</p><button type="button" class="rq-b is-main" data-auth="retry">Повторить</button>`);
            return;
        }
        if (my !== run) return;
        items = texts.items.concat(items.filter(isPic)).sort(byTime);   // при обновлении прежние скриншоты не пропадают
        warn("Скриншоты загружаются…");
        gate("");
        render();
        texts.synced.then(n => { if (n && my === run) say("Добавлено в журнал исправлений (в работе): " + n); },
            e => say("Журнал не обновился: " + errText(e) + " — проверьте правила Firestore для коллекции fixes"));
        try {
            const r = await pics;
            if (my !== run) return;
            warn(r.disk ? "" : "Нет доступа к Яндекс Диску: новые скриншоты не сохраняются. Скорее всего, истёк ключ доступа, его нужно выпустить заново.");
            items = items.filter(x => !isPic(x)).concat(r.items).sort(byTime);
        } catch (e) {
            if (my === run) warn("Скриншоты не загрузились: " + errText(e));
            return;
        }
        // перерисовка не должна сбивать набор заметки или поиска
        const el = document.activeElement, id = el && el.id, at = el && el.selectionStart;
        render();
        const next = id && $(id);
        if (next && next !== document.activeElement) {
            next.focus({ preventScroll: true });
            if (at != null) next.setSelectionRange(at, at);
        }
    }
    function onUser(user) {
        run++;
        if (shots) shots.free();
        items = [];
        shots = null;
        if (!user) {
            $("rq-warn").hidden = true;
            gate('<p>Войдите под аккаунтом автора, чтобы разобрать сообщения и скриншоты игроков.</p><button type="button" class="rq-b is-main" data-auth="in">Войти через Google</button>');
            return;
        }
        gate("<p>Загрузка…</p>");
        shots = window.ShotsReview.create(user, catalog);
        load();
    }
    $("rq-gate").addEventListener("click", e => {
        const b = e.target.closest("[data-auth]");
        if (!b) return;
        if (b.dataset.auth === "retry") load();
        else if (b.dataset.auth === "out") fb.auth().signOut();
        else fb.auth().signInWithPopup(new fb.auth.GoogleAuthProvider()).catch(err => { $("rq-gate").querySelector("p").textContent = "Вход не удался: " + errText(err); });
    });

    Promise.all([window.BPFirebase.load(), loadCatalog()]).then(([f, c]) => {
        fb = f;
        catalog = c;
        if (!fb.apps.length) fb.initializeApp(CONFIG);
        source = window.ReportsSource.create(fb.firestore(), catalog);
        fb.auth().onAuthStateChanged(onUser);
        if (window.BPAuth) window.BPAuth.warm();   // шапка слушает вход, даже если он выполнен кнопкой этой страницы
    }).catch(e => gate(`<p>Страница не загрузилась: ${esc(errText(e))}. Обновите её.</p>`));
})();
