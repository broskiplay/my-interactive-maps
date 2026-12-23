<?php
// Скриншоты игроков к меткам без изображения. Схема: web/ARCHITECTURE.md §7, «Скриншоты игроков».
//   GET  ?g=<игра>                         → {"shots": {"<id метки>": "<адрес webp>"}} — принятые, для всех; карты берут их из снимка (lib/snapshot.php), сюда приходят, если его нет
//   POST a=mine   token g                  → {"pending": [id меток], "blocked": bool, "intro": bool} — что игрок уже прислал; закрыл ли окошко о скриншотах
//   POST a=intro  token                    → окошко о скриншотах закрыто, этому аккаунту больше не показывать
//   POST a=send   token g marker ok=1 file [replace=1] → скриншот уходит в очередь на Яндекс Диске; replace=1 — взамен неправильного изображения у метки, где оно уже есть
//   POST a=suggest token g f ok=1 title [desc] a1 b1 (cat [cat_label] | cat_name cat_group cat_color cat_icon) [file] → предложение новой метки (api/lib/suggest.php), поля как у a=add в api/markers.php
//   только автор сайта:
//   POST a=count  token                    → {"count": n} — скриншоты и предложения меток
//   POST a=queue  token                    → {"items": [...], "disk": bool} — у предложений меток kind = "marker"; их id начинается с «m», image/accept/reject/block для них — в api/lib/suggest.php
//   POST a=image  token id                 → сам файл из очереди
//   POST a=accept token id                 → снимок (он уже готов: WebP, UID замазан, водяной знак) — в /assets/, остальные скриншоты этой метки удаляются;
//                                            замена (replace) встаёт правкой автора вместо прежнего изображения (таблица edits, как a=shot в api/markers.php)
//   POST a=reject token id                 → файл удаляется с Диска
//   POST a=block  token id                 → игрок больше не может присылать, все его файлы из очереди удаляются
// Токен — вход Firebase (Google). База shots.sqlite и токен Диска лежат вне public_html. Совместимо с PHP 5.6.
require __DIR__ . '/lib/google-user.php';
require __DIR__ . '/lib/yadisk.php';
require __DIR__ . '/lib/shot-image.php';
require __DIR__ . '/lib/shots.php';
require __DIR__ . '/lib/added.php';
require __DIR__ . '/lib/suggest.php';
require __DIR__ . '/lib/snapshot.php';

const DAY_LIMIT = 500;            // скриншотов в сутки (по Москве) на одну карту от всех игроков

$public = dirname(__DIR__);
$private = dirname($public);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

