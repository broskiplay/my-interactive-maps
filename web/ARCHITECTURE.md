# Архитектура broskiplay.ru

Памятка для последующих задач. Проверена по рабочей папке и коду 19 ноября 2026 года.
Все пути ниже — от корня репозитория, если явно не указано иное.
Правила владельца находятся в `../AGENTS.md`; эта памятка их дополняет.
При изменении сборки, структуры или источников данных обновлять соответствующий раздел.
Числа и список игр описывают состояние на дату проверки.

## 1. Общая схема

Сайт статический, публикуется на GitHub Pages, домен указан в `CNAME`.
Серверного приложения Next.js на хостинге нет: `web/next.config.ts` задаёт
`output: "export"`, `trailingSlash: true`, неоптимизированные изображения.

Это гибрид трёх частей:

1. **Next.js / React / TypeScript** создаёт главную, общий каркас, страницы карт,
   локаций и оболочки отдельных страниц. Tailwind v4 и компоненты shadcn/ui
   используются без сброса preflight.
2. **Обычный браузерный JavaScript** управляет картами, метками, прогрессом,
   фильтрами, входом и интерактивностью базы. Переноса движка карт в React нет.
3. **Python-генераторы** создают категории карт и базу данных. Сборщик Node.js
   вставляет их страницы в каркас, заранее экспортированный Next.

```text
js/script.js ── локальный prerender_home.py ── web/data/home-games.json
                                                       │
исходные HTML карт и отдельных страниц ────────────────┤
                                                       ▼
                                            Next build → web/out/

данные карт + категории ── category_pages.py → <игра>-map/c/
data/db/<игра>/*.json ───── db_pages.py ──────→ db/

файлы сайта + web/out/ + страницы Python
                  │
                  ▼
       web/scripts/assemble.mjs → _site/ → GitHub Pages
```

`npm run build --prefix web` также запускает `install-home.mjs`: копирует
главную из `web/out/index.html` в корень и заменяет корневой `_next/`.
Для проверки итогового сайта нужен `_site/`: исходные карты в корне показываются
без нового общего каркаса.

## 2. Где исходники, а где результат

| Путь | Назначение и место правки |
| --- | --- |
| `web/app/`, `web/components/`, `web/lib/` | Исходники Next: страницы, каркас, чтение и преобразование данных |
| `web/data/home-games.json` | Входные карточки главной для Next; локальный генератор извлекает их из `js/script.js` |
| `index.html` | Собранная главная; руками не редактировать |
| `<игра>-map/index.html` | **Исходник** страницы карты: DOM, подключения CSS/JS, SEO; его читает Next |
| `<игра>-map/js/`, `css/`, `data/` | Код и данные конкретной игры |
| `<игра>-map/<локация>/index.html` | Сгенерированные страницы локаций; не править вручную |
| `<игра>-map/c/` | Категории, результат Python; не править вручную |
| `data/db/<игра>/` | Входные JSON базы данных |
| `db/` | Сгенерированная база, включая HTML и индексы; не править вручную |
| `updates/`, `cabinet/`, `fixes/`, `reports/`, `design/` | Исходные HTML отдельных страниц; Next вставляет их содержимое в каркас |
| `privacy.html`, `404.html` | Исходные отдельные страницы с сохранением прежних адресов в итоговом сайте |
| `web/out/`, `web/.next/`, `_next/`, `_site/` | Результаты сборки / служебные файлы; не место для исправлений |
| `tools/`, большая часть `scripts/`, игровые `tools/` | Локальные инструменты; наличие на диске не означает наличие в git или CI |

`web/` исключена из копирования в `_site/`, поэтому эта памятка не становится
страницей сайта. Новую документацию удобно хранить здесь: корневые файлы
`assemble.mjs` по умолчанию копирует, кроме явно исключённых.

## 3. Next: страницы и общий каркас

В `web/app/` несколько групп маршрутов со своими layout. Скобки в имени группы
в URL не попадают.

| Группа | Итоговые адреса | Как получается содержимое |
| --- | --- | --- |
| `(home)` | `/` | React-компоненты главной + JSON |
| `(games)/games` | `/games/` | Библиотека всех игр: тот же `GameLibrary full` + JSON, `html[data-root="/"]` для путей прогресса |
| `(map)/[game]` | `/<игра>-map/` | Разбор исходного HTML игры через `web/lib/maps.ts` |
| `(loc)/[game]/[map]` | `/<игра>-map/<локация>/` | Та же карта с собственными метаданными и `<base href="../">` |
| `(page)` | `/updates/`, `/cabinet/`, `/fixes/`, `/reports/`, `/design/`, `/privacy.html`, `/404.html` | Разбор исходных HTML через `web/lib/pages.ts` |
| `(wrap)/wrap/[kind]` | Только промежуточные шаблоны | Каркасы `db`, `db-<игра>`, `c-<игра>-map`; не публикуются как страницы |

Основные файлы:

- `web/components/shell/`: `topbar.tsx` — шапка, `rail.tsx` — навигация,
  `footer.tsx` — подвал, `game-search.tsx` — поиск игр (на картах вместо него `components/map/marker-search.tsx` — поиск меток), `icons.tsx` — общие иконки.
- `web/components/map/map-shell.tsx` — HTML-документ и каркас карты (`.bx-map`).
- `web/components/page/page-shell.tsx` — каркас отдельных страниц.
- `web/components/shell/raw-head.tsx` — перенос тегов исходного `<head>` в React.
- `web/components/shell/legacy-scripts.tsx` — подключение старых скриптов
  **после гидратации**, в исходном порядке. Это важно: эти скрипты меняют DOM.
- `web/lib/maps.ts` — обнаружение папок `*-map`, извлечение списка локаций
  из игрового JS, разбор HTML, преобразование относительных URL, SEO локаций,
  ссылки на базу игры. Старое меню `mtb` и `map-topbar.js` при переносе убираются.
- `web/lib/pages.ts` — реестр отдельных страниц и разбор их HTML;
  убирает старый `topbar`, переносит файловые и встроенные скрипты тела.
- `web/scripts/assemble.mjs` — копирование файлов в `_site/`, наложение экспорта
  Next, перенос `privacy/index.html` и `page-404/index.html` на прежние адреса,
  оборачивание базы и категорий.

У базы и категорий скрипты Next из шаблонов удаляются: там нет гидратации.
В общем меню каталогов и записей базы пункт «База» всегда ведёт на `/db/` — выбор всех игр.
Поиск шапки работает через `js/shell-lite.js`, Google-вход — через
`js/firebase-lazy.js` и `js/auth-lite.js`.

## 4. Главная

Меню выбора карты позиционируется абсолютно поверх соседних карточек в сетке и списке
на всех ширинах; высота ряда при раскрытии не меняется. Длинное меню прокручивается,
клик вне карточки и Escape закрывают его в обоих видах.

