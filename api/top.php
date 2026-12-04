<?php
// Самые отмечаемые метки: GET ?g=<игра>[&k=<ключ карты>][&n=50] → JSON [{k, id, n}, …] по убыванию.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
$g = isset($_GET['g']) ? $_GET['g'] : '';
$k = isset($_GET['k']) ? $_GET['k'] : '';
$n = isset($_GET['n']) ? max(1, min(500, (int)$_GET['n'])) : 50;
if (!preg_match('/^[a-z0-9-]{1,40}$/', $g) || ($k !== '' && !preg_match('/^[A-Za-z0-9_.:-]{1,80}$/', $k))) { http_response_code(400); echo '[]'; exit; }
$file = dirname(dirname(__DIR__)) . '/stats.sqlite';
if (!is_file($file)) { echo '[]'; exit; }
try {
    $db = new PDO('sqlite:' . $file);
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $sql = 'SELECT k, id, n FROM hits WHERE g = ?' . ($k !== '' ? ' AND k = ?' : '') . ' ORDER BY n DESC LIMIT ' . $n;
    $st = $db->prepare($sql);
    $st->execute($k !== '' ? array($g, $k) : array($g));
    $rows = $st->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) $r['n'] = (int)$r['n'];
    echo json_encode($rows);
} catch (Exception $e) {
    http_response_code(500); echo '[]';
}
