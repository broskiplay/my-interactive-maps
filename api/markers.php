<?php
// Правки меток автором прямо на карте: название, описание, место, скриншот, снятие с сайта. Карты накладывают их поверх
// своих данных (js/marker-edits.js), сами файлы *-map/data не меняются. Схема: web/ARCHITECTURE.md §7, «Правки меток на карте».
//   GET ?g=<игра>&f=<файл меток>            → {"rev": "…", "edits": {"<id>": {title?, desc?, pos?: [a, b], img?, deleted?}},
//                                              "added": [{id, cat, title, desc, pos, img?}], "cats": [{key, name, icon, color, group}]}
//   GET ?deleted=1                          → {"deleted": {"<игра>/<файл>": [id, …]}} — для счётчиков прогресса
//   POST a token g f marker — только автор сайта, ответ как у GET:
//     a=save [title] [desc]   a=move a1 b1   a=shot file [uid]   a=delete   a=restore   a=reset (текст и место — как в данных)
//     a=add title [desc] a1 b1 (cat | cat_name cat_icon cat_color cat_group) [file [uid]]; cat_icon — JSON значка — новая метка автора, marker не нужен;
//     к ней применимы save, move, shot и delete (удаляется насовсем, своя категория без меток — тоже)
// uid — «x,y», середина UID в долях кадра, если он не на обычном месте; none — не замазывать. a1, b1 — место в единицах файла данных. Совместимо с PHP 5.6.
require __DIR__ . '/lib/google-user.php';
require __DIR__ . '/lib/shot-image.php';
require __DIR__ . '/lib/shots.php';

const MAX_TITLE = 200;
const MAX_DESC = 20000;
const MAX_NAME = 60;

$public = dirname(__DIR__);
$private = dirname($public);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function edits($db, $g, $f) {
    $out = array();
    foreach (q($db, 'SELECT * FROM edits WHERE g = ? AND f = ? ORDER BY marker', array($g, $f)) as $r) {
        $e = array();
        if ($r['title'] !== null) $e['title'] = $r['title'];
        if ($r['body'] !== null) $e['desc'] = $r['body'];
        if ($r['a'] !== null) $e['pos'] = array((float) $r['a'], (float) $r['b']);
        if ($r['file'] !== null) $e['img'] = SHOTS_URL . $g . '/' . $r['file'];
        if ($r['deleted']) $e['deleted'] = true;
        if ($e) $out[$r['marker']] = $e;
    }
    $added = array();
    foreach (q($db, 'SELECT * FROM added WHERE g = ? AND f = ? ORDER BY at, marker', array($g, $f)) as $r) {
        $m = array('id' => $r['marker'], 'cat' => $r['cat'], 'title' => $r['title'], 'desc' => (string) $r['body'], 'pos' => array((float) $r['a'], (float) $r['b']));
        if ($r['file'] !== null) $m['img'] = SHOTS_URL . $g . '/' . $r['file'];
        $added[] = $m;
    }
    $cats = array();
    foreach (q($db, 'SELECT * FROM cats WHERE g = ? ORDER BY at, key', array($g)) as $r)
        $cats[] = array('key' => $r['key'], 'name' => $r['name'], 'icon' => json_decode($r['icon'], true), 'color' => $r['color'], 'group' => $r['grp']);
    return array('rev' => md5(json_encode(array($out, $added, $cats))), 'edits' => (object) $out, 'added' => $added, 'cats' => $cats);
}
/** Строка из формы длиной от 1 до $max символов или ответ с ошибкой. */
function need_text($k, $max, $what) {
    $v = clean_text(post($k));
    if ($v === null || $v === '' || mb_strlen($v, 'UTF-8') > $max) fail(400, $k, $what . ' — от 1 до ' . $max . ' символов');
    return $v;
}
/** Место из a1, b1 в единицах файла данных. */
function need_pos() {
    $n = array(post('a1'), post('b1'));
    foreach ($n as $v) if (!is_numeric($v) || !is_finite((float) $v) || abs((float) $v) > 1e6) fail(400, 'pos', 'Неверные координаты');
    return array((float) $n[0], (float) $n[1]);
}
/** Снимок из формы — готовый WebP в открытой папке; возвращает имя файла. */
function take_shot($public, $g) {
    list($tmp, $type) = uploaded_shot();
    $webp = shot_webp(file_get_contents($tmp), $type, shot_uid_box($g, post('uid')));
    if ($webp === null) fail(500, 'convert', 'Не получилось обработать скриншот, попробуйте другой файл');
    return publish_shot($public, $g, $webp);
}
/** Категория новой метки: ключ категории игры или новая своя (тогда создаётся; с тем же названием — берётся прежняя). */
function add_cat($db, $g) {
    if (post('cat') !== '') {
        if (!preg_match('~^[A-Za-z0-9_.:-]{1,60}$~', post('cat'))) fail(400, 'cat', 'Неизвестная категория');
        return post('cat');
    }
    $name = need_text('cat_name', MAX_NAME, 'Название категории');
    $group = need_text('cat_group', MAX_NAME, 'Группа');
    // значок — JSON: имя («castle») или место в атласе ([x, y]), как icon в categories.js игры
    $icon = json_decode(post('cat_icon'), true);
    $ok = is_string($icon) ? preg_match('~^[A-Za-z0-9_.:-]{1,60}$~', $icon) : is_array($icon) && $icon && count($icon) <= 4;
    if ($ok && is_array($icon)) foreach ($icon as $v) if (!is_int($v) && !is_float($v)) $ok = false;
    if (!$ok) fail(400, 'cat_icon', 'Выберите значок');
    if (!preg_match('~^#[0-9a-fA-F]{6}$~', post('cat_color'))) fail(400, 'cat_color', 'Неверный цвет');
    $same = q($db, 'SELECT key FROM cats WHERE g = ? AND name = ?', array($g, $name))->fetchColumn();
    if ($same) return $same;
    $key = 'bp_' . bin2hex(openssl_random_pseudo_bytes(4));
    q($db, 'INSERT INTO cats (g, key, name, icon, color, grp, at) VALUES (?, ?, ?, ?, ?, ?, ?)', array($g, $key, $name, json_encode($icon), strtolower(post('cat_color')), $group, time()));
    return $key;
}
/** Текст из формы: одинаковые переводы строк, без управляющих символов. Не строка UTF-8 — null. */
function clean_text($s) {
    if (!preg_match('//u', $s)) return null;
    return trim(preg_replace('~[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]~u', '', str_replace("\r", "\n", str_replace("\r\n", "\n", $s))));
}