- `web/app/(home)/page.tsx` — порядок блоков и список подключаемых скриптов.
- `web/app/(home)/layout.tsx` — метаданные, JSON-LD, CSS; `data-theme="dark"` на `<html>`.
- `web/components/home/` — hero (заголовок, кнопки; справа `hero-art.tsx` — иллюстрации всех игр
  `<игра>-map/hero-art{,-960,-640}.webp` (WebP q95), сами сменяются раз в 7 с и стрелками ‹ ›, пауза при наведении/фокусе,
  при reduced-motion — без плавного перехода; первая игра — `FIRST` в `hero.tsx`), «Продолжить» сразу после hero
  (разметку строит `renderRecent` в `js/script.js`: горизонтальные карточки: на ПК 2 в ряд, остальные до 6 — по «Показать ещё» `#recent-more`; на телефоне по одной, до 3, превью 38%; обложки карточек у всех игр — `<папка>/logo-card{,-720}.webp` 1080/720 px WebP q95, логотипных баннеров больше нет; на телефоне в сетке число меток в списке карт стоит под названием, меню «Ещё» прижато к правому краю ряда фильтров), категории,
  библиотека игр, финальный блок и экран загрузки.
- `web/components/home/home-client.tsx` — мобильный
  поиск, горячие клавиши, раскрытие карточек, диалог «О проекте», запуск PWA.
- `/games/` (`web/app/(games)/games/`) — та же библиотека (`GameLibrary full`: h1, абсолютные адреса, `data-lib="full"`),
  те же скрипты; `js/home-lib.js` там вместо «Ещё» ставит меню «Жанр» (`data-genres`) и «Статус» (`GAME_FRESH`, база).
  Пункт «Игры» в rail везде ведёт на `/games/`. Общие стили head — `web/components/home/head-assets.tsx`.
  РСЯ: места `games` (JS `homeSlot` ставит в середину сетки, при <6 карточек прячет `.bp-park`) и `games_end` (после «Не нашли»), блок -1; Floor Ad на телефоне.
- `web/lib/data.ts` — чтение карточек, `data/changelog.json`, `data/goal.json`.
- `web/lib/home.ts` — жанры, категории, подписи карт/меток и ссылки карточек.
- `js/script.js` — конфигурации `*MapConfigs`, исходное описание карточек,
  `GAME_FRESH`, поиск, прогресс, авторизация; публикует `window.bpProgress`.
- `js/home-lib.js` — функции библиотеки игр, включая меню прогресса и избранное
  (звёздочка на карточке, избранные игры первыми; пункта «Избранное» в навигации нет),
  панель `.lib-bar`: фильтры «Все/Новые/С прогрессом» + «Ещё» (Недавние/С базой/Скоро)
  и отдельное меню «Сортировка»; выбор в `bp_home_filter` / `bp_home_order`.
- `scripts/prerender_home.py` — локально пересоздаёт `web/data/home-games.json`
  из отрисованных карточек `js/script.js`; требует Chrome. В CI не запускается.

Текущая главная подключает `ui-feedback.js`, `js/script.js`, `js/home-lib.js`.
Стили — `fonts/fonts.css`, `css/spatial.css`, `css/shell.css`, `css/home-neo.css`,
`css/ui-system.css` и последним `css/home-v3.css` (hero, панель каталога, карточки,
радиусы каталога: элементы управления 8 px, карточки и панели 16 px; шапка, навигация и подвал — общие 12 px) плюс собранные стили Next. `css/home.min.css`, `css/home-dash.css`,
`css/style.css`, `css/vision.css`, `js/home-dash.js`, `js/home-fx.js`,
`js/vision.js` сохранены в папке, но **не являются текущим набором подключений
главной**. Перед правкой всегда проверять реальное подключение в layout/page.

## 5. Игры и карты

В папке 15 игр и 105 JSON-файлов меток карт:

| Папка | Игра | Карт | Особенности |
| --- | --- | ---: | --- |
| `stellar-blade-map/` | Stellar Blade | 9 | Конфигурация карт отдельно в `js/maps.js` |
| `tainted-grail-map/` | Tainted Grail | 4 | Категории и список карт внутри `js/app.js` |
| `gothic-remake-map/` | Gothic 1 Remake | 1 | Есть база `/db/gothic-remake/` |
| `dimraeth-map/` | Dimraeth | 4 | Дополнительный справочник `data/dimraeth_db.json` |
| `palworld-map/` | Palworld | 1 | Регионы в `data/palworld_regions.json` |
| `oblivion-remake-map/` | Oblivion Remastered | 2 | Сиродил и Дрожащие острова |
| `skyrim-map/` | Skyrim | 2 | Скайрим и Солстейм; база `/db/skyrim/` |
| `witcher3-map/` | Ведьмак 3 | 10 | Основные и дополнительные локации |
| `cyberpunk2077-map/` | Cyberpunk 2077 | 1 | Метки, регионы и подписи |
| `hogwarts-legacy-map/` | Hogwarts Legacy | 3 | Мир, Хогвартс, Хогсмид |
| `phantom-blade-zero-map/` | Phantom Blade Zero | 8 | Внешний репозиторий называется `phantom-blade-assets` |
| `rdr2-map/` | Red Dead Redemption 2 | 1 | Файл меток `data/rdr2_markers.json` |
| `gta6-map/` | Grand Theft Auto VI | 1 | Каркас RDR2 (префикс `g6`); данные — `tools/build_data.py` (MapGenie + gta6map.io + LibertyCity), подписи районов `labels` |
| `mortal-shell-2-map/` | Mortal Shell II | 1 | Каркас GTA 6 (префикс `ms2`); данные — `tools/build_data.py` (MapGenie 996 + русский текст `source/ru.json`), подписи регионов — центры областей MG |
| `baldurs-gate-3-map/` | Baldur’s Gate 3 | 4 | Каркас MS2 (префикс `bg3`, шрифт Alegreya); данные — `tools/build_data.py` (MapGenie 122–125 + русский текст `source/ru.json` из `tools/tr/assemble.py`: названия вручную по wotpack, в описаниях переведены только поля — до перевода lootiq) |
| `silver-palace-map/` | Silver Palace | 1 | `tools/build_data.py` — silverpalace.gg и свои метки. Задания и снимки из Silver Palace Tracker, названия из русского журнала заданий. Снимки в соседнем `silver-palace-assets/popups/`, привязка по ID при сборке данных. |
| `dragonsword-awakening-map/` | DragonSword: Awakening | 57 | Каркас PBZ (префикс `dsa_`); данные th.gl — `tools/build_data.py` (одинаковые описания в `descs`, у метки номер `d`), тайлы `tools/make_tiles.py` → `dragonsword-awakening-assets`, MAPS — `tools/make_maps_js.py` |
| `cs2-map/` | Counter-Strike 2 (раскидки) | 11 | Своя схема: пикер карты → сторона T/CT (`?side=`), цели гранат → точки броска → модалка-гайд (кадр прицела + видео по моментам). Нет прогресса и категорий-страниц (`NO_CATEGORIES` в `category_pages.py`). Данные cs2nades/cs2util — `tools/build_data.py` (RU-коллауты `tools/callouts_ru.json`; подписи мест на радаре — `callouts` из cs2util.com/ru/callouts), тайлы/попапы — `tools/make_media.py` → `cs2-assets` (знак CS2NADES закрашивается); видео хотлинком, знак на видео cs2nades прикрыт блюром `.cs-video.is-wm` |

