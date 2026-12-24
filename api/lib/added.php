<?php
// Общее для api/markers.php (метки автора) и api/lib/suggest.php (предложения игроков): проверка полей формы новой метки,
// категория, запись в таблицу added. Совместимо с PHP 5.6.

const MAX_TITLE = 200;
const MAX_DESC = 20000;
const MAX_NAME = 60;

/** Строка из формы длиной от 1 до $max символов или ответ с ошибкой. */
function need_text($k, $max, $what) {
    $v = clean_text(post($k));
    if ($v === null || $v === '' || mb_strlen($v, 'UTF-8') > $max) fail(400, $k, $what . ' — от 1 до ' . $max . ' символов');
    return $v;
}
/** Описание из формы (может быть пустым) или ответ с ошибкой. */
function need_desc() {
    $desc = clean_text(post('desc'));
    if ($desc === null || mb_strlen($desc, 'UTF-8') > MAX_DESC) fail(400, 'desc', 'Описание длиннее ' . MAX_DESC . ' символов');
    return $desc;
}
/** Уровень метки из lvl: «<id плана>:<этаж>» или «0» — улица (js/map-plans.js); не задан — null. */
function lvl_spec() {
    $v = post('lvl');
    if ($v === '') return null;
    if ($v !== '0' && !preg_match('~^[0-9]{1,6}:[^\x00-\x1F\x7F]{1,30}$~uD', $v)) fail(400, 'lvl', 'Неверный уровень');
    return $v;
}
/** Место из a1, b1 в единицах файла данных. */
function need_pos() {
    $n = array(post('a1'), post('b1'));
    foreach ($n as $v) if (!is_numeric($v) || !is_finite((float) $v) || abs((float) $v) > 1e6) fail(400, 'pos', 'Неверные координаты');
    return array((float) $n[0], (float) $n[1]);
}
/**
 * Категория новой метки из формы, без записи в базу: array('cat' => ключ категории игры) или
 * array('name', 'group', 'color', 'icon') — новая своя. Неверное — сразу ответ с ошибкой.
 */
function cat_spec() {
    if (post('cat') !== '') {
        if (!preg_match('~^[A-Za-z0-9_.:-]{1,60}$~', post('cat'))) fail(400, 'cat', 'Неизвестная категория');
        return array('cat' => post('cat'));
    }
    $name = need_text('cat_name', MAX_NAME, 'Название категории');
    $group = need_text('cat_group', MAX_NAME, 'Группа');
    if (preg_match('~[<>"`]~', $name . $group)) fail(400, 'cat_name', 'Уберите из названия символы < > "');
    // значок — JSON: имя («castle») или место в атласе ([x, y]), как icon в categories.js игры
    $icon = json_decode(post('cat_icon'), true);
    $ok = is_string($icon) ? preg_match('~^[A-Za-z0-9_.:-]{1,60}$~', $icon) : is_array($icon) && $icon && count($icon) <= 4;
    if ($ok && is_array($icon)) foreach ($icon as $v) if (!is_int($v) && !is_float($v)) $ok = false;
    if (!$ok) fail(400, 'cat_icon', 'Выберите значок');
    if (!preg_match('~^#[0-9a-fA-F]{6}$~', post('cat_color'))) fail(400, 'cat_color', 'Неверный цвет');
    return array('name' => $name, 'group' => $group, 'color' => strtolower(post('cat_color')), 'icon' => $icon);
}
/** Категория новой метки: ключ категории игры или новая своя (тогда создаётся; с тем же названием — берётся прежняя). */
function add_cat($db, $g) {
    $c = cat_spec();
    if (isset($c['cat'])) return $c['cat'];
    $same = q($db, 'SELECT key FROM cats WHERE g = ? AND name = ?', array($g, $c['name']))->fetchColumn();
    if ($same) return $same;
    $key = 'bp_' . bin2hex(openssl_random_pseudo_bytes(4));
    q($db, 'INSERT INTO cats (g, key, name, icon, color, grp, at) VALUES (?, ?, ?, ?, ?, ?, ?)', array($g, $key, $c['name'], json_encode($c['icon']), $c['color'], $c['group'], time()));
    return $key;
}
/** Новая метка автора в таблицу added (категория — из полей формы, см. add_cat). Вызывать внутри locked(). Возвращает id метки. */
function insert_added($db, $g, $f, $title, $desc, $pos, $file, $lvl = null) {
    $id = 'bp-' . bin2hex(openssl_random_pseudo_bytes(5));
    q($db, 'INSERT INTO added (g, f, marker, cat, title, body, a, b, file, at, lvl) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        array($g, $f, $id, add_cat($db, $g), $title, $desc, $pos[0], $pos[1], $file, time(), $lvl === '0' ? null : $lvl));
    return $id;
}
/** Текст из формы: одинаковые переводы строк, без управляющих символов. Не строка UTF-8 — null. */
function clean_text($s) {
    if (!preg_match('//u', $s)) return null;
    return trim(preg_replace('~[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]~u', '', str_replace("\r", "\n", str_replace("\r\n", "\n", $s))));
}
