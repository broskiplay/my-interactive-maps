// Этажи карты (Arknights: Endfield, как на endfieldtools.dev): общий переключатель «+2 … 0 … −2». На этаже ≠ 0 подложка
// затемняется, поверх рисуются планы помещений этого этажа (картинка + подпись зоны), метки других этажей приглушаются
// со стрелкой вверх/вниз или скрываются галочкой «Скрыть точки других этажей». Нажатие по метке с другого этажа переключает на её этаж.
// Выход на поверхность — нажатием по карте мимо картинок этажа или Escape; busy() → true: нажатие занято другим (ставят метку).
// Данные: floors = { list: [2, 1, 0, −1, −2], tiers: [{ id, f, name, img, b: [[s, w], [n, e]], c: [lat, lng] }] }; этаж метки — поле fl (нет — 0).
// MapFloors.init({ map, floors, base, markers, onChange, busy }) → { active, set(f), suspend(v) — спрятать (открыт план), state(m) → "on" | "dim" | "hide", dir(m) → 1 | −1 | 0, reveal(m), caption(m), label(f) }
(function (root) {
    "use strict";
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const sign = f => f === 0 ? "0" : f > 0 ? "+" + f : "−" + Math.abs(f);
    const label = f => f === 0 ? "Поверхность" : f > 0 ? `Этаж ${f}` : `Подвал ${Math.abs(f)}`;
    const ONLY_KEY = "bp_floor_only";

    function init(o) {
        const map = o.map, F = o.floors;
        if (!F || !F.tiers || !F.tiers.length || (F.list || []).length < 2) return null;
        const floorOf = m => m.fl || 0;
        let cur = 0, only = false;
        try { only = localStorage.getItem(ONLY_KEY) === "1"; } catch (e) { /* localStorage недоступен */ }
        const byFloor = new Map();
        F.tiers.forEach(t => { if (!byFloor.has(t.f)) byFloor.set(t.f, []); byFloor.get(t.f).push(t); });

        // Затемнение — отдельный слой (прозрачная картинка 1×1), картинки этажей добавляются над ним
        const BLANK = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        const dim = map.addImageOverlay({ dim: 0.75, dimColor: "#090a05" }).set(BLANK, F.tiers[0].b);
        const overlays = new Map(); // id этажа-плана → overlay
        const masks = new Map(); // id этажа-плана → прозрачность его картинки
        const labels = [];
        const url = t => o.base.replace(/\/$/, "") + "/" + t.img;

        const box = document.createElement("div");
        box.className = "bp-floors";
        box.innerHTML = `<button type="button" class="bp-floors-toggle" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 8l9 5 9-5-9-5Zm-9 10 9 5 9-5"/></svg><b></b></button>
            <div class="bp-floors-list" role="tablist" aria-label="Этажи"></div>
            <div class="bp-floors-panel" hidden><b class="bp-floors-name"></b><div class="bp-floors-areas"></div>
            <label class="bp-floors-only"><input type="checkbox"> Скрыть точки других этажей</label>
            <p class="bp-floors-hint">Точки с других этажей приглушены и отмечены стрелкой вверх или вниз. Нажмите на точку, чтобы перейти на её этаж.</p></div>`;
        (map.getContainer ? map.getContainer() : document.body).appendChild(box); // внутри карты: под кнопками зума, не под плашками сайта справа
        const listEl = box.querySelector(".bp-floors-list"), panel = box.querySelector(".bp-floors-panel");
        const onlyEl = panel.querySelector("input");
        onlyEl.checked = only;

        // Виден только переключатель с текущим этажом; список и панель раскрываются по нажатию
        const toggle = box.querySelector(".bp-floors-toggle");
        const setOpen = v => { box.classList.toggle("open", v); toggle.setAttribute("aria-expanded", v); };
        toggle.addEventListener("click", () => setOpen(!box.classList.contains("open")));
        document.addEventListener("pointerdown", e => { if (!box.contains(e.target)) setOpen(false); }, true);

        function counts() {
            const n = new Map();
            (o.markers() || []).forEach(m => { const f = floorOf(m); n.set(f, (n.get(f) || 0) + 1); });
            return n;
        }
        function renderList() {
            const n = counts();
            listEl.innerHTML = F.list.map(f => `<button type="button" role="tab" data-f="${f}" aria-selected="${f === cur}" class="${f === cur ? "on" : ""}" title="${esc(label(f))}"><b>${sign(f)}</b><small>${n.get(f) || 0}</small></button>`).join("");
        }
        // Длинные названия переносятся на 2–3 строки: соседние подписи зон раздвигаем по вертикали, чтобы не наезжали друг на друга
        function spread() {
            const els = [...box.parentElement.querySelectorAll(".bp-floor-area")];
            els.forEach(el => { el.style.marginTop = ""; });
            const placed = [];
            els.map(el => ({ el, r: el.getBoundingClientRect() })).sort((p, q) => p.r.top - q.r.top).forEach(({ el, r }) => {
                let top = r.top, hit;
                while ((hit = placed.find(p => r.left < p.right && r.right > p.left && top < p.bottom && top + r.height > p.top))) top = hit.bottom + 1;
                if (top !== r.top) el.style.marginTop = (top - r.top) + "px";
                placed.push({ left: r.left, right: r.right, top, bottom: top + r.height });
            });
        }
        map.on("zoomend", () => requestAnimationFrame(spread));
        function show() {
            overlays.forEach(ov => ov.hide());
            labels.forEach(l => l.remove()); labels.length = 0;
            const tiers = cur === 0 ? [] : byFloor.get(cur) || [];
            cur === 0 ? dim.hide() : dim.show();
            if (map.getContainer) map.getContainer().classList.toggle("bp-floor-on", cur !== 0); // на этаже подписи районов поверхности прячем
            tiers.forEach(t => {
                let ov = overlays.get(t.id);
                if (!ov) {
                    ov = map.addImageOverlay({}).set(url(t), t.b); overlays.set(t.id, ov);
                    const img = new Image();
                    img.crossOrigin = "anonymous";
                    img.onload = () => masks.set(t.id, readMask(img));
                    img.src = url(t);
                }
                ov.show();
                if (t.name && map.addLabel) {
                    const el = document.createElement("div"), btn = document.createElement("button");
                    btn.type = "button"; btn.className = "bp-floor-area"; btn.textContent = t.name;
                    btn.addEventListener("click", () => map.flyToBounds(t.b, { padding: [60, 60], duration: 0.6, maxZoom: 0.5 }));
                    el.appendChild(btn);
                    labels.push(map.addLabel(t.c, el));
                }
            });
            panel.hidden = cur === 0;
            panel.querySelector(".bp-floors-name").textContent = label(cur);
            panel.querySelector(".bp-floors-areas").innerHTML = tiers.filter(t => t.name).map(t => `<button type="button" data-t="${t.id}">${esc(t.name)}</button>`).join("");
            toggle.querySelector("b").textContent = sign(cur);
            toggle.classList.toggle("on", cur !== 0);
            toggle.setAttribute("aria-label", "Этажи: " + label(cur));
            renderList();
            requestAnimationFrame(spread);
        }
        listEl.addEventListener("click", e => { const b = e.target.closest("button[data-f]"); if (b) { api.set(+b.dataset.f); setOpen(false); } });
        panel.addEventListener("click", e => {
            const b = e.target.closest("button[data-t]");
            const t = b && F.tiers.find(x => String(x.id) === b.dataset.t);
            if (t) { setOpen(false); map.flyToBounds(t.b, { padding: [60, 60], duration: 0.6, maxZoom: 0.5 }); }
        });
        onlyEl.addEventListener("change", () => {
            only = onlyEl.checked;
            try { localStorage.setItem(ONLY_KEY, only ? "1" : "0"); } catch (e) { /* localStorage недоступен */ }
            if (o.onChange) o.onChange();
        });

        // Как в js/map-plans.js: прозрачные поля картинки выглядят как затемнённая карта, поэтому «мимо этажа» смотрим по пикселям
        function readMask(img) {
            const k = Math.min(1, 512 / Math.max(img.width, img.height)), c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
            const ctx = c.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, c.width, c.height);
            try { return { w: c.width, h: c.height, a: ctx.getImageData(0, 0, c.width, c.height).data }; }
            catch (e) { return null; } // картинка с чужого адреса — остаётся проверка по рамке
        }
        function onTier(t, { lat, lng }) {
            const [[s, w], [n, e]] = t.b, mask = masks.get(t.id);
            const x = (lng - w) / (e - w), y = (n - lat) / (n - s);
            // запас в 12 px экрана вокруг нарисованного: узкие коридоры и палец
            const width = Math.max(1, Math.abs(map.latLngToContainerPoint([n, e]).x - map.latLngToContainerPoint([n, w]).x));
            const height = Math.max(1, Math.abs(map.latLngToContainerPoint([s, w]).y - map.latLngToContainerPoint([n, w]).y));
            if (x < -12 / width || x > 1 + 12 / width || y < -12 / height || y > 1 + 12 / height) return false;
            if (!mask) return x >= 0 && x <= 1 && y >= 0 && y <= 1;
            const r = Math.ceil(12 * mask.w / width);
            const cx = Math.round(x * (mask.w - 1)), cy = Math.round(y * (mask.h - 1)), step = Math.max(1, Math.floor(r / 4));
            for (let j = Math.max(0, cy - r); j <= Math.min(mask.h - 1, cy + r); j += step)
                for (let i = Math.max(0, cx - r); i <= Math.min(mask.w - 1, cx + r); i += step)
                    if (mask.a[(j * mask.w + i) * 4 + 3] > 16) return true;
            return false;
        }
        const taken = () => (map.getContainer && map.getContainer().classList.contains("bp-picking")) || (o.busy && o.busy());
        // Нажатия по метке, подписи зоны и меню сюда не доходят, перетаскивание карты — не нажатие (js/bp-map.js)
        map.on("click", e => {
            if (cur === 0 || taken()) return;
            if (!(byFloor.get(cur) || []).some(t => onTier(t, e.latlng))) api.set(0);
        });
        // на window и в фазе захвата: раньше, чем другие обработчики закроют картинку или окно метки тем же Escape
        window.addEventListener("keydown", e => {
            if (e.key !== "Escape" || cur === 0 || taken() || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
            if (!document.querySelector('.bp-card-wrap, .cp-lightbox, [id$="-lightbox"]')) api.set(0);
        }, true);

        const api = {
            get active() { return cur; },
            set(f) {
                if (f === cur || !F.list.includes(f)) return;
                cur = f; show();
                if (o.onChange) o.onChange();
            },
            suspend(v) {
                box.hidden = !!v;
                if (v) { setOpen(false); api.set(0); }
            },
            // на поверхности видно всё; на этаже — его метки ярко, прочие приглушены (или скрыты)
            state(m) { return cur === 0 || floorOf(m) === cur ? "on" : only ? "hide" : "dim"; },
            dir(m) { const f = floorOf(m); return cur === 0 || f === cur ? 0 : f > cur ? 1 : -1; },
            reveal(m) { if (floorOf(m) !== cur) api.set(floorOf(m)); },
            caption(m) {
                const f = floorOf(m);
                if (!f) return "";
                const t = m.tier && F.tiers.find(x => x.id === m.tier);
                return label(f) + (t && t.name ? ` · ${t.name}` : "");
            },
            label, refresh: renderList
        };
        show();
        return api;
    }
    root.MapFloors = { init };
})(window);