Обычная игра содержит `index.html`, `js/app.js`, `js/categories.js`,
`css/style.css`, `data/*markers.json`, `data/progress-index.json`, изображения
карточек/логотипов. Исключения указаны выше. Большие тайлы обычно находятся
во внешних репозиториях `<игра>-assets`, а не в этой рабочей папке.

`app.js` игры связывает конфигурацию тайлов, координаты, состояние, фильтры,
поиск, попапы, облако, экспорт/импорт и свои метки. Набор полей JSON различается:
помимо `markers` встречаются `regions`, `labels`, `texts`, `xlinks`, `zones`.
Не навязывать всем играм схему одной карты.

Списки карт дублируются между `app.js`/`maps.js`, `js/script.js` и данными
карточек. При добавлении карты проверять всю цепочку. `web/lib/maps.ts`
извлекает JS-блоки по конкретным объявлениям (`ASSETS_ROOT`, `MAPS`, `MAP_ORDER`):
их рефакторинг может сломать статическую генерацию адресов локаций.

## 6. Общий движок карт

| Файл | Ответственность |
| --- | --- |
| `vendor/maplibre/` | Локальная библиотека MapLibre GL |
| `js/bp-map.js`, `css/bp-map.css` | WebGL-карта, тайлы, метки; совместимый с прежним Leaflet интерфейс; поворот `o.bearing` / `setBearing` (CS2: своя сторона снизу); `BPMap.fetchRetry` — загрузка тайлов и `manifest.json` с повторами при сбоях (необязательные `onProgress`/`onRetry` — для загрузочного экрана) |
| `js/map-core.js` | Общие операции состояния, найденных меток, облачной записи, видимости, категорий и URL |
| `js/map-boot.js` | Запуск данных карты для всех игр: `MapBoot.start({map, manifest, files, addTiles, prepare})` — параллельная загрузка с повторами, ошибки, «открыть без подложки»; работает и без экрана |
| `js/map-loader.js`, `css/map-loader.css` | Загрузочный экран: настоящий взвешенный прогресс, статусы, обрыв связи, закрытие. Про игру не знает; цвет игры — `--c`/`--bg` по `data-game` в CSS |
| `js/nm-pin.js` | Общий рисунок спрайтов пинов |
| `js/map-extras.js` | Прогресс по картам/регионам, синхронизация настроек, заметки и флажки, горячие клавиши, история посещений, сообщения об ошибках |
| `js/map-ux.js` | Дополнительные фильтры, пресеты и переходы карта ↔ база; подключается после игрового `app.js` |
| `js/map-layers.js` | Сетка координат, подписи регионов, тепловая карта; событие `bp:map` |
| `js/marker-stack.js`, `css/marker-stack.css` | Выбор среди наложенных меток |
| `js/lightbox-zoom.js` | Просмотр и увеличение изображений |
| `js/popup-card.js`, `css/popup-card.css` | Попап «фото-шапка»: `PopupCard.html({…})`; все карты, кроме CS2 (там своя панель). Включается классом `bp-card-wrap` в `openPopup` — `js/bp-map.js` на телефоне прижимает окно к низу (боком — вправо), кольцо вокруг метки — `focus` |
| `js/report-marker.js` | Кнопки исправлений в попапах, интеграция с очередью сообщений |
| `js/map-topbar.js`, `js/topbar.js` | Меню исходных HTML; новый каркас заменяет их в соответствующих маршрутах |

Классы `.leaflet-*` в стилях и DOM не означают, что текущий движок — Leaflet:
`BPMap` сохраняет совместимость с прежними окнами и координатами. Например,
зум MapLibre переводится из прежних единиц со сдвигом −1.

Типичный порядок: MapLibre → BPMap → вспомогательные модули → категории/карты →
NM-пины → Firebase lazy → MapExtras → MapCore → слои → игровой `app.js` → MapUX.
Загрузочный экран в исходном HTML игр не пишется: разметку, предзагрузку арта,
стили и оба скрипта вставляет `web/lib/map-loader.ts` при сборке. Стоит он вне
`.bx-map` (там `transform`, и `position: fixed` считался бы от области карты).
Новой игре нужны `loading.webp` (16:9), `loading-mobile.webp` (9:16) — без них
сборка падает — и цвет в `css/map-loader.css`. Граница вертикального арта (4:5)
задана в двух местах: `PORTRAIT` и медиазапрос CSS. Версии `?v=` — в `map-loader.ts`.

Точный порядок смотреть в исходном HTML конкретной игры. Общие скрипты могут
использовать глобальные переменные и функции игрового движка; не превращать их
в независимые ES-модули без проверки связей.

## 7. Прогресс и внешние сервисы

- **localStorage** — найденное, свои метки, настройки, вид карты, заметки,
  флажки, избранное и недавние карты. Ключи зависят от игры и карты.
- **Firebase Authentication + Firestore** — Google-вход и синхронизация карт;
  SDK загружает по требованию `js/firebase-lazy.js`. Документы прогресса и
  настроек находятся под `users/{uid}/mapProgress/`; очередь исправлений —
  коллекция `reports`. Конкретные ключи и слияние смотреть в `app.js` и MapCore.
  Существующий облачный документ главный (и на карте, и на главной в `js/script.js`).
  `cloudPush` (MapCore) ничего не пишет, пока `cloudPull` игры не прочитал облако
  (`cloud.synced === uid`): иначе `.set()` затёр бы облачный прогресс локальным.
  Отметки до синхронизации накладывает `mergeLocalEdits`. Импорт JSON отклоняет
  файл другой карты (поле `map`).
