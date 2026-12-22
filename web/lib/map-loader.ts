// Загрузочный экран карт — общий для всех игр: сборка вставляет его в каждую страницу карты одинаково.
// Картинки — <игра>-map/loading.webp и loading-mobile.webp, цвета — css/map-loader.css по data-game,
// логика — js/map-screen.js (экран) и js/map-boot.js (загрузка данных карты).
import { existsSync } from "node:fs";
import path from "node:path";

const CSS = "/css/map-loader.css?v=2";
// Имя без «loader.js»: РСЯ, увидев на странице такой скрипт, не запрашивает объявление.
const SCRIPTS = ["/js/map-screen.js?v=1", "/js/map-boot.js?v=2"];
const FONT = "/fonts/noto-serif-cyrillic-italic-400.woff2";
/** Вертикальный арт — окна не шире 4:5; то же условие в css/map-loader.css. */
const PORTRAIT = "(max-aspect-ratio: 4/5)";
const LANDSCAPE = `not all and ${PORTRAIT}`;

/** Свои фразы игры вместо общих. */
const TILES_TEXT: Record<string, string> = { "silver-palace-map": "Загружаем карту города…" };

export function mapLoader(folder: string): { head: string; html: string; scripts: string[] } {
  const art = `/${folder}/loading.webp`;
  const artM = `/${folder}/loading-mobile.webp`;
  for (const f of [art, artM]) if (!existsSync(path.join(process.cwd(), "..", f))) throw new Error(`нет картинки загрузочного экрана: ${f}`);
  const image = (href: string, media: string) =>
    `<link rel="preload" as="image" type="image/webp" href="${href}" media="${media}" fetchpriority="high">`;
  const tiles = TILES_TEXT[folder] ? ` data-tiles-text="${TILES_TEXT[folder]}"` : "";
  return {
    // тёмный фон до стилей — вместо белой вспышки
    head: `<style>html{background:#07080c}</style>
      ${image(art, LANDSCAPE)}
      ${image(artM, PORTRAIT)}
      <link rel="preload" as="font" type="font/woff2" href="${FONT}" crossorigin>
      <link rel="stylesheet" href="${CSS}">`,
    scripts: SCRIPTS,
    html: `<div id="map-loader" class="bpl" data-state="load"${tiles} style="--art:url(${art});--art-m:url(${artM})">
    <picture>
        <source media="${PORTRAIT}" srcset="${artM}" width="936" height="1664">
        <img class="bpl-art" src="${art}" width="1664" height="936" alt="" decoding="async" fetchpriority="high">
    </picture>
    <div class="bpl-hud">
        <div class="bpl-row">
            <p class="bpl-status" role="status" aria-live="polite">Подготавливаем карту…</p>
            <span class="bpl-pct" aria-hidden="true">0%</span>
        </div>
        <div class="bpl-bar" role="progressbar" aria-label="Загрузка карты" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0%">
            <i class="bpl-line"></i>
            <i class="bpl-glowclip"><i class="bpl-glow"></i></i>
            <i class="bpl-fillclip"><i class="bpl-fill"></i></i>
            <span class="bpl-star" aria-hidden="true"><svg viewBox="-50 -50 100 100"><path d="M0-50C2.6-20 14-3.4 44 0 14 3.4 2.6 20 0 50-2.6 20-14 3.4-44 0-14-3.4-2.6-20 0-50Z"/></svg></span>
        </div>
        <div class="bpl-acts" hidden>
            <button type="button" class="bpl-btn bpl-retry">Повторить</button>
            <button type="button" class="bpl-btn bpl-btn-ghost bpl-open">Открыть карту</button>
        </div>
    </div>
    <div class="bpl-err" role="alert" hidden>
        <p class="bpl-err-title">Не удалось загрузить карту</p>
        <p class="bpl-err-text"></p>
        <div class="bpl-acts-err">
            <button type="button" class="bpl-btn bpl-err-retry">Повторить</button>
            <button type="button" class="bpl-btn bpl-btn-ghost bpl-err-open" hidden>Открыть так</button>
        </div>
    </div>
</div>
<noscript><style>#map-loader{display:none}</style></noscript>
`,
  };
}
