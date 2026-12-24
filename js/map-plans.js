// Планы помещений и подземелий поверх карты (Silver Palace, Endfield): картинка этажа с подложкой-затемнением, переключатель этажей, выход.
// Переключатель свёрнут в кнопку с текущим этажом (один этаж — с названием плана), как .bp-floors в js/map-floors.js.
// План: { id, name, under, start, floors: [{ name, img, b: [[s, w], [n, e]] }] }. Этажи — в порядке сверху вниз (как в игре).
// Выход — нажатием по карте мимо этажа или Escape. busy() → true: нажатие сейчас занято другим (ставят метку), этаж не закрывать.
// MapPlans.init({ map, plans, base, onChange, busy }) → { get, has, active, open(id, { floor, fit }), close, shows(m), reveal(m), caption(m), levels, level, levelOf, text }
// Уровень метки — строка «<id плана>:<этаж>», "0" — улица, "" — под землёй, а на каком уровне, неизвестно. У метки это поля plan, floor, under.
// Открытый модуль виден общим (js/marker-edits.js, js/map-extras.js) как MapPlans.current — на картах без планов его нет.
// open без fit (клик по подземной метке) камеру не двигает; с fit (кнопка «Открыть план») вписывает план и при выходе возвращает прежний вид.
(function (root) {
    "use strict";
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function init(o) {
        const map = o.map, plans = new Map((o.plans || []).map(p => [p.id, p]));
        const overlay = map.addImageOverlay({ dim: 0.82, dimColor: "#05070f" });
        const baseMax = map.getMaxZoom ? map.getMaxZoom() : null;
        let cur = null, floor = 0, saved = null, token = 0, mask = null; // mask — прозрачность картинки этажа, что на экране

        const bar = document.createElement("div");
        bar.className = "bp-plan";
        bar.hidden = true;
        bar.innerHTML = `<button type="button" class="bp-plan-toggle" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 8l9 5 9-5-9-5Zm-9 10 9 5 9-5"/></svg><b></b></button>
            <div class="bp-plan-menu"><b class="bp-plan-name"></b><div class="bp-plan-floors" role="tablist" aria-label="Этажи"></div></div>`;
        (map.getContainer ? map.getContainer() : document.body).appendChild(bar);
        const nameEl = bar.querySelector(".bp-plan-name"), floorsEl = bar.querySelector(".bp-plan-floors"), toggle = bar.querySelector(".bp-plan-toggle");
        const setOpen = v => { bar.classList.toggle("open", v); toggle.setAttribute("aria-expanded", v); };
        toggle.addEventListener("click", () => setOpen(!bar.classList.contains("open")));
        document.addEventListener("pointerdown", e => { if (!bar.contains(e.target)) setOpen(false); }, true);
        // меню лежит внутри контейнера карты: нажатия по нему не должны стать нажатием по карте (оно закрывает план)
        ["click", "dblclick", "contextmenu"].forEach(t => bar.addEventListener(t, e => e.stopPropagation()));
        floorsEl.addEventListener("click", e => {
            const b = e.target.closest("button[data-i]");
            if (!b) return;
            setOpen(false);
            if (+b.dataset.i === floor) return;
            showFloor(+b.dataset.i);
            if (o.onChange) o.onChange(cur, cur); // на другом этаже — другие метки
        });

        const url = f => o.base.replace(/\/$/, "") + "/" + f.img;
        function showFloor(i) {
            if (!cur) return;
            floor = i;
            const f = cur.floors[i], my = ++token;
            const img = new Image();
            // подменяем картинку, когда она уже загружена: без мигания пустой карты при смене этажа
            const apply = () => { if (my === token && cur) { overlay.set(url(f), f.b).show(); } };
            mask = null;
            img.onload = () => { if (my === token) mask = readMask(img); apply(); }; img.onerror = apply;
            img.src = url(f);
            const title = cur.floors.length > 1 ? f.name : cur.name;
            toggle.querySelector("b").textContent = title;
            toggle.setAttribute("aria-label", cur.floors.length > 1 ? `${cur.name}: ${f.name}` : cur.name);
            floorsEl.querySelectorAll("button").forEach((b, k) => { b.classList.toggle("on", k === i); b.setAttribute("aria-selected", k === i ? "true" : "false"); });
        }

        // Прозрачные поля картинки выглядят как затемнённая карта, поэтому «мимо этажа» смотрим по пикселям, а не по рамке
        function readMask(img) {
            const k = Math.min(1, 512 / Math.max(img.width, img.height)), c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
            const ctx = c.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, c.width, c.height);
            try { return { w: c.width, h: c.height, a: ctx.getImageData(0, 0, c.width, c.height).data }; }
            catch (e) { return null; } // картинка с чужого адреса — остаётся проверка по рамке
        }
        function onFloor({ lat, lng }) {
            const [[s, w], [n, e]] = cur.floors[floor].b;
            const x = (lng - w) / (e - w), y = (n - lat) / (n - s);
            if (x < 0 || x > 1 || y < 0 || y > 1) return false;
            if (!mask) return true;
            // запас в 12 px экрана вокруг нарисованного: узкие коридоры и палец
            const width = map.latLngToContainerPoint([n, e]).x - map.latLngToContainerPoint([n, w]).x;
            const r = Math.ceil(12 * mask.w / Math.max(1, Math.abs(width)));
            const cx = Math.round(x * (mask.w - 1)), cy = Math.round(y * (mask.h - 1)), step = Math.max(1, Math.floor(r / 4));
            for (let j = Math.max(0, cy - r); j <= Math.min(mask.h - 1, cy + r); j += step)
                for (let i = Math.max(0, cx - r); i <= Math.min(mask.w - 1, cx + r); i += step)
                    if (mask.a[(j * mask.w + i) * 4 + 3] > 16) return true;
            return false;
        }

        const api = {
            get: id => plans.get(+id) || null,
            has: id => plans.has(+id),
            active: () => cur,
            open(id, opt) {
                const p = plans.get(+id);
                if (!p) return false;
                opt = opt || {};
                const want = typeof opt.floor === "string" ? p.floors.findIndex(f => f.name === opt.floor) : opt.floor == null ? -1 : opt.floor;
                if (cur && cur.id === p.id) {
                    if (want >= 0 && want !== floor) { showFloor(want); if (o.onChange) o.onChange(cur, cur); }
                    if (opt.fit) fitPlan(p);
                    return true;
                }
                const was = cur;
                if (!was && opt.fit) { const c = map.getCenter(); saved = { c: [c.lat, c.lng], z: map.getZoom() }; }
                else if (!was) saved = null;
                cur = p;
                setOpen(false);
                nameEl.textContent = p.name;
                floorsEl.innerHTML = p.floors.length > 1 ? p.floors.map((f, i) => `<button type="button" role="tab" data-i="${i}">${esc(f.name)}</button>`).join("") : "";
                floorsEl.hidden = p.floors.length < 2;
                bar.hidden = false;
                if (baseMax != null && map.setMaxZoom) map.setMaxZoom(baseMax + (p.under ? 1 : 2));
                showFloor(want >= 0 ? want : (p.start || 0));
                if (opt.fit) fitPlan(p);
                if (o.onChange) o.onChange(cur, was);
                return true;
            },
            // stay — камеру оставить где есть (выход нажатием по карте)
            close(stay) {
                if (!cur) return;
                const was = cur;
                cur = null; token++;
                overlay.hide();
                bar.hidden = true;
                setOpen(false);
                if (baseMax != null && map.setMaxZoom) map.setMaxZoom(baseMax);
                if (saved && !stay) map.setView(saved.c, Math.min(saved.z, map.getMaxZoom()), { animate: true });
                saved = null;
                if (o.onChange) o.onChange(null, was);
            },
            // Открыт план: в канализации — только её метки этого уровня; в здании — все, кроме меток других его этажей
            shows(m) {
                if (!cur) return true;
                const here = !m.floor || m.floor === cur.floors[floor].name;
                return cur.under ? m.plan === cur.id && m.cat !== "plan" && here : m.plan !== cur.id || here;
            },
            // Показать метку: открыть её план на нужном этаже; с чужого плана выйти
            reveal(m) {
                if ((m.under || m.floor) && plans.has(m.plan)) api.open(m.plan, { floor: m.floor });
                else if (cur && m.plan !== cur.id) api.close();
            },
            // Подпись в окне метки
            caption(m) {
                const p = plans.get(m.plan);
                if (m.under) return "Под землёй" + (m.floor && p && p.floors.length > 1 ? ` · ${m.floor}` : "");
                return m.floor && p ? `${p.name} · ${m.floor}` : "";
            },
            // Уровни, доступные в этом месте: улица и этажи планов, лежащих здесь; планов рядом нет — пусто
            levels(lat, lng) {
                const near = f => lat >= f.b[0][0] - PAD && lat <= f.b[1][0] + PAD && lng >= f.b[0][1] - PAD && lng <= f.b[1][1] + PAD;
                const out = [...plans.values()].filter(p => p.floors.some(near)).flatMap(p => p.floors.map(f => ({ value: join(p, f), text: api.text(join(p, f)) })));
                return out.length ? [{ value: "0", text: api.text("0") }, ...out] : [];
            },
            level: () => cur ? join(cur, cur.floors[floor]) : "0", // уровень, который сейчас на экране
            levelOf(m) {
                const p = m && plans.get(m.plan);
                if (!p || !(m.floor || m.under)) return "0";
                return m.floor ? `${p.id}:${m.floor}` : p.floors.length === 1 ? join(p, p.floors[0]) : "";
            },
            text(value) {
                if (value === "0") return "Улица";
                const i = value.indexOf(":"), p = plans.get(+value.slice(0, i));
                return p ? `${p.name} · ${value.slice(i + 1)}` : "не указан";
            }
        };
        const PAD = 30, join = (p, f) => `${p.id}:${f.name}`; // PAD — запас вокруг картинки плана, в единицах карты
        function fitPlan(p) {
            const f = p.floors[floor] || p.floors[0];
            map.fitBounds(f.b, { padding: [90, 40], maxZoom: 6 });
        }
        // Нажатие по метке сюда не доходит (js/bp-map.js); bp-picking — выбирают место метки (js/map-extras.js)
        map.on("click", e => {
            if (!cur || map.getContainer().classList.contains("bp-picking") || (o.busy && o.busy())) return;
            if (!onFloor(e.latlng)) api.close(true);
        });
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && cur && !document.querySelector(".bp-card-wrap, .cp-lightbox, #cp-lightbox")) api.close();
        });
        root.MapPlans.current = api;
        return api;
    }
    root.MapPlans = { init, current: null };
})(window);
