// Скриншоты игроков: кнопка «Добавить скриншот» в окне метки без изображения, форма отправки и уже принятые снимки.
// Сервер — api/shots.php (очередь на Яндекс Диске, проверка автором на /reports/). Вид — css/user-shots.css.
//
// Подключение в app.js карты (game — папка игры без «-map»; список карт сервер берёт из data/progress-maps.json):
//   const userShots = UserShots.init({ game: "silver-palace", marker: id => метка, refresh: m => markerStack.refresh(m), toast });
//   shots: свои снимки метки, а если их нет — userShots.of(m.id);  extra: … + userShots.slot(m, естьСнимки)
// Если сервер не отвечает (GitHub Pages, нет сети), кнопки просто нет.
(function () {
    "use strict";
    const API = "/api/shots.php", MAX = 20 * 1024 * 1024, TYPES = ["image/png", "image/jpeg", "image/webp"];
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const CAMERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg>';

    function init({ game, marker, refresh, toast }) {
        let shots = null;          // id метки → адрес принятого скриншота; null — сервер недоступен, кнопок нет
        let pending = new Set();   // метки, к которым этот игрок уже прислал скриншот
        let blocked = false, user = null, opened = null; // opened — метка в открытом окне
        const withImage = new Map(); // id метки → есть ли у неё изображение в окне (slot): только такие можно заменить
        const authListeners = [];

        async function call(data, onProgress) {
            const body = new FormData();
            Object.entries(Object.assign({ g: game, token: await user.getIdToken() }, data)).forEach(([k, v]) => body.append(k, v));
            // XMLHttpRequest — ради хода загрузки: у fetch его нет
            return new Promise((resolve, reject) => {
                const x = new XMLHttpRequest();
                x.open("POST", API);
                x.responseType = "json";
                x.timeout = 180000;
                if (onProgress) x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
                x.onload = () => x.status === 200 && x.response ? resolve(x.response) : reject(Object.assign(new Error(x.response && x.response.text || "Сервер не ответил, попробуйте позже"), { code: x.response && x.response.error }));
                x.onerror = x.ontimeout = () => reject(new Error("Нет связи с сервером, попробуйте ещё раз"));
                x.send(body);
            });
        }

        const redraw = () => { if (opened) refresh(opened); };

        async function loadMine() {
            const who = user;
            pending = new Set(); blocked = false;
            if (who) {
                try {
                    const r = await call({ a: "mine" });
                    if (user !== who) return;
                    pending = new Set(r.pending.map(String)); blocked = r.blocked;
                } catch (e) { /* статус не узнали — повторную отправку отклонит сервер */ }
            }
            redraw();
        }

        // Входом на карте управляет её app.js (кнопка в шапке), здесь только слушаем, кто вошёл
        function watchAuth() {
            let tries = 0;
            (function wait() {
                const fb = window.firebase;
                if (fb && fb.apps && fb.apps.length && typeof fb.auth === "function") {
                    fb.auth().onAuthStateChanged(u => { user = u; loadMine(); authListeners.forEach(fn => fn()); });
                } else if (++tries < 600) setTimeout(wait, tries < 60 ? 500 : 2000);
            })();
        }

        // обычно — из снимка, который карта и так загружает (js/marker-edits.js); сервер спрашиваем, только если снимка нет
        (window.MarkerEdits ? MarkerEdits.shots() : Promise.resolve(null))
            .then(list => list ? { shots: list } : fetch(`${API}?g=${encodeURIComponent(game)}`, { credentials: "omit" }).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))))
            .then(r => { if (!r.shots) return; shots = r.shots; watchAuth(); redraw(); })
            .catch(() => { /* сервера нет — карта работает без кнопки */ });

        function openForm(m) {
            const dlg = document.createElement("dialog");
            dlg.className = "us-dlg";
            dlg.setAttribute("aria-labelledby", "us-title");
            dlg.innerHTML = `<form method="dialog" class="us-form"><h2 id="us-title">Скриншот к метке</h2><p class="us-marker">${esc(m.title || "Без названия")}</p>` +
                `<p class="us-hint">Покажите место и ориентиры вокруг, без личных данных и чужих водяных знаков.</p>` +
                `<div class="us-guest"><p>Чтобы отправить скриншот, войдите через Google.</p><button type="button" class="us-btn is-main us-login">Войти через Google</button></div>` +
                `<div class="us-fields"><label class="us-drop"><input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"><img alt="Выбранный скриншот" hidden><span>${CAMERA}<b>Выбрать изображение</b><small>PNG, JPG, JPEG или WebP, до 20 МБ</small></span></label>` +
                `<label class="us-ok"><input type="checkbox"><span>Это мой скриншот, разрешаю опубликовать его на сайте. <a href="/privacy.html#screenshots" target="_blank" rel="noopener">Как он хранится</a></span></label></div>` +
                `<p class="us-msg" role="status" aria-live="polite"></p>` +
                `<div class="us-actions"><button type="button" class="us-btn us-cancel">Отмена</button><button type="button" class="us-btn is-main us-send" disabled>Отправить на проверку</button></div></form>`;
            document.body.appendChild(dlg);
            const $ = s => dlg.querySelector(s);
            const input = $('input[type="file"]'), ok = $('input[type="checkbox"]'), img = $(".us-drop img"), send = $(".us-send"), msg = $(".us-msg");
            let file = null, busy = false, preview = "", editBtn = null;
            const say = (text, bad) => { msg.textContent = text; msg.classList.toggle("is-bad", !!bad); };
            const update = () => {
                $(".us-guest").hidden = !!user;
                $(".us-fields").hidden = send.hidden = !user;
                send.disabled = busy || !file || !ok.checked || blocked;
                input.disabled = ok.disabled = editBtn.disabled = busy || blocked;
                editBtn.hidden = !file;
                if (user && blocked) say("Отправка скриншотов для вашего аккаунта закрыта", true);
            };
            const setFile = f => {
                if (preview) URL.revokeObjectURL(preview);
                file = null; preview = ""; img.hidden = true; say("");
                $(".us-drop b").textContent = "Выбрать изображение";
                if (f && !TYPES.includes(f.type)) say("Подходят только PNG, JPG, JPEG и WebP", true);
                else if (f && f.size > MAX) say("Файл больше 20 МБ — выберите поменьше", true);
                else if (f) { file = f; preview = URL.createObjectURL(f); img.src = preview; img.hidden = false; $(".us-drop b").textContent = "Выбрать другое"; }
                update();
            };
            img.onerror = () => { if (file) { setFile(null); say("Файл не открывается как изображение", true); } };
            input.addEventListener("change", () => setFile(input.files[0]));
            paste(input, setFile, text => say(text, true));
            editBtn = editButton(input.closest("label"), input, () => file, setFile, text => say(text, true));
            ok.addEventListener("change", update);
            // горячие клавиши карты не должны срабатывать, пока открыта форма
            dlg.addEventListener("keydown", e => e.stopPropagation());
            dlg.addEventListener("cancel", e => { if (busy) e.preventDefault(); });
            $(".us-form").addEventListener("submit", e => e.preventDefault());
            $(".us-cancel").addEventListener("click", () => dlg.close());

            const authBtn = document.getElementById("auth-btn");
            if (!user && authBtn) authBtn.dispatchEvent(new Event("pointerenter")); // карта заранее загрузит Firebase: окно входа откроется сразу
            $(".us-login").addEventListener("click", () => { if (!user && authBtn) authBtn.click(); });
            authListeners.push(update);
            dlg.addEventListener("close", () => { authListeners.splice(authListeners.indexOf(update), 1); if (preview) URL.revokeObjectURL(preview); dlg.remove(); });

            send.addEventListener("click", async () => {
                if (send.disabled) return;
                busy = true; update();
                $(".us-cancel").disabled = true;
                say("Отправка…");
                try {
                    await call({ a: "send", marker: m.id, ok: "1", file }, p => say(p < 1 ? `Отправка… ${Math.round(p * 100)}%` : "Сохраняем…"));
                    pending.add(String(m.id));
                    dlg.close();
                    redraw();
                    toast("Спасибо! Скриншот появится после проверки");
                } catch (err) {
                    busy = false;
                    if (err.code === "pending") { pending.add(String(m.id)); redraw(); }
                    $(".us-cancel").disabled = false;
                    update();
                    say(err.message, true);
                }
            });
            update();
            dlg.showModal();
        }

        document.addEventListener("click", e => {
            const btn = e.target.closest(".us-add");
            const m = btn && marker(btn.dataset.shot);
            // автор сайта ставит снимок сразу своей правкой (js/marker-edits.js) — без очереди и подтверждений
            if (m && !(window.BPOwner && window.MarkerEdits && MarkerEdits.addShot(m.id))) openForm(m);
        });

        const api = {
            /** Принятый скриншот метки — массивом адресов, как снимки из игры. */
            of(id) { const url = shots && shots[id]; return url ? [url] : []; },
            /** Кнопка или статус в окне метки. Пусто, если у метки есть изображение или это личная метка игрока. */
            slot(m, hasImage) {
                opened = m;
                withImage.set(String(m.id), !!hasImage && !m.user && !/^bp-/.test(m.id));
                if (!shots || hasImage || m.user || /^bp-/.test(m.id)) return ""; // bp-… — метка автора (js/marker-edits.js), снимок ставит он сам
                if (pending.has(String(m.id))) return '<p class="us-status">Ваш скриншот на проверке</p>';
                return `<button type="button" class="us-add" data-shot="${esc(m.id)}">${CAMERA}<span>Добавить скриншот</span></button>`;
            },
            /** «Неправильное изображение» (js/map-extras.js): можно ли прислать замену — у метки в окне есть изображение, сервер на связи, игрок не заблокирован. */
            canReplace: id => !!shots && !blocked && withImage.get(String(id)) === true,
            /** Вошёл ли игрок; onAuth(fn) — позвать при входе и выходе, вернуть функцию отписки. */
            signedIn: () => !!user,
            /** Токен входа для запросов к серверу (js/marker-edits.js — предложения меток); без входа — null. */
            token: () => user ? user.getIdToken() : Promise.resolve(null),
            onAuth(fn) { authListeners.push(fn); return () => { const i = authListeners.indexOf(fn); if (i >= 0) authListeners.splice(i, 1); }; },
            login() { const b = document.getElementById("auth-btn"); if (!user && b) b.click(); },
            /** Прислать скриншот взамен неправильного изображения; ошибка — с текстом для игрока. */
            async replace(id, file, onProgress) {
                if (!user) throw new Error("Войдите через Google, чтобы прислать скриншот");
                await call({ a: "send", marker: id, ok: "1", replace: "1", file }, onProgress);
                pending.add(String(id));
            }
        };
        window.UserShots.current = api;
        return api;
    }

    /** Подходит ли файл для отправки: текст ошибки или пустая строка. */
    const check = f => f && !TYPES.includes(f.type) ? "Подходят только PNG, JPG, JPEG и WebP" : f && f.size > MAX ? "Файл больше 20 МБ — выберите поменьше" : "";

    // Редактор снимка (js/shot-editor.js) — общий для всех форм, его файлы подгружаются при первом нажатии «Редактировать»
    let loading = null, editing = false; // editing — пока грузится и открыт редактор, вставка из буфера не должна менять файл формы
    const done = new WeakSet(); // файлы, прошедшие «Готово»: рамку на UID второй раз не предлагаем — снимок мог быть обрезан, а рамка снята намеренно
    function loadEditor() {
        if (window.ShotEditor) return Promise.resolve();
        if (loading) return loading;
        const add = (tag, props) => new Promise((resolve, reject) => {
            const el = Object.assign(document.createElement(tag), props);
            el.onload = resolve;
            el.onerror = () => { el.remove(); reject(new Error("load")); };
            document.head.appendChild(el);
        });
        const css = document.querySelector('link[href^="/css/shot-editor.css"]') ? null : add("link", { rel: "stylesheet", href: "/css/shot-editor.css?v=1" });
        return loading = Promise.all([css, add("script", { src: "/js/shot-editor.js?v=1" })])
            .then(() => { if (!window.ShotEditor) throw new Error("load"); })
            .catch(() => { loading = null; throw new Error("Редактор не загрузился — проверьте интернет и нажмите ещё раз"); });
    }

    /** Открыть снимок в редакторе: File — результат (без изменений тот же file), null — отмена или форма уже не ждёт ответа (alive() → false). */
    async function edit(file, { alive } = {}) {
        if (editing) return null;
        editing = true;
        try {
            await loadEditor();
            if (alive && !alive()) return null;
            // у Silver Palace место UID известно: редактор сам ставит на него рамку до обрезки
            const out = await window.ShotEditor.open(file, { uidCorner: /\/silver-palace-map\//.test(location.pathname) && !done.has(file) })
                .catch(e => { throw new Error(e && e.message || "Не получилось открыть снимок в редакторе"); });
            if (out) done.add(out);
            return out;
        } finally { editing = false; }
    }

    // Кнопка «Редактировать» под превью (после anchor); показывает и прячет её форма (hidden).
    // get() — выбранный сейчас файл, take(файл) — то же, что делает выбор файла; say(текст) — ошибка под полями;
    // kept() — «Готово» без правок: файл прежний, но рамку, предложенную редактором, могли снять.
    function editButton(anchor, input, get, take, say, kept) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "us-btn us-edit";
        btn.textContent = "Редактировать";
        btn.addEventListener("click", async () => {
            const file = get(), alive = () => btn.isConnected && !btn.disabled && get() === file; // disabled — форма уже отправляется
            if (!file) return;
            try {
                const out = await edit(file, { alive });
                if (!out || !alive()) return;
                if (out === file) { if (kept) kept(); return; }
                input.value = ""; // иначе повторный выбор исходного файла не сбросит правки
                take(out);
            } catch (e) { say(e.message); }
        });
        anchor.after(btn);
        return btn;
    }

    // Картинка из буфера для любого выбора файла: Ctrl+V, пока форма открыта, и кнопка под полем (на телефоне клавиш нет).
    // input — <input type="file"> внутри окна (dialog или .bp-suggest), take(файл) — то же, что делает выбор файла; say(текст) — ошибка под полями.
    function paste(input, take, say) {
        const form = input.closest("dialog, .bp-suggest");
        const usable = () => !input.disabled && !input.closest(".us-fields[hidden]");
        const onPaste = e => {
            if (!form.isConnected) return document.removeEventListener("paste", onPaste);
            const top = document.querySelector("dialog[open]");
            if (editing || !usable() || top && top !== form) return;
            // в поле ввода скопированный текст вставляется как обычно, даже если рядом с ним в буфере картинка
            if (e.target.closest && e.target.closest("textarea, input[type=text]") && e.clipboardData.types.includes("text/plain")) return;
            const f = [...e.clipboardData.files].find(x => x.type.startsWith("image/"));
            if (f) { e.preventDefault(); take(f); }
        };
        document.addEventListener("paste", onPaste);
        if (!navigator.clipboard || !navigator.clipboard.read) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "us-btn us-paste";
        btn.textContent = "Вставить из буфера";
        btn.addEventListener("click", async () => {
            if (!usable()) return;
            try {
                for (const item of await navigator.clipboard.read()) {
                    const type = item.types.find(t => t.startsWith("image/"));
                    if (type) return take(new File([await item.getType(type)], "clipboard." + type.split("/")[1], { type }));
                }
                say("В буфере нет изображения");
            } catch (e) { say("Не получилось прочитать буфер — разрешите доступ или нажмите Ctrl+V"); }
        });
        input.closest("label").after(btn);
    }

    window.UserShots = { init, check, paste, edit, editButton, current: null };
})();
