<?php
// Предложения новых меток от игроков: приём (a=suggest в api/shots.php) и разбор автором на /reports/ (очередь, снимок, принять, отклонить).
// Принятое становится обычной меткой автора «bp-…» (таблица added, как a=add в api/markers.php). Схема: web/ARCHITECTURE.md §7. Совместимо с PHP 5.6.
// Нужны lib/shots.php, lib/added.php, lib/shot-image.php и lib/yadisk.php.

const SUGGEST_USER_DAY = 5;       // предложений в сутки (по Москве) от одного игрока
const SUGGEST_USER_OPEN = 10;     // и не больше стольких одновременно на проверке
const SUGGEST_GAME_DAY = 300;     // предложений в сутки на одну игру от всех игроков
const SUGGEST_ID = '~^m[0-9a-f]{22}$~';

function suggest_path($row) { return 'queue/' . $row['g'] . '/' . $row['id'] . '.webp'; }

/** Убрать предложения; скриншоты попадают в trash и удаляются с Диска в sweep(). Вызывать внутри locked(). */
function suggest_drop($db, $rows) {
    foreach ($rows as $r) {
        if ($r['shot']) q($db, 'INSERT OR IGNORE INTO trash VALUES (?)', array(suggest_path($r)));
        q($db, 'DELETE FROM suggest WHERE id = ?', array($r['id']));
    }
}
function suggest_count($db) { return (int) q($db, 'SELECT COUNT(*) FROM suggest WHERE ready = 1')->fetchColumn(); }

