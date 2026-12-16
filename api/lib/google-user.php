<?php
// Кто прислал запрос: проверка токена входа Firebase (Google) без сторонних библиотек.
// google_user($token, $cacheDir) → array(uid, email, name) или null, если токен чужой, просрочен или подделан.
// Открытые ключи Google кэшируются в $cacheDir на час. Совместимо с PHP 5.6 (Beget).
const FIREBASE_PROJECT = 'broskiplaymaps';

function google_user($token, $cacheDir) {
    $parts = explode('.', (string) $token);
    if (count($parts) !== 3 || strlen($token) > 8192) return null;
    $b64 = function ($s) { return base64_decode(strtr($s, '-_', '+/')); };
    $head = json_decode($b64($parts[0]), true);
    $data = json_decode($b64($parts[1]), true);
    if (!is_array($head) || !is_array($data) || !isset($head['alg'], $head['kid']) || $head['alg'] !== 'RS256' || !is_string($head['kid'])) return null;
    $keys = google_keys($cacheDir, $head['kid']);
    if (!isset($keys[$head['kid']])) return null;
    if (openssl_verify($parts[0] . '.' . $parts[1], $b64($parts[2]), $keys[$head['kid']], OPENSSL_ALGO_SHA256) !== 1) return null;

    $get = function ($k) use ($data) { return isset($data[$k]) ? $data[$k] : null; };
    $now = time();
    $fb = $get('firebase');
    if ($get('aud') !== FIREBASE_PROJECT || $get('iss') !== 'https://securetoken.google.com/' . FIREBASE_PROJECT) return null;
    if ((int) $get('exp') < $now - 30 || (int) $get('iat') > $now + 300) return null;
    if (!is_array($fb) || !isset($fb['sign_in_provider']) || $fb['sign_in_provider'] !== 'google.com' || $get('email_verified') !== true) return null;
    $uid = $get('sub');
    if (!is_string($uid) || !preg_match('/^[A-Za-z0-9_-]{1,128}$/', $uid)) return null;
    return array('uid' => $uid, 'email' => strtolower(trim((string) $get('email'))), 'name' => (string) $get('name'));
}

// Ключи меняются примерно раз в сутки: незнакомый kid — повод обновить кэш, но не чаще раза в минуту
function google_keys($cacheDir, $kid) {
    $file = $cacheDir . '/google-keys.json';
    $age = is_file($file) ? time() - filemtime($file) : PHP_INT_MAX;
    $keys = is_file($file) ? json_decode(file_get_contents($file), true) : null;
    if (is_array($keys) && ($age < 60 || ($age < 3600 && isset($keys[$kid])))) return $keys;
    $c = curl_init('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    curl_setopt_array($c, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10));
    $body = curl_exec($c);
    $ok = curl_getinfo($c, CURLINFO_HTTP_CODE) === 200;
    curl_close($c);
    $fresh = $ok ? json_decode($body, true) : null;
    if (!is_array($fresh) || !$fresh) return is_array($keys) && $age < 86400 ? $keys : array();
    file_put_contents($file, $body, LOCK_EX);
    return $fresh;
}
