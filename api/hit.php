<?php
// Анонимный счётчик «популярные метки»: карта присылает id меток, которые посетитель только что отметил найденными.
// Хранится только «игра / ключ карты / id метки → сколько раз отметили». IP, cookie и время не сохраняются.
// POST g=<папка игры без -map>&k=<ключ прогресса карты>&ids=<id1,id2,…>. База — ../../stats.sqlite (вне public_html).
header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); exit; }
$g = isset($_POST['g']) ? $_POST['g'] : '';
$k = isset($_POST['k']) ? $_POST['k'] : '';
$ids = isset($_POST['ids']) ? explode(',', $_POST['ids']) : array();
// игра — только существующая папка карты; ключ и id — короткие строки без мусора
if (!preg_match('/^[a-z0-9-]{1,40}$/', $g) || !is_dir(__DIR__ . "/../$g-map")
    || !preg_match('/^[A-Za-z0-9_.:-]{1,80}$/', $k) || count($ids) < 1 || count($ids) > 50) { http_response_code(400); exit; }
try {
    $db = new PDO('sqlite:' . dirname(dirname(__DIR__)) . '/stats.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec('CREATE TABLE IF NOT EXISTS hits (g TEXT, k TEXT, id TEXT, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (g, k, id))');
    $ins = $db->prepare('INSERT OR IGNORE INTO hits (g, k, id) VALUES (?, ?, ?)');
    $upd = $db->prepare('UPDATE hits SET n = n + 1 WHERE g = ? AND k = ? AND id = ?');
    $db->beginTransaction();
    foreach (array_unique($ids) as $id) {
        if (!preg_match('/^[A-Za-z0-9_.:-]{1,64}$/', $id)) continue;
        $ins->execute(array($g, $k, $id));
        $upd->execute(array($g, $k, $id));
    }
    $db->commit();
    http_response_code(204);
} catch (Exception $e) {
    http_response_code(500);
}
