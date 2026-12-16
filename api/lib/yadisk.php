<?php
// Папка приложения «BroskiPlay Screenshots» на Яндекс Диске: положить, забрать, удалить файл.
// Пути — от папки приложения («queue/silver-palace/ab12.png»); ко всему остальному Диску у токена доступа нет.
// Связь с API изредка обрывается, поэтому каждый запрос при сбое повторяется. Только HTTP/1.1: по HTTP/2 хранилище Яндекса
// обрывает скачивание («stream 0 was not closed cleanly»). Совместимо с PHP 5.6.
class YaDisk {
    const API = 'https://cloud-api.yandex.net/v1/disk/resources';
    private $token;

    function __construct($tokenFile) {
        $this->token = is_readable($tokenFile) ? trim(file_get_contents($tokenFile)) : '';
    }

    /** Доступ есть: токен на месте и не истёк. */
    function ok() {
        $r = $this->api('GET', '', array('path' => 'app:/', 'fields' => 'type'));
        return $r['code'] === 200;
    }

    function put($path, $file) {
        $r = $this->api('GET', '/upload', array('path' => 'app:/' . $path, 'overwrite' => 'true'));
        if ($r['code'] === 409) { // папки этой игры ещё нет
            $this->api('PUT', '', array('path' => 'app:/' . dirname($path)));
            $r = $this->api('GET', '/upload', array('path' => 'app:/' . $path, 'overwrite' => 'true'));
        }
        if ($r['code'] !== 200 || empty($r['json']['href'])) return false;
        $up = $this->retry(function () use ($r, $file) {
            $f = fopen($file, 'rb');
            $res = $this->request($r['json']['href'], array(CURLOPT_UPLOAD => true, CURLOPT_INFILE => $f, CURLOPT_INFILESIZE => filesize($file), CURLOPT_TIMEOUT => 90));
            fclose($f);
            return $res;
        });
        return $up['code'] === 201 || $up['code'] === 202;
    }

    /** Содержимое файла или null. */
    function get($path) {
        $r = $this->api('GET', '/download', array('path' => 'app:/' . $path));
        if ($r['code'] !== 200 || empty($r['json']['href'])) return null;
        $d = $this->retry(function () use ($r) {
            return $this->request($r['json']['href'], array(CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 5, CURLOPT_TIMEOUT => 90));
        });
        return $d['code'] === 200 && $d['body'] !== '' ? $d['body'] : null;
    }

    /** Удалить насовсем, мимо корзины. Файла уже нет — тоже успех. */
    function delete($path) {
        $r = $this->api('DELETE', '', array('path' => 'app:/' . $path, 'permanently' => 'true'));
        return in_array($r['code'], array(202, 204, 404), true);
    }

    private function api($method, $res, $query) {
        if ($this->token === '') return array('code' => 401, 'body' => '', 'json' => null);
        $r = $this->retry(function () use ($method, $res, $query) {
            return $this->request(self::API . $res . '?' . http_build_query($query), array(
                CURLOPT_CUSTOMREQUEST => $method, CURLOPT_TIMEOUT => 20, CURLOPT_HTTPHEADER => array('Authorization: OAuth ' . $this->token)
            ));
        });
        $r['json'] = json_decode($r['body'], true);
        return $r;
    }

    private function retry($fn) {
        for ($i = 0; ; $i++) {
            $r = $fn();
            $temporary = $r['code'] === 0 || $r['code'] === 423 || $r['code'] === 429 || $r['code'] >= 500;
            if (!$temporary || $i >= 2) return $r;
            usleep(500000 * ($i + 1));
        }
    }

    private function request($url, $options) {
        $c = curl_init($url);
        curl_setopt_array($c, $options + array(CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 8));
        $body = curl_exec($c);
        $code = $body === false ? 0 : (int) curl_getinfo($c, CURLINFO_HTTP_CODE);
        curl_close($c);
        return array('code' => $code, 'body' => (string) $body);
    }
}
