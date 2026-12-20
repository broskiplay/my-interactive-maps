// Планы помещений и подземелий поверх карты (Silver Palace): картинка этажа с подложкой-затемнением, переключатель этажей, выход.
// План: { id, name, under, start, floors: [{ name, img, b: [[s, w], [n, e]] }] }. Этажи — в порядке сверху вниз (как в игре).
// MapPlans.init({ map, plans, base, onChange }) → { get, has, active, open(id, { floor, fit }), close, shows(m), reveal(m), caption(m), levels, level, levelOf, text }
// Уровень метки — строка «<id плана>:<этаж>», "0" — улица, "" — под землёй, а на каком уровне, неизвестно. У метки это поля plan, floor, under.
// Открытый модуль виден общим (js/marker-edits.js, js/map-extras.js) как MapPlans.current — на картах без планов его нет.
// open без fit (клик по подземной метке) камеру не двигает; с fit (кнопка «Открыть план») вписывает план и при выходе возвращает прежний вид.
(function (root) {
    "use strict";
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    // «Уровень 3» на телефоне сжимается до «Ур. 3» (CSS), чтобы все четыре уровня канализации помещались в ряд
    const label = n => /^Уровень /.test(n) ? `<span class="bp-full">Уровень</span><span class="bp-short">Ур.</span> ${esc(n.slice(8))}` : esc(n);

    function init(o) {
        const map = o.map, plans = new Map((o.plans || []).map(p => [p.id, p]));
        const overlay = map.addImageOverlay({ dim: 0.82, dimColor: "#05070f" });
        const baseMax = map.getMaxZoom ? map.getMaxZoom() : null;
        let cur = null, floor = 0, saved = null, token = 0;

        const bar = document.createElement("div");
        bar.className = "bp-plan";
        bar.hidden = true;
        bar.innerHTML = `<div class="bp-plan-head"><b class="bp-plan-name"></b><button type="button" class="bp-plan-exit">← На карту</button></div><div class="bp-plan-floors" role="tablist" aria-label="Этажи"></div>`;
        (map.getContainer ? map.getContainer().parentElement : document.body).appendChild(bar);
        const nameEl = bar.querySelector(".bp-plan-name"), floorsEl = bar.querySelector(".bp-plan-floors");
        bar.querySelector(".bp-plan-exit").addEventListener("click", () => api.close());
        floorsEl.addEventListener("click", e => {
            const b = e.target.closest("button[data-i]");
            if (!b || +b.dataset.i === floor) return;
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
            img.onload = apply; img.onerror = apply;
            img.src = url(f);
            floorsEl.querySelectorAll("button").forEach((b, k) => { b.classList.toggle("on", k === i); b.setAttribute("aria-selected", k === i ? "true" : "false"); });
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
                nameEl.textContent = p.name;
                floorsEl.innerHTML = p.floors.length > 1 ? p.floors.map((f, i) => `<button type="button" role="tab" data-i="${i}">${label(f.name)}</button>`).join("") : "";
                floorsEl.hidden = p.floors.length < 2;
                bar.hidden = false;
                if (baseMax != null && map.setMaxZoom) map.setMaxZoom(baseMax + (p.under ? 1 : 2));
                showFloor(want >= 0 ? want : (p.start || 0));
                if (opt.fit) fitPlan(p);
                if (o.onChange) o.onChange(cur, was);
                return true;
            },
            close() {
                if (!cur) return;
                const was = cur;
                cur = null; token++;
                overlay.hide();
                bar.hidden = true;
                if (baseMax != null && map.setMaxZoom) map.setMaxZoom(baseMax);
                if (saved) { map.setView(saved.c, Math.min(saved.z, map.getMaxZoom()), { animate: true }); saved = null; }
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
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && cur && !document.querySelector(".bp-card-wrap, .cp-lightbox, #cp-lightbox")) api.close();
        });
        root.MapPlans.current = api;
        return api;
    }
    root.MapPlans = { init, current: null };
})(window);