- **Личный кабинет** — `js/cabinet.js`, тот же Google-вход Firebase (`js/auth-lite.js`,
  `BPAuth.signIn` — всплывающее окно, PWA не уходит в браузер). Избранное, достижения,
  последние карты, профиль (`profile: {name, avatar, at}`, побеждает более поздний) и «История синхронизаций» —
  в `users/{uid}/mapProgress/bp_cabinet` (`set` с `merge`). Одна страница без вкладок: профиль, «Продолжить»
  (счёт по облачному документу карты, если он есть, иначе по `localStorage`; сводка достижений — так же:
  `BPP.refresh(root, cloudIdx)`, индекс облачных отметок читается после входа и по «Синхронизировать» (каждая карта отдельно; несчитанные — ошибка в статусе и повтор при следующей синхронизации; обложки шире 16:9 — `.is-wide`, contain), правки других вкладок
  обновляют его по событию `storage`), «Избранное», «Достижения»
  (`ACH[i][4] = [метрика, цель]` для честной полосы прогресса), служебная полоса; окна `<dialog>` «Профиль»,
  «Настройки», «Избранные игры». Стили — `css/cabinet.css`. Синхронизация одна за раз (`busy` + повтор),
  «Сохранено в облаке» — только после успешной записи. Локально: `bp_profile:<uid>` (его же читает шапка:
  `BPAuth.repaint`), `bp_cab_synced:<uid>`, `bp_cab_hist:<uid>`. Крестик в «Продолжить» (и на главной) пишет `bp_recent_del` {"игра/карта": время}, в облаке — `recentDel`:
  слияние не возвращает убранную карту, пока её не откроют снова (запись новее отметки). Резервная копия: `{format: "broskiplay-backup",
  version: 1, exportedAt, data: {ключ: строка}}` — ключи игр и `bp_*` без служебных; восстановление только
  добавляет (объединение отметок, своих меток, избранного, ранняя дата достижений), показывает план до применения,
  пропускает карты не из каталога, id не из индекса меток карты и свои метки без `cat`/`pos`; заметки и флажки
  (`<пр>_notes_|flags_<карта>`) дописывает по id, недавние карты — только новые. При применении всё перечитывает
  (правки других вкладок не теряются), сбой записи — ошибка. У вошедшего дописывает отметки, заметки, флажки в
  `mapProgress` и свои метки в `customMarkers` (у Stellar Blade префикс `GAMES.m = "sb2_"`), если документ уже есть.
  Режим создателя (реклама `bp_dev_ads`) — в «Настройках», только аккаунту владельца (SHA-256 e-mail).
  Блок «Поддержать проект» (`#cab-donate`, `renderDonate`) читает `/data/goal.json`: сумма, `thanks` (имена донатеров), `monthly` (ссылка на ежемесячную поддержку, кнопка скрыта без неё).
  Кнопка «Очередь правок» `#admin-reports` в шапке — `js/admin-reports.js` (`TOPBAR_SCRIPTS` в `topbar.tsx`, все страницы; там же колокольчик `#tb-new` — `js/updates-bell.js`): ждёт Firebase страницы, автор — по SHA-256 e-mail, счётчик — запрос к `reports` плюс скриншоты (`api/shots.php`, `a=count`).
  Сбор: `scripts/donate_goal.py` (Actions раз в час) — сумма с виджета (`DA_GOAL_URL`), имена — API DonationAlerts (`DA_TOKEN`); строка благодарности — в подвале (`footer.tsx`).
  При `"period": "month"` в goal.json виджет не нужен: «собрано» — сумма донатов из API с 1-го числа по Москве, `deadline` — 1-е следующего месяца, `note` — пояснение (кабинет, подсказка в подвале).
  Supabase снят 21.11.2026 (письмо со ссылкой открывалось в браузере, а не в PWA).
- **Популярные метки** — `countHits` в `js/map-core.js` (из `saveFound`) шлёт `sendBeacon` на `/api/hit.php`
  id меток, впервые отмеченных в этом браузере (не больше 3 за раз; облако, импорт и «отметить все» не считаются;
  учтённое — `bp_hits:<ключ карты>`, точка отсчёта ставит `loadFound`). PHP на Beget пишет счётчик
  `(игра, ключ карты, id) → n` в `~/broskiplay.ru/stats.sqlite` (вне public_html); чтение — `/api/top.php?g=<игра>[&k=][&n=]`.
  Описано в `privacy.html` («Популярные метки»). На GitHub Pages PHP нет — там счётчик молча не работает.
- **Скриншоты игроков** — все игры, кроме CS2. `js/user-shots.js` + `css/user-shots.css`: кнопка «Добавить скриншот»
  в окне метки (`extra` карточки) — только если у метки нет изображения и она не личная; форма, статус «на проверке».
  Сервер — `api/shots.php` (+ `api/lib/`, PHP 5.6 на Beget): вход Firebase проверяется по подписи Google, файл — по
  содержимому (PNG/JPEG/WebP, не анимация, до 20 МБ), непроверенное — на Яндекс Диске `app:/queue/<игра>/`, лимит
  500 в сутки на карту от всех игроков. Автор проверяет на `/reports/` (`js/shots-review.js`); «Принять» → WebP q95
  ≤1920 px в `/assets/user-assets/popups/<игра>/` (эту папку rsync при публикации не трогает), прочие заявки метки
  удаляются. Очередь, принятые и блокировки — `~/broskiplay.ru/shots.sqlite`, токен Диска — `~/broskiplay.ru/yadisk.token`
  (оба вне public_html). Игры, карты и их адреса сервер берёт из `data/progress-maps.json` (исключения — `$CLOSED`).
  Новая игра: подключить `user-shots.css/js` и `UserShots.init` в её `app.js`; папка на Диске создаётся сама. Окошко о новой функции (`intro` в `user-shots.js`) — один раз: `bp_shots_intro` в браузере и таблица
  `intro` на сервере для вошедших. Нет PHP (GitHub Pages) — кнопки и окошка нет. Описано в `privacy.html#screenshots`.
- **Эфир Twitch** — `js/twitch-live.js` на всех страницах (`TWITCH_LIVE_SCRIPT` из
  `web/components/shell/topbar.tsx`: главная, карты, служебные страницы, каркас базы и категорий).
  DecAPI `uptime` при открытии и раз в минуту, один запрос за раз, в скрытой вкладке пауза.
  Эфир — только если ответ похож на длительность; ошибка — «не в эфире». Включает `.is-twitch-live`
  у `#topbar` (логотип и название фиолетовые), показывает ссылку `#twitch-live` «● В ЭФИРЕ» и
  красит кнопку `#twitch-button` в подвале. Стили — `css/shell.css` (`--bx-twitch`).
  Предпросмотр: `?previewTwitch=live`.
  Подсчёт меток, сводка (`bp_prog`) и достижения (`bp_ach`) — общий модуль
  `js/progress-core.js` (`window.BPP`: список игр и ключей, `countMap`,
  `saveSummary`, `ACH`). Главная сохраняет сводку по событию `bp:progress`
  (`js/home-lib.js`), кабинет пересчитывает её сам (`BPP.refresh`) по каталогу
  `/data/progress-maps.json`, который пишет `web/scripts/assemble.mjs`. Избранное сливается трёхсторонне относительно `bp_fav_sync:<uid>`
  (снимок прошлой синхронизации), чтобы удаление не «воскресало».
  Событие `bp:fav` отправляется в `window`.
