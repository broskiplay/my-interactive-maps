<?php
// Опубликованный снимок правок автора и принятых скриншотов — статические файлы, чтобы карты не обращались к PHP и SQLite.
// Пишут api/markers.php и api/shots.php после каждого изменения (publish_edits); база shots.sqlite остаётся источником, снимок
// всегда можно собрать заново: нет index.js — его создаст первый же GET к api/markers.php.
//   EDITS_URL/index.js   {"seq": n, "games": {"<игра>": n последнего изменения}, "deleted": {"<игра>/<файл>": [id, …]}}
//   EDITS_URL/<игра>.js  {"seq": n, "maps": {"<файл>": ответ edits(), "*": то же для карт без своих правок}, "shots": {"<id>": "<адрес webp>"}}
// Папка внутри assets/: выкладка сайта (rsync --delete) её не трогает. Имя .js, а не .json: .js на Beget отдаёт nginx сам
// (с ETag и ответом 304), а .json проходит через Apache. Внутри — чистый JSON. Совместимо с PHP 5.6.

const EDITS_URL = '/assets/user-assets/edits/';

/** Правки одной карты для клиента (js/marker-edits.js). */
function edits($db, $g, $f) {
    $out = array();
    foreach (q($db, 'SELECT * FROM edits WHERE g = ? AND f = ? ORDER BY marker', array($g, $f)) as $r) {
        $e = array();
        if ($r['title'] !== null) $e['title'] = $r['title'];
        if ($r['body'] !== null) $e['desc'] = $r['body'];
        if ($r['cat'] !== null) $e['cat'] = $r['cat'];
        if ($r['lvl'] !== null) $e['lvl'] = $r['lvl'];
        if ($r['a'] !== null) $e['pos'] = array((float) $r['a'], (float) $r['b']);
        if ($r['file'] !== null) $e['img'] = SHOTS_URL . $g . '/' . $r['file'];
        if ($r['deleted']) $e['deleted'] = true;
        if ($e) $out[$r['marker']] = $e;
    }
    $added = array();
    foreach (q($db, 'SELECT * FROM added WHERE g = ? AND f = ? ORDER BY at, marker', array($g, $f)) as $r) {
        $m = array('id' => $r['marker'], 'cat' => $r['cat'], 'title' => $r['title'], 'desc' => (string) $r['body'], 'pos' => array((float) $r['a'], (float) $r['b']));
        if ($r['lvl'] !== null) $m['lvl'] = $r['lvl'];
        if ($r['file'] !== null) $m['img'] = SHOTS_URL . $g . '/' . $r['file'];
        $added[] = $m;
    }
    $cats = array();
    foreach (q($db, 'SELECT * FROM cats WHERE g = ? ORDER BY at, key', array($g)) as $r)
        $cats[] = array('key' => $r['key'], 'name' => $r['name'], 'icon' => json_decode($r['icon'], true), 'color' => $r['color'], 'group' => $r['grp']);
    return array('rev' => md5(json_encode(array($out, $added, $cats))), 'edits' => (object) $out, 'added' => $added, 'cats' => $cats);
}
/** Снятые с сайта метки всех карт — для счётчиков прогресса. */
function deleted_markers($db) {
    $out = array();
    foreach (q($db, 'SELECT g, f, marker FROM edits WHERE deleted = 1 ORDER BY g, f, marker') as $r) $out[$r['g'] . '/' . $r['f']][] = $r['marker'];
    return (object) $out;
}
/** Опубликованный файл или null. */
function edits_file($public, $name) {
    $data = json_decode((string) @file_get_contents($public . EDITS_URL . $name . '.js'));
    return is_object($data) && isset($data->seq) ? $data : null;
}
function edits_write($public, $name, $data) {
    $file = $public . EDITS_URL . $name . '.js';
    $tmp = $file . '.' . bin2hex(openssl_random_pseudo_bytes(6)) . '.tmp';
    $text = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    clearstatcache();
    // ETag у nginx — время с точностью до секунды и размер: две правки за секунду не должны получить один ETag
    $at = is_file($file) ? max(time(), filemtime($file) + 1) : time();
    $ok = $text !== false && @file_put_contents($tmp, $text) === strlen($text) && @chmod($tmp, 0644) && @touch($tmp, $at) && @rename($tmp, $file); // @ — предупреждение PHP не должно попасть в JSON ответа
    if (!$ok) { @unlink($tmp); throw new Exception('не записан ' . $name . '.js'); }
}

/**
 * Обновить снимок игры $g (null — только если снимка ещё нет). Возвращает его номер seq: он всегда растёт, клиент не примет более старый.
 * Вызывать после записи в базу, вне locked(). Блокировка базы ставит одновременные публикации в очередь, поэтому последней всегда
 * остаётся самая свежая. Не получилось — index.js удаляется: карты возьмут правки у api/markers.php, он и попробует снова.
 */
function publish_edits($db, $public, $g) {
    try {
        return locked($db, function () use ($db, $public, $g) {
            $dir = $public . EDITS_URL;
            if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) throw new Exception('нет папки ' . $dir);
            $index = edits_file($public, 'index');
            if ($index && $g === null) return $index->seq;
            $seq = max((int) round(microtime(true) * 1000), $index ? $index->seq + 1 : 0);
            $list = $index ? array($g) : q($db, 'SELECT g FROM edits UNION SELECT g FROM added UNION SELECT g FROM cats UNION SELECT g FROM shots')->fetchAll(PDO::FETCH_COLUMN);
            $seqs = $index ? (array) $index->games : array();
            foreach ($list as $game) {
                $maps = array('*' => edits($db, $game, '*'));
                foreach (q($db, 'SELECT f FROM edits WHERE g = ? UNION SELECT f FROM added WHERE g = ?', array($game, $game))->fetchAll(PDO::FETCH_COLUMN) as $f) $maps[$f] = edits($db, $game, $f);
                $shots = array();
                foreach (q($db, 'SELECT marker, file FROM shots WHERE g = ? ORDER BY marker', array($game)) as $r) $shots[$r['marker']] = SHOTS_URL . $game . '/' . $r['file'];
                edits_write($public, $game, array('seq' => $seq, 'maps' => (object) $maps, 'shots' => (object) $shots));
                $seqs[$game] = $seq;
            }
            edits_write($public, 'index', array('seq' => $seq, 'games' => (object) $seqs, 'deleted' => deleted_markers($db))); // последним: к этому моменту файл игры уже новый
            return $seq;
        });
    } catch (Exception $e) {
        error_log('snapshot.php: ' . $e->getMessage());
        @unlink($public . EDITS_URL . 'index.js');
        return (int) round(microtime(true) * 1000);
    }
}
