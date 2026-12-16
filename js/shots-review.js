// Проверка скриншотов игроков на странице «Очередь правок» (/reports/). Сервер — api/shots.php, виден только автору.
//   const review = ShotsReview.init(section);  review.show(user | null) — при входе, выходе и по кнопке «Обновить»
(function () {
    "use strict";
    const API = "/api/shots.php";
    const GAMES = { "silver-palace": "Silver Palace" };   // ключ карты → название; сама карта лежит в /<ключ>-map/
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const size = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " МБ" : Math.max(1, Math.round(n / 1024)) + " КБ";
    const when = t => new Date(t * 1000).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const COVER = { blur: "Показать", clear: "Скрыть" };

    function init(root) {
        let user = null, items = [], run = 0, seen = null;
        const urls = new Map();   // id скриншота → адрес загруженной картинки (blob:)
        root.innerHTML = '<h2 class="rq-h2">Скриншоты игроков <span></span></h2><p class="rq-warn" role="alert" hidden></p><p class="rq-status" role="status" aria-live="polite"></p><div class="rq-list"></div>';
        const [count, warn, status, list] = ["h2 span", ".rq-warn", ".rq-status", ".rq-list"].map(s => root.querySelector(s));
        const say = t => { status.textContent = t; };

        async function call(data, as = "json") {
            const body = new FormData();
            Object.entries(Object.assign({ token: await user.getIdToken() }, data)).forEach(([k, v]) => body.append(k, v));
            const r = await fetch(API, { method: "POST", body });
            if (r.ok && (as === "blob" || /json/.test(r.headers.get("content-type") || ""))) return r[as]();
            const err = await r.json().catch(() => ({}));
            throw Object.assign(new Error(err.text || "сервер не ответил (" + r.status + ")"), { code: err.error });
        }

        const card = s => `<figure class="rq-shot" data-id="${esc(s.id)}"><button type="button" class="rq-pic" data-do="show" aria-pressed="false"><img alt="Скриншот игрока" hidden><span>Загрузка…</span></button>` +
            `<figcaption class="rq-meta">${esc(when(s.at))} · ${esc(size(s.bytes))} · игрок ${esc(s.uid.slice(0, 6))}</figcaption>` +
            `<div class="rq-actions"><button type="button" class="ok" data-do="accept">Принять</button><button type="button" class="no" data-do="reject">Отклонить</button><button type="button" class="del" data-do="block">Заблокировать игрока</button></div></figure>`;

        function render() {
            const groups = new Map();
            items.forEach(s => { const k = s.g + "/" + s.marker; groups.set(k, (groups.get(k) || []).concat(s)); });
            count.textContent = items.length ? `(${items.length})` : "";
            list.innerHTML = [...groups.values()].map(g => {
                const s = g[0];
                return `<article class="rq-item"><div class="rq-head"><span class="rq-title">${esc(s.title || "Без названия")}</span><span class="rq-meta">${esc(GAMES[s.g] || s.g)} · id ${esc(s.marker)}${g.length > 1 ? " · скриншотов: " + g.length + " — примите лучший, остальные удалятся" : ""}</span>` +
                    `<a class="rq-link" href="/${encodeURIComponent(s.g)}-map/?marker=${encodeURIComponent(s.marker)}" target="_blank" rel="noopener">Показать на карте</a></div><div class="rq-shots">${g.map(card).join("")}</div></article>`;
            }).join("") || '<div class="rq-empty">Новых скриншотов нет</div>';
            // картинки грузим, когда до них долистали: исходники бывают до 20 МБ
            if (seen) seen.disconnect();
            seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); picture(e.target); } }), { rootMargin: "300px" });
            list.querySelectorAll(".rq-shot").forEach(el => seen.observe(el));
        }

        async function picture(el) {
            const id = el.dataset.id, img = el.querySelector("img"), note = el.querySelector(".rq-pic span");
            try {
                if (!urls.has(id)) urls.set(id, URL.createObjectURL(await call({ a: "image", id }, "blob")));
                img.src = urls.get(id);
                img.hidden = false;
                note.textContent = COVER.blur;
            } catch (e) { note.textContent = "Не загрузилось: " + e.message; }
        }

        function keep(fn) {
            items.filter(s => !fn(s)).forEach(s => { URL.revokeObjectURL(urls.get(s.id)); urls.delete(s.id); });
            items = items.filter(fn);
            render();
        }

        list.addEventListener("click", async e => {
            const btn = e.target.closest("button[data-do]"), el = btn && btn.closest(".rq-shot"), s = el && items.find(x => x.id === el.dataset.id);
            if (!s) return;
            const act = btn.dataset.do;
            if (act === "show") {
                if (el.querySelector("img").hidden) return;
                const open = el.classList.toggle("is-open");
                btn.setAttribute("aria-pressed", String(open));
                btn.querySelector("span").textContent = open ? COVER.clear : COVER.blur;
                return;
            }
            if (act === "block" && !confirm("Заблокировать игрока? Он больше не сможет присылать скриншоты, все его файлы в очереди удалятся.")) return;
            const buttons = btn.closest(".rq-item").querySelectorAll(".rq-actions button");
            buttons.forEach(b => { b.disabled = true; });
            say(act === "accept" ? "Сжимаем и сохраняем…" : "Удаляем…");
            try {
                const r = await call({ a: act, id: s.id });
                if (act === "accept") keep(x => x.g !== s.g || x.marker !== s.marker);
                else if (act === "block") keep(x => x.uid !== s.uid);
                else keep(x => x.id !== s.id);
                say(act === "accept" ? `Скриншот уже на карте: «${s.title || "Без названия"}», ${size(r.bytes)}` : act === "block" ? "Игрок заблокирован, его скриншоты удалены" : "Скриншот отклонён и удалён");
            } catch (err) {
                say("Не получилось: " + err.message);
                if (err.code === "gone" || err.code === "marker") show(user); else buttons.forEach(b => { b.disabled = false; });
            }
        });

        async function show(u) {
            const my = ++run;
            user = u;
            if (!u) { root.hidden = true; keep(() => false); return; }
            try {
                const r = await call({ a: "queue" });
                if (my !== run) return;
                warn.hidden = r.disk;
                warn.textContent = r.disk ? "" : "Нет доступа к Яндекс Диску: новые скриншоты не сохраняются. Скорее всего, истёк ключ доступа — его нужно выпустить заново.";
                const ids = new Set(r.items.map(s => s.id));
                items = items.concat(r.items.filter(s => !items.some(x => x.id === s.id)));
                keep(s => ids.has(s.id));
                root.hidden = false;
            } catch (err) {
                if (my !== run) return;
                // чужому аккаунту раздел не показываем; остальное — сбой, о нём автору нужно знать
                root.hidden = err.code === "owner" || err.code === "auth";
                say("Скриншоты не загрузились: " + err.message);
            }
        }
        return { show };
    }

    window.ShotsReview = { init };
})();