- **Ассеты GitHub Pages** — адреса берутся из `ASSETS_ROOT` игр; тайлы и
  `manifest.json`, изображения базы, местами локализованные попапы.
- **MapGenie media** — внешние изображения попапов; часть игр уже использует
  `popups/<id>.webp` в собственном репозитории ассетов. Смотреть реальный `img`
  и `popupImgUrl` игры, не заменять источники автоматически.

ID существующих меток и ключи хранения — часть совместимости с уже сохранённым
прогрессом. `progress-index.json` содержит списки ID по файлам меток: главная
считает прогресс без загрузки полных описаний. У многих игр индекс делает
игровой `build_data.py`, у Tainted Grail и Gothic — локальный
`scripts/build_progress_index.py`.

## 8. База данных

Входные данные есть для `tainted-grail`, `gothic-remake`, `skyrim`:
`data/db/<игра>/*.json`. Разделы зависят от игры: items, quests, locations,
characters, bestiary, talents, effects, lore, tips, spells и другие;
`meta.json` и `minimap.json` — служебные данные.

`scripts/db_pages.py` содержит реестр `DB`, класс `Game`, построение каталога,
страниц записей, связей с метками и мини-карт. Выход:

- `/db/index.html` — выбор базы (`hub()`: баннер `img/db-hero-art*.webp`, карточки `.dbh-*` в конце `css/db.css`);
- `/db/<игра>/index.html` и `index.json` — каталог и клиентский индекс;
- `/db/<игра>/<раздел>/<запись>/index.html` — статические записи;
- `/db/<игра>/marker-links.json` — обратные ссылки от меток к записям базы.

Хостинг: `_site/db` выкладывается вместе с основным сайтом на GitHub Pages.
Cloudflare (Worker `db-proxy`, R2, cdn-поддомены) снят 21.11.2026 — в России он
замедлен/заблокирован. Тайлы и попапы — `broskiplay.ru/assets/<игра>-assets/` (хостинг Beget с 03.12.2026; на GitHub Pages — резерв без тайлов).
Локально (`npm run site`) база по-прежнему лежит в `_site/db`. Абсолютные ссылки
страниц базы на `/css`, `/js`, `/_next` идут на основной сайт, поэтому базу
собирают в том же прогоне, что и сайт.

Объединённые записи (`Game.merged()`, настройки `group_variants` / `merge_tiers` / `merge_all` в `DB`): зачарованные
варианты, ступени зелий/ядов и части «Строительства дома» Skyrim — строки таблицы `.db-mtable` на общей странице
(`id` = слаг записи). Своих страниц нет: по старому адресу — переадресация (`stub_page`) на `общая/#слаг`;
ссылки переписывает `relink`, в индексе каталога слаг `общая/#слаг`; sitemap и меню пропускают файлы < 2 КБ.
Варианты с метками на карте сохраняют свою страницу.

Основной стиль — `css/db.css`; адаптация к каркасу — `html[data-shell]`.
Клиентские модули: `db-catalog.js` — поиск/фильтры/вкладки/вид таблицы,
`db-tree.js` — деревья талантов, `db-links.js` — возврат в каталог и подсказки
связанных записей, `db-extras.js` — недавние и случайная запись,
`db-hero.js` / `db-bg.js` — визуальные сцены,
`db-shots.js` — скриншоты, `db-top.js` — наверх,
`db-protect.js` — ссылка на источник при копировании текста.

Оформление каталога 2026-11 (TG, Gothic, Skyrim) — `css/db-v2.css`, последний в `CSS_PARTS` (перебивает db.css и ui-system.css;
шрифты Manrope/Unbounded, радиусы 16/8/6, токены `--dbv-*`, баннер игры `--dbv-banner`). Шапка `hero()`: `section.dbx.dbb` —
фон `img/db-banners/<слаг>.webp` (+`-960.webp` для телефона, preload в `hero_head()`), эффекты игры (снег / руда и Барьер /
туман и искры), сменяющиеся существа `.dbx-beasts` с подписью-ссылкой, HTML-заголовок `hero_title`, кнопки `.dbx-acts`;
кадров и блока чисел больше нет. Каталог `#db-app.dbc`: слева `nav.dbc-side` (разделы, `aria-current`, на телефоне — лента),
`p.dbc-note` (число у раздела = записи в списке, варианты `Game.variant_slugs()` свёрнуты), справа `.dbc-main`:
закреплённый поиск `.db-qbox` с `.db-qclear`, чипы, `.db-tools` (на карте / фильтры / сортировка / Плитки·Таблица),
`.dbc-head` (заголовок раздела + счётчик с «Показать/Свернуть варианты»). Таблица `.db-itable` прокручивается внутри
`.db-tablewrap`, столбец «Карта» — только если у игры есть метки. Страницы записей: лента `.dbs` с баннером игры.
Хлебные крошки (`shell()` + `Game.crumbs()`) — одна цепочка на всех страницах базы: Главная › База данных › Игра ›
Раздел › Запись, вид — в конце `css/db-v2.css`. «База» в левом меню страниц базы всегда ведёт на `/db/`
(`web/app/(wrap)/wrap/[kind]/page.tsx`); на картах — в базу своей игры (`dbHref`). Числа предметов на `/db/` — как в каталоге (`Game.tabs()`).

## 9. Стили и прочие ресурсы

- `css/spatial.css` — общие токены `--sp-*`, темы и игровые палитры
  через `<html data-game="…">`.
- `css/ui-system.css` — общий завершающий слой геометрии и состояний существующих
  компонентов: кнопки, поиск, фильтры, карточки, меню и окна. Подключается после
  стилей страницы в каркасах Next и исходниках карт; для базы также включён
  в `CSS_PARTS` генератора. Радиусы, цвета, отступы, размеры и движение задаются
  публичными токенами `css/spatial.css`; `--sp-*`, `--bx-*` и Tailwind `--ui-*`
  совместимы с ними. Игровые палитры сохранены; геометрия общая.
  React `Button` поддерживает primary, secondary, ghost, icon (pill/social — совместимость).
- `css/shell.css` — общий каркас `.bx-*`: шапка, навигация, поиск, подвал.
- `css/home-neo.css` — базовое оформление блоков главной; поверх — `css/home-v3.css`.
- `css/map-base.css` — общая раскладка карт; в конце адаптация `.bx-map`.
- `css/map-nm.css` — единое оформление карты и попапов;
  `sidebar-common.css` — общие элементы боковой панели.
- `css/map-loader.css` — загрузочный экран карт; у базы игр свой — `css/db.css`
  (`#db-loader`), эмблемы — `scripts/db_loader.html`.
- `css/map-ux.css`, `marker-stack.css`, `map-about.css`, `category-page.css`
  — соответствующие дополнительные части карты и категорий.
- `<игра>-map/css/style.css` — особенности игры; общие позиции элементов
  исправлять в `map-base.css`.
