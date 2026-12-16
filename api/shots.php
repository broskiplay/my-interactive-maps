<?php
// Скриншоты игроков к меткам без изображения. Схема: web/ARCHITECTURE.md §7, «Скриншоты игроков».
//   GET  ?g=<игра>                         → {"shots": {"<id метки>": "<адрес webp>"}} — принятые, для всех
//   POST a=mine   token g                  → {"pending": [id меток], "blocked": bool, "intro": bool} — что игрок уже прислал; закрыл ли окошко о скриншотах
//   POST a=intro  token                    → окошко о скриншотах закрыто, этому аккаунту больше не показывать
//   POST a=send   token g marker ok=1 file → скриншот уходит в очередь на Яндекс Диске
//   только автор сайта:
//   POST a=count  token                    → {"count": n}
//   POST a=queue  token                    → {"items": [...], "disk": bool}
//   POST a=image  token id                 → сам файл из очереди
//   POST a=accept token id                 → WebP q95 до 1920 px в /assets/, остальные скриншоты этой метки удаляются
//   POST a=reject token id                 → файл удаляется с Диска
//   POST a=block  token id                 → игрок больше не может присылать, все его файлы из очереди удаляются
// Токен — вход Firebase (Google). База shots.sqlite и токен Диска лежат вне public_html. Совместимо с PHP 5.6.
require __DIR__ . '/lib/google-user.php';
require __DIR__ . '/lib/yadisk.php';
require __DIR__ . '/lib/shot-image.php';

const OWNER_SHA256 = '86d410ddae79a275fd5e9a7b1ef2803640f0af29747a13803f8e192c2074caa0'; // e-mail автора, как в js/admin-reports.js
const DAY_LIMIT = 500;            // скриншотов в сутки (по Москве) на одну карту от всех игроков
const MAX_BYTES = 20971520;       // 20 МБ
const SHOTS_URL = '/assets/user-assets/popups/'; // «…-assets/popups» — чтобы sw.js хранил снимки как картинки меток
// Игра ($g) — папка без «-map». Список игр и карт — data/progress-maps.json, его пишет сборка (web/scripts/assemble.mjs).
$CLOSED = array('cs2'); // игры, где скриншоты не принимаются

$public = dirname(__DIR__);
$private = dirname($public);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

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
    $db->exec('CREATE TABLE IF NOT EXISTS shots (g TEXT, marker TEXT, file TEXT, uid TEXT, at INTEGER, PRIMARY KEY (g, marker))');
    $db->exec('CREATE TABLE IF NOT EXISTS days (g TEXT, day TEXT, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (g, day))');
    $db->exec('CREATE TABLE IF NOT EXISTS blocked (uid TEXT PRIMARY KEY, at INTEGER)');
    $db->exec('CREATE TABLE IF NOT EXISTS intro (uid TEXT PRIMARY KEY)');
    $db->exec('CREATE TABLE IF NOT EXISTS trash (path TEXT PRIMARY KEY)');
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

/** Карты игр: g → array(title, maps: id карты → array(file, name, href)). */
function games($public, $closed) {
    $out = array();
    $data = json_decode((string) @file_get_contents($public . '/data/progress-maps.json'), true);
    foreach ($data ? $data['games'] : array() as $game) foreach ($game['maps'] as $m) {
        if (!preg_match('~^/([a-z0-9-]+)-map/~', $m['href'], $p) || in_array($p[1], $closed, true)) continue;
        $out[$p[1]]['title'] = $game['title'];
        $out[$p[1]]['maps'][$m['id']] = array('file' => $public . '/' . $p[1] . '-map/data/' . basename($m['markersFile']), 'name' => $m['name'], 'href' => $m['href']);
    }
    return $out;
}
/** Метка из данных игры: array(карта, название), если существует и без изображения из игры, иначе null. */
function free_marker($maps, $id) {
    foreach ($maps as $map => $info) {
        $raw = (string) @file_get_contents($info['file']);
        if ($id === '' || strpos($raw, $id) === false) continue; // у игры бывает полсотни карт — разбираем только подходящие
        $data = json_decode($raw, true);
        foreach (isset($data['markers']) ? $data['markers'] : array() as $m) {
            if ((string) $m['id'] !== $id) continue;
            if (!empty($m['img']) || !empty($m['imgs'])) return null;
            return array((string) $map, isset($m['title']) ? (string) $m['title'] : (isset($m['t']) ? (string) $m['t'] : '')); // t — Dimraeth
        }
    }
    return null;
}

