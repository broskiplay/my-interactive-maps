// Пины меток для всех карт; вызывается из buildPinSprite каждого движка.
// Плоский стиль (жалоба на объём): заливка одним цветом категории, светлая обводка цвета игры
// и тонкий тёмный ореол снаружи — метка читается и на тёмных, и на светлых тайлах. Без теней, градиентов и бликов.
(function () {
    "use strict";

    const HALO = "rgba(0,0,0,.45)";

    // path(rr) — форма радиуса rr в текущих координатах
    function flat(ctx, path, r, fill, rimColor, halo, line) {
        path(r + halo);
        ctx.fillStyle = HALO;
        ctx.fill();
        path(r);
        ctx.fillStyle = fill;
        ctx.fill();
        path(r - line / 2);
        ctx.lineWidth = line; ctx.strokeStyle = rimColor;
        ctx.stroke();
    }

    window.NMPin = {
        // «Капля»: вызывается внутри ctx.translate(cx,cy) + ctx.rotate(-45°), как teardropPath в движках
        drop(ctx, buildPath, r, fill, k, rimColor) {
            flat(ctx, buildPath, r, fill, rimColor, 1.6, 1.6);
        },
        // Круглая точка (мелкие категории)
        dot(ctx, cx, cy, r, fill, k, rimColor) {
            flat(ctx, rr => { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); }, r, fill, rimColor, 1.4, 1.4);
        }
    };
})();
