<?php
// Правки меток автором прямо на карте: название, описание, место, скриншот, снятие с сайта. Карты накладывают их поверх
// своих данных (js/marker-edits.js), сами файлы *-map/data не меняются. Схема: web/ARCHITECTURE.md §7, «Правки меток на карте».
// Посетители сюда не ходят: после каждого изменения publish_edits (lib/snapshot.php) кладёт правки статическими файлами, их и читают карты.
//   GET ?g=<игра>&f=<файл меток>            → {"rev": "…", "edits": {"<id>": {title?, desc?, cat?, lvl?, pos?: [a, b], img?, deleted?}},
//                                              "added": [{id, cat, title, desc, pos, lvl?, img?}], "cats": [{key, name, icon, color, group}], "seq": номер снимка}
//   GET ?deleted=1                          → {"deleted": {"<игра>/<файл>": [id, …]}} — для счётчиков прогресса
//   POST a token g f marker — только автор сайта, ответ как у GET:
//     a=save [title] [desc]   a=cat cat (ключ существующей категории)   a=level lvl («<id плана>:<этаж>», «0» — улица)   a=move a1 b1   a=shot file [uid]   a=delete   a=restore   a=reset (текст, категория, уровень и место — как в данных)
//     a=add title [desc] a1 b1 (cat | cat_name cat_icon cat_color cat_group) [lvl] [file [uid]]; cat_icon — JSON значка — новая метка автора, marker не нужен;
//     к ней применимы save, cat, level, move, shot и delete (удаляется насовсем, своя категория без меток — тоже)
// uid — «x,y», середина UID в долях кадра, если он не на обычном месте; none — не замазывать. a1, b1 — место в единицах файла данных. Совместимо с PHP 5.6.
require __DIR__ . '/lib/google-user.php';
require __DIR__ . '/lib/shot-image.php';
require __DIR__ . '/lib/shots.php';
require __DIR__ . '/lib/added.php';
require __DIR__ . '/lib/snapshot.php';

$public = dirname(__DIR__);
$private = dirname($public);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

