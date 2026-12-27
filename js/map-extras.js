// Общие дополнения для всех карт (подключается до js/app.js каждой игры):
//   MapExtras.progressCard — блок «По регионам» / «По локациям» под общим прогрессом;
//   MapExtras.mapsProgress — прогресс по всем картам игры (progress-index.json + localStorage + облако);
//   MapExtras.settingsSync — выбор категорий и «Скрыть отмеченные» в облаке (users/{uid}/mapProgress/<префикс>_settings);
//   MapExtras.marks        — мои отметки: флажки «Важно»/«Позже» и заметки (localStorage + поля flags/notes документа прогресса
//                            карты), значки на пинах (MapExtras.badges) и фильтр «только мои отметки»;
//   MapExtras.focusMode    — режим «только карта»; MapExtras.hotkeys — горячие клавиши;
//   MapExtras.recordVisit  — последние открытые карты для главной; MapExtras.suggestMove / reportError — правка места и
//                            сообщение об ошибке в очередь правок (Firestore reports, разбор на /reports/);
//   на смартфоне окно метки открывается под меткой (belowMode).
(function () {
    "use strict";

    const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const LS = {
        get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
        set(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* localStorage недоступен */ } },
        del(key) { try { localStorage.removeItem(key); } catch (e) { /* localStorage недоступен */ } },
        json(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } }
    };

    // ---------- Блок прогресса по регионам / локациям ----------
    // rows: [{ id, name, found, total, current?, href? }]; клик по строке — onPick(row) или переход по href
    function progressCard({ anchor, title, storeKey, onPick }) {
        const box = document.createElement("details");
        box.className = "region-progress";
        box.open = LS.get(storeKey) === "1";
        box.innerHTML = `<summary><span>${esc(title)}</span><span class="rp-sum"></span></summary><div class="rp-list"></div>`;
        if (anchor) anchor.insertAdjacentElement("afterend", box);
        box.addEventListener("toggle", () => LS.set(storeKey, box.open ? "1" : ""));
        let rows = [];
        box.addEventListener("click", e => {
            const b = e.target.closest(".rp-row");
            if (!b || !box.contains(b)) return;
            const row = rows[+b.dataset.i];
            if (!row) return;
            if (onPick) onPick(row);
            else if (row.href && !row.current) location.href = row.href;
        });
        return {
            el: box,
            render(list) {
                rows = list.filter(r => r.total > 0);
                box.hidden = rows.length < 2;
                const done = rows.filter(r => r.found >= r.total).length;
                box.querySelector(".rp-sum").textContent = rows.length ? `${done} из ${rows.length} завершено` : "";
                box.querySelector(".rp-list").innerHTML = rows.map((r, i) => {
                    const pct = Math.floor(r.found / r.total * 100);
                    const full = r.found >= r.total;
                    const clickable = onPick || (r.href && !r.current);
                    return `<${clickable ? 'button type="button"' : "div"} class="rp-row${r.current ? " is-current" : ""}${full ? " is-full" : ""}" data-i="${i}"${r.current ? ' aria-current="true"' : ""}>` +
                        `<span class="rp-name">${esc(r.name)}</span><span class="rp-num">${full ? "✓ " : ""}${r.found}/${r.total}</span>` +
                        `<span class="rp-bar"><i style="width:${pct}%"></i></span></${clickable ? "button" : "div"}>`;
                }).join("");
            }
        };
    }

    // ---------- Прогресс по всем картам игры ----------
    // maps: [{ id, name, file (имя файла меток, ключ в progress-index.json), href }]
    // Текущая карта считается движком (те же цифры, что в общем прогрессе), остальные — по индексу и найденному
    // из localStorage; у вошедшего — из облака (документ прогресса каждой карты), облако главнее.
    function mapsProgress({ anchor, title = "По локациям", storeKey, maps, currentId, foundKey, cloud, cloudDocId, indexUrl = "data/progress-index.json" }) {
        const card = progressCard({ anchor, title, storeKey });
        let index = null, current = { found: 0, total: 0 }, cloudFound = {};
        warm(maps.filter(m => m.id !== currentId).map(m => cloudDocId(m.id)));
        fetch(indexUrl).then(r => r.ok ? r.json() : null).catch(() => null).then(d => { index = d || {}; render(); });
        function foundOf(id) {
            const list = cloudFound[id] || LS.json(foundKey(id), []);
            return new Set((Array.isArray(list) ? list : []).map(String));
        }
        function render() {
            card.render(maps.map(m => {
                if (m.id === currentId) return { ...m, current: true, found: current.found, total: current.total };
                const ids = index && index[m.file];
                if (!Array.isArray(ids)) return { ...m, found: 0, total: 0 };
                const f = foundOf(m.id);
                return { ...m, found: ids.reduce((n, id) => n + (f.has(String(id)) ? 1 : 0), 0), total: ids.length };
            }));
        }
        return {
            render(counts) { current = counts; render(); },
            // после входа: найденное на других картах берём из облака
            async pullCloud() {
                const c = cloud();
                if (!c.db || !c.user) { cloudFound = {}; render(); return; }
                const uid = c.user.uid, col = c.db.collection("users").doc(uid).collection("mapProgress");
                const others = maps.filter(m => m.id !== currentId);
                const docs = await Promise.all(others.map(m => col.doc(cloudDocId(m.id)).get().catch(() => null)));
                if (!c.user || c.user.uid !== uid) return;
                cloudFound = {};
                docs.forEach((d, i) => { if (d && d.exists && Array.isArray(d.data().foundIds)) cloudFound[others[i].id] = d.data().foundIds; });
                render();
            }
        };
    }

    // Эти документы понадобятся сразу после прогресса карты: js/cloud-store.js прочитает их тем же запросом
    function warm(ids) { window.BPCloudWarm = (window.BPCloudWarm || []).concat(ids.map(id => "mapProgress/" + id)); }

    // ---------- Настройки показа в облаке ----------
    // read() → { hidden: [...], hideFound }, apply(s) — применить пришедшие с другого устройства.
    // Время изменения хранится рядом (<префикс>_settings_at): при входе побеждает более свежая сторона.
    function settingsSync({ pfx, cloud, read, apply }) {
        const atKey = pfx + "_settings_at", docId = pfx + "_settings", locKey = pfx + "_locate";
        // подсветка категорий («лупа», js/map-core.js: getLocate/setLocate) — часть тех же настроек
        const hasLocate = typeof getLocate === "function" && typeof setLocate === "function";
        if (hasLocate) { const saved = LS.json(locKey, null); if (Array.isArray(saved)) setLocate(saved); }
        const locate = () => hasLocate ? getLocate().map(String).sort() : [];
        const snap = () => { const s = read(); return JSON.stringify({ hidden: [...s.hidden].map(String).sort(), hideFound: !!s.hideFound, locate: locate() }); };
        let last = snap(), timer = null, applying = false;
        warm([docId]);
        const ref = () => { const c = cloud(); return c.db && c.user ? c.db.collection("users").doc(c.user.uid).collection("mapProgress").doc(docId) : null; };
        function push() {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const r = ref();
                if (!r) return;
                const s = JSON.parse(last);
                r.set({ hidden: s.hidden, hideFound: s.hideFound, locate: s.locate, at: +LS.get(atKey) || Date.now() })
                    .catch(err => console.warn("Не удалось сохранить настройки карты в Firestore:", err));
            }, 800);
        }
        return {
            // вызывать после любого изменения фильтров или «Скрыть отмеченные»
            touch() {
                if (applying) return;
                const s = snap();
                if (s === last) return;
                last = s;
                LS.set(atKey, String(Date.now()));
                if (hasLocate) LS.set(locKey, JSON.stringify(locate()));
                push();
            },
            async pull() {
                const r = ref();
                if (!r) return;
                try {
                    const d = await r.get();
                    const localAt = +LS.get(atKey) || 0;
                    const data = d.exists ? d.data() : null;
                    if (data && Array.isArray(data.hidden) && (+data.at || 0) > localAt) {
                        applying = true;
                        try {
                            apply({ hidden: data.hidden, hideFound: !!data.hideFound });
                            if (hasLocate && Array.isArray(data.locate)) {
                                setLocate(data.locate);
                                LS.set(locKey, JSON.stringify(locate()));
                                if (typeof renderFilters === "function") renderFilters();
                                if (typeof redrawPins === "function") redrawPins();
                            }
                        } finally { applying = false; }
                        last = snap();
                        LS.set(atKey, String(+data.at));
                    } else if (localAt > (data ? +data.at || 0 : 0)) push();
                } catch (err) { console.warn("Не удалось загрузить настройки карты из Firestore:", err); }
            }
        };
    }

    // ---------- Словарь «id метки → значение» для одной карты (заметки, флажки) ----------
    // localStorage + облако; правки, сделанные до первой синхронизации, накладываются на облачную версию.
    function dictStore(keyFn, cleanVal) {
        let cache = null, cacheKey = null, base = null;
        const clean = obj => {
            const out = {};
            if (obj && typeof obj === "object" && !Array.isArray(obj)) Object.keys(obj).forEach(id => { const v = cleanVal(obj[id]); if (v) out[String(id)] = v; });
            return out;
        };
        const load = () => {
            const k = keyFn();
            if (cacheKey !== k) { cache = clean(LS.json(k, {})); cacheKey = k; }
            return cache;
        };
        const save = () => { const all = load(); Object.keys(all).length ? LS.set(cacheKey, JSON.stringify(all)) : LS.del(cacheKey); };
        window.addEventListener("storage", e => { if (e.key === cacheKey) cacheKey = null; }); // записала соседняя вкладка
        return {
            get: id => load()[String(id)] || "",
            set(id, v) { const all = load(), c = cleanVal(v); if (c) all[String(id)] = c; else delete all[String(id)]; save(); },
            all: () => ({ ...load() }),
            snapshot(was) { base = JSON.stringify(was ? clean(was) : load()); },
            base: () => base ? JSON.parse(base) : {},
            // obj — значение из облака (undefined: поля в документе ещё нет — оставляем своё); true — облако надо обновить
            fromCloud(obj) {
                const local = load();
                if (obj == null) { base = null; return Object.keys(local).length > 0; }
                const next = clean(obj), was = base ? JSON.parse(base) : null;
                base = null;
                let changed = false;
                if (was) new Set([...Object.keys(was), ...Object.keys(local)]).forEach(id => {
                    if ((was[id] || "") === (local[id] || "")) return; // на этом устройстве не трогали
                    if (local[id]) next[id] = local[id]; else delete next[id];
                    changed = true;
                });
                // отметки гостя: чего в облаке нет — добавляем, облачное не перебиваем
                if (typeof localIsGuest === "function" && localIsGuest()) Object.keys(local).forEach(id => {
                    if (!next[id]) { next[id] = local[id]; changed = true; }
                });
                cache = next;
                save();
                return changed;
            },
            // импорт из файла: добавляем недостающее, своё не затираем
            merge(obj) {
                const all = load(), add = clean(obj);
                let n = 0;
                Object.keys(add).forEach(id => { if (!all[id]) { all[id] = add[id]; n++; } });
                if (n) save();
                return n;
            }
        };
    }

    // ---------- Мои отметки: флажки «Важно» / «Позже», заметки, значки на пинах, фильтр ----------
    const NOTE_MAX = 500;
    const FLAGS = {
        star: { name: "Важно", glyph: "★", color: "#f0b429" },
        later: { name: "Позже", glyph: "◷", color: "#4f9fe0" }
    };
    let activeMarks = null; // одна карта на странице: значки рисует MapExtras.badges

    // key(kind) — ключ localStorage ("notes" | "flags"); onSave() — записать в облако; onChange(id) — перерисовать метки;
    // onFilter() — пересчитать видимость меток; markers() — все метки карты (для фильтра по категориям)
    function marks({ key, map, markers, onSave, onChange, onFilter }) {
        const notes = dictStore(() => key("notes"), v => String(v == null ? "" : v).trim().slice(0, NOTE_MAX));
        const flags = dictStore(() => key("flags"), v => FLAGS[v] ? v : "");
        const filter = new Set(); // "star" | "later" | "note"
        let catCache = null, filterBox = null;

        const relayout = () => {
            const m = map && map(), p = m && m._popup;
            if (m && m.bp) { m.refitPopup(); return; } // карта на MapLibre (js/bp-map.js)
            if (p && p.isOpen && p.isOpen()) { p._updateLayout(); p._updatePosition(); fitPopup(m); }
        };
        const flagsHtml = id => {
            const cur = flags.get(id);
            return `<div class="bp-flags" data-mark-id="${esc(id)}">` + Object.keys(FLAGS).map(f =>
                `<button type="button" class="bp-flag${cur === f ? " is-on" : ""}" data-flag="${f}" title="${FLAGS[f].name}" aria-pressed="${cur === f}" style="--flag:${FLAGS[f].color}"><span aria-hidden="true">${FLAGS[f].glyph}</span>${FLAGS[f].name}</button>`).join("") + `</div>`;
        };
        const noteHtml = id => {
            const t = notes.get(id);
            return t
                ? `<div class="bp-note" data-mark-id="${esc(id)}"><div class="bp-note-head"><span>Моя заметка</span><button type="button" class="bp-note-edit">Изменить</button></div><div class="bp-note-text">${esc(t)}</div></div>`
                : `<div class="bp-note is-empty" data-mark-id="${esc(id)}"><button type="button" class="bp-note-add" title="Добавить свою заметку к метке"><span aria-hidden="true">✎</span>Заметка</button></div>`;
        };
        function changed(id) {
            catCache = null;
            renderFilter();
            if (onSave) onSave(id);
            if (onChange) onChange(id);
            if (filter.size && onFilter) onFilter();
        }
        function openEditor(box) {
            const id = box.dataset.markId, t = notes.get(id);
            box.classList.remove("is-empty");
            box.innerHTML = `<label class="bp-note-head" for="bp-note-ta"><span>Моя заметка</span><span class="bp-note-left">${t.length}/${NOTE_MAX}</span></label>` +
                `<textarea id="bp-note-ta" class="bp-note-ta" maxlength="${NOTE_MAX}" rows="3" placeholder="Например: вернуться с ключом">${esc(t)}</textarea>` +
                `<div class="bp-note-actions"><button type="button" class="bp-note-save">Сохранить</button><button type="button" class="bp-note-cancel">Отмена</button>${t ? '<button type="button" class="bp-note-del">Удалить</button>' : ""}</div>`;
            const ta = box.querySelector("textarea");
            // клавиши в поле не должны двигать карту и запускать горячие клавиши
            ["keydown", "keypress", "keyup"].forEach(ev => ta.addEventListener(ev, e => e.stopPropagation()));
            ta.addEventListener("keydown", e => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(box, ta.value); }
                else if (e.key === "Escape") { e.preventDefault(); closeEditor(box); }
            });
            ta.addEventListener("input", () => { box.querySelector(".bp-note-left").textContent = `${ta.value.length}/${NOTE_MAX}`; });
            relayout();
            ta.focus({ preventScroll: true });
            ta.setSelectionRange(ta.value.length, ta.value.length);
        }
        function closeEditor(box) { box.outerHTML = noteHtml(box.dataset.markId); relayout(); }
        function commit(box, text) {
            const id = box.dataset.markId, t = String(text || "").trim().slice(0, NOTE_MAX);
            if (t === notes.get(id)) { closeEditor(box); return; }
            notes.set(id, t);
            closeEditor(box);
            changed(id);
        }
        function toggleFlag(id, f) {
            flags.set(id, flags.get(id) === f ? "" : f);
            document.querySelectorAll(".bp-flags").forEach(b => { if (b.dataset.markId === String(id)) b.outerHTML = flagsHtml(id); });
            changed(id);
        }
        document.addEventListener("click", e => {
            const fb = e.target.closest(".bp-flag");
            if (fb) { toggleFlag(fb.closest(".bp-flags").dataset.markId, fb.dataset.flag); return; }
            const box = e.target.closest(".bp-note");
            if (box) {
                if (e.target.closest(".bp-note-add, .bp-note-edit")) openEditor(box);
                else if (e.target.closest(".bp-note-save")) commit(box, box.querySelector("textarea").value);
                else if (e.target.closest(".bp-note-cancel")) closeEditor(box);
                else if (e.target.closest(".bp-note-del")) commit(box, "");
                return;
            }
            const chip = e.target.closest(".mf-chip");
            if (chip && filterBox && filterBox.contains(chip)) {
                const k = chip.dataset.mf;
                filter.has(k) ? filter.delete(k) : filter.add(k);
                catCache = null;
                renderFilter();
                if (onFilter) onFilter();
            }
        });

        // ---- фильтр в сайдбаре ----
        function renderFilter() {
            if (!filterBox) return;
            // считаем только метки, которые есть на карте: отметки снятых меток хранятся (метку могут вернуть), но не показываются
            const n = { star: 0, later: 0, note: 0 };
            (markers ? markers() : []).forEach(m => {
                const f = flags.get(m.id);
                if (f) n[f]++;
                if (notes.get(m.id)) n.note++;
            });
            filterBox.hidden = !filter.size && !n.star && !n.later && !n.note;
            const chip = (k, glyph, name, color) => `<button type="button" class="mf-chip${filter.has(k) ? " is-on" : ""}" data-mf="${k}" aria-pressed="${filter.has(k)}"${color ? ` style="--flag:${color}"` : ""}${n[k] || filter.has(k) ? "" : " disabled"}><span aria-hidden="true">${glyph}</span>${name}<b>${n[k]}</b></button>`;
            filterBox.innerHTML = `<p class="mf-label">${filter.size ? "Показаны только мои отметки" : "Мои отметки"}</p><div class="mf-chips">` +
                chip("star", FLAGS.star.glyph, FLAGS.star.name, FLAGS.star.color) + chip("later", FLAGS.later.glyph, FLAGS.later.name, FLAGS.later.color) + chip("note", "✎", "Заметки") + `</div>`;
        }
        const pass = id => {
            if (!filter.size) return true;
            id = String(id);
            const f = flags.get(id);
            return (f && filter.has(f)) || (filter.has("note") && !!notes.get(id));
        };

        const api = {
            html: id => ({ flags: flagsHtml(id), note: noteHtml(id) }),
            note: id => notes.get(id),
            flag: id => flags.get(id),
            pass,
            filterActive: () => filter.size > 0,
            // при включённом фильтре категория видна, если в ней есть подходящие метки (выбор категорий не меняется)
            catShown(cat) {
                if (!catCache) { catCache = new Set(); (markers ? markers() : []).forEach(m => { if (pass(m.id)) catCache.add(m.cat); }); }
                return catCache.has(cat);
            },
            filterUI(anchor) {
                filterBox = document.createElement("div");
                filterBox.className = "marks-filter";
                if (anchor) anchor.insertAdjacentElement("afterend", filterBox);
                renderFilter();
            },
            // список меток изменился (загрузка, удаление, правки автора) — вызывает renderProgress карты
            refresh() { catCache = null; renderFilter(); },
            cloudFields: () => ({ notes: notes.all(), flags: flags.all() }),
            exportFields: () => ({ notes: notes.all(), flags: flags.all() }),
            // точка отсчёта для правок до первой синхронизации; was — сохранённая прошлым визитом (cloudBase в js/map-core.js)
            snapshot(was) { notes.snapshot(was && was.notes); flags.snapshot(was && was.flags); },
            base: () => ({ notes: notes.base(), flags: flags.base() }),
            fromCloud(data) {
                const a = notes.fromCloud(data ? data.notes : undefined), b = flags.fromCloud(data ? data.flags : undefined);
                catCache = null;
                renderFilter();
                return a || b;
            },
            merge(data) {
                const n = (data ? notes.merge(data.notes) + flags.merge(data.flags) : 0);
                if (n) { catCache = null; renderFilter(); }
                return n;
            }
        };
        activeMarks = api;
        return api;
    }

    // Значки на пине: флажок справа сверху, заметка слева сверху. (cx, cy) — центр «головки», r — её радиус в пикселях
    const badgeSprites = new Map();
    function badgeSprite(kind) {
        let s = badgeSprites.get(kind);
        if (s) return s;
        const R = 7, k = 3, c = document.createElement("canvas");
        c.width = c.height = R * 2 * k;
        const ctx = c.getContext("2d");
        ctx.scale(k, k);
        ctx.beginPath(); ctx.arc(R, R, R - .8, 0, Math.PI * 2);
        ctx.fillStyle = kind === "note" ? "#f4efe2" : kind === "under" ? "#1b2440" : FLAGS[kind].color;
        ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 2; ctx.shadowOffsetY = .6;
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.lineWidth = 1.3; ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.stroke();
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        if (kind === "star") {
            ctx.beginPath();
            for (let i = 0; i < 10; i++) {
                const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 1.75 : 4.1;
                ctx[i ? "lineTo" : "moveTo"](R + Math.cos(a) * rr, R + .3 + Math.sin(a) * rr);
            }
            ctx.closePath(); ctx.fillStyle = "#fff"; ctx.fill();
        } else if (kind === "under") { // стрелка вниз: метка под землей
            ctx.beginPath(); ctx.moveTo(R, R - 3.4); ctx.lineTo(R, R + 3); ctx.moveTo(R - 2.7, R + .4); ctx.lineTo(R, R + 3.2); ctx.lineTo(R + 2.7, R + .4);
            ctx.lineWidth = 1.7; ctx.strokeStyle = "#7fd4ff"; ctx.stroke();
        } else if (kind === "later") {
            ctx.beginPath(); ctx.arc(R, R, 4.3, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
            ctx.beginPath(); ctx.moveTo(R, R - 2.8); ctx.lineTo(R, R); ctx.lineTo(R + 2.1, R + 1.2);
            ctx.lineWidth = 1.5; ctx.strokeStyle = FLAGS.later.color; ctx.stroke();
        } else {
            ctx.beginPath();
            [-2, 0, 2].forEach((dy, i) => { ctx.moveTo(R - 3, R + dy); ctx.lineTo(R + (i === 2 ? 1 : 3), R + dy); });
            ctx.lineWidth = 1.2; ctx.strokeStyle = "#5a4a2c"; ctx.stroke();
        }
        badgeSprites.set(kind, c);
        return c;
    }
    function badges(ctx, cx, cy, r, id) {
        if (!activeMarks || id == null) return;
        const f = activeMarks.flag(id), n = activeMarks.note(id);
        if (!f && !n) return;
        const R = Math.max(5.5, r * .56), d = r * .76;
        if (f) ctx.drawImage(badgeSprite(f), cx + d - R, cy - d - R, R * 2, R * 2);
        if (n) ctx.drawImage(badgeSprite("note"), cx - d - R, cy - d - R, R * 2, R * 2);
    }

    // ---------- Экран не гаснет, пока открыта карта (Screen Wake Lock) ----------
    // Замок снимает система, когда вкладка уходит в фон или экран блокируют, — берём заново при возврате.
    // Некоторые браузеры разрешают замок только после жеста — повторяем попытку на первом касании или клавише.
    (function keepAwake() {
        if (!("wakeLock" in navigator)) return; // старые браузеры (например, iOS до 16.4): экран гаснет по настройкам устройства
        let lock = null, busy = false;
        async function acquire() {
            if (lock || busy || document.visibilityState !== "visible") return;
            busy = true;
            try {
                lock = await navigator.wakeLock.request("screen");
                lock.addEventListener("release", () => { lock = null; });
            } catch (e) { lock = null; } finally { busy = false; }
        }
        document.addEventListener("visibilitychange", acquire);
        ["pointerdown", "touchstart", "keydown"].forEach(t => window.addEventListener(t, acquire, { passive: true }));
        acquire();
    })();

    // ---------- Режим «только карта» (второй монитор, телефон рядом с геймпадом) ----------
    // Прячет панель, разворачивает на весь экран и не даёт экрану погаснуть (Wake Lock). Включается кнопкой, клавишей M или ?focus=1.
    function focusMode({ map }) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bp-focus-btn";
        document.body.appendChild(btn);
        let on = false, wasCollapsed = false, lock = null;
        const sidebar = () => document.getElementById("sidebar");
        const label = () => {
            btn.innerHTML = on
                ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'
                : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
            btn.title = on ? "Выйти из режима «только карта» (M или Esc)" : "Только карта: без панели, экран не гаснет (M)";
            btn.setAttribute("aria-label", btn.title);
            btn.setAttribute("aria-pressed", String(on));
        };
        const relayout = () => { const m = map(); if (m) { m.invalidateSize(); setTimeout(() => m.invalidateSize(), 350); } };
        async function wake() {
            if (!on || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
            try { lock = await navigator.wakeLock.request("screen"); } catch (e) { lock = null; }
        }
        document.addEventListener("visibilitychange", () => { if (on && document.visibilityState === "visible") wake(); });
        document.addEventListener("fullscreenchange", () => { if (on && !document.fullscreenElement && btn.dataset.fs === "1") set(false); });
        function set(v, { fullscreen = true } = {}) {
            if (v === on) return;
            on = v;
            const sb = sidebar();
            if (on) {
                wasCollapsed = !!sb && sb.classList.contains("collapsed");
                if (sb) sb.classList.add("collapsed");
                document.body.classList.add("bp-focus");
                wake();
                btn.dataset.fs = "";
                const el = document.documentElement;
                if (fullscreen && el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().then(() => { btn.dataset.fs = "1"; }).catch(() => {});
            } else {
                if (sb && !wasCollapsed) sb.classList.remove("collapsed");
                document.body.classList.remove("bp-focus");
                if (lock) { lock.release().catch(() => {}); lock = null; }
                if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
                btn.dataset.fs = "";
            }
            label();
            relayout();
        }
        btn.addEventListener("click", () => set(!on));
        label();
        if (new URLSearchParams(location.search).get("focus") === "1") set(true, { fullscreen: false });
        return { toggle: () => set(!on), get on() { return on; }, off: () => set(false) };
    }

    // ---------- Горячие клавиши на ПК (по физическим клавишам: работают и в русской раскладке) ----------
    const HOTKEYS = [
        ["/", "Поиск по меткам (или Ctrl+K)"],
        ["F", "Отметить найденным открытую метку"],
        ["I", "Флажок «Важно» на открытой метке"],
        ["L", "Флажок «Позже» на открытой метке"],
        ["N", "Заметка к открытой метке"],
        ["H", "Скрыть / показать отмеченные"],
        ["M", "Режим «только карта»"],
        ["Esc", "Закрыть окно метки"],
        ["?", "Эта подсказка"]
    ];
    function hotkeys({ map, focus }) {
        const popup = () => document.querySelector(".leaflet-popup");
        const click = sel => { const el = document.querySelector(sel); if (el) { el.click(); return true; } return false; };
        let help = null;
        document.documentElement.dataset.slash = "map"; // «/» на карте — поиск меток; поле в шапке (marker-search.tsx) само её не берёт
        function toggleHelp(show = !help) {
            if (help) { help.remove(); help = null; }
            if (!show) return;
            help = document.createElement("div");
            help.className = "bp-keys";
            help.setAttribute("role", "dialog");
            help.setAttribute("aria-label", "Горячие клавиши");
            help.innerHTML = `<div class="bp-keys-card"><h3>Горячие клавиши</h3><dl>${HOTKEYS.map(([k, t]) => `<dt><kbd>${k}</kbd></dt><dd>${t}</dd>`).join("")}</dl><button type="button" class="bp-keys-close">Понятно</button></div>`;
            help.addEventListener("click", e => { if (e.target === help || e.target.closest(".bp-keys-close")) toggleHelp(false); });
            document.body.appendChild(help);
            help.querySelector(".bp-keys-close").focus();
        }
        document.addEventListener("keydown", e => {
            const t = e.target;
            if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
                if (e.key === "Escape" && t.id === "search-input") t.blur();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); focusSearch(); return; }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (help && (e.key === "Escape" || e.code === "Slash")) { e.preventDefault(); toggleHelp(false); return; }
            if (e.key === "/" && e.code !== "Slash") { e.preventDefault(); focusSearch(); return; } // цифровой блок, другие раскладки
            switch (e.code) {
                case "Slash": e.preventDefault(); if (e.shiftKey) toggleHelp(); else focusSearch(); break;
                case "KeyF": if (click('.leaflet-popup [class*="-done-btn"][data-id]')) e.preventDefault(); break;
                case "KeyI": if (click('.leaflet-popup .bp-flag[data-flag="star"]')) e.preventDefault(); break;
                case "KeyL": if (click('.leaflet-popup .bp-flag[data-flag="later"]')) e.preventDefault(); break;
                case "KeyN": if (click(".leaflet-popup .bp-note-add, .leaflet-popup .bp-note-edit")) e.preventDefault(); break;
                case "KeyH": if (click("#hide-found-btn")) e.preventDefault(); break;
                case "KeyM": if (focus) { e.preventDefault(); focus.toggle(); } break;
                case "Escape": {
                    if (document.querySelector('[id$="-lightbox"]')) break; // сначала закрывается картинка
                    const m = map();
                    if (popup() && m) { m.closePopup(); e.preventDefault(); }
                    else if (focus && focus.on) { focus.off(); e.preventDefault(); }
                    break;
                }
            }
        });
        function focusSearch() {
            const s = document.getElementById("search-input");
            if (!s) return;
            if (focus && focus.on) focus.off();
            // поле — в шапке (web/components/map/marker-search.tsx); в узком окне его открывает лупа
            if (!s.offsetWidth) { const b = document.getElementById("tb-search"); if (b) b.click(); }
            s.focus();
            s.select();
        }
        // ссылка на подсказку в панели — только там, где есть клавиатура и мышь
        if (window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches) {
            const io = document.getElementById("io-status");
            if (io) {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "bp-keys-link";
                b.innerHTML = "<kbd>?</kbd> Горячие клавиши";
                b.addEventListener("click", () => toggleHelp(true));
                io.insertAdjacentElement("afterend", b);
            }
        }
        tidySidebar();
        return { help: toggleHelp };
    }

    // ---------- Компактная панель: кнопки над категориями занимают две строки вместо пяти ----------
    // «Показать все» и «Скрыть все» — одна кнопка-переключатель (видна та, что сейчас имеет смысл);
    // «Экспорт», «Импорт» и «Горячие клавиши» — в меню «⋯» рядом с «Добавить свою метку».
    // Кнопки только переставляются: id и обработчики движков остаются прежними.
    function tidySidebar() {
        const show = document.getElementById("show-all-btn"), hide = document.getElementById("hide-all-btn");
        const add = document.getElementById("add-marker-btn"), io = document.querySelector("#sidebar .io-row");
        if (!add || document.getElementById("bp-more-btn")) return;
        if (show && hide) {
            // видна та кнопка, что имеет смысл по фактическому состоянию: есть скрытые категории текущей карты → «Показать все»,
            // все видны → «Скрыть все». Состояние читаем из строк категорий (класс .disabled у скрытой), а не из последнего нажатия:
            // его меняют и клик по категории, и «Только эта», и сброс фильтров, и группы.
            const sync = () => {
                const rows = [...document.querySelectorAll("#filters-container .filter-row:not([hidden]) .filter-item")];
                const anyOff = rows.some(r => r.classList.contains("disabled"));
                show.hidden = !anyOff; hide.hidden = anyOff;
            };
            sync();
            const fc = document.getElementById("filters-container");
            if (fc && window.MutationObserver) new MutationObserver(sync).observe(fc, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
            [show, hide].forEach(b => b.addEventListener("click", () => setTimeout(sync, 0)));
            show.closest(".btn-group")?.classList.add("bp-compact");
        }
        const row = document.createElement("div");
        row.className = "bp-act-row";
        add.insertAdjacentElement("beforebegin", row);
        row.appendChild(add);
        const wrap = document.createElement("div");
        wrap.className = "bp-more";
        wrap.innerHTML = '<button type="button" id="bp-more-btn" class="bp-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="Ещё: экспорт, импорт, горячие клавиши" title="Ещё"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button><div class="bp-more-menu" role="menu" hidden></div>';
        row.appendChild(wrap);
        const btn = wrap.firstChild, menu = wrap.lastChild;
        if (io) [].slice.call(io.querySelectorAll("button")).forEach(b => { b.setAttribute("role", "menuitem"); menu.appendChild(b); });
        if (io) io.remove();
        const keys = document.querySelector("#sidebar .bp-keys-link");
        if (keys) { keys.setAttribute("role", "menuitem"); menu.appendChild(keys); }
        const set = open => { menu.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
        btn.addEventListener("click", e => { e.stopPropagation(); set(menu.hidden); });
        menu.addEventListener("click", e => { if (e.target.closest("button")) set(false); });
        document.addEventListener("click", e => { if (!wrap.contains(e.target)) set(false); });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { set(false); btn.focus(); } });
    }

    // ---------- Последние открытые карты (для блока «Продолжить» на главной) ----------
    function recordVisit(game, map) {
        const list = LS.json("bp_recent", []);
        const next = [{ game, map, at: Date.now() }].concat((Array.isArray(list) ? list : []).filter(r => r && !(r.game === game && r.map === map))).slice(0, 8);
        LS.set("bp_recent", JSON.stringify(next));
        dispatchEvent(new Event("bp:recent"));
    }

    // ---------- Предложить правку места метки (кнопка добавляется js/report-marker.js) ----------
    // ctx: { map(), marker(id) → { title, pos }, toData(latlng) → координаты в формате файла меток }
    let context = null, suggestUi = null;
    // Служебные кружки и линии — и на Leaflet, и на MapLibre (js/bp-map.js)
    const toLL = p => Array.isArray(p) ? { lat: +p[0], lng: +p[1] } : { lat: +p.lat, lng: +p.lng };
    const drawCircle = (map, ll, o) => map.bp ? map.addCircle(ll, o) : L.circleMarker(ll, o).addTo(map);
    const drawLine = (map, lls, o) => map.bp ? map.addLine(lls, o) : L.polyline(lls, o).addTo(map);
    function setContext(c) {
        context = c;
        const m = c.map();
        if (m && !m._bpFit) {
            m._bpFit = true;
            // карта на MapLibre (js/bp-map.js) сама подгоняет окно метки и открывает его под меткой на смартфоне
            if (m.bp) { showSuggestedFromUrl(m); return; }
            belowMode(m);
            m.on("popupopen", e => {
                e.popup._bpFitUntil = Date.now() + 1500; // после автопрокрутки; сдвиги карты самим игроком попап не сжимают
                // У края карты автопрокрутка попапа упирается в maxBounds и карта «отпрыгивает» назад, обрезая попап.
                // Пока попап открыт, границы снимаем; после закрытия карта плавно возвращается в них.
                clearTimeout(m._bpRestoreT);
                if (m.options.maxBounds && !m._bpBounds) { m._bpBounds = m.options.maxBounds; m.setMaxBounds(null); }
                e.popup._bpPanH = 0;
                setTimeout(() => fitPopup(m), 0);
                // картинка в попапе догружается позже и делает его выше
                const el = e.popup._container;
                if (el && !el._bpFit) { el._bpFit = true; el.addEventListener("load", () => fitPopup(m), true); }
            });
            m.on("moveend", () => { const p = m._popup; if (p && p._bpFitUntil > Date.now()) fitPopup(m); });
            m.on("popupclose", e => {
                const p = e.popup;
                if (p._bpMax !== undefined) { p.options.maxHeight = p._bpMax; delete p._bpMax; }
                // границы возвращаем, если следом не открылся другой попап (переход между метками)
                clearTimeout(m._bpRestoreT);
                m._bpRestoreT = setTimeout(() => {
                    if (m._bpBounds && !(m._popup && m._popup.isOpen())) { const b = m._bpBounds; m._bpBounds = null; m.setMaxBounds(b); }
                }, 60);
            });
            showSuggestedFromUrl(m);
        }
    }

    // Попап у края карты: если автопрокрутка упёрлась в границу (maxBounds) и верх не виден —
    // уменьшаем высоту попапа до свободного места, дальше он прокручивается внутри
    function fitPopup(map) {
        if (map && map.bp) { map.refitPopup(); return; }
        const p = map && map._popup;
        if (!p || !p.isOpen() || !p._container || !p._contentNode) return;
        const mr = map.getContainer().getBoundingClientRect(), r = p._container.getBoundingClientRect();
        // над меткой попап обрезается сверху, под меткой (смартфоны) — снизу
        const over = p._container.classList.contains("bp-below") ? r.bottom - (mr.bottom - 8) : mr.top + 8 - r.top;
        if (over <= 1) return;
        if (map._panAnim && map._panAnim._inProgress) return; // карта ещё едет — проверим на moveend
        // сначала пробуем сдвинуть карту (попап мог вырасти после открытия); сжимаем, только если сдвиг не помог
        const h = p._contentNode.offsetHeight;
        if (h > (p._bpPanH || 0) && r.height < mr.height - 16) { p._bpPanH = h; p._bpFitUntil = Date.now() + 1500; p._adjustPan(); return; }
        if (p._bpMax === undefined) p._bpMax = p.options.maxHeight;
        p.options.maxHeight = Math.max(150, Math.floor(p._contentNode.offsetHeight - over));
        p._updateLayout();
        p._updatePosition();
    }

    // ---------- На смартфоне окно метки открывается под меткой, а не над ней ----------
    // Якорь попапа — острие метки, попап ниже него, хвостик смотрит вверх (css/map-nm.css .bp-below).
    // Автопрокрутка Leaflet считает попап «над точкой» через _containerBottom — подставляем значение для «под точкой».
    const BELOW_MQ = window.matchMedia ? matchMedia("(max-width: 640px), (pointer: coarse) and (max-height: 500px)") : null;
    const belowOn = () => !!(BELOW_MQ && BELOW_MQ.matches);
    const BELOW_TOP = 18; // от точки метки до верха окна: под хвостиком остаётся ~6 px
    const POPUP_W = 400;  // ширина текста окна метки на ПК; к ней +16 px рамки
    const popupWidth = mapW => Math.max(240, Math.min(POPUP_W, mapW - 40));
    let belowPatched = false;
    function belowMode(map) {
        if (!belowPatched && window.L && L.Popup) {
            belowPatched = true;
            const P = L.Popup.prototype, anchor = P._getAnchor, place = P._updatePosition, layout = P._updateLayout;
            P._getAnchor = function () { return belowOn() ? L.point(0, 0) : anchor.call(this); };
            // Постоянный размер окна метки (css/map-nm.css «Размер и шрифт попапа»): ширина не зависит от длины текста,
            // на смартфоне — во весь экран с полями; высота — по высоте карты (если fitPopup не сжал окно у края)
            P._updateLayout = function () {
                if (this._map && /-popup-wrap/.test(this.options.className || "")) {
                    const size = this._map.getSize(), w = popupWidth(size.x);
                    this.options.minWidth = this.options.maxWidth = w;
                    if (this._bpMax === undefined) this.options.maxHeight = Math.max(280, Math.min(620, size.y - 130));
                    this.options.autoPanPadding = L.point(w < POPUP_W ? 12 : 30, 30);
                }
                return layout.call(this);
            };
            P._updatePosition = function () {
                place.call(this);
                const el = this._container;
                if (!this._map || !el) return;
                const below = belowOn();
                el.classList.toggle("bp-below", below);
                if (!below) { el.style.top = ""; return; }
                let top = BELOW_TOP;
                if (!this._zoomAnimated) top += this._map.latLngToLayerPoint(this._latlng).y;
                el.style.bottom = "auto";
                el.style.top = top + "px";
                this._containerBottom = -top - el.offsetHeight; // для _adjustPan: верх окна = top
            };
        }
        if (BELOW_MQ) {
            const onChange = () => { if (map._popup && map._popup.isOpen()) map._popup.update(); };
            BELOW_MQ.addEventListener ? BELOW_MQ.addEventListener("change", onChange) : BELOW_MQ.addListener(onChange);
        }
    }

    // ---------- Очередь правок: сообщения об ошибках и переносы меток уходят в Firestore (коллекция reports) ----------
    // Читает и разбирает их автор на странице /reports/. Если запись не удалась (нет сети, правила не настроены) —
    // пользователю показывается просьба повторить позже (Google-форма больше не используется).
    const FB_CONFIG = {
        apiKey: "AIzaSyBZ29h18Z1k0gE4dAEca5JH8yePQgxhaII",
        authDomain: "broskiplaymaps.firebaseapp.com",
        projectId: "broskiplaymaps",
        appId: "1:418362476965:web:59ce4e677b1a0a84d7404c"
    };
    // ?embed=1 — карта внутри страницы /reports/: без шапки, панели и рекламы (css/map-base.css, js/bp-slot.js), посещение не записывается
    const EMBED = new URLSearchParams(location.search).get("embed") === "1";
    if (EMBED) document.documentElement.classList.add("bp-embed");
    if (EMBED && new URLSearchParams(location.search).has("suggest")) document.documentElement.classList.add("bp-embed-move");
    let visit = { game: "", map: "" };
    function getFirebase() {
        const ready = fb => { if (!fb.apps.length) fb.initializeApp(FB_CONFIG); return fb; };
        if (window.firebase && window.firebase.firestore) return Promise.resolve(ready(window.firebase));
        return window.BPFirebase ? window.BPFirebase.load().then(ready) : Promise.reject(new Error("Firebase недоступен"));
    }
    const SENT_KEY = "bp_reports_sent";
    function rateLimited() {
        const now = Date.now(), list = (LS.json(SENT_KEY, []) || []).filter(t => now - t < 3600e3);
        return list.length >= 10;
    }
    function markSent() {
        const now = Date.now(), list = (LS.json(SENT_KEY, []) || []).filter(t => now - t < 3600e3);
        list.push(now);
        LS.set(SENT_KEY, JSON.stringify(list));
    }
    async function sendReport(r) {
        const fb = await getFirebase();
        const user = fb.auth ? fb.auth().currentUser : null;
        const doc = {
            kind: r.kind, game: visit.game || "", map: String(visit.map || ""), markerId: String(r.markerId), title: String(r.title || "").slice(0, 200),
            url: String(r.url).slice(0, 500), text: String(r.text || "").slice(0, 1000),
            from: r.from || null, to: r.to || null, fromData: r.fromData || "", toData: r.toData || "",
            status: "new", uid: user ? user.uid : null, createdAt: fb.firestore.FieldValue.serverTimestamp(), v: 1
        };
        const ref = await Promise.race([
            fb.firestore().collection("reports").add(doc),
            new Promise((_, no) => setTimeout(() => no(new Error("Firestore не ответил")), 12000))
        ]);
        markSent();
        // id своих сообщений помним в браузере: на /fixes/ правка по вашему сообщению подсвечивается
        try {
            const mine = (LS.json("bp_my_reports", []) || []).slice(-199);
            mine.push({ id: ref.id, t: Date.now() });
            LS.set("bp_my_reports", JSON.stringify(mine));
        } catch (e) { /* не критично */ }
    }
    const markerUrl = id => { const u = new URL(location.href); u.searchParams.set("marker", id); u.searchParams.delete("suggest"); u.hash = ""; return u.href; };
    const ll5 = p => ({ lat: +(+p.lat).toFixed(6), lng: +(+p.lng).toFixed(6) });
    // отправить в очередь; при неудаче — сообщение «повторите позже», окно остаётся открытым
    async function deliver(report, btn) {
        const say = context && context.toast || notify;
        if (btn) { btn.disabled = true; btn.textContent = "Отправка…"; }
        if (rateLimited()) { say("Слишком много сообщений за час — попробуйте позже"); return false; }
        try {
            await sendReport(report);
            say("Спасибо! Сообщение отправлено автору. Принятые правки попадают в журнал исправлений");
            return true;
        } catch (err) {
            console.warn("Очередь правок недоступна:", err);
            say("Не удалось отправить сообщение. Проверьте интернет и попробуйте ещё раз");
            if (btn) { btn.disabled = false; btn.textContent = "Отправить"; }
            return false;
        }
    }

    // «Сообщить об ошибке»: своё окошко с текстом вместо перехода в форму.
    // «Неправильное изображение» (если у метки оно есть и работает api/shots.php, js/user-shots.js) — по желанию со своим скриншотом:
    // он уходит в очередь скриншотов, автор проверяет на /reports/, и принятый встаёт на место прежнего изображения.
    function reportError(id) {
        if (!context || !context.map()) return false;
        const m = context.marker(id);
        if (!m) return false;
        cancelSuggest();
        context.map().closePopup();
        const US = window.UserShots, shots = US && US.current && US.current.canReplace(id) ? US.current : null;
        const groups = typeof CATEGORIES === "undefined" ? [] : CATEGORIES;
        const cur = groups.flatMap(g => g.items).find(c => c.key === m.cat); // нет категории — кнопку «Не та категория» не показываем
        const plans = floors(), here = toLL(m.pos), levels = plans ? plans.levels(here.lat, here.lng) : [];
        const wasLevel = levels.length ? plans.levelOf(m) : ""; // уровней рядом нет — кнопку «Не тот уровень» не показываем
        const bar = document.createElement("div");
        bar.className = "bp-suggest";
        bar.innerHTML = `<p class="bp-suggest-title">Ошибка в метке: <b>${esc(m.title || "метка")}</b></p>` +
            (shots ? `<button type="button" class="bp-suggest-chip" aria-pressed="false">Неправильное изображение</button>` +
                `<div class="bp-suggest-pic" hidden><p class="bp-suggest-hint">Если у вас есть свой скриншот этой метки, приложите его: автор проверит и заменит изображение.</p>` +
                `<label class="bp-suggest-file"><input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"><img alt="Выбранный скриншот" hidden><b>Прикрепить скриншот</b></label>` +
                `<label class="bp-suggest-ok" hidden><input type="checkbox"><span>Это мой скриншот, разрешаю опубликовать его на сайте. <a href="/privacy.html#screenshots" target="_blank" rel="noopener">Как он хранится</a></span></label>` +
                `<p class="bp-suggest-login" hidden>Чтобы отправить скриншот, войдите через Google. <button type="button">Войти</button></p></div>` : "") +
            (cur ? `<button type="button" class="bp-suggest-chip bp-suggest-wrongcat" aria-pressed="false">Не та категория</button>` +
                `<div class="bp-suggest-cat" hidden><p class="bp-suggest-hint">Сейчас: ${esc(cur.name)}. Какая должна быть?</p>` +
                `<select class="bp-suggest-ta" aria-label="Правильная категория"><option value="+">＋ Новая категория…</option><option value="" selected>Не знаю</option>` +
                groups.map(g => `<optgroup label="${esc(g.title)}">${g.items.filter(c => c !== cur).map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join("")}</optgroup>`).join("") +
                `</select><input type="text" class="bp-suggest-ta bp-suggest-newcat" maxlength="60" placeholder="Название новой категории" aria-label="Название новой категории" hidden></div>` : "") +
            (levels.length ? `<button type="button" class="bp-suggest-chip bp-suggest-wronglvl" aria-pressed="false">Не тот уровень</button>` +
                `<div class="bp-suggest-lvl" hidden><p class="bp-suggest-hint">Сейчас: ${esc(plans.text(wasLevel))}. На каком уровне метка на самом деле?</p>` +
                `<select class="bp-suggest-ta" aria-label="Правильный уровень"><option value="">Не знаю</option>` +
                levels.filter(l => l.value !== wasLevel).map(l => `<option value="${esc(l.text)}">${esc(l.text)}</option>`).join("") +
                `</select></div>` : "") +
            `<textarea class="bp-suggest-ta" rows="3" maxlength="1000" placeholder="Что не так? Например: неверное описание, ошибка в переводе, метки нет в игре"></textarea>` +
            `<p class="bp-suggest-msg" role="status" aria-live="polite" hidden></p>` +
            `<div class="bp-suggest-actions"><button type="button" class="bp-suggest-send" disabled>Отправить</button><button type="button" class="bp-suggest-cancel">Отмена</button></div>`;
        document.body.appendChild(bar);
        suggestUi = { bar, layers: [], onClick: null };
        const $ = s => bar.querySelector(s);
        const ta = $("textarea"), send = $(".bp-suggest-send"), msg = $(".bp-suggest-msg");
        let wrong = false, wrongCat = false, wrongLvl = false, file = null, preview = "", busy = false, off = null, uploaded = false, editBtn = null;
        const say = (t, bad) => { msg.textContent = t; msg.hidden = !t; msg.classList.toggle("is-bad", !!bad); };
        const update = () => {
            if (shots) {
                if (editBtn) { editBtn.hidden = !file; editBtn.disabled = busy; }
                $(".bp-suggest-ok").hidden = !file;
                $(".bp-suggest-login").hidden = !file || shots.signedIn();
            }
            const needOk = file ? shots.signedIn() && $(".bp-suggest-ok input").checked : true;
            const unnamed = wrongCat && $(".bp-suggest-cat select").value === "+" && !$(".bp-suggest-newcat").value.trim();
            send.disabled = busy || !needOk || unnamed || (wrong || wrongCat || wrongLvl ? false : ta.value.trim().length < 3);
        };
        ["keydown", "keypress", "keyup"].forEach(ev => ta.addEventListener(ev, e => e.stopPropagation()));
        ta.addEventListener("input", update);
        ta.addEventListener("keydown", e => { if (e.key === "Escape") cancelSuggest(); });
        if (shots) {
            const chip = $(".bp-suggest-chip:not(.bp-suggest-wrongcat):not(.bp-suggest-wronglvl)"), input = $('input[type="file"]'), img = $(".bp-suggest-file img"), label = $(".bp-suggest-file b");
            const setFile = f => {
                if (preview) URL.revokeObjectURL(preview);
                file = null; uploaded = false; preview = ""; img.hidden = true; label.textContent = "Прикрепить скриншот"; say("");
                const bad = US.check(f);
                if (bad) { say(bad, true); input.value = ""; }
                else if (f) { file = f; preview = URL.createObjectURL(f); img.src = preview; img.hidden = false; label.textContent = "Выбрать другой"; }
                update();
            };
            img.addEventListener("error", () => { if (file) { setFile(null); say("Файл не открывается как изображение", true); } });
            input.addEventListener("change", () => setFile(input.files[0]));
            // автору очередь и согласие не нужны: вместо них — его окно замены скриншота (js/marker-edits.js)
            const own = f => { if (!window.BPOwner || !window.MarkerEdits || !MarkerEdits.addShot(id, true, f)) return false; cancelSuggest(); return true; };
            US.paste(input, f => { if (own(f)) return; if (!wrong) chip.click(); setFile(f); }, text => say(text, true));
            editBtn = US.editButton(input.closest("label"), input, () => file, setFile, text => say(text, true));
            editBtn.hidden = true;
            $(".bp-suggest-ok input").addEventListener("change", update);
            $(".bp-suggest-login button").addEventListener("click", () => shots.login());
            chip.addEventListener("click", () => {
                if (own()) return;
                wrong = !wrong;
                chip.setAttribute("aria-pressed", String(wrong));
                $(".bp-suggest-pic").hidden = !wrong;
                if (!wrong) setFile(null);
                ta.placeholder = wrong ? "Комментарий (необязательно): что не так с изображением" : "Что не так? Например: неверное описание, ошибка в переводе, метки нет в игре";
                update();
            });
            off = shots.onAuth(update);
            bar.addEventListener("bp-suggest-close", () => { off(); if (preview) URL.revokeObjectURL(preview); });
        }
        if (cur) {
            const chip = $(".bp-suggest-wrongcat");
            chip.addEventListener("click", () => {
                wrongCat = !wrongCat;
                chip.setAttribute("aria-pressed", String(wrongCat));
                $(".bp-suggest-cat").hidden = !wrongCat;
                update();
            });
            const pick = $(".bp-suggest-cat select"), name = $(".bp-suggest-newcat");
            pick.addEventListener("change", () => { name.hidden = pick.value !== "+"; if (!name.hidden) name.focus(); update(); });
            ["keydown", "keypress", "keyup"].forEach(ev => name.addEventListener(ev, e => e.stopPropagation()));
            name.addEventListener("input", update);
            name.addEventListener("keydown", e => { if (e.key === "Escape") cancelSuggest(); });
        }
        if (levels.length) {
            const chip = $(".bp-suggest-wronglvl");
            chip.addEventListener("click", () => {
                wrongLvl = !wrongLvl;
                chip.setAttribute("aria-pressed", String(wrongLvl));
                $(".bp-suggest-lvl").hidden = !wrongLvl;
                update();
            });
        }
        ta.focus();
        $(".bp-suggest-cancel").addEventListener("click", cancelSuggest);
        send.addEventListener("click", async () => {
            let text = ta.value.trim();
            if (send.disabled || (!wrong && !wrongCat && !wrongLvl && text.length < 3)) return;
            if (wrong) text = "Неправильное изображение" + (file ? " (приложен скриншот)" : "") + (text ? ". " + text : "");
            if (wrongCat) {
                const right = $(".bp-suggest-cat select").value;
                text = `Не та категория: сейчас «${cur.name}»` + (right === "+" ? `, нужна новая категория «${$(".bp-suggest-newcat").value.trim()}»` : right ? `, должна быть «${right}»` : "") + (text ? ". " + text : "");
            }
            if (wrongLvl) {
                const right = $(".bp-suggest-lvl select").value;
                text = `Не тот уровень: сейчас «${plans.text(wasLevel)}»` + (right ? `, должен быть «${right}»` : "") + (text ? ". " + text : "");
            }
            busy = true; update();
            const url = markerUrl(id), from = toLL(m.pos), conv = context.toData || ll5;
            if (file && !uploaded) {
                // сначала скриншот: не прошёл — сообщение не уходит, игрок видит причину и может поправить
                try {
                    send.textContent = "Отправка…";
                    await shots.replace(id, file, p => { send.textContent = p < 1 ? `Отправка… ${Math.round(p * 100)}%` : "Сохраняем…"; });
                } catch (err) {
                    busy = false; send.textContent = "Отправить"; update();
                    say(err.message, true);
                    return;
                }
                uploaded = true; // при повторе после сбоя сообщения скриншот второй раз не шлём
            }
            busy = false;
            const ok = await deliver({ kind: "error", markerId: id, title: m.title, url, text, from: ll5(from), fromData: fmtData(conv(from)) }, send);
            if (ok !== false) cancelSuggest(); else { send.textContent = "Отправить"; update(); }
        });
        return true;
    }

    const fmtData = d => d == null ? "" : typeof d === "object" ? Object.entries(d).map(([k, v]) => `${k}: ${v}`).join(", ") : String(d);
    // Выбор нового места метки нажатием на карту. o: { title, hint, action — подпись кнопки, comment — поле для комментария,
    // level — после выбора места предложить уровень (js/map-plans.js); onSave({ m, from, to, data, comment, level, btn }) → false, если панель
    // закрывать рано }; data — место в координатах файла меток, level — { value, text, was: прежний текстом } или null, если уровень тот же
    const floors = () => window.MapPlans && MapPlans.current;
    function pickPlace(id, o) {
        if (!context || !context.map()) return false;
        const map = context.map(), m = id == null ? null : context.marker(id); // id == null — место для новой метки
        if (id != null && !m) return false;
        cancelSuggest();
        map.closePopup();
        const ui = suggestUi = { id, layers: [], picked: null };
        const bar = ui.bar = document.createElement("div");
        bar.className = "bp-suggest";
        bar.innerHTML = `<p class="bp-suggest-title">${o.title}${m ? `: <b>${esc(m.title || "метка")}</b>` : ""}</p><p class="bp-suggest-hint">${o.hint}</p>` +
            `<div class="bp-suggest-level" hidden><p class="bp-suggest-hint">Уровень</p><select class="bp-suggest-ta" aria-label="Уровень"></select></div>` +
            `<div class="bp-suggest-form" hidden><textarea class="bp-suggest-ta" rows="2" maxlength="600" placeholder="Комментарий (необязательно): что не так, как найти"></textarea></div>` +
            `<div class="bp-suggest-actions"><button type="button" class="bp-suggest-send" hidden>${o.action}</button><button type="button" class="bp-suggest-cancel">Отмена</button></div>`;
        document.body.appendChild(bar);
        const ta = bar.querySelector("textarea");
        ["keydown", "keypress", "keyup"].forEach(ev => ta.addEventListener(ev, e => e.stopPropagation()));
        const from = m ? toLL(m.pos) : null;
        if (from) ui.layers.push(drawCircle(map, from, { radius: 9, color: "#e0525e", weight: 2, dashArray: "3 3", fill: false, interactive: false })); // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
        map.getContainer().classList.add("bp-picking");
        const plans = o.level && floors(), lvlBox = bar.querySelector(".bp-suggest-level"), lvl = lvlBox.querySelector("select");
        const was = plans && m ? plans.levelOf(m) : "0";
        let near = [], touched = false;
        lvl.addEventListener("change", () => { touched = true; });
        // уровни в этом месте; по умолчанию — открытый на экране, иначе прежний
        const offerLevels = ({ lat, lng }) => {
            near = plans.levels(lat, lng);
            if (was === "" && near.some(l => l.value.startsWith(m.plan + ":"))) near.unshift({ value: "", text: "Не указан" });
            const has = v => near.some(l => l.value === v), now = plans.level();
            const pick = touched && has(lvl.value) ? lvl.value : now !== "0" && has(now) ? now : has(was) ? was : "0";
            lvl.innerHTML = near.map(l => `<option value="${esc(l.value)}">${esc(l.text)}</option>`).join("");
            lvl.value = pick;
            lvlBox.hidden = !near.length;
        };
        ui.onClick = e => {
            ui.picked = e.latlng;
            if (plans) offerLevels(e.latlng);
            const keep = from ? 1 : 0;
            ui.layers.slice(keep).forEach(l => l.remove());
            ui.layers.length = keep;
            if (from) ui.layers.push(drawLine(map, [from, e.latlng], { color: "#f0b429", weight: 2, dashArray: "6 6", interactive: false })); // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
            ui.layers.push(drawCircle(map, e.latlng, { radius: 8, color: "#fff", weight: 2, fillColor: "#f0b429", fillOpacity: 1, interactive: false })); // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
            bar.querySelector(".bp-suggest-hint").textContent = o.picked || "Новое место отмечено. Можно нажать на карте ещё раз, чтобы поправить.";
            bar.querySelector(".bp-suggest-form").hidden = !o.comment;
            btn.hidden = false;
        };
        map.on("click", ui.onClick);
        bar.querySelector(".bp-suggest-cancel").addEventListener("click", cancelSuggest);
        const btn = bar.querySelector(".bp-suggest-send");
        btn.addEventListener("click", async () => {
            if (!ui.picked) return;
            btn.disabled = true;
            const value = !plans ? was : near.length ? lvl.value : "0";
            const level = value !== was && value !== "" ? { value, text: plans.text(value), was: plans.text(was) } : null;
            const ok = await o.onSave({ m, from, to: ui.picked, data: (context.toData || ll5)(ui.picked), comment: ta.value.trim(), level, btn });
            btn.disabled = false;
            if (ok !== false && suggestUi === ui) cancelSuggest();
        });
        return true;
    }

    const suggestMove = id => pickPlace(id, {
        title: "Правка места", hint: "Нажмите на карте, где метка находится на самом деле", action: "Отправить", comment: true, level: true,
        async onSave({ m, from, to, data, comment, level, btn }) {
            const url = markerUrl(id);
            const fromData = fmtData((context.toData || ll5)(from)), toData = fmtData(data);
            return deliver({ kind: "move", markerId: id, title: m.title, url, text: [comment, level && `Уровень: сейчас «${level.was}», должен быть «${level.text}»`].filter(Boolean).join(". "), from: ll5(from), to: ll5(to), fromData, toData }, btn);
        }
    });

    // Ссылка со страницы /reports/: ?marker=<id>&suggest=<lat>,<lng> — показать предложенное место рядом с меткой
    function showSuggestedFromUrl(map) {
        const q = new URLSearchParams(location.search), s = q.get("suggest"), id = q.get("marker");
        if (!s || !id) return;
        const [lat, lng] = s.split(",").map(Number);
        if (!isFinite(lat) || !isFinite(lng)) return;
        let tries = 0;
        const t = setInterval(() => {
            const m = context && context.marker(id);
            if (!m && ++tries < 40) return;
            clearInterval(t);
            if (!m) return;
            const from = toLL(m.pos), to = { lat, lng };
            const layers = [
                drawCircle(map, from, { radius: 10, color: "#e0525e", weight: 2, dashArray: "3 3", fill: false, interactive: false }), // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
                drawLine(map, [from, to], { color: "#f0b429", weight: 2.5, dashArray: "6 6", interactive: false }), // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
                drawCircle(map, to, { radius: 9, color: "#fff", weight: 2, fillColor: "#f0b429", fillOpacity: 1, interactive: false }) // sp-ok: линия и кружки «перенести метку» на карте, цвета как раньше
            ];
            setTimeout(() => map.fitBounds([from, to], { padding: [90, 90], maxZoom: Math.max(map.getZoom(), map.getMinZoom() + 2) }), 1200);
            const bar = document.createElement("div");
            bar.className = "bp-suggest";
            bar.innerHTML = `<p class="bp-suggest-title">Предложенное место: <b>${esc(m.title || "метка")}</b></p><p class="bp-suggest-hint">Красный круг — сейчас, жёлтая точка — куда предлагают перенести</p><div class="bp-suggest-actions"><button type="button" class="bp-suggest-cancel">Скрыть</button></div>`;
            document.body.appendChild(bar);
            bar.querySelector(".bp-suggest-cancel").addEventListener("click", () => { layers.forEach(l => l.remove()); bar.remove(); });
        }, 500);
    }

    // своё всплывающее сообщение (у Tainted Grail нет toast)
    function notify(text) {
        let el = document.getElementById("bp-notify");
        if (!el) { el = document.createElement("div"); el.id = "bp-notify"; el.setAttribute("role", "status"); document.body.appendChild(el); }
        el.textContent = text;
        el.classList.add("show");
        clearTimeout(notify.t);
        notify.t = setTimeout(() => el.classList.remove("show"), 3200);
    }
    function cancelSuggest() {
        const ui = suggestUi;
        if (!ui) return;
        suggestUi = null;
        const map = context && context.map();
        if (map && ui.onClick) { map.off("click", ui.onClick); map.getContainer().classList.remove("bp-picking"); }
        if (map) ui.layers.forEach(l => l.remove());
        ui.bar.dispatchEvent(new Event("bp-suggest-close"));
        ui.bar.remove();
    }
    document.addEventListener("keydown", e => { if (e.key === "Escape" && suggestUi && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.closest?.("dialog")) cancelSuggest(); });

    window.MapExtras = {
        fitPopup: () => context && fitPopup(context.map()), progressCard, mapsProgress, settingsSync, marks, badges, focusMode, hotkeys,
        // для карт на MapLibre: значки рисуются отдельным слоем WebGL
        badgeSprite, markOf: id => activeMarks && id != null ? { flag: activeMarks.flag(id), note: activeMarks.note(id) } : null,
        recordVisit(game, map) { visit = { game, map }; if (!EMBED) recordVisit(game, map); }, setContext, pickPlace, suggestMove, reportError, canSuggest: () => !!context
    };
})();