- `web/app/globals.css` — слои Tailwind и токены `--ui-*`; комментарий про
  подключение `home.min.css` устарел, реальное подключение — в home layout.
- `ui-feedback.js` — заглушка для старых страниц и `privacy.html`: ставит тёмную тему и стирает прежний выбор темы;
  `js/support-toast.js` / `css/support-toast.css` — блок поддержки.
- `fonts/`, `icons/`, `icons/hero/`, `img/`, `og/`, игровые `images/`
  — шрифты, иконки, иллюстрации и социальные превью.

Дизайн без явной просьбы не менять. При изменении CSS/JS поднимать `?v=` там,
где файл подключается: исходный HTML, layout/page Next или генератор.

## 10. Служебные страницы и данные

- `data/changelog.json` → главная и история `/updates/`.
- `data/goal.json` → цель поддержки проекта.
- `data/fixes.json` → журнал исправлений `/fixes/`.
- `/reports/` → очередь сообщений и правок владельца.
- `/cabinet/` → кабинет; `/design/` → справочник оформления.
- `data/lastmod.json` → даты/хеши для SEO; `data/games.json` — дополнительный
  реестр данных, не подмена текущего `web/data/home-games.json`.
- `scripts/seo.py` → список `GAMES`, SEO-разметка, `sitemap.xml`;
  `scripts/site_menu.py` + `scripts/mtb_parts.html` → меню исходных страниц.
- `scripts/early_data.py` → ранние запросы manifest/данных карты в исходном HTML.
- `manifest.webmanifest`, `js/pwa.js`, `sw.js` → установка и кэширование PWA. Кнопка «Установить» только в кабинете (`#cab-install`), в шапках её нет.
- Файлы подтверждений поисковиков в корне и `.well-known/` — служебные ресурсы.
  `privacy.html`, `robots.txt`, `llms.txt`, `js/metrika.js` без просьбы не менять.

`sw.js`: внешние тайлы/попапы GitHub Pages — сначала кэш, страницы и ресурсы
сайта и manifest тайлов — сначала сеть. При замене тайлов/попапов по тем же
адресам повышать `VERSION`. Офлайн доступны только уже сохранённые ресурсы;
не обещать доступность всех карт без интернета. `/reports/` исключена из кэша.

## 11. Генераторы и локальные инструменты

В git разрешены генераторы `category_pages.py`, `db_pages.py`, `map_pages.py`,
`site_menu.py`, `seo.py`, `early_data.py`, а также `mtb_parts.html`,
`jsc_node.cjs`. Остальные `scripts/*` и `tools/` игнорируются.
Сейчас игровые `tools/` также не представлены в `git ls-files`.
Перед использованием инструмента в CI проверить его наличие в git и разрешения
`.gitignore`. Генераторы страниц используют только stdlib Python.

`category_pages.py` читает `*MapConfigs` из `js/script.js`, категории из игры
и JSON меток. Делает страницы категорий (от 3 меток), обновляет блок ссылок
`cats:start/end` в исходнике карты; при полном запуске вызывает `site_menu`.
Для чтения JS использует JavaScriptCore на macOS, в CI — `JSC` с Node-адаптером.

`map_pages.py` — прежний генератор страниц локаций, сохранён для совместимости
и вспомогательных вызовов (например, SEO); в текущем workflow Pages страницы
локаций создаёт Next. Не путать наличие файла с его запуском в CI.

Локальные инструменты:

| Где | Что искать |
| --- | --- |
| `scripts/prerender_home.py`, `home_cards.py` | Подготовка карточек главной |
| `scripts/build_map_about.py`, `build_progress_index.py` | Блоки «О карте» и индексы прогресса |
| `scripts/changelog.py`, `fixes.py`, `build_readme.py` | История обновлений, журнал правок, статистика README |
| `scripts/make_*.py`, `localize_images.py` | Обложки, иконки, превью и обработка изображений |
| `scripts/spatial_lint.py`, `spatial_lint_baseline.txt` | Проверка стилей |
| `tools/ru_*.py`, `tools/build_data.py`, игровые `tools/` | Перевод и сборка данных меток |
| `tools/sk_db/`, `tools/tg_db/`, `tools/g1r_db/` | Извлечение и сборка баз из файлов игр |
| `tools/minimap/` | Подготовка мини-карт |
| `tools/source/`, игровые `tools/source/` при наличии | Исходные выгрузки |
| `scripts/archive/` | Архивные инструменты; не считать частью действующей сборки |
| `scripts/build_home_css.sh` | Старый пакет `home.min.css`; текущая главная его не подключает |

Не запускать `scripts/publish.sh`, не делать push, amend или force-операции.
MapGenie не извлекать через curl и не искать обход 403; следовать указаниям
владельца в AGENTS.md. Названия и переводы брать из официальных источников.

## 12. Проверка и публикация

Из корня репозитория, для полной локальной сборки:

```sh
python3 scripts/category_pages.py
python3 scripts/db_pages.py
npm run build --prefix web
npm run site --prefix web
python3 -m http.server -d _site
```

Если зависимостей нет — предварительно `npm ci --prefix web`.
Сборка и генераторы записывают файлы, в том числе исходные HTML с меню и
ссылками категорий; после запуска проверять diff.
Дополнительно по задаче: `npm run typecheck --prefix web`,
`python3 scripts/spatial_lint.py`; при проверке прежнего генератора локаций —
`python3 scripts/map_pages.py` (в обычную CI-цепочку он не входит).
При проверке новых тайлов очищать кэш и service worker браузера.

`.github/workflows/pages.yml` на push в `main` или ручной запуск выполняет:
Python 3.12 + Node 22 → категории → база → npm ci → build → site → проверки
порогов и каркаса → загрузка `_site/` → деплой Pages.
Пороги (2026-11-19): база >15000 страниц, категории >500, локации >38, карт в
каркасе ≥13; дополнительно проверяются отдельные страницы, база и каркас всех
категорий. Затем `python3 scripts/check_links.py _site` (битые локальные
href/src во всех HTML) и `node --check` для `js/*.js` и `*-map/js/*.js`.
Локально `check_links.py` запускать после `npm run site`.

Публикацию делает владелец через Claude по правилам AGENTS.md. Изменения
оставлять в рабочей папке. Текст «Что нового» согласовывать до добавления
записи; для одной этой памятки пользовательских изменений сайта нет.

Выкладка: push в main → `.github/workflows/pages.yml` собирает `_site`, заливает его на Beget (rsync, секрет
`BEGET_SSH_KEY` = `~/.ssh/beget_ed25519`) и на GitHub Pages (резерв). Картинки `/assets/` — по-прежнему
`scripts/deploy_beget.sh assets`. Зум: `bp-map.js` добавляет к `maxZoom` игры `extraZoom` (по умолчанию 1) —
последний слой тайлов растягивается, метки в скоплениях расходятся.

