// Сообщения игроков для страницы «Очередь правок» (/reports/): коллекция reports в Firestore и публичный журнал fixes
// (id записи журнала = id сообщения). Про экран модуль ничего не знает.
//   const source = ReportsSource.create(db, catalog);
//   source.load()                → { items, synced } — сообщения в общем виде (ниже); synced — сколько старых принятых добавлено в журнал
//   source.save(item, from, to)  — перевести из состояния from в to: { tab, note, date }
//   source.remove(item)          — удалить сообщение и запись журнала
// Общий вид (такой же у скриншотов, js/shots-review.js): { key, kind, title, game, gameTitle, place, marker, at, uid, href, state, … }
// state.tab: new | work | done | declined | rejected; work, done, declined — принято, в журнале с этим статусом.
(function () {
    "use strict";
    const IN_LOG = { work: 1, done: 1, declined: 1 };
    const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const dateOf = t => t && t.toDate ? t.toDate() : null;

    // Адрес приходит от игрока: берём из него только страницу карты нашего сайта и id метки, остальное отбрасываем
    function mapHref(r) {
        let u;
        try { u = new URL(r.url, location.origin); } catch (e) { return ""; }
        if (!/^\/[\w-]+-map\/([\w-]+\/)?$/.test(u.pathname)) return "";
        const q = new URLSearchParams({ marker: u.searchParams.get("marker") || r.markerId || "" });
        if (r.kind === "move" && r.to && isFinite(r.to.lat) && isFinite(r.to.lng)) q.set("suggest", r.to.lat + "," + r.to.lng);
        return u.pathname + "?" + q;
    }

    function create(db, catalog) {
        const FieldValue = window.firebase.firestore.FieldValue;
        const rep = id => db.collection("reports").doc(id), log = id => db.collection("fixes").doc(id);

        function toItem(id, r) {
            const created = dateOf(r.createdAt), accepted = r.status === "accepted";
            return {
                key: "report:" + id, id, kind: r.kind === "move" ? "move" : "error",
                title: r.title || "Без названия", game: r.game || "", gameTitle: catalog.title(r.game), place: catalog.place(r.game, r.map), map: r.map || "",
                marker: String(r.markerId || ""), at: created, uid: r.uid || "", text: r.text || "",
                was: r.fromData || "", now: r.toData || "", href: mapHref(r),
                state: {
                    tab: accepted ? (IN_LOG[r.fix] ? r.fix : "work") : r.status === "rejected" ? "rejected" : "new",
                    note: accepted && r.fixNote || "", date: iso(dateOf(r.reviewedAt) || created || new Date())
                }
            };
        }
        // Публичная запись журнала: без текста сообщения, автора и координат
        const entry = (it, st) => {
            const e = { game: it.game, map: it.map, markerId: it.marker, title: it.title, kind: it.kind, status: st.tab, date: st.date, updatedAt: FieldValue.serverTimestamp() };
            if (st.tab !== "work") { e.closed = iso(new Date()); if (st.note) e.note = st.note; }
            return e;
        };

        // Принятые до появления живого журнала: добавить их в fixes со статусом «в работе»
        async function syncOld(docs) {
            const old = docs.filter(d => d.data().status === "accepted" && !d.data().fix);
            if (!old.length) return 0;
            const batch = db.batch();
            old.forEach(d => { const it = toItem(d.id, d.data()); batch.set(log(d.id), entry(it, it.state)); batch.update(rep(d.id), { fix: "work" }); });
            await batch.commit();
            return old.length;
        }

        async function load() {
            const snap = await db.collection("reports").orderBy("createdAt", "desc").limit(500).get();
            return { items: snap.docs.map(d => toItem(d.id, d.data())), synced: syncOld(snap.docs) };
        }

        function save(it, from, to) {
            const del = FieldValue.delete(), ts = FieldValue.serverTimestamp(), batch = db.batch();
            const was = !!IN_LOG[from.tab], now = !!IN_LOG[to.tab], open = to.tab === "work";
            if (now && was) batch.update(log(it.id), { status: to.tab, updatedAt: ts, closed: open ? del : iso(new Date()), note: !open && to.note || del });
            else if (now) batch.set(log(it.id), entry(it, to));
            else batch.delete(log(it.id));
            const patch = { fix: now ? to.tab : del, fixNote: now && !open && to.note || del };
            if (was !== now || !now) Object.assign(patch, { status: now ? "accepted" : to.tab, reviewedAt: ts });
            batch.update(rep(it.id), patch);
            return batch.commit();
        }

        function remove(it) {
            const batch = db.batch();
            batch.delete(rep(it.id));
            batch.delete(log(it.id));
            return batch.commit();
        }
        return { load, save, remove, today: () => iso(new Date()) };
    }

    window.ReportsSource = { create };
})();