try {
    $db = db($private);
    $games = games($public, $CLOSED);
    $g = $_SERVER['REQUEST_METHOD'] === 'GET' ? (isset($_GET['g']) && is_string($_GET['g']) ? $_GET['g'] : '') : post('g');

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (!isset($games[$g])) fail(404, 'game', 'Для этой карты скриншоты не принимаются');
        $out = array();
        foreach (q($db, 'SELECT marker, file FROM shots WHERE g = ?', array($g)) as $r) $out[$r['marker']] = SHOTS_URL . $g . '/' . $r['file'];
        reply(array('shots' => (object) $out));
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'method', 'Метод не поддерживается');
    if (!$_POST) fail(413, 'size', 'Файл слишком большой — до 20 МБ'); // PHP отбрасывает всё тело больше post_max_size

    $user = google_user(post('token'), $private);
    if (!$user) fail(401, 'auth', 'Войдите через Google');
    $uid = $user['uid'];
    $a = post('a');
    $disk = new YaDisk($private . '/yadisk.token');
    $isBlocked = function () use ($db, $uid) { return (bool) q($db, 'SELECT 1 FROM blocked WHERE uid = ?', array($uid))->fetchColumn(); };

    if ($a === 'mine') {
        reply(array('pending' => q($db, 'SELECT marker FROM queue WHERE g = ? AND uid = ? AND ready = 1', array($g, $uid))->fetchAll(PDO::FETCH_COLUMN), 'blocked' => $isBlocked(),
            'intro' => (bool) q($db, 'SELECT 1 FROM intro WHERE uid = ?', array($uid))->fetchColumn()));
    }
    if ($a === 'intro') { q($db, 'INSERT OR IGNORE INTO intro VALUES (?)', array($uid)); reply(array('ok' => true)); }

    if ($a === 'send') {
        if (!isset($games[$g])) fail(404, 'game', 'Для этой карты скриншоты не принимаются');
        if ($isBlocked()) fail(403, 'blocked', 'Отправка скриншотов для вашего аккаунта закрыта');
        if (post('ok') !== '1') fail(400, 'consent', 'Нужно разрешение на публикацию');
        $f = isset($_FILES['file']) ? $_FILES['file'] : null;
        if (!$f || !is_int($f['error'])) fail(400, 'file', 'Файл не получен');
        if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['size'] > MAX_BYTES) fail(413, 'size', 'Файл слишком большой — до 20 МБ');
        if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail(400, 'file', 'Файл не загрузился, попробуйте ещё раз');
        $marker = post('marker');
        $found = free_marker($games[$g]['maps'], $marker);
        if (!$found) fail(409, 'marker', 'У этой метки уже есть изображение');
        list($map, $title) = $found;
        $perDay = $g . '/' . $map; // суточный лимит — у каждой карты свой
        $type = shot_type($f['tmp_name']);
        if (!$type) fail(415, 'type', 'Подходят только PNG, JPG и WebP, размером от 320×180');

        $row = array('id' => bin2hex(openssl_random_pseudo_bytes(12)), 'g' => $g, 'type' => $type);
        $day = (new DateTime('now', new DateTimeZone('Europe/Moscow')))->format('Y-m-d');
        // место в суточном лимите и в очереди занимаем до загрузки, при неудаче — возвращаем
        $no = locked($db, function () use ($db, $row, $g, $map, $perDay, $marker, $title, $uid, $type, $f, $day) {
            drop($db, q($db, 'SELECT * FROM queue WHERE ready = 0 AND at < ?', array(time() - 900))->fetchAll()); // оборванные загрузки
            if (q($db, 'SELECT 1 FROM shots WHERE g = ? AND marker = ?', array($g, $marker))->fetchColumn()) return array(409, 'marker', 'У этой метки уже есть изображение');
            if (q($db, 'SELECT 1 FROM queue WHERE g = ? AND marker = ? AND uid = ?', array($g, $marker, $uid))->fetchColumn()) return array(409, 'pending', 'Ваш скриншот этой метки уже на проверке');
            if ((int) q($db, 'SELECT n FROM days WHERE g = ? AND day = ?', array($perDay, $day))->fetchColumn() >= DAY_LIMIT) return array(429, 'limit', 'На сегодня приём скриншотов для этой карты закончен, попробуйте завтра');
            q($db, 'INSERT OR IGNORE INTO days (g, day) VALUES (?, ?)', array($perDay, $day));
            q($db, 'UPDATE days SET n = n + 1 WHERE g = ? AND day = ?', array($perDay, $day));
            q($db, 'INSERT INTO queue (id, g, map, marker, title, uid, type, bytes, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', array($row['id'], $g, $map, $marker, $title, $uid, $type, $f['size'], time()));
            return null;
        });
        if ($no) fail($no[0], $no[1], $no[2]);

        ignore_user_abort(true);
        if (!$disk->put(disk_path($row), $f['tmp_name'])) {
            locked($db, function () use ($db, $row, $perDay, $day) {
                drop($db, array($row));
                q($db, 'UPDATE days SET n = n - 1 WHERE g = ? AND day = ? AND n > 0', array($perDay, $day));
            });
            fail(502, 'disk', 'Не удалось сохранить скриншот, попробуйте позже');
        }
        // пока файл грузился, заявку могли снять: автор принял другой скриншот или заблокировал игрока
        if (!q($db, 'UPDATE queue SET ready = 1 WHERE id = ?', array($row['id']))->rowCount()) {
            q($db, 'INSERT OR IGNORE INTO trash VALUES (?)', array(disk_path($row)));
            sweep($db, $disk);
            fail(409, 'marker', 'Скриншот этой метки больше не нужен');
        }
        reply(array('ok' => true));
    }

    // ---------- Дальше — только автор сайта ----------
    if (!hash_equals(OWNER_SHA256, hash('sha256', $user['email']))) fail(403, 'owner', 'Нет доступа');

    if ($a === 'count') reply(array('count' => (int) q($db, 'SELECT COUNT(*) FROM queue WHERE ready = 1')->fetchColumn()));
    if ($a === 'queue') {
        sweep($db, $disk);
        $items = q($db, 'SELECT id, g, map, marker, title, uid, bytes, at FROM queue WHERE ready = 1 ORDER BY g, map, marker, at')->fetchAll();
        foreach ($items as &$it) {
            $game = isset($games[$it['g']]) ? $games[$it['g']] : null;
            $map = $game && isset($game['maps'][$it['map']]) ? $game['maps'][$it['map']] : null;
            $it['place'] = $game ? $game['title'] . ($map && count($game['maps']) > 1 ? ' · ' . $map['name'] : '') : $it['g'];
            $it['href'] = $map ? $map['href'] : '/' . $it['g'] . '-map/';
        }
        unset($it);
        reply(array('items' => $items, 'disk' => $disk->ok()));
    }

    $row = q($db, 'SELECT * FROM queue WHERE id = ? AND ready = 1', array(post('id')))->fetch();
    if (!$row) fail(404, 'gone', 'Этого скриншота уже нет в очереди');

    if ($a === 'image') {
        $blob = $disk->get(disk_path($row));
        if ($blob === null) fail(502, 'disk', 'Файл не загрузился с Яндекс Диска');
        header('Content-Type: image/' . $row['type']);
        header('Content-Length: ' . strlen($blob));
        echo $blob;
        exit;
    }
    if ($a === 'accept') {
        $blob = $disk->get(disk_path($row));
        if ($blob === null) fail(502, 'disk', 'Файл не загрузился с Яндекс Диска');
        $webp = shot_webp($blob, $row['type']);
        if ($webp === null) fail(500, 'convert', 'Не получилось сжать скриншот');
        $dir = $public . SHOTS_URL . $row['g'];
        if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) fail(500, 'save', 'Не создаётся папка для скриншотов');
        $name = bin2hex(openssl_random_pseudo_bytes(10)) . '.webp'; // новое имя на каждый файл: адрес кэшируется навсегда
        if (file_put_contents($dir . '/' . $name, $webp) !== strlen($webp)) { @unlink($dir . '/' . $name); fail(500, 'save', 'Скриншот не записался на сервер'); }
        chmod($dir . '/' . $name, 0644);
        $done = locked($db, function () use ($db, $row, $name) {
            // заявку могли снять или метку заполнить из другой вкладки
            if (!q($db, 'SELECT 1 FROM queue WHERE id = ?', array($row['id']))->fetchColumn()) return false;
            if (!q($db, 'INSERT OR IGNORE INTO shots VALUES (?, ?, ?, ?, ?)', array($row['g'], $row['marker'], $name, $row['uid'], time()))->rowCount()) return false;
            drop($db, q($db, 'SELECT * FROM queue WHERE g = ? AND marker = ?', array($row['g'], $row['marker']))->fetchAll());
            return true;
        });
        if (!$done) { unlink($dir . '/' . $name); fail(409, 'marker', 'У этой метки уже есть принятый скриншот'); }
        sweep($db, $disk);
        reply(array('ok' => true, 'url' => SHOTS_URL . $row['g'] . '/' . $name, 'bytes' => strlen($webp)));
    }
    if ($a === 'reject' || $a === 'block') {
        locked($db, function () use ($db, $row, $a) {
            if ($a === 'reject') { drop($db, array($row)); return; }
            q($db, 'INSERT OR IGNORE INTO blocked VALUES (?, ?)', array($row['uid'], time()));
            drop($db, q($db, 'SELECT * FROM queue WHERE uid = ?', array($row['uid']))->fetchAll());
        });
        sweep($db, $disk);
        reply(array('ok' => true));
    }
    fail(400, 'action', 'Неизвестное действие');
} catch (Exception $e) {
    error_log('shots.php: ' . $e->getMessage());
    fail(500, 'server', 'Ошибка сервера, попробуйте позже');
}
