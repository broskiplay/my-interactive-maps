// Одна автоматическая подсказка на страницу, включая новость о скриншотах.
(function () {
    "use strict";
    const link = document.querySelector(".bx-telegram");
    const map = document.querySelector(".bx-map");
    const lazy = window.BPFirebase;
    if (!link || !lazy || document.documentElement.classList.contains("bp-embed")) return;

    if (!map && !/^\/(?:$|(?:games|cabinet|db|[a-z0-9-]+-map)\/)/.test(location.pathname)) return;

    const key = "bp_telegram_intro";
    let shown = false, account, revision = 0;
    function seen() {
        try { return shown || localStorage.getItem(key) === "1"; } catch { return shown; }
    }
    function remember() {
        shown = true;
        try { localStorage.setItem(key, "1"); } catch { /* хранилище отключено */ }
    }
    function synced(uid) {
        try { localStorage.setItem(key + ":synced", uid); } catch { /* хранилище отключено */ }
    }
    function save() {
        remember();
        if (account) {
            const { ref, uid } = account;
            ref.set({ telegram: true }, { merge: true }).then(() => synced(uid)).catch(() => { /* повтор при следующем входе */ });
        }
    }

    function show(id) {
        if (revision !== id) return;
        if (seen() || document.body.dataset.announcement) return;
        if (document.hidden || document.querySelector("#map-loader, dialog[open], body.bp-focus, #map-loading-screen:not([hidden])")) {
            setTimeout(() => show(id), 800);
            return;
        }
        const compact = map && matchMedia("(min-width: 1000px) and (min-height: 600px)").matches;
        const box = document.createElement(compact ? "aside" : "dialog");
        box.className = "bx-tg" + (compact ? " bx-tg-mini" : "");
        box.setAttribute("aria-labelledby", "bx-tg-title");
        box.innerHTML = `
            <button type="button" aria-label="Закрыть">×</button>
            <div class="bx-tg-brand">${link.querySelector("svg").outerHTML} @broskiplay_ru</div>
            <h2 id="bx-tg-title" tabindex="-1" ${compact ? "" : "autofocus"}>${compact ? "Наш чат в Telegram" : "BroskiPlay в Telegram"}</h2>
            <p>Обсуждайте игры, следите за обновлениями сайта и анонсами стримов. В группе можно сообщить об ошибке или предложить, для какой игры сделать следующую карту.</p>
            <img src="/img/telegram.webp" width="164" height="164" alt="QR-код группы BroskiPlay в Telegram">
            <a href="${link.href}" target="_blank" rel="noopener noreferrer">Открыть группу <span aria-hidden="true">↗</span></a>`;
        function close() {
            if (!compact) box.close();
            box.remove();
        }
        box.querySelector("button").onclick = close;
        box.querySelector("a").onclick = close;
        box.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Escape") close();
        });
        box.addEventListener("close", () => box.remove());
        (compact ? map : document.body).appendChild(box);
        if (!compact) box.showModal();
        document.body.dataset.announcement = "telegram";
        save();
    }

    // Не загружаем Firebase для гостя. При входе переносим просмотр в аккаунт.
    async function sync() {
        const id = ++revision;
        const fb = window.firebase;
        const user = fb?.apps?.length && fb.auth().currentUser;
        account = null;
        if (user) {
            try { if (seen() && localStorage.getItem(key + ":synced") === user.uid) return; } catch { /* проверим в облаке */ }
            const ref = window.BPFirebase.db(fb).collection("users").doc(user.uid).collection("mapProgress").doc("bp_notices");
            try {
                const doc = await ref.get({ source: "server" });
                if (revision !== id) return;
                if (doc.data()?.telegram) {
                    synced(user.uid);
                    return remember();
                }
                account = { ref, uid: user.uid };
                if (seen()) return save();
            } catch { return; } // без ответа сервера не беспокоим повторно
        } else if (await lazy.hasSavedSession()) return;
        setTimeout(() => show(id), 1200);
    }
    link.addEventListener("click", save);
    window.addEventListener("bp-auth-state", sync);
    sync();
})();
