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

    // Окошко о новой функции: один раз на браузер, а у вошедшего — на аккаунт (отметка хранится и на сервере, a=intro)
    const INTRO_KEY = "bp_shots_intro";
    const INTRO_END = Date.parse("2026-12-21T00:00:00+04:00"); // полночь по Самаре
    const intro = {
        dlg: null,
        seen() { try { return localStorage.getItem(INTRO_KEY) === "1"; } catch (e) { return false; } },
        remember() { try { localStorage.setItem(INTRO_KEY, "1"); } catch (e) { /* нет доступа: покажется в следующий раз */ } },
        show(onSeen) {
            if (Date.now() >= INTRO_END || this.dlg || this.seen() || document.body.dataset.announcement || document.documentElement.classList.contains("bp-embed")) return;
            // ждём, пока уйдёт загрузочный экран и закроется другое окно
            if (document.hidden || document.getElementById("map-loader") || document.querySelector("dialog[open]")) { setTimeout(() => this.show(onSeen), 800); return; }
            const dlg = this.dlg = document.createElement("dialog");
            dlg.className = "us-dlg us-intro";
            dlg.setAttribute("aria-labelledby", "us-intro-title");
            dlg.innerHTML = `<div class="us-form"><button type="button" class="us-close" aria-label="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
                `<span class="us-badge">${CAMERA}</span><h2 id="us-intro-title">Теперь к меткам можно добавлять скриншоты!</h2>` +
                `<p>Эта функция появилась благодаря донатеру. Спасибо!</p>` +
                `<p>Меток на картах тысячи, и я один не успеваю снять их все. Помогите, пожалуйста: откройте метку без картинки и нажмите «Добавить скриншот». После проверки его увидят все игроки.</p>` +
                `<div class="us-actions"><button type="button" class="us-btn is-main" autofocus>Круто!</button></div></div>`;
            dlg.addEventListener("keydown", e => e.stopPropagation());
            dlg.querySelectorAll("button").forEach(b => b.addEventListener("click", () => dlg.close()));
            const expiry = setTimeout(() => dlg.close(), INTRO_END - Date.now());
            dlg.addEventListener("close", () => { clearTimeout(expiry); dlg.remove(); this.dlg = null; });
            document.body.appendChild(dlg);
            dlg.showModal();
            document.body.dataset.announcement = "shots";
            this.remember();
            onSeen();
        }
    };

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
            let closedBefore = false, known = true;   // known — сервер ответил, видел ли аккаунт окошко
            pending = new Set(); blocked = false;
            if (who) {
                try {
                    const r = await call({ a: "mine" });
                    if (user !== who) return;
                    pending = new Set(r.pending.map(String)); blocked = r.blocked; closedBefore = r.intro;
                } catch (e) { known = false; /* статус не узнали — повторную отправку отклонит сервер */ }
            }
            redraw();
            if (user !== who || !known || Date.now() >= INTRO_END) return;
            if (closedBefore) { intro.remember(); if (intro.dlg) intro.dlg.close(); }
            else if (intro.seen()) introSeen();     // увидел как гость, потом вошёл
            else if (!blocked) intro.show(introSeen);
        }

        const introSeen = () => { if (user) call({ a: "intro" }).catch(() => { /* отправится при следующем входе */ }); };
        // Гостю показываем сразу; кто уже входил — ждём, что ответит сервер (loadMine)
        function introForGuest() {
            const lazy = window.BPFirebase;
            if (!lazy) intro.show(introSeen);
            else lazy.hasSavedSession().then(saved => { if (!saved) intro.show(introSeen); });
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

        fetch(`${API}?g=${encodeURIComponent(game)}`, { credentials: "omit" })
            .then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)))
            .then(r => { if (!r.shots) return; shots = r.shots; watchAuth(); introForGuest(); redraw(); })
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
            let file = null, busy = false, preview = "";
            const say = (text, bad) => { msg.textContent = text; msg.classList.toggle("is-bad", !!bad); };
            const update = () => {
                $(".us-guest").hidden = !!user;
                $(".us-fields").hidden = send.hidden = !user;
                send.disabled = busy || !file || !ok.checked || blocked;
                input.disabled = ok.disabled = busy || blocked;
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

    // Картинка из буфера для любого выбора файла: Ctrl+V, пока форма открыта, и кнопка под полем (на телефоне клавиш нет).
    // input — <input type="file"> внутри окна (dialog или .bp-suggest), take(файл) — то же, что делает выбор файла; say(текст) — ошибка под полями.
    function paste(input, take, say) {
        const form = input.closest("dialog, .bp-suggest");
        const usable = () => !input.disabled && !input.closest(".us-fields[hidden]");
        const onPaste = e => {
            if (!form.isConnected) return document.removeEventListener("paste", onPaste);
            const top = document.querySelector("dialog[open]");
            if (!usable() || top && top !== form) return;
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

    window.UserShots = { init, check, paste, current: null };
})();
