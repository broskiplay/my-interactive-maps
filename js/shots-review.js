// Скриншоты игроков на проверке — данные для страницы «Очередь правок» (/reports/). Сервер — api/shots.php, отвечает только автору.
// Про экран модуль ничего не знает; вид элементов — как у сообщений (js/reports-source.js), состояние всегда new.
//   const shots = ShotsReview.create(user, catalog);
//   shots.load()      → { items, disk } — disk: есть ли доступ к Яндекс Диску
//   shots.image(item) → адрес картинки (blob:), качается один раз
//   shots.send("accept" | "reject" | "block", item) → ответ сервера; файлы из очереди удаляются сразу, вернуть их нельзя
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

        const toItem = s => {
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
        return { load, image, send: (a, it) => call({ a, id: it.id }), free };
    }

    window.ShotsReview = { create };
})();
