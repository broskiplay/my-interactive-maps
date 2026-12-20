// Скриншоты игроков и предложения новых меток на проверке — данные для страницы «Очередь правок» (/reports/). Сервер — api/shots.php (+ api/lib/suggest.php), отвечает только автору.
// Про экран модуль ничего не знает; вид элементов — как у сообщений (js/reports-source.js), состояние всегда new.
//   const shots = ShotsReview.create(user, catalog);
//   shots.load()      → { items, disk } — disk: есть ли доступ к Яндекс Диску
//   shots.image(item) → адрес картинки (blob:), качается один раз
//   shots.send("accept" | "reject" | "block", item[, поля]) → ответ сервера; файлы из очереди удаляются сразу, вернуть их нельзя;
//     у предложения метки поля — правки автора: title, desc, a1, b1, cat | cat_name, cat_group, cat_color, cat_icon, lvl (как у a=add в api/markers.php)
//   у предложения метки (kind = "marker"): sg — его поля, href — карта с ?preview=… (js/marker-edits.js рисует там предложенную метку), edit — правки автора в карточке
//   shots.free()      — забыть загруженные картинки
(function () {
    "use strict";
    const API = "/api/shots.php";

    function create(user, catalog) {
        const urls = new Map();   // id скриншота → обещание адреса загруженной картинки

        async function call(data, as = "json") {
            const body = new FormData();
            Object.entries(Object.assign({ token: await user.getIdToken() }, data)).forEach(([k, v]) => body.append(k, v));
            // keepalive: решение доходит до сервера, даже если страницу сразу закрыли
            const r = await fetch(API, { method: "POST", body, keepalive: data.a !== "image" });
            if (r.ok && (as === "blob" || /json/.test(r.headers.get("content-type") || ""))) return r[as]();
            const err = await r.json().catch(() => ({}));
            throw Object.assign(new Error(err.text || "сервер не ответил (" + r.status + ")"), { code: err.error });
        }

        // Предпросмотр на карте: название, место и категория — в адресе, без сервера (js/marker-edits.js, PREVIEW)
        const previewUrl = s => {
            const v = { t: s.title, p: [s.a, s.b] };
            if (s.cat) v.c = s.cat; else Object.assign(v, { n: s.cat_name, g: s.cat_group, k: s.cat_color, i: s.cat_icon });
            if (s.lvl) v.l = s.lvl;
            const bin = String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)));
            return s.href + "?preview=" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        };
        const marker = s => {
            const game = catalog.byHref(s.href);
            return {
                key: "marker:" + s.id, id: s.id, kind: "marker", title: s.title, game, gameTitle: game ? catalog.title(game) : s.place, place: game ? catalog.place(game, s.map) : "",
                map: s.map, marker: s.id, at: new Date(s.at * 1000), uid: s.uid, shot: s.shot, text: "", was: "", now: "", href: previewUrl(s), edit: null,
                sg: { desc: s.desc, a: s.a, b: s.b, cat: s.cat, catLabel: s.cat_label, catName: s.cat_name, catGroup: s.cat_group, catColor: s.cat_color, catIcon: s.cat_icon, lvl: s.lvl, lvlLabel: s.lvl_label },
                state: { tab: "new", note: "", date: "" }
            };
        };
        const toItem = s => {
            if (s.kind === "marker") return marker(s);
            const game = catalog.byHref(s.href);
            return {
                key: "shot:" + s.id, id: s.id, kind: "shot", title: s.title || "Без названия",
                game, gameTitle: game ? catalog.title(game) : s.place, place: game ? catalog.place(game, s.map) : "", map: s.map,
                marker: s.marker, at: new Date(s.at * 1000), uid: s.uid, bytes: s.bytes, replace: !!s.repl, text: "", was: "", now: "",
                href: s.href + "?marker=" + encodeURIComponent(s.marker.replace("#", "-")), state: { tab: "new", note: "", date: "" }
            };
        };

        async function load() {
            const r = await call({ a: "queue" });
            return { items: r.items.map(toItem), disk: r.disk };
        }
        function image(it) {
            if (!urls.has(it.id)) {
                const p = call({ a: "image", id: it.id }, "blob").then(b => URL.createObjectURL(b));
                p.catch(() => urls.delete(it.id));   // не загрузилось — в следующий раз попробуем снова
                urls.set(it.id, p);
            }
            return urls.get(it.id);
        }
        function free() {
            urls.forEach(p => p.then(URL.revokeObjectURL, () => {}));
            urls.clear();
        }
        return { load, image, send: (a, it, fields) => call(Object.assign({ a, id: it.id }, fields)), free };
    }

    window.ShotsReview = { create };
})();