/** Ответ автору: правки карты после изменения; снимок для всех остальных к этому моменту обновлён. */
function saved($db, $public, $g, $f) {
    $seq = publish_edits($db, $public, $g);
    reply(edits($db, $g, $f) + array('seq' => $seq));
}
/** Ключ существующей категории из формы или ответ с ошибкой. */
function need_cat() {
    if (post('cat') === '') fail(400, 'cat', 'Выберите категорию');
    $c = cat_spec();
    return $c['cat'];
}
/** Уровень из формы или ответ с ошибкой. */
function need_lvl() {
    $v = lvl_spec();
    if ($v === null) fail(400, 'lvl', 'Выберите уровень');
    return $v;
}
/** Своя категория без меток не нужна. */
function drop_empty_cats($db, $g) {
    q($db, 'DELETE FROM cats WHERE g = ? AND key NOT IN (SELECT cat FROM added WHERE g = ?) AND key NOT IN (SELECT cat FROM edits WHERE g = ? AND cat IS NOT NULL)', array($g, $g, $g));
}
/** Снимок из формы — готовый WebP в открытой папке; возвращает имя файла. */
function take_shot($public, $g) {
    list($tmp, $type) = uploaded_shot();
    $webp = shot_webp(file_get_contents($tmp), $type, shot_uid_box($g, post('uid')));
    if ($webp === null) fail(500, 'convert', 'Не получилось обработать скриншот, попробуйте другой файл');
    return publish_shot($public, $g, $webp);
}
try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        // Сюда приходят страницы прежней версии и те, кто не нашёл снимка: отвечаем из него же, база — только чтобы его создать
        $arg = function ($k) { return isset($_GET[$k]) && is_string($_GET[$k]) ? $_GET[$k] : ''; };
        $index = edits_file($public, 'index');
        if (!$index) {
            $db = db($private);
            $seq = publish_edits($db, $public, null);
            reply(isset($_GET['deleted']) ? array('deleted' => deleted_markers($db)) : edits($db, $arg('g'), $arg('f')) + array('seq' => $seq));
        }
        if (isset($_GET['deleted'])) reply(array('deleted' => $index->deleted));
        $g = $arg('g'); $f = $arg('f');
        $games = (array) $index->games;
        $game = isset($games[$g]) ? edits_file($public, $g) : null;
        $maps = $game ? (array) $game->maps : array();
        $map = isset($maps[$f]) ? $maps[$f] : (isset($maps['*']) ? $maps['*'] : array('rev' => 'none', 'edits' => new stdClass(), 'added' => array(), 'cats' => array()));
        reply((array) $map + array('seq' => $index->seq));
    }
    $db = db($private);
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
        $desc = need_desc();
        $pos = need_pos();
        lvl_spec(); // ошибка уровня — до того, как файл попадёт в открытую папку
        $name = isset($_FILES['file']) ? take_shot($public, $g) : null;
        try {
            locked($db, function () use ($db, $g, $f, $title, $desc, $pos, $name) { insert_added($db, $g, $f, $title, $desc, $pos, $name, lvl_spec()); });
        } catch (Exception $e) { if ($name) unpublish_shot($public, $g, $name); throw $e; }
        saved($db, $public, $g, $f);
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
        } elseif ($a === 'cat') {
            $set = array('cat' => need_cat());
        } elseif ($a === 'level') {
            $lvl = need_lvl();
            $set = array('lvl' => $lvl === '0' ? null : $lvl);
        } elseif ($a === 'move') {
            $pos = need_pos();
            $set = array('a' => $pos[0], 'b' => $pos[1]);
        } elseif ($a === 'shot') {
            $set = array('file' => take_shot($public, $g));
        } elseif ($a === 'delete') {
            locked($db, function () use ($db, $key, $g) {
                q($db, 'DELETE FROM added WHERE g = ? AND f = ? AND marker = ?', $key);
                drop_empty_cats($db, $g);
            });
            if ($own['file'] !== null) unpublish_shot($public, $g, $own['file']);
            saved($db, $public, $g, $f);
        } else fail(400, 'action', 'У добавленной метки этого действия нет');
        $cols = array();
        foreach (array_keys($set) as $c) $cols[] = $c . ' = ?';
        try { q($db, 'UPDATE added SET ' . implode(', ', $cols) . ' WHERE g = ? AND f = ? AND marker = ?', array_merge(array_values($set), $key)); }
        catch (Exception $e) { if (isset($set['file'])) unpublish_shot($public, $g, $set['file']); throw $e; }
        if (isset($set['file']) && $own['file'] !== null) unpublish_shot($public, $g, $own['file']);
        if (isset($set['cat'])) drop_empty_cats($db, $g);
        saved($db, $public, $g, $f);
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
        q($db, 'DELETE FROM edits WHERE g = ? AND f = ? AND marker = ? AND title IS NULL AND body IS NULL AND cat IS NULL AND lvl IS NULL AND a IS NULL AND file IS NULL AND deleted = 0', $key);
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
    } elseif ($a === 'cat') {
        $cat = need_cat();
        $save(array('cat' => $cat === marker_cat($marker) ? null : $cat));
        drop_empty_cats($db, $g);
    } elseif ($a === 'level') {
        $lvl = need_lvl();
        // «улица» у метки, которая и в данных не на этаже и не под землёй, — это не правка
        $save(array('lvl' => $lvl === '0' && empty($marker['under']) && empty($marker['floor']) ? null : $lvl));
    } elseif ($a === 'move') {
        $n = array(post('a1'), post('b1'));
        foreach ($n as $v) if (!is_numeric($v) || !is_finite((float) $v) || abs((float) $v) > 1e6) fail(400, 'pos', 'Неверные координаты');
        $save(array('a' => (float) $n[0], 'b' => (float) $n[1]));
    } elseif ($a === 'reset') {
        $save(array('title' => null, 'body' => null, 'cat' => null, 'lvl' => null, 'a' => null, 'b' => null));
        drop_empty_cats($db, $g);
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

    saved($db, $public, $g, $f);
} catch (Exception $e) {
    error_log('markers.php: ' . $e->getMessage());
    fail(500, 'server', 'Ошибка сервера, попробуйте позже');
}
