<?php
// Общее для api/shots.php (скриншоты игроков) и api/markers.php (правки меток автором): ответы, база, список карт, файлы снимков.
// База shots.sqlite лежит вне public_html. Совместимо с PHP 5.6.

const OWNER_SHA256 = '86d410ddae79a275fd5e9a7b1ef2803640f0af29747a13803f8e192c2074caa0'; // e-mail автора, как в js/admin-reports.js
const MAX_BYTES = 20971520;       // 20 МБ
const SHOTS_URL = '/assets/user-assets/popups/'; // «…-assets/popups» — чтобы sw.js хранил снимки как картинки меток

function reply($data, $code = 200) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail($code, $error, $text) { reply(array('error' => $error, 'text' => $text), $code); }
function post($k) { return isset($_POST[$k]) && is_string($_POST[$k]) ? $_POST[$k] : ''; }

function db($private) {
    $db = new PDO('sqlite:' . $private . '/shots.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $db->exec('PRAGMA busy_timeout = 5000');
    // ready = 0 — файл ещё загружается на Диск; trash — файлы, которые осталось удалить с Диска
    $db->exec('CREATE TABLE IF NOT EXISTS queue (id TEXT PRIMARY KEY, g TEXT, marker TEXT, title TEXT, uid TEXT, type TEXT, bytes INTEGER, at INTEGER, ready INTEGER NOT NULL DEFAULT 0, map TEXT NOT NULL DEFAULT \'silver-palace\', UNIQUE (g, marker, uid))');
    // базе первой версии (одна игра) добавляем карту метки
    if (!in_array('map', $db->query('PRAGMA table_info(queue)')->fetchAll(PDO::FETCH_COLUMN, 1), true)) $db->exec('ALTER TABLE queue ADD COLUMN map TEXT NOT NULL DEFAULT \'silver-palace\'');
    // final = 1 — в очереди уже готовый WebP (UID замазан, водяной знак стоит); 0 — исходник из прежней версии
    if (!in_array('final', $db->query('PRAGMA table_info(queue)')->fetchAll(PDO::FETCH_COLUMN, 1), true)) $db->exec('ALTER TABLE queue ADD COLUMN final INTEGER NOT NULL DEFAULT 0');
    // repl = 1 — скриншот взамен неправильного изображения у метки, где оно уже есть (принятый встаёт как правка автора)
    if (!in_array('repl', $db->query('PRAGMA table_info(queue)')->fetchAll(PDO::FETCH_COLUMN, 1), true)) $db->exec('ALTER TABLE queue ADD COLUMN repl INTEGER NOT NULL DEFAULT 0');
    $db->exec('CREATE TABLE IF NOT EXISTS shots (g TEXT, marker TEXT, file TEXT, uid TEXT, at INTEGER, PRIMARY KEY (g, marker))');
    $db->exec('CREATE TABLE IF NOT EXISTS days (g TEXT, day TEXT, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (g, day))');
    $db->exec('CREATE TABLE IF NOT EXISTS blocked (uid TEXT PRIMARY KEY, at INTEGER)');
    $db->exec('CREATE TABLE IF NOT EXISTS intro (uid TEXT PRIMARY KEY)');
    $db->exec('CREATE TABLE IF NOT EXISTS trash (path TEXT PRIMARY KEY)');
    // Правки меток автором (api/markers.php). f — файл данных карты; NULL — поле как в данных; a, b — координаты в единицах файла (lat, lng или x, y)
    $db->exec('CREATE TABLE IF NOT EXISTS edits (g TEXT, f TEXT, marker TEXT, title TEXT, body TEXT, a REAL, b REAL, file TEXT, deleted INTEGER NOT NULL DEFAULT 0, at INTEGER, PRIMARY KEY (g, f, marker))');
    if (!in_array('cat', $db->query('PRAGMA table_info(edits)')->fetchAll(PDO::FETCH_COLUMN, 1), true)) $db->exec('ALTER TABLE edits ADD COLUMN cat TEXT');
    // Метки, которые автор поставил сам (a=add в api/markers.php): id «bp-…», cat — ключ категории игры или своей из cats
    $db->exec('CREATE TABLE IF NOT EXISTS added (g TEXT, f TEXT, marker TEXT, cat TEXT, title TEXT, body TEXT, a REAL, b REAL, file TEXT, at INTEGER, PRIMARY KEY (g, f, marker))');
    // Свои категории автора: на все карты игры, в панели — в группе grp; icon — значок одной из категорий игры
    $db->exec('CREATE TABLE IF NOT EXISTS cats (g TEXT, key TEXT, name TEXT, icon TEXT, color TEXT, grp TEXT, at INTEGER, PRIMARY KEY (g, key))');
    // Предложения новых меток от игроков (api/lib/suggest.php): cat — ключ категории игры, иначе cat_name/cat_group/cat_color/cat_icon — новая своя;
    // shot = 1 — к предложению есть скриншот на Яндекс Диске (queue/<игра>/<id>.webp, уже готовый WebP); ready = 0 — файл ещё загружается
    $db->exec('CREATE TABLE IF NOT EXISTS suggest (id TEXT PRIMARY KEY, g TEXT, f TEXT, map TEXT, uid TEXT, title TEXT, body TEXT, a REAL, b REAL, cat TEXT, cat_label TEXT, cat_name TEXT, cat_group TEXT, cat_color TEXT, cat_icon TEXT, shot INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, at INTEGER)');
    // lvl — уровень метки на карте с этажами (lvl_spec в lib/added.php); lvl_label — его подпись в предложении игрока
    foreach (array('edits' => array('lvl'), 'added' => array('lvl'), 'suggest' => array('lvl', 'lvl_label')) as $table => $cols) {
        $have = $db->query('PRAGMA table_info(' . $table . ')')->fetchAll(PDO::FETCH_COLUMN, 1);
        foreach ($cols as $col) if (!in_array($col, $have, true)) $db->exec('ALTER TABLE ' . $table . ' ADD COLUMN ' . $col . ' TEXT');
    }
    return $db;
}
function q($db, $sql, $args = array()) { $s = $db->prepare($sql); $s->execute($args); return $s; }
/** Всё внутри — одной транзакцией с блокировкой на запись: два одновременных запроса не пройдут проверку вместе. */
function locked($db, $fn) {
    $db->exec('BEGIN IMMEDIATE');
    try { $r = $fn(); $db->exec('COMMIT'); return $r; } catch (Exception $e) { $db->exec('ROLLBACK'); throw $e; }
}
function disk_path($row) { return 'queue/' . $row['g'] . '/' . $row['id'] . '.' . ($row['type'] === 'jpeg' ? 'jpg' : $row['type']); }

/** Убрать заявки из очереди; файлы попадают в trash и удаляются с Диска в sweep(). Вызывать внутри locked(). */
function drop($db, $rows) {
    foreach ($rows as $r) {
        q($db, 'INSERT OR IGNORE INTO trash VALUES (?)', array(disk_path($r)));
        q($db, 'DELETE FROM queue WHERE id = ?', array($r['id']));
    }
}
/** Удалить с Диска то, что ждёт удаления. Не вышло (нет связи) — останется в trash до следующего раза. */
function sweep($db, $disk) {
    $left = 0;
    foreach (q($db, 'SELECT path FROM trash LIMIT 60')->fetchAll(PDO::FETCH_COLUMN) as $path) {
        if ($disk->delete($path)) q($db, 'DELETE FROM trash WHERE path = ?', array($path)); else if (++$left >= 2) break;
    }
}

/**
 * Карты игр: g → array(title, maps: id карты → array(file, name, href)). g — папка игры без «-map».
 * Список — data/progress-maps.json, его пишет сборка (web/scripts/assemble.mjs). У CS2 своих меток-данных нет — она закрыта.
 */
function games($public) {
    $out = array();
    $data = json_decode((string) @file_get_contents($public . '/data/progress-maps.json'), true);
    foreach ($data ? $data['games'] : array() as $game) foreach ($game['maps'] as $m) {
        if (!preg_match('~^/([a-z0-9-]+)-map/~', $m['href'], $p) || in_array($p[1], array('cs2'), true)) continue;
        $out[$p[1]]['title'] = $game['title'];
        $out[$p[1]]['maps'][$m['id']] = array('file' => $public . '/' . $p[1] . '-map/data/' . basename($m['markersFile']), 'name' => $m['name'], 'href' => $m['href']);
    }
    return $out;
}
/** Метка из файла данных карты или null. */
function find_marker($file, $id) {
    $raw = (string) @file_get_contents($file);
    if ($id === '' || strpos($raw, $id) === false) return null; // у игры бывает полсотни карт — разбираем только подходящие
    $data = json_decode($raw, true);
    foreach (isset($data['markers']) ? $data['markers'] : array() as $m) if ((string) $m['id'] === $id) return $m;
    return null;
}
function marker_cat($m) { foreach (array('cat', 'c', 'category') as $k) if (isset($m[$k])) return (string) $m[$k]; return ''; } // c — Dimraeth, category — Tainted Grail
function marker_title($m) { return isset($m['title']) ? (string) $m['title'] : (isset($m['t']) ? (string) $m['t'] : ''); } // t — Dimraeth
/** Метка, которой нужен снимок: array(карта, название); null — её нет, она снята с сайта или изображение уже есть. */
function free_marker($db, $g, $maps, $id) {
    foreach ($maps as $map => $info) {
        $m = find_marker($info['file'], $id);
        if (!$m) continue;
        if (!empty($m['img']) || !empty($m['imgs'])) return null;
        $edit = q($db, 'SELECT title, file, deleted FROM edits WHERE g = ? AND f = ? AND marker = ?', array($g, basename($info['file']), $id))->fetch();
        if ($edit && ($edit['deleted'] || $edit['file'] !== null)) return null;
        return array((string) $map, $edit && $edit['title'] !== null ? $edit['title'] : marker_title($m));
    }
    return null;
}

/**
 * Метка, у которой изображение есть и его можно заменить: array(карта, название, файл данных); null — метки нет, она снята,
 * это метка автора (bp-…) или изображения у неё нет (тогда скриншот присылают обычным способом).
 */
function replaceable_marker($db, $g, $maps, $id) {
    if (strpos($id, 'bp-') === 0) return null;
    foreach ($maps as $map => $info) {
        $m = find_marker($info['file'], $id);
        if (!$m) continue;
        $f = basename($info['file']);
        $edit = q($db, 'SELECT title, file, deleted FROM edits WHERE g = ? AND f = ? AND marker = ?', array($g, $f, $id))->fetch();
        if ($edit && $edit['deleted']) return null;
        $has = !empty($m['img']) || !empty($m['imgs']) || ($edit && $edit['file'] !== null)
            || q($db, 'SELECT 1 FROM shots WHERE g = ? AND marker = ?', array($g, $id))->fetchColumn();
        if (!$has) return null;
        return array((string) $map, $edit && $edit['title'] !== null ? $edit['title'] : marker_title($m), $f);
    }
    return null;
}

/** Присланная картинка: array(временный файл, тип, размер). Не подходит — сразу ответ с ошибкой. */
function uploaded_shot() {
    $f = isset($_FILES['file']) ? $_FILES['file'] : null;
    if (!$f || !is_int($f['error'])) fail(400, 'file', 'Файл не получен');
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['size'] > MAX_BYTES) fail(413, 'size', 'Файл слишком большой — до 20 МБ');
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail(400, 'file', 'Файл не загрузился, попробуйте ещё раз');
    $type = shot_type($f['tmp_name']);
    if (!$type) fail(415, 'type', 'Подходят только PNG, JPG и WebP, размером от 320×180');
    return array($f['tmp_name'], $type, $f['size']);
}
/** Положить готовый WebP в открытую папку сайта. Возвращает имя файла: оно новое каждый раз — адрес кэшируется навсегда. */
function publish_shot($public, $g, $webp) {
    $dir = $public . SHOTS_URL . $g;
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) fail(500, 'save', 'Не создаётся папка для скриншотов');
    $name = bin2hex(openssl_random_pseudo_bytes(10)) . '.webp';
    if (file_put_contents($dir . '/' . $name, $webp) !== strlen($webp)) { @unlink($dir . '/' . $name); fail(500, 'save', 'Скриншот не записался на сервер'); }
    chmod($dir . '/' . $name, 0644);
    return $name;
}
function unpublish_shot($public, $g, $name) { @unlink($public . SHOTS_URL . $g . '/' . $name); }
function is_owner($user) { return hash_equals(OWNER_SHA256, hash('sha256', $user['email'])); }
