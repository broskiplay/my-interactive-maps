/* Редактор скриншота перед отправкой: обрезка, замазывание, стрелка, кружок, карандаш. Подгружается по требованию, стили — css/shot-editor.css.
   ShotEditor.open(file, { uidCorner }) → Promise<File|null>: null — отмена, исходный file — ничего не менялось. */
(function () {
    "use strict";

    const MAX_SIDE = 1920, MIN_W = 320, MIN_H = 180, MAX_BYTES = 20 * 1024 * 1024, MAX_PIXELS = 1e8, MAX_CANVAS = 16384;
    const LIME = "#c7ff3f", CYAN = "#54dcff", DARK = "#0d111b";
    const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
    const TOOLS = [
        ["crop", "Обрезка", "Проведите по снимку — останется выделенная часть", '<path d="M6 2v16h16M2 6h16v16"/>'],
        ["hide", "Замазать", "Обведите рамкой то, что нужно скрыть", '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 6v12M13 6v12M18 6v12M3 12h18"/>'],
        ["arrow", "Стрелка", "Проведите от начала стрелки к нужному месту", '<path d="M5 19 19 5M9 5h10v10"/>'],
        ["ellipse", "Кружок", "Проведите по диагонали вокруг нужного места", '<ellipse cx="12" cy="12" rx="9" ry="8"/>'],
        ["pen", "Карандаш", "Рисуйте по снимку", '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4zM14 6l3 3"/>']
    ];
    const COLORS = [[LIME, "Лаймовый"], [CYAN, "Голубой"], ["#ff4d5e", "Красный"], ["#ffd23f", "Жёлтый"], ["#ffffff", "Белый"], [DARK, "Чёрный"]];
    const UNDO = '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>';
    const RESET = '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>';

    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

    const outputs = new WeakSet(); // результаты редактора: рамка UID на них уже стояла

    async function decode(file) {
        if (window.createImageBitmap) {
            try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { /* пробуем через <img> */ }
        }
        const url = URL.createObjectURL(file);
        try {
            const img = new Image();
            img.src = url;
            await img.decode();
            return img;
        } catch (e) {
            throw new Error("Файл не открывается как изображение");
        } finally { URL.revokeObjectURL(url); }
    }

    /** Рамка UID в левом нижнем углу — та же формула, что shot_hide() с 'corner' в api/lib/shot-image.php. */
    function uidBox(W, H) {
        const s = Math.min(W / 1920, H / 1080);
        const x = Math.max(0, Math.floor(34 * s)), y = Math.max(0, Math.floor(H - 38 * s));
        const x2 = Math.min(W, Math.ceil(194 * s + Math.max(0, W - 1920 * s) / 2));
        return { type: "hide", x, y, w: x2 - x, h: H - y };
    }

    /* Замазывание: от пикселей под рамкой остаются только средние по крупным блокам (не больше 5×5), между ними — плавный переход.
       box — в пикселях холста, cols/rows посчитаны по исходнику, чтобы предпросмотр совпадал с результатом. */
    function pixelate(ctx, box, cols, rows) {
        const cw = ctx.canvas.width, ch = ctx.canvas.height;
        const x = Math.max(0, Math.floor(box.x) - 1), y = Math.max(0, Math.floor(box.y) - 1);
        const w = Math.min(cw, Math.ceil(box.x + box.w) + 1) - x, h = Math.min(ch, Math.ceil(box.y + box.h) + 1) - y;
        if (w < 1 || h < 1) return;
        const data = ctx.getImageData(x, y, w, h), px = data.data;
        const sum = new Float64Array(cols * rows * 4);
        for (let j = 0; j < h; j++) {
            const r = Math.floor(j * rows / h);
            for (let i = 0; i < w; i++) {
                const c = (r * cols + Math.floor(i * cols / w)) * 4, p = (j * w + i) * 4;
                sum[c] += px[p]; sum[c + 1] += px[p + 1]; sum[c + 2] += px[p + 2]; sum[c + 3]++;
            }
        }
        // в рамке меньше пикселей, чем блоков, — пустые блоки берут общее среднее
        const all = [0, 0, 0, 0];
        for (let c = 0; c < sum.length; c++) all[c % 4] += sum[c];
        for (let c = 0; c < sum.length; c += 4) for (let k = 0; k < 3; k++) sum[c + k] = sum[c + 3] ? sum[c + k] / sum[c + 3] : all[k] / all[3];
        for (let j = 0; j < h; j++) {
            const v = clamp((j + .5) * rows / h - .5, 0, rows - 1), r0 = Math.floor(v), r1 = Math.min(rows - 1, r0 + 1), tv = v - r0;
            for (let i = 0; i < w; i++) {
                const u = clamp((i + .5) * cols / w - .5, 0, cols - 1), c0 = Math.floor(u), c1 = Math.min(cols - 1, c0 + 1), tu = u - c0;
                const p = (j * w + i) * 4;
                for (let k = 0; k < 3; k++) {
                    const top = sum[(r0 * cols + c0) * 4 + k] * (1 - tu) + sum[(r0 * cols + c1) * 4 + k] * tu;
                    const bottom = sum[(r1 * cols + c0) * 4 + k] * (1 - tu) + sum[(r1 * cols + c1) * 4 + k] * tu;
                    px[p + k] = top * (1 - tv) + bottom * tv;
                }
                px[p + 3] = 255;
            }
        }
        ctx.putImageData(data, x, y);
    }

    /** Стрелка, эллипс или линия от руки: цветная линия с контрастной обводкой, чтобы было видно на любом фоне. */
    function drawMark(ctx, op, view, k) {
        const X = v => (v - view.x) * k, Y = v => (v - view.y) * k, lw = op.lw * k;
        const path = () => {
            ctx.beginPath();
            if (op.type === "ellipse") {
                ctx.ellipse(X((op.x1 + op.x2) / 2), Y((op.y1 + op.y2) / 2), Math.abs(op.x2 - op.x1) * k / 2, Math.abs(op.y2 - op.y1) * k / 2, 0, 0, Math.PI * 2);
                return;
            }
            if (op.type === "pen") {
                op.pts.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)));
                return;
            }
            const x1 = X(op.x1), y1 = Y(op.y1), x2 = X(op.x2), y2 = Y(op.y2);
            const a = Math.atan2(y2 - y1, x2 - x1), head = Math.min(lw * 4.5, Math.hypot(x2 - x1, y2 - y1) * .6);
            ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
            ctx.moveTo(x2 - head * Math.cos(a - .55), y2 - head * Math.sin(a - .55));
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2 - head * Math.cos(a + .55), y2 - head * Math.sin(a + .55));
        };
        ctx.save();
        ctx.lineCap = ctx.lineJoin = "round";
        path(); ctx.strokeStyle = op.color === DARK ? "rgba(255, 255, 255, .85)" : "rgba(13, 17, 27, .75)"; ctx.lineWidth = lw * 1.8; ctx.stroke();
        path(); ctx.strokeStyle = op.color; ctx.lineWidth = lw; ctx.stroke();
        ctx.restore();
    }

    /** Нарисовать часть view исходника с правками на холст canvas (его размер уже задан). */
    function paint(canvas, source, ops, view, scale1920) {
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Не хватает памяти для обработки снимка");
        const k = canvas.width / view.w, ky = canvas.height / view.h;
        ctx.fillStyle = "#000"; // прозрачность — на чёрном, как на сервере
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, view.x, view.y, view.w, view.h, 0, 0, canvas.width, canvas.height);
        const block = 32 * scale1920;
        for (const op of ops) {
            if (op.type !== "hide") continue;
            if (op.x + op.w <= view.x || op.y + op.h <= view.y || op.x >= view.x + view.w || op.y >= view.y + view.h) continue;
            pixelate(ctx, { x: (op.x - view.x) * k, y: (op.y - view.y) * ky, w: op.w * k, h: op.h * ky },
                clamp(Math.floor(op.w / block), 1, 5), clamp(Math.floor(op.h / block), 1, 5));
        }
        for (const op of ops) if (op.type === "arrow" || op.type === "ellipse" || op.type === "pen") drawMark(ctx, op, view, k);
    }

    async function render(file, source, ops, view, scale1920) {
        // у очень вытянутого кадра уменьшение до 1920 не должно делать сторону меньше 320×180 — такое сервер не примет
        const long = Math.max(view.w, view.h);
        const k = Math.min(1, MAX_CANVAS / long, Math.max(MAX_SIDE / long, MIN_W / view.w, MIN_H / view.h));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(view.w * k));
        canvas.height = Math.max(1, Math.round(view.h * k));
        paint(canvas, source, ops, view, scale1920);
        const encode = (type, q) => new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(new Error("Не получилось сохранить снимок")), type, q));
        let blob = await encode("image/png");
        if (blob.size > MAX_BYTES) blob = await encode("image/jpeg", .95);
        canvas.width = canvas.height = 0;
        const name = String(file.name || "").replace(/\.[^.]*$/, "") || "screenshot";
        const out = new File([blob], name + (blob.type === "image/jpeg" ? ".jpg" : ".png"), { type: blob.type });
        outputs.add(out);
        return out;
    }

    /** Обрезка не меньше 320×180 итоговых пикселей (с учётом уменьшения до 1920); null — внутри view так не получится. */
    function cropBox(r, view) {
        let w = Math.max(Math.round(r.w), MIN_W), h = Math.max(Math.round(r.h), MIN_H);
        w = Math.min(w, view.w); h = Math.min(h, view.h);
        if (Math.max(w, h) > MAX_SIDE) {
            h = Math.min(view.h, Math.max(h, Math.ceil(w * MIN_H / MAX_SIDE)));
            w = Math.min(view.w, Math.max(w, Math.ceil(h * MIN_W / MAX_SIDE)));
        }
        const k = Math.min(1, MAX_SIDE / Math.max(w, h));
        if (Math.round(w * k) < MIN_W || Math.round(h * k) < MIN_H) return null;
        const x = clamp(Math.round(r.x + r.w / 2 - w / 2), view.x, view.x + view.w - w);
        const y = clamp(Math.round(r.y + r.h / 2 - h / 2), view.y, view.y + view.h - h);
        return { type: "crop", x, y, w, h };
    }

    function edit(file, source, W, H, uidCorner) {
        return new Promise((resolve, reject) => {
            const scale1920 = Math.min(W / 1920, H / 1080);
            const initial = uidCorner ? [uidBox(W, H)] : [];
            let ops = initial.slice(), tool = "hide", color = LIME, drag = null, k = 1, busy = false, done = false, frame = 0;

            const button = (cls, attr, label, icon) => `<button type="button" class="se-btn ${cls}" ${attr} aria-label="${label}" title="${label}">${svg(icon)}</button>`;
            const dlg = document.createElement("dialog");
            dlg.className = "se-dlg";
            dlg.setAttribute("aria-label", "Редактор скриншота");
            dlg.innerHTML = `<div class="se-box"><h2 class="se-title">Редактор снимка</h2>` +
                `<div class="se-history">${button("se-icon", 'data-act="undo"', "Отменить последнее действие", UNDO)}${button("se-icon", 'data-act="reset"', "Сбросить всё", RESET)}</div>` +
                `<div class="se-stage"><canvas class="se-canvas" role="img" aria-label="Снимок"></canvas></div>` +
                `<p class="se-hint" role="status" aria-live="polite"></p>` +
                `<div class="se-colors" role="group" aria-label="Цвет рисунка">` +
                COLORS.map(([c, name]) => `<button type="button" class="se-color" data-color="${c}" style="--se-swatch:${c}" aria-label="${name}" title="${name}" aria-pressed="${c === color}"></button>`).join("") +
                `</div>` +
                `<div class="se-tools" role="group" aria-label="Инструменты">` +
                TOOLS.map(([id, label, , icon]) => `<button type="button" class="se-btn se-tool" data-tool="${id}" aria-label="${label}" title="${label}" aria-pressed="false">${svg(icon)}<span>${label}</span></button>`).join("") +
                `</div><div class="se-actions"><button type="button" class="se-btn" data-act="cancel">Отмена</button><button type="button" class="se-btn se-main" data-act="done">Готово</button></div></div>`;
            const $ = s => dlg.querySelector(s);
            const stage = $(".se-stage"), canvas = $(".se-canvas"), hint = $(".se-hint");
            const layer = document.createElement("canvas"); // снимок с правками — чтобы не пересчитывать на каждом движении пальца

            const viewOf = () => {
                for (let i = ops.length - 1; i >= 0; i--) if (ops[i].type === "crop") return ops[i];
                return { x: 0, y: 0, w: W, h: H };
            };
            const say = text => { hint.textContent = text; };

            function draw() {
                const ctx = canvas.getContext("2d"), view = viewOf();
                ctx.drawImage(layer, 0, 0);
                if (!drag) return;
                if (drag.tool === "arrow" || drag.tool === "ellipse" || drag.tool === "pen") return drawMark(ctx, mark(), view, k);
                const x = (Math.min(drag.x1, drag.x2) - view.x) * k, y = (Math.min(drag.y1, drag.y2) - view.y) * k;
                const w = Math.abs(drag.x2 - drag.x1) * k, h = Math.abs(drag.y2 - drag.y1) * k;
                const line = Math.max(1, canvas.width / canvas.clientWidth) * 2;
                ctx.save();
                if (drag.tool === "crop") {
                    ctx.beginPath(); ctx.rect(0, 0, canvas.width, canvas.height); ctx.rect(x, y, w, h);
                    ctx.fillStyle = "rgba(13, 17, 27, .65)"; ctx.fill("evenodd");
                } else {
                    ctx.fillStyle = "rgba(84, 220, 255, .3)"; ctx.fillRect(x, y, w, h);
                }
                ctx.strokeStyle = DARK; ctx.lineWidth = line; ctx.strokeRect(x, y, w, h);
                ctx.setLineDash([line * 3, line * 2]); ctx.strokeStyle = CYAN; ctx.strokeRect(x, y, w, h);
                ctx.restore();
            }

            /** Пересчитать размер холста и слой с правками. */
            function refresh() {
                frame = 0;
                if (done) return;
                const view = viewOf(), aw = stage.clientWidth, ah = stage.clientHeight;
                if (aw < 1 || ah < 1) return;
                const fit = Math.min(aw / view.w, ah / view.h), dpr = Math.min(2, window.devicePixelRatio || 1);
                const cssW = Math.max(1, Math.round(view.w * fit)), cssH = Math.max(1, Math.round(view.h * fit));
                canvas.style.width = cssW + "px"; canvas.style.height = cssH + "px";
                layer.width = canvas.width = Math.max(1, Math.round(cssW * dpr));
                layer.height = canvas.height = Math.max(1, Math.round(cssH * dpr));
                k = canvas.width / view.w;
                try { paint(layer, source, ops, view, scale1920); } catch (e) { return finish(null, e); }
                draw();
            }
            const later = () => { if (!frame) frame = requestAnimationFrame(refresh); };

            function state() {
                const same = ops.length === initial.length && ops.every((op, i) => op === initial[i]);
                $('[data-act="undo"]').disabled = busy || !ops.length;
                $('[data-act="reset"]').disabled = busy || same;
                $('[data-act="done"]').disabled = busy;
                // кнопка с фокусом стала недоступной — фокус не должен пропасть из окна
                if (document.activeElement && document.activeElement.disabled && dlg.contains(document.activeElement)) $(`[data-tool="${tool}"]`).focus();
            }
            const changed = () => { drag = null; state(); refresh(); };

            function setTool(id) {
                tool = id;
                for (const b of dlg.querySelectorAll(".se-tool")) b.setAttribute("aria-pressed", String(b.dataset.tool === id));
                say(TOOLS.find(t => t[0] === id)[2]);
            }

            function point(e) {
                const rect = canvas.getBoundingClientRect(), view = viewOf();
                return {
                    x: clamp(view.x + (e.clientX - rect.left) / rect.width * view.w, view.x, view.x + view.w),
                    y: clamp(view.y + (e.clientY - rect.top) / rect.height * view.h, view.y, view.y + view.h)
                };
            }
            const mark = () => {
                const view = viewOf();
                return { type: drag.tool, x1: drag.x1, y1: drag.y1, x2: drag.x2, y2: drag.y2, pts: drag.pts, color, lw: Math.max(2, Math.max(view.w, view.h) / 220) };
            };

            // начать можно и чуть мимо снимка (точка прижмётся к краю) — так проще захватить угол
            stage.addEventListener("pointerdown", e => {
                if (busy || drag || !e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                const p = point(e);
                drag = { id: e.pointerId, tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, pts: [[p.x, p.y]], cx: e.clientX, cy: e.clientY, far: 0 };
                try { stage.setPointerCapture(e.pointerId); } catch (err) { /* указатель уже отпущен */ }
            });
            const move = e => {
                const p = point(e);
                drag.x2 = p.x; drag.y2 = p.y;
                const far = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
                // линия от руки может вернуться к началу — для неё важно, как далеко уводили
                if (drag.tool === "pen") { drag.pts.push([p.x, p.y]); drag.far = Math.max(drag.far, far); } else drag.far = far;
            };
            stage.addEventListener("pointermove", e => {
                if (!drag || e.pointerId !== drag.id) return;
                move(e); draw();
            });
            stage.addEventListener("pointerup", e => {
                if (!drag || e.pointerId !== drag.id) return;
                move(e);
                const view = viewOf();
                const x = Math.floor(Math.min(drag.x1, drag.x2)), y = Math.floor(Math.min(drag.y1, drag.y2));
                const box = { x, y, w: Math.ceil(Math.max(drag.x1, drag.x2)) - x, h: Math.ceil(Math.max(drag.y1, drag.y2)) - y };
                say(TOOLS.find(t => t[0] === drag.tool)[2]); // убрать прошлое предупреждение
                if (drag.far >= (drag.tool === "pen" ? 3 : 8)) {
                    // жест целиком мимо снимка прижимается в одну точку — рисовать там нечего
                    if (drag.tool === "arrow" || drag.tool === "pen") { if (box.w > 0 || box.h > 0) ops.push(mark()); }
                    else if (box.w > 0 && box.h > 0) {
                        if (drag.tool === "ellipse") ops.push(mark());
                        else if (drag.tool === "hide") ops.push({ type: "hide", ...box });
                        else {
                            const crop = cropBox(box, view);
                            if (crop && (crop.w < view.w || crop.h < view.h)) ops.push(crop);
                            else if (!crop || box.w < view.w || box.h < view.h) say(`Меньше ${MIN_W}×${MIN_H} обрезать нельзя`);
                        }
                    }
                }
                changed();
            });
            const drop = e => { if (drag && e.pointerId === drag.id) { drag = null; draw(); } };
            stage.addEventListener("pointercancel", drop);
            stage.addEventListener("lostpointercapture", drop);
            stage.addEventListener("contextmenu", e => e.preventDefault()); // долгое нажатие пальцем не должно открывать меню

            function undo() { if (!busy && ops.length) { ops.pop(); changed(); } }

            function finish(result, error) {
                if (done) return;
                done = true;
                observer.disconnect();
                cancelAnimationFrame(frame);
                for (const [type, fn] of guards) window.removeEventListener(type, fn, true);
                if (dlg.open) dlg.close();
                dlg.remove();
                layer.width = layer.height = canvas.width = canvas.height = 0;
                if (error) reject(error); else resolve(result);
            }

            async function apply() {
                if (busy) return;
                if (!ops.length) return finish(file);
                busy = true; drag = null; state(); say("Сохраняем…");
                try {
                    const out = await render(file, source, ops, viewOf(), scale1920);
                    finish(out);
                } catch (e) {
                    busy = false; state();
                    say(e.message || "Не получилось сохранить снимок");
                }
            }

            dlg.addEventListener("click", e => {
                e.stopPropagation();
                const b = e.target.closest("button");
                if (!b || b.disabled) return;
                if (b.dataset.color) {
                    color = b.dataset.color;
                    for (const c of dlg.querySelectorAll(".se-color")) c.setAttribute("aria-pressed", String(c === b));
                    if (tool === "crop" || tool === "hide") setTool("pen"); // цвет выбирают, чтобы рисовать
                } else if (b.dataset.tool) setTool(b.dataset.tool);
                else if (b.dataset.act === "undo") undo();
                else if (b.dataset.act === "reset") { ops = initial.slice(); changed(); }
                else if (b.dataset.act === "cancel") finish(null);
                else if (b.dataset.act === "done") apply();
            });
            dlg.addEventListener("pointerdown", e => e.stopPropagation());
            for (const type of ["dragover", "drop"]) dlg.addEventListener(type, e => e.preventDefault());
            dlg.addEventListener("cancel", e => { e.preventDefault(); finish(null); }); // «Назад» на телефоне
            dlg.addEventListener("close", () => finish(null));

            // перехват на window: горячие клавиши карты и вставка в форму под редактором не должны срабатывать
            const onKey = e => {
                e.stopImmediatePropagation();
                if (e.type !== "keydown") return;
                if (e.key === "Escape") { e.preventDefault(); finish(null); }
                else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ") { e.preventDefault(); undo(); }
            };
            const onPaste = e => { e.preventDefault(); e.stopImmediatePropagation(); };
            const guards = [["keydown", onKey], ["keypress", onKey], ["keyup", onKey], ["paste", onPaste]];
            for (const [type, fn] of guards) window.addEventListener(type, fn, true);

            const observer = new ResizeObserver(later);
            document.body.appendChild(dlg);
            setTool(tool);
            state();
            try { dlg.showModal(); } catch (e) { return finish(null, e); }
            observer.observe(stage);
            refresh();
        });
    }

    async function open(file, { uidCorner = false } = {}) {
        const source = await decode(file);
        const W = source.naturalWidth || source.width, H = source.naturalHeight || source.height;
        try {
            if (!W || !H) throw new Error("Файл не открывается как изображение");
            if (W * H > MAX_PIXELS) throw new Error("Снимок слишком большой — уменьшите его и выберите снова");
            return await edit(file, source, W, H, uidCorner && !outputs.has(file));
        } finally { if (source.close) source.close(); }
    }

    window.ShotEditor = { open };
})();
