// Baldur's Gate 3 — категории меток (положение, названия и глифы — MapGenie, русский текст — lootiq.ru; сгенерировано tools/build_data.py).
// key — ключ категории; icon — [x, y] значка 64×64 в ../icons.png (круглые значки, спрайт 2560×64);
// track: false — метка не входит в общий прогресс; dot — мелкая метка-точка; hidden — скрыта при первом открытии;
// ink — цвет значка на светлой метке; about — описание категории (показывается в окне метки).

const CATEGORIES = [
    { title: "Места", items: [
        {"key": "area", "name": "Местности", "icon": [0, 0], "color": "#8f7a55", "track": false, "hidden": true},
        {"key": "poi", "name": "Достопримечательности", "icon": [64, 0], "color": "#8f7a55"},
        {"key": "transition", "name": "Переходы", "icon": [128, 0], "color": "#8f7a55", "track": false},
        {"key": "ladder", "name": "Лестницы", "icon": [192, 0], "color": "#8f7a55", "track": false},
        {"key": "waypoint", "name": "Рунные круги", "icon": [256, 0], "color": "#8f7a55"},
        {"key": "secret", "name": "Тайники", "icon": [320, 0], "color": "#8f7a55"},
        {"key": "restoration", "name": "Восстановление", "icon": [384, 0], "color": "#8f7a55", "track": false}
    ] },
    { title: "Предметы", items: [
        {"key": "chest", "name": "Сундуки", "icon": [448, 0], "color": "#7656b8"},
        {"key": "ornate_chest", "name": "Богатые сундуки", "icon": [512, 0], "color": "#7656b8"},
        {"key": "book", "name": "Книги", "icon": [576, 0], "color": "#7656b8"},
        {"key": "key", "name": "Ключи", "icon": [640, 0], "color": "#7656b8"},
        {"key": "scroll", "name": "Свитки", "icon": [704, 0], "color": "#7656b8"},
        {"key": "container", "name": "Контейнеры", "icon": [768, 0], "color": "#7656b8"},
        {"key": "quest_item", "name": "Предметы заданий", "icon": [832, 0], "color": "#7656b8"},
        {"key": "consumable", "name": "Расходники", "icon": [896, 0], "color": "#7656b8"},
        {"key": "other_item", "name": "Прочие предметы", "icon": [960, 0], "color": "#7656b8"},
        {"key": "ingredient", "name": "Ингредиенты", "icon": [1024, 0], "color": "#7656b8"},
        {"key": "tool", "name": "Инструменты", "icon": [1088, 0], "color": "#7656b8"},
        {"key": "tadpole", "name": "Личинки иллитидов", "icon": [1152, 0], "color": "#7656b8"},
        {"key": "valuable", "name": "Ценности", "icon": [1216, 0], "color": "#7656b8"},
        {"key": "soul_coin", "name": "Монеты душ", "icon": [1280, 0], "color": "#7656b8"}
    ] },
    { title: "Уникальное снаряжение", items: [
        {"key": "u_weapon", "name": "Уникальное оружие", "icon": [1344, 0], "color": "#c9a24f"},
        {"key": "u_armor", "name": "Уникальная броня", "icon": [1408, 0], "color": "#c9a24f"},
        {"key": "u_accessory", "name": "Уникальные аксессуары", "icon": [1472, 0], "color": "#c9a24f"},
        {"key": "u_item", "name": "Уникальные предметы", "icon": [1536, 0], "color": "#c9a24f"}
    ] },
    { title: "Персонажи", items: [
        {"key": "companion", "name": "Спутники", "icon": [1600, 0], "color": "#4f8a5b", "track": false},
        {"key": "trader", "name": "Торговцы", "icon": [1664, 0], "color": "#4f8a5b", "track": false},
        {"key": "npc", "name": "Персонажи", "icon": [1728, 0], "color": "#4f8a5b", "track": false},
        {"key": "animal", "name": "Животные", "icon": [1792, 0], "color": "#4f8a5b", "track": false}
    ] },
    { title: "Задания", items: [
        {"key": "inspiration", "name": "Вдохновляющие события", "icon": [1856, 0], "color": "#c27a34"},
        {"key": "main_quest", "name": "Основные задания", "icon": [1920, 0], "color": "#c27a34"},
        {"key": "side_quest", "name": "Побочные задания", "icon": [1984, 0], "color": "#c27a34"},
        {"key": "companion_quest", "name": "Задания спутников", "icon": [2048, 0], "color": "#c27a34"}
    ] },
    { title: "Враги", items: [
        {"key": "encounter", "name": "Стычки", "icon": [2112, 0], "color": "#a8323f"},
        {"key": "boss", "name": "Боссы", "icon": [2176, 0], "color": "#a8323f"}
    ] },
    { title: "Прочее", items: [
        {"key": "door", "name": "Двери и проходы", "icon": [2240, 0], "color": "#6d7280", "track": false},
        {"key": "misc", "name": "Разное", "icon": [2304, 0], "color": "#6d7280", "track": false},
        {"key": "lever", "name": "Рычаги", "icon": [2368, 0], "color": "#6d7280", "track": false},
        {"key": "trap", "name": "Ловушки", "icon": [2432, 0], "color": "#6d7280", "track": false},
        {"key": "buff", "name": "Усиления", "icon": [2496, 0], "color": "#6d7280"}
    ] }
];

const CAT_BY_KEY = {};
CATEGORIES.forEach(g => g.items.forEach(c => { CAT_BY_KEY[c.key] = c; }));

// Спрайт белых глифов: для меню и поиска — CSS-маска (цвет значка задаёт фон), для пинов — canvas (app.js, drawIcon)
const ICON_SHEET = { url: "icons.png?v=4", w: 2560, h: 64, cell: 64 };
const ICON_IMG = new Image();
ICON_IMG.src = ICON_SHEET.url;
function iconSvg(icon, fill) {
    if (!Array.isArray(icon)) return "";
    const px = icon[0] / (ICON_SHEET.w - ICON_SHEET.cell) * 100, py = ICON_SHEET.h > ICON_SHEET.cell ? icon[1] / (ICON_SHEET.h - ICON_SHEET.cell) * 100 : 0;
    return `<span class="bg3-glyph" aria-hidden="true" style="--gx:${px.toFixed(3)}%;--gy:${py.toFixed(3)}%;--gw:${ICON_SHEET.w / ICON_SHEET.cell * 100}%${fill ? `;background:${fill}` : ""}"></span>`;
}