try {
    $db = db($private);
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (isset($_GET['deleted'])) {
            $out = array();
            foreach (q($db, 'SELECT g, f, marker FROM edits WHERE deleted = 1') as $r) $out[$r['g'] . '/' . $r['f']][] = $r['marker'];
            reply(array('deleted' => (object) $out));
        }
        $arg = function ($k) { return isset($_GET[$k]) && is_string($_GET[$k]) ? $_GET[$k] : ''; };
        reply(edits($db, $arg('g'), $arg('f')));
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'method', 'Метод не поддерживается');
    if (!$_POST) fail(413, 'size', 'Файл слишком большой — до 20 МБ'); // PHP отбрасывает всё тело больше post_max_size
    $user = google_user(post('token'), $private);
    if (!$user) fail(401, 'auth', 'Войдите через Google');
    if (!is_owner($user)) fail(403, 'owner', 'Нет доступа');

    $g = post('g'); $f = post('f'); $id = post('marker'); $a = post('a');
    $games = games($public);
    $file = null;
    foreach (isset($games[$g]) ? $games[$g]['maps'] : array() as $info) if (basename($info['file']) === $f) $file = $info['file'];
    if (!$file) fail(404, 'map', 'Этой карты нет в списке');

    if ($a === 'add') {
        $title = need_text('title', MAX_TITLE, 'Название');
        $desc = clean_text(post('desc'));
        if ($desc === null || mb_strlen($desc, 'UTF-8') > MAX_DESC) fail(400, 'desc', 'Описание длиннее ' . MAX_DESC . ' символов');
        $pos = need_pos();
        $name = isset($_FILES['file']) ? take_shot($public, $g) : null;
        try {
            locked($db, function () use ($db, $g, $f, $title, $desc, $pos, $name) {
                q($db, 'INSERT INTO added (g, f, marker, cat, title, body, a, b, file, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    array($g, $f, 'bp-' . bin2hex(openssl_random_pseudo_bytes(5)), add_cat($db, $g), $title, $desc, $pos[0], $pos[1], $name, time()));
            });
        } catch (Exception $e) { if ($name) unpublish_shot($public, $g, $name); throw $e; }
        reply(edits($db, $g, $f));
    }

    $own = q($db, 'SELECT * FROM added WHERE g = ? AND f = ? AND marker = ?', array($g, $f, $id))->fetch();
    if ($own) {
        $key = array($g, $f, $id);
        if ($a === 'save') {
            $set = array();
            if (isset($_POST['title'])) $set['title'] = need_text('title', MAX_TITLE, 'Название');
            if (isset($_POST['desc'])) {
                $desc = clean_text(post('desc'));
                if ($desc === null || mb_strlen($desc, 'UTF-8') > MAX_DESC) fail(400, 'desc', 'Описание длиннее ' . MAX_DESC . ' символов');
                $set['body'] = $desc;
            }
            if (!$set) fail(400, 'empty', 'Изменений нет');
        } elseif ($a === 'move') {
            $pos = need_pos();
            $set = array('a' => $pos[0], 'b' => $pos[1]);
        } elseif ($a === 'shot') {
            $set = array('file' => take_shot($public, $g));
        } elseif ($a === 'delete') {
            locked($db, function () use ($db, $key, $g) {
                q($db, 'DELETE FROM added WHERE g = ? AND f = ? AND marker = ?', $key);
                q($db, 'DELETE FROM cats WHERE g = ? AND key NOT IN (SELECT cat FROM added WHERE g = ?)', array($g, $g)); // своя категория без меток не нужна
            });
            if ($own['file'] !== null) unpublish_shot($public, $g, $own['file']);
            reply(edits($db, $g, $f));
        } else fail(400, 'action', 'У добавленной метки этого действия нет');
        $cols = array();
        foreach (array_keys($set) as $c) $cols[] = $c . ' = ?';
        try { q($db, 'UPDATE added SET ' . implode(', ', $cols) . ' WHERE g = ? AND f = ? AND marker = ?', array_merge(array_values($set), $key)); }
        catch (Exception $e) { if (isset($set['file'])) unpublish_shot($public, $g, $set['file']); throw $e; }
        if (isset($set['file']) && $own['file'] !== null) unpublish_shot($public, $g, $own['file']);
        reply(edits($db, $g, $f));
    }

    $marker = find_marker($file, $id);
    if (!$marker) fail(404, 'marker', 'Такой метки нет в данных карты');

    /** Записать поля правки; строка без единой правки удаляется. Вызывать внутри locked(). */
    $write = function ($set) use ($db, $g, $f, $id) {
        $key = array($g, $f, $id);
        q($db, 'INSERT OR IGNORE INTO edits (g, f, marker) VALUES (?, ?, ?)', $key);
        $cols = array();
        foreach (array_keys($set) as $c) $cols[] = $c . ' = ?';
        q($db, 'UPDATE edits SET ' . implode(', ', $cols) . ', at = ? WHERE g = ? AND f = ? AND marker = ?', array_merge(array_values($set), array(time()), $key));
        q($db, 'DELETE FROM edits WHERE g = ? AND f = ? AND marker = ? AND title IS NULL AND body IS NULL AND a IS NULL AND file IS NULL AND deleted = 0', $key);
    };
    $save = function ($set) use ($db, $write) { locked($db, function () use ($write, $set) { $write($set); }); };

    if ($a === 'save') {
        $set = array();
        if (isset($_POST['title'])) {
            $title = clean_text(post('title'));
            if ($title === null || $title === '' || mb_strlen($title, 'UTF-8') > MAX_TITLE) fail(400, 'title', 'Название — от 1 до ' . MAX_TITLE . ' символов');
            $set['title'] = $title === marker_title($marker) ? null : $title;
        }
        if (isset($_POST['desc'])) {
            $desc = clean_text(post('desc'));
            if ($desc === null || mb_strlen($desc, 'UTF-8') > MAX_DESC) fail(400, 'desc', 'Описание длиннее ' . MAX_DESC . ' символов');
            $set['body'] = $desc;
        }
        if (!$set) fail(400, 'empty', 'Изменений нет');
        $save($set);
    } elseif ($a === 'move') {
        $n = array(post('a1'), post('b1'));
        foreach ($n as $v) if (!is_numeric($v) || !is_finite((float) $v) || abs((float) $v) > 1e6) fail(400, 'pos', 'Неверные координаты');
        $save(array('a' => (float) $n[0], 'b' => (float) $n[1]));
    } elseif ($a === 'reset') {
        $save(array('title' => null, 'body' => null, 'a' => null, 'b' => null));
    } elseif ($a === 'delete' || $a === 'restore') {
        $save(array('deleted' => $a === 'delete' ? 1 : 0));
    } elseif ($a === 'shot') {
        list($tmp, $type) = uploaded_shot();
        $webp = shot_webp(file_get_contents($tmp), $type, shot_uid_box($g, post('uid')));
        if ($webp === null) fail(500, 'convert', 'Не получилось обработать скриншот, попробуйте другой файл');
        $name = publish_shot($public, $g, $webp);
        try {
            // прежние снимки этой метки — мой и присланный игроком — больше не нужны, заявки игроков к ней тоже
            $old = locked($db, function () use ($db, $write, $g, $f, $id, $name) {
                $old = q($db, 'SELECT file FROM edits WHERE g = ? AND f = ? AND marker = ? AND file IS NOT NULL', array($g, $f, $id))->fetchAll(PDO::FETCH_COLUMN);
                $old = array_merge($old, q($db, 'SELECT file FROM shots WHERE g = ? AND marker = ?', array($g, $id))->fetchAll(PDO::FETCH_COLUMN));
                q($db, 'DELETE FROM shots WHERE g = ? AND marker = ?', array($g, $id));
                drop($db, q($db, 'SELECT * FROM queue WHERE g = ? AND marker = ?', array($g, $id))->fetchAll());
                $write(array('file' => $name));
                return $old;
            });
        } catch (Exception $e) { unpublish_shot($public, $g, $name); throw $e; }
        foreach ($old as $x) unpublish_shot($public, $g, $x);
        // файлы снятых заявок удалятся с Диска при следующем открытии очереди (sweep в api/shots.php)
    } else fail(400, 'action', 'Неизвестное действие');

    reply(edits($db, $g, $f));
} catch (Exception $e) {
    error_log('markers.php: ' . $e->getMessage());
    fail(500, 'server', 'Ошибка сервера, попробуйте позже');
}
