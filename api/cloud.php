<?php
// Облачный прогресс вошедших — основное хранилище (резервная копия — Firestore; клиент — js/cloud-store.js).
// Документы те же, что в Firestore: users/{uid}/{mapProgress|customMarkers}/{id}; uid берётся только из токена.
//   POST a=get token docs=[["mapProgress","sk_main"], …]                 → {"docs": {"mapProgress/sk_main": {"data": {…}, "at": мс} | null}}
//   POST a=set token ops=[{"c": "mapProgress", "i": "sk_main", "m": 0|1, "d": {…}}, …] → {"at": мс}
// m=1 — слияние как у Firestore set(…, {merge: true}): вложенные объекты сливаются, прочее заменяется.
// Метки в d: {"__bp": "ts"} — время сервера (мс), {"__bp": "del"} — удалить поле при слиянии.
// База ~/broskiplay.ru/cloud.sqlite (вне public_html). Совместимо с PHP 5.6 и SQLite 3.19.
require __DIR__ . '/lib/google-user.php';

const MAX_DOC = 524288;    // 512 КБ JSON на документ (у Firestore предел 1 МБ)
const MAX_READ = 100;      // документов за один запрос чтения
const MAX_WRITE = 60;      // документов за одну запись
const MAX_DOCS = 3000;     // документов на аккаунт

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply($data, $code = 200) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail($code, $error) { reply(array('error' => $error), $code); }
function post($k) { return isset($_POST[$k]) && is_string($_POST[$k]) ? $_POST[$k] : ''; }
function now_ms() { return (int) round(microtime(true) * 1000); }
function doc_key($c, $i) {
    if (!is_string($c) || !is_string($i) || ($c !== 'mapProgress' && $c !== 'customMarkers')) return null;
    return preg_match('/^[A-Za-z0-9_-]{1,100}$/', $i) ? $c . '/' . $i : null;
}
function is_mark($v, $kind) { return is_object($v) && count(get_object_vars($v)) === 1 && isset($v->__bp) && $v->__bp === $kind; }

// метки времени → время сервера; метки удаления в полной записи просто выпадают
function resolve($v, $at) {
    if (is_mark($v, 'ts')) return $at;
    if (is_object($v)) {
        $o = new stdClass();
        foreach (get_object_vars($v) as $k => $x) if (!is_mark($x, 'del')) $o->$k = resolve($x, $at);
        return $o;
    }
    if (is_array($v)) { foreach ($v as $k => $x) $v[$k] = resolve($x, $at); return $v; }
    return $v;
}
function merge_into($base, $patch, $at) {
    $o = is_object($base) ? clone $base : new stdClass();
    foreach (get_object_vars($patch) as $k => $x) {
        if (is_mark($x, 'del')) { unset($o->$k); continue; }
        $o->$k = is_object($x) && !is_mark($x, 'ts') && isset($o->$k) && is_object($o->$k) ? merge_into($o->$k, $x, $at) : resolve($x, $at);
    }
    return $o;
}

function db($private) {
    $db = new PDO('sqlite:' . $private . '/cloud.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->exec('PRAGMA journal_mode = WAL');
    $db->exec('CREATE TABLE IF NOT EXISTS docs (uid TEXT NOT NULL, k TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (uid, k))');
    return $db;
}
function q($db, $sql, $args = array()) { $s = $db->prepare($sql); $s->execute($args); return $s; }

$private = dirname(dirname(__DIR__));
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'method');
    $user = google_user(post('token'), $private);
    if (!$user) fail(401, 'auth');
    $uid = $user['uid'];
    $db = db($private);
    $a = post('a');

    if ($a === 'get') {
        $list = json_decode(post('docs'));
        if (!is_array($list) || !$list || count($list) > MAX_READ) fail(400, 'docs');
        $out = array();
        $get = $db->prepare('SELECT data, at FROM docs WHERE uid = ? AND k = ?');
        foreach ($list as $d) {
            $k = is_array($d) && count($d) === 2 ? doc_key($d[0], $d[1]) : null;
            if (!$k) fail(400, 'doc');
            $get->execute(array($uid, $k));
            $r = $get->fetch();
            $get->closeCursor();
            $out[$k] = $r ? array('data' => json_decode($r['data']), 'at' => (int) $r['at']) : null;
        }
        reply(array('docs' => (object) $out));
    }

    if ($a === 'set') {
        $ops = json_decode(post('ops'));
        if (!is_array($ops) || !$ops || count($ops) > MAX_WRITE) fail(400, 'ops');
        $at = now_ms();
        $db->exec('BEGIN IMMEDIATE');
        $get = $db->prepare('SELECT data FROM docs WHERE uid = ? AND k = ?');
        $put = $db->prepare('INSERT OR REPLACE INTO docs (uid, k, data, at) VALUES (?, ?, ?, ?)');
        $count = (int) q($db, 'SELECT COUNT(*) FROM docs WHERE uid = ?', array($uid))->fetchColumn();
        foreach ($ops as $op) {
            $k = is_object($op) && isset($op->c, $op->i) ? doc_key($op->c, $op->i) : null;
            if (!$k || !isset($op->d) || !is_object($op->d)) { $db->exec('ROLLBACK'); fail(400, 'op'); }
            $get->execute(array($uid, $k));
            $old = $get->fetchColumn();
            $get->closeCursor();
            if ($old === false && ++$count > MAX_DOCS) { $db->exec('ROLLBACK'); fail(413, 'docs'); }
            $doc = !empty($op->m) && $old !== false ? merge_into(json_decode($old), $op->d, $at) : resolve($op->d, $at);
            $json = json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($json === false || strlen($json) > MAX_DOC) { $db->exec('ROLLBACK'); fail(413, 'size'); }
            $put->execute(array($uid, $k, $json, $at));
        }
        $db->exec('COMMIT');
        reply(array('at' => $at));
    }
    fail(400, 'action');
} catch (Exception $e) {
    error_log('cloud.php: ' . $e->getMessage());
    fail(500, 'server');
}