## 13. Быстрый выбор места правки

| Задача | Сначала открыть |
| --- | --- |
| Блоки/порядок главной | `web/app/(home)/page.tsx`, `web/components/home/` |
| Страница «Игры» /games/ | `web/app/(games)/games/`, `game-library.tsx`, `js/home-lib.js`, `css/home-v3.css` (конец) |
| Вид главной | `css/home-neo.css`, home layout |
| Карточка/новая игра/карта | `js/script.js`, `web/data/home-games.json`, `scripts/prerender_home.py` |
| Шапка и навигация всего сайта | `web/components/shell/`, `css/shell.css` |
| Положение панелей карты | `css/map-base.css` |
| Состав/порядок боковой панели карт | `js/map-ux.js` (compactSidebar), `css/map-ux.css` §5 |
| Пины и попапы всех игр | `js/nm-pin.js`, `css/map-nm.css`, `js/bp-map.js` |
| Загрузочный экран карт | `web/lib/map-loader.ts`, `css/map-loader.css`, `js/map-loader.js`, `js/map-boot.js` |
| Ошибка одной игры | Её `js/app.js`, `js/categories.js` и `data/` |
| Прогресс/синхронизация | `js/map-core.js`, `js/map-extras.js`, игровой `app.js`, `js/script.js` |
| URL/SEO локаций | `web/lib/maps.ts`, маршруты `(loc)`, `scripts/seo.py` |
| Категории карты | `scripts/category_pages.py`, категории и конфиги игры |
| Данные/разметка базы | `data/db/`, `scripts/db_pages.py` |
| Поведение/вид базы | `js/db-*.js`, `css/db.css` |
| Страница в неверном каркасе | `web/lib/pages.ts`, map/page shell, `web/scripts/assemble.mjs` |
| Скриншоты игроков к меткам | `api/shots.php`, `js/user-shots.js`, `js/shots-review.js` (§7) |
| Кабинет | `cabinet/index.html`, `js/cabinet.js`, `css/cabinet.css`, `js/progress-core.js` |
| Что попадает в `_site` | `PUBLISH` и проверка состава в `web/scripts/assemble.mjs` |
| Кэш/обновление тайлов | `sw.js`, `js/pwa.js`, `ASSETS_ROOT` и manifest игры |

## 14. Известные расхождения документации

Корневой `README.md` всё ещё говорит, что сборка не нужна. Это подходит лишь
для просмотра исходных статических страниц; итоговый сайт собирается через
Next и `_site/`. Упоминания старых layout и `home.min.css` в некоторых
комментариях также устарели. Источник истины для подключений — исполняемый
код layout/page, исходные HTML, сборщик и `.github/workflows/pages.yml`.

Это описание структуры по чтению файлов, не отчёт о работоспособности:
при подготовке памятки сборка, генераторы, браузер и внешние сервисы
не запускались и не проверялись.


## 15. Унификация UI (19 ноября 2026)

Аудит активных CSS выявил разные размеры кнопок (38–52px), радиусы карточек
(16–28px), круглые кнопки действий и независимые цвета `--bx-*` / `--sp-*`.
Общая система теперь задана в `spatial.css` и `ui-system.css`:

| Компоненты | Геометрия |
| --- | --- |
| Primary / secondary / ghost, вход, переходы | 44px, радиус 12px, текст 14px/600, зазор 8px |
| Icon actions | 40×40px; 44×44px при coarse pointer; радиус 12px |
| Поля / поиск / select | минимум 44px, радиус 12px; textarea растёт по содержимому |
| Фильтры / чипсы / вкладки | минимум 36px, 44px при coarse pointer; радиус 10px |
| Карточки игр / функций | радиус 16px; вложенные изображения 12px |
| Бейджи / меню / внутренние панели | соответственно 8 / 12 / 12px |
| Hero / крупные секции / модальные окна | соответственно 24 / 20 / 20px |

Состояния включают focus-visible, hover, pressed, disabled, loading и reduced
motion. Круглыми остаются аватары, игровые метки, индикаторы и полосы прогресса.
Для игровых панелей используются тематические `--sp-*`, для каркаса — `--bx-*`.
На страницах игры (`<html data-game>`: карта и база игры) каркас перекрашивается
в палитру игры: `css/shell.css` пересчитывает `--bx-*` и базовые `--bg-*`, `--text-*`,
`--accent-*` на `.bx-top`, `.bx-rail`, `.bx-footer`, `.bx-dialog` из `--sp-*`, а
`css/spatial.css` делает `--accent-*` на `:root[data-game]` акцентом игры (вкладки,
чипсы, главные кнопки базы). Надпись BROSKIPLAY остаётся лайм/циан. Образец —
`/design/`, раздел «Палитры карт».
Не добавлять поверх системы правила «все кнопки — капсулы»: прежний конфликтующий
блок из `map-base.css` удалён. Раскладка карты остаётся в `map-base.css`.

Компактное раскрытие карт через `details` сохранено. Данные меток, обработчики,
ключи localStorage, Firebase и синхронизация не менялись.

Изменённые файлы реализации (включая результат сборки главной):

- `cabinet/index.html`
- `css/category-page.css`
- `css/db.css`
- `css/home-neo.css`
- `css/map-base.css`
- `css/map-nm.css`
- `css/map-ux.css`
- `css/marker-stack.css`
- `css/shell.css`
- `css/spatial.css`
- `css/ui-system.css`
- `cyberpunk2077-map/index.html`
- `design/index.html`
- `dimraeth-map/index.html`
- `fixes/index.html`
- `gothic-remake-map/index.html`
- `hogwarts-legacy-map/index.html`
- `index.html`
- `oblivion-remake-map/index.html`
- `palworld-map/index.html`
- `phantom-blade-zero-map/index.html`
- `rdr2-map/index.html`
- `reports/index.html`
- `scripts/category_pages.py`
- `scripts/db_pages.py`
- `silver-palace-map/index.html`
- `skyrim-map/index.html`
- `stellar-blade-map/index.html`
- `tainted-grail-map/index.html`
- `updates/index.html`
- `web/ARCHITECTURE.md`
- `web/app/(home)/layout.tsx`
- `web/app/(wrap)/wrap/[kind]/layout.tsx`
- `web/app/globals.css`
- `web/components/map/map-shell.tsx`
- `web/components/page/page-shell.tsx`
- `web/components/ui/button.tsx`
- `witcher3-map/index.html`

## 16. Одна тема — тёмная (19 ноября 2026)

Светлую тему, переключатель в шапке и выбор темы по системе убрали. Везде
`data-theme="dark"`: в `web/app/(home)/layout.tsx` статично, в генераторах
(`category_pages.py`, `db_pages.py`, `fixes.py`, `changelog.py`) и в исходных HTML
страниц одной строкой. Правила `[data-theme="light"]`, `[data-sp-scope="light"]`,
`prefers-color-scheme` и `.ui-theme-toggle` удалены из CSS; бывшие
`:root:not([data-theme="light"])` записаны как `:root:root`, чтобы сохранить
специфичность. Новые светлые правила не добавлять.

