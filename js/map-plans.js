// Планы помещений и подземелий поверх карты (Silver Palace): картинка этажа с подложкой-затемнением, переключатель этажей, выход.
// План: { id, name, under, start, floors: [{ name, img, b: [[s, w], [n, e]] }] }. Этажи — в порядке сверху вниз (как в игре).
// MapPlans.init({ map, plans, base, onChange }) → { get, has, active, open(id, { floor, fit }), close }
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
            if (b) showFloor(+b.dataset.i);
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
                if (cur && cur.id === p.id) { if (opt.floor != null) showFloor(opt.floor); if (opt.fit) fitPlan(p); return true; }
                const was = cur;
                if (!was && opt.fit) { const c = map.getCenter(); saved = { c: [c.lat, c.lng], z: map.getZoom() }; }
                else if (!was) saved = null;
                cur = p;
                nameEl.textContent = p.name;
                floorsEl.innerHTML = p.floors.length > 1 ? p.floors.map((f, i) => `<button type="button" role="tab" data-i="${i}">${label(f.name)}</button>`).join("") : "";
                floorsEl.hidden = p.floors.length < 2;
                bar.hidden = false;
                if (baseMax != null && map.setMaxZoom) map.setMaxZoom(baseMax + (p.under ? 1 : 2));
                showFloor(opt.floor != null ? opt.floor : (p.start || 0));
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
            }
        };
        function fitPlan(p) {
            const f = p.floors[floor] || p.floors[0];
            map.fitBounds(f.b, { padding: [90, 40], maxZoom: 6 });
        }
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && cur && !document.querySelector(".bp-card-wrap, .cp-lightbox, #cp-lightbox")) api.close();
        });
        return api;
    }
    root.MapPlans = { init };
})(window);
