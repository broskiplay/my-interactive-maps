// Silver Palace — категории меток (сгенерировано tools/build_data.py). Иконки — цветной спрайт icons.webp (ячейка 64);
// track: false — метка не входит в общий прогресс; hidden — скрыта при первом открытии; dot — маленькая точка вместо капельки;
// ink — цвет глифа на светлом пине; about — описание в окне метки.

const CATEGORIES = [
    { title: "Места", items: [
        {"key": "landmark", "name": "Достопримечательности", "icon": [0, 0], "color": "#5a6bb8", "track": false},
        {"key": "cognito", "name": "Булавка разума", "icon": [64, 0], "color": "#8f43a8", "about": "Cognito Pin: Чертоги разума закрепили это место — опорная точка всей округи."},
        {"key": "sewer", "name": "Вход в канализацию", "icon": [128, 0], "color": "#3f5f8c", "track": false, "about": "Вход и выход в канализацию — городской лабиринт труб и тоннелей."},
        {"key": "shop", "name": "Магазины и кафе", "icon": [192, 0], "color": "#3a4058", "track": false},
        {"key": "realty", "name": "Недвижимость", "icon": [768, 640], "color": "#6b5a8c", "about": "В это заведение можно вложить деньги и получать доход."},
        {"key": "vend", "name": "Торговые автоматы", "icon": [256, 0], "color": "#54607c", "track": false, "hidden": true, "about": "Автоматы Единой добывающей компании стоят по всему Хай-Пирсу."}
    ] },
    { title: "Бои", items: [
        {"key": "adversary", "name": "Грозный противник", "icon": [320, 0], "color": "#8c2f3c"},
        {"key": "contamination", "name": "Зачистка зараженной области", "icon": [384, 0], "color": "#a0483a"},
        {"key": "hostages", "name": "Спасение заложников", "icon": [384, 0], "color": "#b8702f"},
        {"key": "tide", "name": "Прилив скверны", "icon": [384, 0], "color": "#7a3f8c"},
        {"key": "patrol", "name": "Совместный патруль", "icon": [448, 0], "color": "#3c58b8"},
        {"key": "response", "name": "Особое реагирование", "icon": [448, 0], "color": "#2b8a99"},
        {"key": "nightmare", "name": "Коллективные кошмары", "icon": [512, 0], "color": "#5b3fa0"}
    ] },
    { title: "Мини-загадки", items: [
        {"key": "maze", "name": "Настенный лабиринт", "icon": [576, 0], "color": "#3c58b8"},
        {"key": "lighting", "name": "Настройка освещения", "icon": [576, 0], "color": "#b8902f"},
        {"key": "streetscape", "name": "Воссоздание уличной сцены", "icon": [576, 0], "color": "#2f8a55"},
        {"key": "grid", "name": "Отключение энергосети", "icon": [576, 0], "color": "#a0483a"},
        {"key": "lockbox", "name": "Сейф-головоломка", "icon": [576, 0], "color": "#8f43a8"},
        {"key": "spinotrode", "name": "Перезапуск спинотрода", "icon": [576, 0], "color": "#2b8a99"},
        {"key": "ruins", "name": "Восстановление руин", "icon": [576, 0], "color": "#7d6a4a"}
    ] },
    { title: "Поручения", items: [
        {"key": "voltacell", "name": "Сдерживание вольтаячейки", "icon": [640, 0], "color": "#2c72b0"},
        {"key": "feline", "name": "Кошачий побег", "icon": [640, 0], "color": "#c07a3a"},
        {"key": "equestrian", "name": "Королевский конный турнир", "icon": [576, 0], "color": "#6d4fc7"}
    ] },
    { title: "Дополнительные задания", items: [
        {"key": "extra", "name": "Дополнительное задание", "icon": [704, 640], "color": "#3a8f9a"}
    ] },
    { title: "Тайники", items: [
        {"key": "tier1", "name": "Простой сундук", "icon": [704, 0], "color": "#3c58b8"},
        {"key": "tier2", "name": "Хороший сундук", "icon": [704, 0], "color": "#6d4fc7"},
        {"key": "tier3", "name": "Роскошный сундук", "icon": [704, 0], "color": "#b8902f"},
        {"key": "postbox", "name": "Почтовый ящик", "icon": [704, 0], "color": "#a0483a"},
        {"key": "festive", "name": "Праздничный сундук", "icon": [704, 0], "color": "#2f8a55"}
    ] },
    { title: "Посылки и сплетни", items: [
        {"key": "package", "name": "Потерянная посылка", "icon": [768, 0], "color": "#a2703c", "about": "Верните посылку на почту «Воробей» и получите щедрую награду."},
        {"key": "gossip", "name": "Уличные сплетни", "icon": [832, 0], "color": "#4b5670", "hidden": true, "about": "Вывески, объявления и мелочи, которые можно осмотреть на улицах."}
    ] },
    { title: "Материалы", items: [
        {"key": "mistletoe", "name": "Серебряная омела", "icon": [896, 0], "color": "#2f8a55", "hidden": true, "dot": true},
        {"key": "core", "name": "Недолговечное электрифицированное ядро", "icon": [960, 0], "color": "#2b8a99", "hidden": true, "dot": true},
        {"key": "conch", "name": "Жестяной моллюск", "icon": [0, 64], "color": "#2c72b0", "hidden": true, "dot": true},
        {"key": "whitesand", "name": "Перерабатываемый белый песок", "icon": [64, 64], "color": "#8a90a0", "hidden": true, "dot": true},
        {"key": "mistletoe-site", "name": "Скопление серебряной омелы", "icon": [128, 64], "color": "#2f8a55", "track": false, "hidden": true, "about": "Здесь растет много серебряной омелы."},
        {"key": "core-site", "name": "Скопление электрифицированных ядер", "icon": [192, 64], "color": "#2b8a99", "track": false, "hidden": true, "about": "Здесь много недолговечных электрифицированных ядер."},
        {"key": "conch-site", "name": "Скопление жестяных моллюсков", "icon": [256, 64], "color": "#2c72b0", "track": false, "hidden": true, "about": "Здесь много жестяных моллюсков."},
        {"key": "whitesand-site", "name": "Скопление белого песка", "icon": [320, 64], "color": "#8a90a0", "track": false, "hidden": true, "about": "Здесь много перерабатываемого белого песка."}
    ] },
    { title: "Коллекция", items: [
        {"key": "docs", "name": "Записки и документы", "icon": [384, 64], "color": "#97855f", "about": "Письма, афиши, брошюры и записки — каждая в единственном экземпляре."},
        {"key": "record", "name": "Пластинки", "icon": [448, 64], "color": "#3f5f8c"},
        {"key": "picture", "name": "Картины", "icon": [512, 64], "color": "#7d6a4a"},
        {"key": "curio", "name": "Памятные вещи", "icon": [576, 64], "color": "#8c2f3c"}
    ] },
    { title: "Еда и подарки на улицах", items: [
        {"key": "ounce", "name": "Унции", "icon": [640, 64], "color": "#7d8696", "hidden": true, "dot": true},
        {"key": "milk", "name": "Молоко «Силач»", "icon": [704, 64], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "blacktea", "name": "Тройной черный чай", "icon": [768, 64], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "sausage", "name": "Колбасная нарезка", "icon": [832, 64], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "beebread", "name": "Хлеб пчелки-труженицы", "icon": [896, 64], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "raisins", "name": "Изюм", "icon": [960, 64], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "cake", "name": "Слоеный торт с темным шоколадом и бергамотовым чаем", "icon": [0, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "chickenskewer", "name": "Шашлычки из курицы с перцем", "icon": [64, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "sunset", "name": "«Созерцание заката»", "icon": [128, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "burger", "name": "Двойной бургер", "icon": [192, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "sodabread", "name": "Содовый хлеб «Радость»", "icon": [256, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "vegskewer", "name": "Овощные шашлычки", "icon": [320, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "latte", "name": "Вторничный латте", "icon": [384, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "pizza", "name": "Томатная пицца (целая)", "icon": [448, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "porter", "name": "Пенный портер", "icon": [512, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "rosebouquet", "name": "Букет роз «Пылающее сердце»", "icon": [576, 128], "color": "#a2703c", "hidden": true, "dot": true},
        {"key": "dahliabouquet", "name": "Букет георгинов «Мотылек и пламя»", "icon": [640, 128], "color": "#a2703c", "hidden": true, "dot": true}
    ] }
];

const CAT_BY_KEY = {};
CATEGORIES.forEach(g => g.items.forEach(c => { CAT_BY_KEY[c.key] = c; }));

// Цветной спрайт (не маска): значки рисуются как есть. Размер фона .cp-glyph в style.css — 1600% 1100%
const ICON_SHEET = { url: "icons.webp?v=4", w: 1024, h: 704, cell: 64 };
const ICON_IMG = new Image();
ICON_IMG.src = ICON_SHEET.url;
function iconSvg(icon) {
    if (!Array.isArray(icon)) return "";
    const px = icon[0] / (ICON_SHEET.w - ICON_SHEET.cell) * 100, py = icon[1] / (ICON_SHEET.h - ICON_SHEET.cell) * 100;
    return `<span class="cp-glyph" aria-hidden="true" style="--gx:${px.toFixed(3)}%;--gy:${py.toFixed(3)}%"></span>`;
}