**Справочник `/design/` (`design/index.html`) — источник правды по оформлению.**
Любое изменение дизайна (токены, палитры, геометрия, правила, отвергнутое)
отражать в нём в той же задаче. Значения токенов справочник читает из CSS сам,
поэтому руками правятся только тексты, правила и списки палитр (`THEMES`, `ACC`).

## 17. Компактная боковая панель карт (19 ноября 2026)

Общий слой `js/map-ux.js` → `compactSidebar()` + `css/map-ux.css` §5 (класс `html.bp-sb`) переставляет
узлы панели всех игр, не меняя id и обработчики движков: шапка — компактный логотип без крошек;
выбор карты (`.map-switch`, `.region-select`, `#zone-block`, `.zone-switch`) → `.bp-sb-maps` сверху;
`.search-wrap` вынесен из `.section` и закреплён (sticky), в выпадающем списке первыми идут совпавшие
категории (`.bp-cat-hits`); прогресс — строка «Найдено N / M · P%» из `#progress-count`/`#progress-value`;
действия одной строкой (`.bp-sb-actions`, «＋» и «⋯» рядом); наборы — одна строка, «Сбросить фильтры»
возвращает набор по умолчанию (`hidden: true` категорий и `DEFAULT_HIDDEN`); группы сворачиваются
(`localStorage bp_sb_groups:<папка игры>`), у строки — лупа «Подсветить», «Только эта категория» — двойным нажатием по строке (кнопка видна только включённой).
Ширина: 380 px, от 1440 px — 420 px (`css/map-base.css`); `?sb=2col` — тест 460 px в две колонки.
Единый каркас всех 13 игр: шапка → «Карта | База данных» (только skyrim/gothic/tainted-grail, сразу под логотипом) →
выбор карты → прогресс → действия → наборы → категории → «О карте». Прокрутка только у `.scroll-body`
(где её нет, js оборачивает содержимое `#sidebar`); логотип в строке 48 px (картинки ≤40 px); выпадающие списки и
поиск 44 px, действия 40 px (касание 44). Зоны Gothic/Dimraeth — второй список `.bp-zone-select` (нажимает скрытую
`.zone-btn`); подсказка поиска и фильтр уровня Dimraeth — в `<details class="bp-sb-more">` «Дополнительные фильтры».
Геометрию панели задаёт только `css/map-ux.css` §5 (`html.bp-sb[data-game] #sidebar …` перебивает стили игр).

### 17а. Общий шаблон панели (19 ноября 2026)

Панель собирается **при сборке**: `web/lib/sidebar.ts` разбирает `<div id="sidebar">` исходной страницы игры на слоты,
`web/components/map/map-sidebar.ts` (`sidebarHtml`) выдаёт `#sidebar[data-bp-sb="2"]` в едином порядке: логотип (одна ссылка
на `/<игра>-map/`, полное название игры текстом — `WORDMARK` в map-sidebar.ts, `.bp-wm` в map-ux.css §5б, размер по ширине через `--n`) → «Карта | База данных» (если есть `data/db/<игра>`) → поля «Карта»
(`.map-switch`, `#map-select`) и «Область» (`#region-select`, `.zone-switch`, `#zone-block`) → прогресс → действия → «Дополнительные фильтры» (`.level-filter`) → `.bp-sb-active` (чипы
ограничений; баннер источников Dimraeth) → категории → подпись источника, «О карте».
Id и разметка элементов игры не меняются, прямые потомки `.section` сохраняются (слоты склеиваются строкой).
Неизвестный элемент `.section` попадает после действий; неизвестный элемент панели — вниз. Новый тип управления —
добавить правило в `parseSidebar`. `compactSidebar()` для такой панели ничего не переставляет, только поведение:
поле без выбора скрыто (`.bp-sb-none`), пустые категории карты и группы скрыты во всех играх, счётчик группы — сумма
видимых строк, кнопки группы «скрыть/показать» (`.group-toggle`, `.bp-gt`) скрыты в map-ux.css. «Показать/скрыть все» (`map-extras.js` → `tidySidebar`)
следует фактическому состоянию строк (`.filter-item.disabled`). Поиск не сокращает список категорий ни в одной игре.
**Поиск меток — в шапке, а не в панели** (7 декабря 2026): `parseSidebar` отдаёт поле `#search-input` и список `#search-results` игры,
`web/components/map/marker-search.tsx` ставит их в `Topbar` (слот `search`) вместо поиска игр и управляет открытием списка и лупой
`#tb-search` на телефоне; выдача — `js/app.js` игры, категории и стрелки — `js/map-ux.js`, «/» — `js/map-extras.js` (у CS2 — сам компонент), стили `.bx-marks*` — `css/map-ux.css`.
Чипы `.bp-sb-active` — кнопки с «×» (`data-act`: found/locate/level; чипов «Только: …», «Скрыто категорий», «Включены скрытые» нет, кнопки «Сбросить фильтры» нет (убрана 21.11), `dropRestriction` в map-ux.js) — снимают своё ограничение; `.locate-clear` в общей панели скрыт (чипов «Найденные скрыты» и «Подсветка» нет — убраны 26.11). «＋» на телефоне (≤480 px) сворачивает панель (`setAddMode`, map-core.js). Сенсорные размеры строки (`@media (pointer: coarse)`) стоят после общих правил §5; следить за балансом скобок в map-ux.css — лишняя `}` отключала хвост стилей на десктопе.
Строка прогресса всегда пишет область подсчёта: «В подсчёте: эта карта, <исключения из скобок progress-count | все категории>».

### 17б. Панель без скачков при загрузке (20 ноября 2026)

Против CLS панель с первой отрисовки в итоговом виде: `MapDocument` (`map-shell.tsx`) ставит `<html class="bp-sb">`
при сборке; `map-sidebar.ts` выдаёт прогресс сразу как `.bp-sb-prog` с заготовками `.bp-prog-line`/`.bp-prog-note`
(`&nbsp;`, `compactSidebar` их переиспользует, пояснение не скрывает, пока счётчик пуст) и `.btn-group.bp-sb-actions`.
До `tidySidebar` (`map-ux.css`, после §5 кнопок): «Показать все», `#add-marker-btn` и `.io-row` под рядом скрыты,
место под «＋»/«⋯» занято `::after`; `#filters-container` без `.filter-item` держит `min-height: 100vh`.
Скрипты движка (`LegacyScripts`) дополнительно объявлены в `<head>` как `preload` (`fetchPriority=low`) — качаются
параллельно с Next, а не после гидратации. Новый скрипт карты попадает туда автоматически (из `p.scripts`).