try {
    $db = db($private);
    $games = games($public);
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

    if ($a === 'suggest') {
        if (!isset($games[$g])) fail(404, 'game', 'Для этой карты предложения не принимаются');
        if ($isBlocked()) fail(403, 'blocked', 'Отправка для вашего аккаунта закрыта');
        suggest_send($db, $disk, $games, $g, $uid);
    }

    if ($a === 'send') {
        if (!isset($games[$g])) fail(404, 'game', 'Для этой карты скриншоты не принимаются');
        if ($isBlocked()) fail(403, 'blocked', 'Отправка скриншотов для вашего аккаунта закрыта');
        if (post('ok') !== '1') fail(400, 'consent', 'Нужно разрешение на публикацию');
        list($tmp, $type, $bytes) = uploaded_shot();
        $marker = post('marker');
        $replace = post('replace') === '1';
        $found = $replace ? replaceable_marker($db, $g, $games[$g]['maps'], $marker) : free_marker($db, $g, $games[$g]['maps'], $marker);
        if (!$found) fail(409, 'marker', $replace ? 'У этой метки нельзя заменить изображение' : 'У этой метки уже есть изображение');
        list($map, $title) = $found;
        $perDay = $g . '/' . $map; // суточный лимит — у каждой карты свой

        $row = array('id' => bin2hex(openssl_random_pseudo_bytes(12)), 'g' => $g, 'type' => 'webp'); // в очередь идёт уже готовый снимок
        $day = (new DateTime('now', new DateTimeZone('Europe/Moscow')))->format('Y-m-d');
        // место в суточном лимите и в очереди занимаем до загрузки, при неудаче — возвращаем
        $no = locked($db, function () use ($db, $row, $g, $map, $perDay, $marker, $title, $uid, $bytes, $day, $replace) {
            drop($db, q($db, 'SELECT * FROM queue WHERE ready = 0 AND at < ?', array(time() - 900))->fetchAll()); // оборванные загрузки
            if (!$replace && q($db, 'SELECT 1 FROM shots WHERE g = ? AND marker = ?', array($g, $marker))->fetchColumn()) return array(409, 'marker', 'У этой метки уже есть изображение');
            if (q($db, 'SELECT 1 FROM queue WHERE g = ? AND marker = ? AND uid = ?', array($g, $marker, $uid))->fetchColumn()) return array(409, 'pending', 'Ваш скриншот этой метки уже на проверке');
            if ((int) q($db, 'SELECT n FROM days WHERE g = ? AND day = ?', array($perDay, $day))->fetchColumn() >= DAY_LIMIT) return array(429, 'limit', 'На сегодня приём скриншотов для этой карты закончен, попробуйте завтра');
            q($db, 'INSERT OR IGNORE INTO days (g, day) VALUES (?, ?)', array($perDay, $day));
            q($db, 'UPDATE days SET n = n + 1 WHERE g = ? AND day = ?', array($perDay, $day));
            q($db, 'INSERT INTO queue (id, g, map, marker, title, uid, type, bytes, at, final, repl) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)', array($row['id'], $g, $map, $marker, $title, $uid, $row['type'], $bytes, time(), $replace ? 1 : 0));
            return null;
        });
        if ($no) fail($no[0], $no[1], $no[2]);

        ignore_user_abort(true);
        // UID замазываем и знак ставим сразу: на Диск и на проверку исходник с личными данными не попадает
        $webp = shot_webp(file_get_contents($tmp), $type, shot_uid_box($g));
        $saved = $webp !== null && file_put_contents($tmp, $webp) === strlen($webp) && $disk->put(disk_path($row), $tmp);
        if (!$saved) {
            locked($db, function () use ($db, $row, $perDay, $day) {
                drop($db, array($row));
                q($db, 'UPDATE days SET n = n - 1 WHERE g = ? AND day = ? AND n > 0', array($perDay, $day));
            });
            if ($webp === null) fail(500, 'convert', 'Не получилось обработать скриншот, попробуйте другой файл');
            fail(502, 'disk', 'Не удалось сохранить скриншот, попробуйте позже');
        }
        // пока файл грузился, заявку могли снять: автор принял другой скриншот или заблокировал игрока
        if (!q($db, 'UPDATE queue SET ready = 1, bytes = ? WHERE id = ?', array(strlen($webp), $row['id']))->rowCount()) {
            q($db, 'INSERT OR IGNORE INTO trash VALUES (?)', array(disk_path($row)));
            sweep($db, $disk);
            fail(409, 'marker', 'Скриншот этой метки больше не нужен');
        }
        reply(array('ok' => true));
    }

    // ---------- Дальше — только автор сайта ----------
    if (!is_owner($user)) fail(403, 'owner', 'Нет доступа');

    // файлы из корзины удаляют accept, reject и block: в queue это задерживало бы открытие страницы
    if ($a === 'count') reply(array('count' => (int) q($db, 'SELECT COUNT(*) FROM queue WHERE ready = 1')->fetchColumn() + suggest_count($db)));
    if ($a === 'queue') {
        $items = q($db, 'SELECT id, g, map, marker, title, uid, bytes, at, repl FROM queue WHERE ready = 1 ORDER BY g, map, marker, at')->fetchAll();
        foreach ($items as &$it) {
            $game = isset($games[$it['g']]) ? $games[$it['g']] : null;
            $map = $game && isset($game['maps'][$it['map']]) ? $game['maps'][$it['map']] : null;
            $it['place'] = $game ? $game['title'] . ($map && count($game['maps']) > 1 ? ' · ' . $map['name'] : '') : $it['g'];
            $it['href'] = $map ? $map['href'] : '/' . $it['g'] . '-map/';
        }
        unset($it);
        // проверка доступа — запрос к Яндексу, удачную помним час
        $mark = $private . '/yadisk.ok';
        $ok = is_file($mark) && time() - filemtime($mark) < 3600;
        if (!$ok && ($ok = $disk->ok())) @touch($mark);
        reply(array('items' => array_merge($items, suggest_items($db, $games)), 'disk' => $ok));
    }
    if (preg_match(SUGGEST_ID, post('id'))) suggest_review($db, $disk, $public, $games, $a);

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
        $webp = $row['final'] ? $blob : shot_webp($blob, $row['type'], shot_uid_box($row['g']));
        if ($webp === null) fail(500, 'convert', 'Не получилось сжать скриншот');
        $name = publish_shot($public, $row['g'], $webp);
        $old = array();
        $done = locked($db, function () use ($db, $row, $name, $games, &$old) {
            // заявку могли снять или метку заполнить из другой вкладки
            if (!q($db, 'SELECT 1 FROM queue WHERE id = ?', array($row['id']))->fetchColumn()) return false;
            if ($row['repl']) {
                // замена: снимок встаёт правкой автора вместо прежнего (данные карты не меняются), прежние принятые файлы и заявки метки не нужны
                if (!isset($games[$row['g']]['maps'][$row['map']])) return false;
                $f = basename($games[$row['g']]['maps'][$row['map']]['file']);
                $old = q($db, 'SELECT file FROM edits WHERE g = ? AND f = ? AND marker = ? AND file IS NOT NULL', array($row['g'], $f, $row['marker']))->fetchAll(PDO::FETCH_COLUMN);
                $old = array_merge($old, q($db, 'SELECT file FROM shots WHERE g = ? AND marker = ?', array($row['g'], $row['marker']))->fetchAll(PDO::FETCH_COLUMN));
                q($db, 'DELETE FROM shots WHERE g = ? AND marker = ?', array($row['g'], $row['marker']));
                q($db, 'INSERT OR IGNORE INTO edits (g, f, marker) VALUES (?, ?, ?)', array($row['g'], $f, $row['marker']));
                q($db, 'UPDATE edits SET file = ?, at = ? WHERE g = ? AND f = ? AND marker = ?', array($name, time(), $row['g'], $f, $row['marker']));
            } else {
                if (q($db, 'SELECT 1 FROM edits WHERE g = ? AND marker = ? AND file IS NOT NULL', array($row['g'], $row['marker']))->fetchColumn()) return false; // снимок поставил автор
                if (!q($db, 'INSERT OR IGNORE INTO shots VALUES (?, ?, ?, ?, ?)', array($row['g'], $row['marker'], $name, $row['uid'], time()))->rowCount()) return false;
            }
            drop($db, q($db, 'SELECT * FROM queue WHERE g = ? AND marker = ?', array($row['g'], $row['marker']))->fetchAll());
            return true;
        });
        if (!$done) { unpublish_shot($public, $row['g'], $name); fail(409, 'marker', $row['repl'] ? 'Эту метку уже обновили' : 'У этой метки уже есть принятый скриншот'); }
        publish_edits($db, $public, $row['g']);
        foreach ($old as $x) unpublish_shot($public, $row['g'], $x);
        sweep($db, $disk);
        reply(array('ok' => true, 'url' => SHOTS_URL . $row['g'] . '/' . $name, 'bytes' => strlen($webp)));
    }
    if ($a === 'reject' || $a === 'block') {
        locked($db, function () use ($db, $row, $a) {
            if ($a === 'reject') { drop($db, array($row)); return; }
            q($db, 'INSERT OR IGNORE INTO blocked VALUES (?, ?)', array($row['uid'], time()));
            drop($db, q($db, 'SELECT * FROM queue WHERE uid = ?', array($row['uid']))->fetchAll());
            suggest_drop($db, q($db, 'SELECT * FROM suggest WHERE uid = ?', array($row['uid']))->fetchAll());
        });
        sweep($db, $disk);
        reply(array('ok' => true));
    }
    fail(400, 'action', 'Неизвестное действие');
} catch (Exception $e) {
    error_log('shots.php: ' . $e->getMessage());
    fail(500, 'server', 'Ошибка сервера, попробуйте позже');
}
