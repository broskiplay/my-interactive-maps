// Экран «Очередь правок» (/reports/), виден только автору: слева общий список сообщений и скриншотов, справа разбор.
// Данные — js/reports-source.js (Firestore) и js/shots-review.js (api/shots.php), вид элементов у них одинаковый.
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
    const KINDS = { all: "Всё", move: "Переносы", error: "Ошибки", shot: "Скриншоты" };
    const KIND = { move: "Перенос", error: "Ошибка", shot: "Скриншот" };
    const PHRASES = ["Перенесено", "Название исправлено", "Метка добавлена", "Не подтвердилось"];
    const BUTTON = {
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
        shot: { main: ["accept", "reject"], more: ["open", "skip", "block"] }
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
    let items = [], tab = "new", kind = "all", game = "", query = "", sel = "";
    let toast = null, held = null, frameTimer = 0;
    const drafts = new Map();   // ключ → недописанный комментарий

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
    const visible = () => items.filter(it => inGame(it) && inTab(it) && inKind(it) && found(it));
    const current = () => items.find(it => it.key === sel);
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
    const author = it => it.kind === "shot" ? "игрок " + it.uid.slice(0, 6) + " · " + size(it.bytes) : it.uid ? "вошедший игрок" : "гость";

    // ---------- отрисовка ----------
    const pill = (attr, key, name, n, on) => `<button type="button" class="rq-b" data-${attr}="${key}" aria-pressed="${on}">${name} <span>${n}</span></button>`;

    function renderFilters() {
        const pool = items.filter(inGame), inside = pool.filter(inTab);
        $("rq-tabs").innerHTML = Object.keys(TABS).map(k => pill("tab", k, TABS[k], k === "all" ? pool.length : pool.filter(it => it.state.tab === k).length, k === tab)).join("");
        $("rq-kinds").innerHTML = Object.keys(KINDS).map(k => pill("kind", k, KINDS[k], k === "all" ? inside.length : inside.filter(it => it.kind === k).length, k === kind)).join("");
        const keys = [...new Set(items.map(it => it.game))].sort((a, b) => catalog.title(a).localeCompare(catalog.title(b), "ru"));
        $("rq-game").hidden = keys.length < 2 && !game;
        $("rq-game").innerHTML = '<option value="">Все игры</option>' + keys.map(k => `<option value="${esc(k)}"${k === game ? " selected" : ""}>${esc(catalog.title(k))} (${items.filter(it => it.game === k && inTab(it)).length})</option>`).join("");
    }

    function row(it) {
        const art = catalog.art(it.game);
        return `<button type="button" class="rq-row" data-key="${esc(it.key)}" data-kind="${it.kind}"${it.key === sel ? ' aria-current="true"' : ""}>` +
            `<span class="rq-thumb">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async">` : ""}</span>` +
            `<span class="rq-row-text"><span class="rq-row-head"><b class="rq-kind">${KIND[it.kind]}</b><span>${esc(when(it.at))}</span></span>` +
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

    const actionsOf = it => ACTIONS[it.kind === "shot" ? "shot" : it.state.tab];
    function button(act, i, main) {
        const key = main ? ["A", "D"][i] : act === "open" ? "M" : "";
        const cls = "rq-b rq-act-" + act + (main && !i ? " is-main" : "") + (act === "remove" || act === "block" ? " is-danger" : "");
        return act === "open"
            ? `<a class="${cls}" data-act="open" href="${esc(current().href)}" target="_blank" rel="noopener">${BUTTON.open} <kbd>M</kbd></a>`
            : `<button type="button" class="${cls}" data-act="${act}">${BUTTON[act]}${key ? ` <kbd>${key}</kbd>` : ""}</button>`;
    }

    function details(it) {
        const twins = it.kind === "shot" ? items.filter(x => x.kind === "shot" && x.game === it.game && x.marker === it.marker).length - 1 : 0;
        const st = it.state, acts = actionsOf(it);
        const more = acts.more.filter(a => a !== "open" || it.href);
        return `<div class="rq-info"><p class="rq-meta"><b class="rq-kind">${KIND[it.kind]}</b> ${esc([when(it.at), author(it)].filter(Boolean).join(" · "))}</p>` +
            `<h2>${esc(it.title)}</h2><p class="rq-sub">${esc([it.gameTitle, it.place, "id " + it.marker].filter(Boolean).join(" · "))}</p>` +
            (it.text ? `<p class="rq-text">${esc(it.text)}</p>` : "") +
            (it.kind === "move" ? `<p class="rq-sub">Сейчас: ${esc(it.was)}<br>Предлагает игрок: ${esc(it.now)}</p>` : "") +
            (twins > 0 ? `<p class="rq-sub">К этой метке есть ещё скриншоты: ${twins}. Примите лучший, остальные удалятся.</p>` : "") +
            (st.tab === "work" ? `<div class="rq-note"><label for="rq-note">Комментарий в журнал исправлений</label><div class="rq-phrases">${PHRASES.map(p => `<button type="button" class="rq-b" data-phrase="${p}">${p}</button>`).join("")}</div>` +
                `<input class="rq-field" id="rq-note" maxlength="200" placeholder="Необязательно" autocomplete="off" value="${esc(drafts.get(it.key) || "")}"></div>` : "") +
            (st.tab !== "new" && st.tab !== "work" ? `<p class="rq-sub">${STATE[st.tab]}${st.note ? " · в журнале: " + esc(st.note) : ""}</p>` : "") + "</div>" +
            `<div class="rq-acts"><div class="rq-main">${acts.main.map((a, i) => button(a, i, true)).join("")}</div><div class="rq-more" id="rq-more">${more.map(a => button(a, 0, false)).join("")}</div></div>`;
    }

    function fillMedia(box, it) {
        clearTimeout(frameTimer);
        if (it.kind === "shot") {
            box.innerHTML = '<img alt="Скриншот игрока" hidden><button type="button" class="rq-b rq-reveal" data-reveal disabled>Загрузка…</button>';
            const img = box.querySelector("img"), btn = box.querySelector("button");
            shots.image(it).then(src => { img.src = src; img.hidden = false; btn.disabled = false; btn.textContent = "Показать скриншот"; },
                e => { btn.textContent = "Не загрузилось: " + errText(e); });
            return;
        }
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

    function renderView(list) {
        const it = current();
        view.classList.remove("is-menu");
        if (!it) {
            clearTimeout(frameTimer);
            view.dataset.key = "";
            view.innerHTML = `<p class="rq-empty">${list.length ? "Выберите правку в списке" : "Выберите другую вкладку: тут правок нет"}</p>`;
            return;
        }
        if (view.dataset.key !== it.key) {
            view.dataset.key = it.key;
            view.dataset.kind = it.kind;
            view.innerHTML = '<div class="rq-head"><button type="button" class="rq-b rq-ico" data-close aria-label="Назад к списку"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><span class="rq-pos"></span>' +
                '<button type="button" class="rq-b rq-ico" data-menu aria-label="Другие действия" aria-expanded="false" aria-controls="rq-more"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg></button></div><div class="rq-media"></div><div class="rq-body"></div>';
            view.scrollTop = 0;
            fillMedia(view.querySelector(".rq-media"), it);
        }
        view.querySelector(".rq-pos").textContent = list.includes(it) ? list.indexOf(it) + 1 + " из " + list.length : "";
        view.querySelector("[data-menu]").setAttribute("aria-expanded", "false");
        view.querySelector(".rq-body").innerHTML = details(it);
    }

    function render() {
        const list = visible();
        // на компьютере справа всегда что-то открыто; на телефоне — только то, что выбрали
        if (!list.some(it => it.key === sel)) sel = !phone.matches && list.length ? list[0].key : "";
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
        const list = visible(), i = list.findIndex(it => it.key === sel), next = list[i + d];
        if (next) openView(next.key);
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
    // Изменить список и сразу открыть следующую правку
    function advance(it, change) {
        const before = visible(), i = before.indexOf(it);
        change();
        const after = new Set(visible());
        const next = before.slice(i + 1).find(x => after.has(x)) || before.slice(0, Math.max(i, 0)).reverse().find(x => after.has(x));
        sel = next ? next.key : after.has(it) ? it.key : "";
        render();
    }
    function comeBack(it) {   // показать возвращённую правку, даже если её прячут фильтры
        if (!visible().includes(it)) { tab = it.state.tab; kind = "all"; game = ""; query = ""; $("rq-q").value = ""; }
        openView(it.key);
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
    function decide(it, act) {
        flush();
        const [next, text] = DECISION[act], from = it.state;
        const closed = next === "done" || next === "declined", logged = /^(work|done|declined)$/.test(from.tab);
        const to = { tab: next, note: closed ? (drafts.get(it.key) || "").trim().slice(0, 200) : "", date: logged ? from.date : source.today() };
        advance(it, () => { it.state = to; });
        save(it, from, to);
        say(text, () => { it.state = from; save(it, to, from); comeBack(it); });
    }

    // Необратимое: сначала убираем с экрана, на сервер отправляем позже
    function hold(it, gone, text, send) {
        flush();
        advance(it, () => { items = items.filter(x => !gone.includes(x)); });
        const restore = () => { items = items.concat(gone.filter(x => !items.some(y => y.key === x.key))).sort(byTime); };
        const mine = held = { send, restore, timer: setTimeout(flush, HOLD) };
        say(text, () => { if (held !== mine) return; clearTimeout(mine.timer); held = null; restore(); comeBack(it); });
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

    function shotAction(it, act) {
        const same = x => x.kind === "shot" && (act === "accept" ? x.game === it.game && x.marker === it.marker : x.key === it.key);
        hold(it, items.filter(same), act === "accept" ? "Скриншот принят" : "Скриншот отклонён", () => shots.send(act, it));
    }
    async function block(it) {
        if (!confirm("Заблокировать игрока? Он больше не сможет присылать скриншоты, все его файлы в очереди удалятся.")) return;
        await flush();
        try {
            await shots.send("block", it);
            advance(it, () => { items = items.filter(x => x.kind !== "shot" || x.uid !== it.uid); });
            say("Игрок заблокирован, его скриншоты удалены");
        } catch (e) { say("Не получилось: " + errText(e)); }
    }
    function act(name) {
        const it = current();
        if (!it) return;
        if (name === "skip") step(1);
        else if (name === "open") { if (it.href) window.open(it.href, "_blank", "noopener"); }
        else if (name === "block") block(it);
        else if (name === "remove") hold(it, [it], "Сообщение удалено", () => source.remove(it));
        else if (it.kind === "shot") shotAction(it, name);
        else decide(it, name);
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
    view.addEventListener("input", e => { if (e.target.id === "rq-note") drafts.set(sel, e.target.value); });
    view.addEventListener("click", e => {
        const b = e.target.closest("button, a");
        const menu = !!b && b.hasAttribute("data-menu") && !view.classList.contains("is-menu");
        view.classList.toggle("is-menu", menu);
        const dots = view.querySelector("[data-menu]");
        if (dots) dots.setAttribute("aria-expanded", String(menu));
        if (!b) return;
        if (b.hasAttribute("data-close")) closeView();
        else if (b.dataset.phrase) { const n = $("rq-note"); n.value = b.dataset.phrase; drafts.set(sel, n.value); }
        else if (b.hasAttribute("data-reveal")) b.textContent = b.parentNode.classList.toggle("is-clear") ? "Скрыть" : "Показать скриншот";
        else if (b.dataset.act && b.dataset.act !== "open") act(b.dataset.act);
    });
    // Клавиши по положению, а не по букве: работают и в русской раскладке
    document.addEventListener("keydown", e => {
        if ($("rq-app").hidden || e.ctrlKey || e.metaKey || e.altKey || e.repeat && !/^Arrow/.test(e.code)) return;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { if (e.key === "Escape") e.target.blur(); return; }
        const it = current(), main = it ? actionsOf(it).main : [];
        const todo = {
            KeyA: () => main[0] && act(main[0]), KeyD: () => main[1] && act(main[1]), KeyM: () => act("open"), KeyZ: undo,
            ArrowDown: () => step(1), ArrowUp: () => step(-1), Slash: () => $("rq-q").focus(), Escape: closeView
        }[e.code];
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
    async function load() {
        const my = ++run, [texts, pics] = await Promise.allSettled([source.load(), shots.load()]);
        if (my !== run) return;
        if (texts.status === "rejected") {
            const e = texts.reason, user = fb.auth().currentUser;
            gate(e.code === "permission-denied" || /permission/i.test(errText(e))
                ? `<p>У этого аккаунта нет доступа к очереди. Доступ задаётся правилами Firestore. Идентификатор аккаунта: <code>${esc(user ? user.uid : "—")}</code></p><button type="button" class="rq-b" data-auth="out">Выйти</button>`
                : `<p>Очередь не загрузилась: ${esc(errText(e))}</p><button type="button" class="rq-b is-main" data-auth="retry">Повторить</button>`);
            return;
        }
        const lost = pics.status === "rejected";
        const warn = lost ? "Скриншоты не загрузились: " + errText(pics.reason)
            : pics.value.disk ? "" : "Нет доступа к Яндекс Диску: новые скриншоты не сохраняются. Скорее всего, истёк ключ доступа, его нужно выпустить заново.";
        $("rq-warn").hidden = !warn;
        $("rq-warn").textContent = warn;
        items = texts.value.items.concat(lost ? [] : pics.value.items).sort(byTime);
        gate("");
        render();
        texts.value.synced.then(n => { if (n && my === run) say("Добавлено в журнал исправлений (в работе): " + n); },
            e => say("Журнал не обновился: " + errText(e) + " — проверьте правила Firestore для коллекции fixes"));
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