/** Игрок присылает предложение. Поля как у a=add в api/markers.php (title, desc, a1, b1, cat | cat_name, cat_group, cat_color, cat_icon, lvl), плюс f, ok=1, cat_label и lvl_label (подписи выбранных категории и уровня) и file (необязательно). */
function suggest_send($db, $disk, $games, $g, $uid) {
    $f = post('f');
    $map = null;
    foreach ($games[$g]['maps'] as $id => $info) if (basename($info['file']) === $f) $map = (string) $id;
    if ($map === null) fail(404, 'map', 'Этой карты нет в списке');
    if (post('ok') !== '1') fail(400, 'consent', 'Нужно разрешение на публикацию');
    $title = need_text('title', MAX_TITLE, 'Название');
    $desc = need_desc();
    $pos = need_pos();
    $cat = cat_spec();
    $label = clean_text(post('cat_label'));
    $label = $label === null ? '' : mb_substr($label, 0, MAX_NAME, 'UTF-8');
    $lvl = lvl_spec();
    $lvlLabel = clean_text(post('lvl_label'));
    $lvlLabel = $lvlLabel === null ? '' : mb_substr($lvlLabel, 0, MAX_NAME + 40, 'UTF-8');
    $shot = isset($_FILES['file']);
    if ($shot) list($tmp, $type) = uploaded_shot();

    $id = 'm' . bin2hex(openssl_random_pseudo_bytes(11));
    $day = (new DateTime('now', new DateTimeZone('Europe/Moscow')))->format('Y-m-d');
    $keys = array('sug-user/' . $uid, 'sug-game/' . $g);
    $row = array('id' => $id, 'g' => $g, 'shot' => $shot ? 1 : 0);
    // место в лимитах и в очереди занимаем до загрузки, при неудаче — возвращаем
    $no = locked($db, function () use ($db, $row, $f, $map, $uid, $title, $desc, $pos, $cat, $label, $lvl, $lvlLabel, $day, $keys) {
        suggest_drop($db, q($db, 'SELECT * FROM suggest WHERE ready = 0 AND at < ?', array(time() - 900))->fetchAll()); // оборванные загрузки
        if ((int) q($db, 'SELECT COUNT(*) FROM suggest WHERE uid = ?', array($uid))->fetchColumn() >= SUGGEST_USER_OPEN) return array(429, 'open', 'У вас уже ' . SUGGEST_USER_OPEN . ' предложений на проверке — дождитесь решения');
        $n = function ($key) use ($db, $day) { return (int) q($db, 'SELECT n FROM days WHERE g = ? AND day = ?', array($key, $day))->fetchColumn(); };
        if ($n($keys[0]) >= SUGGEST_USER_DAY) return array(429, 'limit', 'На сегодня вы отправили максимум предложений — попробуйте завтра');
        if ($n($keys[1]) >= SUGGEST_GAME_DAY) return array(429, 'limit', 'На сегодня приём предложений для этой игры закончен, попробуйте завтра');
        foreach ($keys as $key) {
            q($db, 'INSERT OR IGNORE INTO days (g, day) VALUES (?, ?)', array($key, $day));
            q($db, 'UPDATE days SET n = n + 1 WHERE g = ? AND day = ?', array($key, $day));
        }
        q($db, 'INSERT INTO suggest (id, g, f, map, uid, title, body, a, b, cat, cat_label, cat_name, cat_group, cat_color, cat_icon, shot, ready, at, lvl, lvl_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            array($row['id'], $row['g'], $f, $map, $uid, $title, $desc, $pos[0], $pos[1], isset($cat['cat']) ? $cat['cat'] : '', isset($cat['cat']) ? $label : '',
                isset($cat['name']) ? $cat['name'] : '', isset($cat['group']) ? $cat['group'] : '', isset($cat['color']) ? $cat['color'] : '',
                isset($cat['icon']) ? json_encode($cat['icon']) : '', $row['shot'], $row['shot'] ? 0 : 1, time(), $lvl, $lvl === null ? '' : $lvlLabel));
        return null;
    });
    if ($no) fail($no[0], $no[1], $no[2]);
    if (!$shot) reply(array('ok' => true));

    ignore_user_abort(true);
    // UID замазываем и знак ставим сразу: на Диск и на проверку исходник с личными данными не попадает
    $webp = shot_webp(file_get_contents($tmp), $type, shot_uid_box($g));
    $saved = $webp !== null && file_put_contents($tmp, $webp) === strlen($webp) && $disk->put(suggest_path($row), $tmp);
    if (!$saved) {
        locked($db, function () use ($db, $row, $day, $keys) {
            suggest_drop($db, array($row));
            foreach ($keys as $key) q($db, 'UPDATE days SET n = n - 1 WHERE g = ? AND day = ? AND n > 0', array($key, $day));
        });
        if ($webp === null) fail(500, 'convert', 'Не получилось обработать скриншот, попробуйте другой файл');
        fail(502, 'disk', 'Не удалось сохранить скриншот, попробуйте позже');
    }
    // пока файл грузился, предложение могли снять: автор заблокировал игрока
    if (!q($db, 'UPDATE suggest SET ready = 1 WHERE id = ?', array($id))->rowCount()) {
        q($db, 'INSERT OR IGNORE INTO trash VALUES (?)', array(suggest_path($row)));
        sweep($db, $disk);
        fail(409, 'gone', 'Предложение больше не нужно');
    }
    reply(array('ok' => true));
}

/** Предложения на проверке — для общего списка очереди (a=queue в api/shots.php). */
function suggest_items($db, $games) {
    $out = array();
    foreach (q($db, 'SELECT * FROM suggest WHERE ready = 1 ORDER BY g, map, at')->fetchAll() as $r) {
        $game = isset($games[$r['g']]) ? $games[$r['g']] : null;
        $map = $game && isset($game['maps'][$r['map']]) ? $game['maps'][$r['map']] : null;
        $out[] = array(
            'id' => $r['id'], 'kind' => 'marker', 'g' => $r['g'], 'map' => $r['map'], 'f' => $r['f'], 'uid' => $r['uid'], 'at' => (int) $r['at'],
            'title' => $r['title'], 'desc' => (string) $r['body'], 'a' => (float) $r['a'], 'b' => (float) $r['b'],
            'lvl' => (string) $r['lvl'], 'lvl_label' => (string) $r['lvl_label'], 'cat' => $r['cat'], 'cat_label' => $r['cat_label'], 'cat_name' => $r['cat_name'], 'cat_group' => $r['cat_group'], 'cat_color' => $r['cat_color'],
            'cat_icon' => $r['cat_icon'] === '' ? null : json_decode($r['cat_icon'], true), 'shot' => (bool) $r['shot'],
            'place' => $game ? $game['title'] . ($map && count($game['maps']) > 1 ? ' · ' . $map['name'] : '') : $r['g'],
            'href' => $map ? $map['href'] : '/' . $r['g'] . '-map/'
        );
    }
    return $out;
}

