// Arknights: Endfield — категории меток (сгенерировано tools/build_data.py, не править руками). Значки — цветной спрайт icons.webp (ячейка 64);
// track: false — метка не входит в общий прогресс; hidden — скрыта при первом открытии; dot — маленькая точка вместо капельки.

const CATEGORIES = [
    { title: "Сундуки и роботы", items: [
        {"key": "chest-gorgeous", "name": "Роскошный сундук", "icon": [0, 0], "color": "#ff4d4d"},
        {"key": "chest-locked", "name": "Запертый сундук", "icon": [64, 0], "color": "#ff9a1f"},
        {"key": "chest-high", "name": "Высокоуровневый сундук", "icon": [128, 0], "color": "#b86bff"},
        {"key": "chest-normal", "name": "Обычный сундук", "icon": [192, 0], "color": "#3fa0ff"},
        {"key": "chest-basic", "name": "Простой сундук", "icon": [256, 0], "color": "#a7aa9c"},
        {"key": "chest-equip", "name": "Ящик шаблонов снаряжения", "icon": [320, 0], "color": "#8d8f82"},
        {"key": "chest-supply", "name": "Ящик снабжения", "icon": [384, 0], "color": "#8d8f82"},
        {"key": "delta-bot", "name": "Дельта-бот", "icon": [448, 0], "color": "#ffa500"},
        {"key": "datalogger", "name": "Протокольный регистратор", "icon": [512, 0], "color": "#ffa500"}
    ] },
    { title: "Точки добычи", items: [
        {"key": "raid-ore", "name": "Залежи минералов", "icon": [576, 0], "color": "#8b4513", "dot": true},
        {"key": "vein-originium", "name": "Ориджиниевая жила", "icon": [640, 0], "color": "#8b4513"},
        {"key": "vein-iron", "name": "Ферриевая жила", "icon": [704, 0], "color": "#8b4513"},
        {"key": "vein-copper", "name": "Куприевая жила", "icon": [768, 0], "color": "#8b4513"},
        {"key": "gas-inert", "name": "Точка выброса инергена", "icon": [832, 0], "color": "#8b4513"},
        {"key": "gas-xiranite", "name": "Точка выброса ксирагена", "icon": [896, 0], "color": "#8b4513"},
        {"key": "vein-quartz", "name": "Аметистовая жила", "icon": [960, 0], "color": "#8b4513"},
        {"key": "gas-team", "name": "Точка выброса", "icon": [0, 64], "color": "#8b4513"}
    ] },
    { title: "Редкие минералы", items: [
        {"key": "spc-spcstone-1-2", "name": "Ауроникс", "icon": [64, 64], "color": "#8b4513"},
        {"key": "spc-spcstone-1-1", "name": "Кальценикс", "icon": [128, 64], "color": "#8b4513"},
        {"key": "spc-spcstone-1-3", "name": "Умброникс", "icon": [192, 64], "color": "#8b4513"},
        {"key": "spc-spcstone-2-1", "name": "Огнеозит", "icon": [256, 64], "color": "#8b4513"},
        {"key": "spc-spcstone-2-2", "name": "Улинит", "icon": [320, 64], "color": "#8b4513"},
        {"key": "spc-core-spcstone-2", "name": "Редкий минерал", "icon": [384, 64], "color": "#8b4513"}
    ] },
    { title: "Растения", items: [
        {"key": "plant-grass-2", "name": "Ячжэнь", "icon": [448, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-grass-1", "name": "Цзиньцао", "icon": [512, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-insect-1", "name": "Светожук", "icon": [576, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-flower-1", "name": "Гречецвет", "icon": [640, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-grass-spc-1", "name": "Пышный цзиньцао", "icon": [704, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-insect-2", "name": "Огнежук", "icon": [768, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-flower-2", "name": "Цитром", "icon": [832, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-grass-spc-2", "name": "Колючий ячжэнь", "icon": [896, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-bbflower-1", "name": "Акетин", "icon": [960, 64], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-flower-3", "name": "Песчанолист", "icon": [0, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-1-2", "name": "Красный гриб", "icon": [64, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-1-1", "name": "Розовый гриб", "icon": [128, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-1-2", "name": "Хризодендра", "icon": [192, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-corp-4", "name": "Янтарный рис", "icon": [256, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-1-1", "name": "Калкодендра", "icon": [320, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-grass-spmushroom-1", "name": "Болтливый гриб", "icon": [384, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-corp-3", "name": "Нефритовый женьшень", "icon": [448, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-flower-spc-1", "name": "Огнегреч", "icon": [512, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-flower-spc-2", "name": "Умбралин", "icon": [576, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-1-3", "name": "Рубиновый гриб", "icon": [640, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-1-3", "name": "Витродендра", "icon": [704, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-2-1", "name": "Моровый яшмолист", "icon": [768, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-2-2", "name": "Ложная аггела", "icon": [832, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-crylplant-2-3", "name": "Багровый копьелист", "icon": [896, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-2-2", "name": "Космовратник", "icon": [960, 128], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-2-1", "name": "Кровянник", "icon": [0, 192], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-corp-2", "name": "Терпкий перец", "icon": [64, 192], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-2-3", "name": "Талосник", "icon": [128, 192], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-corp-1", "name": "Тростниковая рожь", "icon": [192, 192], "color": "#32cd32", "hidden": true, "dot": true},
        {"key": "plant-mushroom-spc-2-1", "name": "Редкий гриб", "icon": [256, 192], "color": "#32cd32", "hidden": true, "dot": true}
    ] },
    { title: "Быстрое перемещение", items: [
        {"key": "tp", "name": "Точка ТП", "icon": [320, 192], "color": "#ffd700"}
    ] },
    { title: "Коллекционное", items: [
        {"key": "aurylene", "name": "Аурилен", "icon": [384, 192], "color": "#ffa500", "dot": true},
        {"key": "talosite", "name": "Талозит", "icon": [448, 192], "color": "#ffa500"},
        {"key": "talosite-high", "name": "Высококачественный талозит", "icon": [512, 192], "color": "#ffa500"},
        {"key": "white-fragment", "name": "Белый фрагмент", "icon": [576, 192], "color": "#ffa500", "hidden": true, "dot": true},
        {"key": "breakable-box", "name": "Разрушаемый ящик", "icon": [640, 192], "color": "#ffa500", "hidden": true, "dot": true},
        {"key": "oil", "name": "Ёмкость с маслом", "icon": [704, 192], "color": "#ffa500", "dot": true},
        {"key": "purification", "name": "Узел очистки", "icon": [768, 192], "color": "#ffa500"},
        {"key": "aether-lock", "name": "Эфирный энергозамок", "icon": [832, 192], "color": "#ffa500"},
        {"key": "erosion-core", "name": "Ядро эрозии", "icon": [896, 192], "color": "#ffa500"},
        {"key": "boss-treasure", "name": "Сокровище босса", "icon": [960, 192], "color": "#ffa500"},
        {"key": "collectible", "name": "Предмет коллекции", "icon": [0, 256], "color": "#ffa500"}
    ] },
    { title: "Трофеи монстров", items: [
        {"key": "raid-enemy-drop-1", "name": "Фрагмент маски", "icon": [64, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-enemy-drop-7", "name": "Трубчатый фрагмент", "icon": [128, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-enemy-drop-11", "name": "Фрагмент тактического снаряжения", "icon": [192, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-enemy-drop-5", "name": "Инкрустированный фрагмент", "icon": [256, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-enemy-drop-9", "name": "Фрагмент плотнита", "icon": [320, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-enemy-drop-3", "name": "Ржавый фрагмент", "icon": [384, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-3", "name": "Фрагмент модуля взрыва", "icon": [448, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-4", "name": "Фрагмент янтарита", "icon": [512, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-5", "name": "Фрагмент бронезверя-секача", "icon": [576, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-6", "name": "Фрагмент зеркалита", "icon": [640, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-7", "name": "Обжигающий фрагмент снаряда", "icon": [704, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-8", "name": "Фрагмент несокрушимого кристалла", "icon": [768, 256], "color": "#f4a261", "dot": true},
        {"key": "raid-key-9", "name": "Фрагмент Отклонения тенепламени", "icon": [832, 256], "color": "#f4a261", "dot": true}
    ] },
    { title: "Собираемые ресурсы", items: [
        {"key": "raid-chest-area4_1", "name": "Засекречено: огромный арсенал", "icon": [896, 256], "color": "#f4a261"},
        {"key": "raid-chest-area5_1", "name": "Засекречено: сотрудник бюро безопасности", "icon": [960, 256], "color": "#f4a261"},
        {"key": "raid-chest-area6_1", "name": "Засекречено: Родан", "icon": [0, 320], "color": "#f4a261"},
        {"key": "raid-chest-area1_1", "name": "Засекречено: мясокомбинат", "icon": [64, 320], "color": "#f4a261"},
        {"key": "raid-chest-area2_1", "name": "Засекречено: Эберрей", "icon": [128, 320], "color": "#f4a261"},
        {"key": "raid-chest-area3_1", "name": "Засекречено: Стая", "icon": [192, 320], "color": "#f4a261"},
        {"key": "raid-chest-area1_3", "name": "Засекречено: аггельский гнилоцвет", "icon": [256, 320], "color": "#f4a261"},
        {"key": "raid-chest-area4_2", "name": "Золотая статуэтка Ивонны", "icon": [320, 320], "color": "#f4a261"},
        {"key": "raid-chest-area3_2", "name": "Золотая статуэтка Вулфгарда", "icon": [384, 320], "color": "#f4a261"},
        {"key": "raid-chest-area2_2", "name": "Золотая статуэтка Чэнь Цяньюй", "icon": [448, 320], "color": "#f4a261"},
        {"key": "raid-chest-area5_2", "name": "Золотая статуэтка старого бомбохвоста", "icon": [512, 320], "color": "#f4a261"},
        {"key": "raid-chest-area1_4", "name": "Золотая статуэтка большекрыла", "icon": [576, 320], "color": "#f4a261"},
        {"key": "raid-chest-area1_2", "name": "Золотая статуэтка Тэта", "icon": [640, 320], "color": "#f4a261"},
        {"key": "raid-chest-area6_2", "name": "Золотая статуэтка Перлики", "icon": [704, 320], "color": "#f4a261"},
        {"key": "vendor-area1_1", "name": "Образец: моровая броня", "icon": [768, 320], "color": "#f4a261"},
        {"key": "vendor-area3_1", "name": "Образец: дельта-аггел", "icon": [832, 320], "color": "#f4a261"},
        {"key": "vendor-area4_1", "name": "Образец: надувной профессор", "icon": [896, 320], "color": "#f4a261"},
        {"key": "vendor-area1_2", "name": "Образец: хлеб", "icon": [960, 320], "color": "#f4a261"},
        {"key": "vendor-area2_1", "name": "Образец: ориджиниевая ветвь", "icon": [0, 384], "color": "#f4a261"},
        {"key": "vendor-area5_1", "name": "Образец: модуль искусств", "icon": [64, 384], "color": "#f4a261"},
        {"key": "vendor-area6_1", "name": "Образец: куклы Костоломов", "icon": [128, 384], "color": "#f4a261"}
    ] },
    { title: "Здания", items: [
        {"key": "shop", "name": "Магазин", "icon": [192, 384], "color": "#00ced1", "track": false},
        {"key": "redistribution", "name": "Терминал перераспределения резервов", "icon": [256, 384], "color": "#00ced1"},
        {"key": "depot", "name": "Узел склада", "icon": [320, 384], "color": "#00ced1"}
    ] },
    { title: "Фрагменты истории", items: [
        {"key": "fragment", "name": "Фрагменты истории", "icon": [384, 384], "color": "#6f8f86"}
    ] },
    { title: "Испытания и механизмы", items: [
        {"key": "challenge", "name": "Вход в испытание", "icon": [448, 384], "color": "#ffa500"},
        {"key": "mechanism", "name": "Механизм", "icon": [512, 384], "color": "#ffa500", "track": false}
    ] },
    { title: "Терминалы", items: [
        {"key": "reading", "name": "Терминал чтения", "icon": [576, 384], "color": "#00ced1"},
        {"key": "repair-scheme", "name": "Ремонтная схема", "icon": [640, 384], "color": "#00ced1"},
        {"key": "term-mark-settlement-defense-terminal", "name": "Терминал раннего оповещения", "icon": [704, 384], "color": "#00ced1"},
        {"key": "term-int-system-farm-terminal", "name": "Автоферма", "icon": [768, 384], "color": "#00ced1"},
        {"key": "term-mark-p-domain-sewage-treat-plant", "name": "Узел рафинирования", "icon": [832, 384], "color": "#00ced1"}
    ] },
    { title: "Подземелья", items: [
        {"key": "rift", "name": "Протокольный разлом", "icon": [896, 384], "color": "#6f8f86"},
        {"key": "rematch", "name": "Реванш", "icon": [960, 384], "color": "#6f8f86"}
    ] },
    { title: "Враги", items: [
        {"key": "enemy", "name": "Враги", "icon": [0, 448], "color": "#dc143c", "track": false, "hidden": true, "dot": true}
    ] },
    { title: "Прочее", items: [
        {"key": "balloon", "name": "Аэроэвакуация", "icon": [64, 448], "color": "#00ced1"},
        {"key": "supply-crate", "name": "Ящики с припасами", "icon": [128, 448], "color": "#00ced1"},
        {"key": "recycler", "name": "Станция переработки", "icon": [192, 448], "color": "#00ced1", "track": false},
        {"key": "rift-2", "name": "Разлом", "icon": [256, 448], "color": "#00ced1"},
        {"key": "o-mark-season-tower", "name": "Эхо войны", "icon": [320, 448], "color": "#00ced1", "track": false},
        {"key": "o-mark-activity-contingency-contract-0", "name": "Чрезвычайный контракт", "icon": [384, 448], "color": "#00ced1", "track": false},
        {"key": "o-mark-dg-mini-bossrush", "name": "Фрагмент кризиса: моротень Молнии", "icon": [448, 448], "color": "#00ced1", "track": false}
    ] },
    { title: "Интерьеры", items: [
        {"key": "interior", "name": "Интерьеры", "icon": [512, 448], "color": "#ffd700", "track": false}
    ] }
];

const CAT_BY_KEY = {};
CATEGORIES.forEach(g => g.items.forEach(c => { CAT_BY_KEY[c.key] = c; }));

// Цветной спрайт (не маска): значки рисуются как есть
const ICON_SHEET = { url: "icons.webp?v=5", w: 1024, h: 512, cell: 64 };
const ICON_IMG = new Image();
ICON_IMG.src = ICON_SHEET.url;
function iconSvg(icon) {
    if (!Array.isArray(icon)) return "";
    const px = icon[0] / Math.max(1, ICON_SHEET.w - ICON_SHEET.cell) * 100, py = icon[1] / Math.max(1, ICON_SHEET.h - ICON_SHEET.cell) * 100;
    return `<span class="cp-glyph" aria-hidden="true" style="--gx:${px.toFixed(3)}%;--gy:${py.toFixed(3)}%"></span>`;
}