/**
 * Решение автора по предложению (id начинается с «m»): image, accept, reject, block. Всегда заканчивается ответом.
 * accept: поля как у a=add (автор мог поправить название, описание, место, категорию), метка получает id «bp-…».
 */
function suggest_review($db, $disk, $public, $games, $a) {
    $row = q($db, 'SELECT * FROM suggest WHERE id = ? AND ready = 1', array(post('id')))->fetch();
    if (!$row) fail(404, 'gone', 'Этого предложения уже нет в очереди');

    if ($a === 'image') {
        $blob = $row['shot'] ? $disk->get(suggest_path($row)) : null;
        if ($blob === null) fail(502, 'disk', 'Файл не загрузился с Яндекс Диска');
        header('Content-Type: image/webp');
        header('Content-Length: ' . strlen($blob));
        echo $blob;
        exit;
    }
    if ($a === 'accept') {
        if (!isset($games[$row['g']]['maps'][$row['map']])) fail(404, 'map', 'Этой карты уже нет в списке');
        $title = need_text('title', MAX_TITLE, 'Название');
        $desc = need_desc();
        $pos = need_pos();
        $lvl = lvl_spec();
        cat_spec(); // ошибки категории и уровня — до того, как файл попадёт в открытую папку
        $name = null;
        if ($row['shot']) {
            $blob = $disk->get(suggest_path($row));
            if ($blob === null) fail(502, 'disk', 'Файл не загрузился с Яндекс Диска');
            $name = publish_shot($public, $row['g'], $blob); // снимок уже готов: WebP, UID замазан, водяной знак стоит
        }
        try {
            $id = locked($db, function () use ($db, $row, $title, $desc, $pos, $name, $lvl) {
                if (!q($db, 'SELECT 1 FROM suggest WHERE id = ?', array($row['id']))->fetchColumn()) return null; // предложение сняли из другой вкладки
                $id = insert_added($db, $row['g'], $row['f'], $title, $desc, $pos, $name, $lvl);
                suggest_drop($db, array($row));
                return $id;
            });
        } catch (Exception $e) { if ($name) unpublish_shot($public, $row['g'], $name); throw $e; }
        if ($id === null) { if ($name) unpublish_shot($public, $row['g'], $name); fail(409, 'gone', 'Это предложение уже разобрано'); }
        publish_edits($db, $public, $row['g']);
        sweep($db, $disk);
        reply(array('ok' => true, 'marker' => $id));
    }
    if ($a === 'reject' || $a === 'block') {
        locked($db, function () use ($db, $row, $a) {
            if ($a === 'reject') { suggest_drop($db, array($row)); return; }
            q($db, 'INSERT OR IGNORE INTO blocked VALUES (?, ?)', array($row['uid'], time()));
            suggest_drop($db, q($db, 'SELECT * FROM suggest WHERE uid = ?', array($row['uid']))->fetchAll());
            drop($db, q($db, 'SELECT * FROM queue WHERE uid = ?', array($row['uid']))->fetchAll());
        });
        sweep($db, $disk);
        reply(array('ok' => true));
    }
    fail(400, 'action', 'Неизвестное действие');
}
