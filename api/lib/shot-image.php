<?php
// Картинка игрока: проверка содержимого и сжатие по правилам сайта (WebP q95, до 1920 px). Совместимо с PHP 5.6.

/** Тип по содержимому файла (не по имени): png, jpeg, webp или null. Файл целиком декодируется — подделка не пройдёт. */
function shot_type($file) {
    $types = array('image/png' => 'png', 'image/jpeg' => 'jpeg', 'image/webp' => 'webp');
    $f = new finfo(FILEINFO_MIME_TYPE);
    $head = (string) file_get_contents($file, false, null, 0, 16);
    $mime = substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP' ? 'image/webp' : $f->file($file); // старый fileinfo не знает WebP
    if (!isset($types[$mime])) return null;
    $type = $types[$mime];
    try {
        $im = new Imagick();
        $im->pingImage($type . ':' . $file); // размеры — без распаковки: защита от «бомб»
        $w = $im->getImageWidth(); $h = $im->getImageHeight(); $n = $im->getNumberImages();
        $im->clear();
        if ($n !== 1 || $w < 320 || $h < 180 || $w * $h > 40000000) return null;
        $im->readImage($type . ':' . $file);
        $im->clear();
    } catch (Exception $e) { return null; }
    return $type;
}

/**
 * Готовый WebP для сайта: длинная сторона до 1920 px, q95, без скрытых данных (EXIF, геолокация), UID замазан, водяной знак; null — не вышло.
 * $uid — рамка UID: см. shot_uid_box(); null — не замазывать.
 * Сжимает GD: Imagick на Beget не слушается качества (75 и 95 — один и тот же файл) и теряет цветовой профиль.
 */
function shot_webp($blob, $type, $uid) {
    try {
        $im = new Imagick();
        $im->setFormat($type);
        $im->readImageBlob($blob, 'shot.' . $type);
        shot_upright($im);
        $icc = $im->getImageProfiles('icc', true);
        if (!empty($icc['icc'])) $im->profileImage('icc', base64_decode(SRGB_ICC)); // Display P3 с iPhone и Mac → sRGB
        elseif ($im->getImageColorspace() === Imagick::COLORSPACE_CMYK) $im->transformImageColorspace(Imagick::COLORSPACE_SRGB);
        if ($im->getImageAlphaChannel()) { $im->setImageBackgroundColor('#000'); $im->setImageAlphaChannel(11); } // 11 — ALPHACHANNEL_REMOVE
        $k = 1920 / max($im->getImageWidth(), $im->getImageHeight());
        if ($k < 1) $im->resizeImage(max(1, round($im->getImageWidth() * $k)), max(1, round($im->getImageHeight() * $k)), Imagick::FILTER_LANCZOS, 1);
        $im->stripImage();
        $im->setImageDepth(8);
        $im->setFormat('png');       // оба: иначе getImageBlob() отдаёт исходный формат
        $im->setImageFormat('png');
        $im->setImageCompressionQuality(10); // PNG здесь только передаёт точки в GD — сжимаем быстро
        $gd = imagecreatefromstring($im->getImageBlob());
        $im->clear();
        if (!$gd) return null;
        imagepalettetotruecolor($gd); // снимок в серых тонах приходит палитрой, а WebP её не принимает
        if ($uid) shot_hide($gd, $uid);
        if (!shot_watermark($gd)) return null; // без знака не публикуем
        ob_start();
        $ok = imagewebp($gd, null, 95);
        $out = (string) ob_get_clean();
        imagedestroy($gd);
        return $ok && substr($out, 0, 4) === 'RIFF' && substr($out, 8, 4) === 'WEBP' ? $out : null;
    } catch (Exception $e) { return null; }
}

/**
 * Где на снимке UID игрока. Без точки — обычное место игры (сейчас известно только у Silver Palace: слева внизу), null — в игре UID нет.
 * $point «x,y» — середина UID в долях кадра, её показал автор на картинке; none — замазывать не нужно.
 */
function shot_uid_box($g, $point = '') {
    if ($point === 'none') return null;
    if (preg_match('~^(0(?:\.\d+)?|1),(0(?:\.\d+)?|1)$~', $point, $p)) return array('x' => (float) $p[1], 'y' => (float) $p[2]);
    return $g === 'silver-palace' ? array('corner' => true) : null;
}

/** Замазать UID: цифры уничтожаются усреднением (пять цветов на всю рамку), а не размытием. */
function shot_hide($gd, $box) {
    $W = imagesx($gd); $H = imagesy($gd);
    $s = min($W / 1920, $H / 1080); // масштаб интерфейса игры; рамка на 1920×1080 — x 34…194, от низа 38…0
    if (isset($box['corner'])) {
        // на экране шире 16:9 игра сдвигает UID вправо, насколько — зависит от экрана: закрываем весь возможный промежуток
        $x1 = 34 * $s; $x2 = 194 * $s + max(0, $W - 1920 * $s) / 2; $y1 = $H - 38 * $s; $y2 = $H;
    } else {
        $x1 = $box['x'] * $W - 90 * $s; $x2 = $x1 + 180 * $s; $y1 = $box['y'] * $H - 20 * $s; $y2 = $y1 + 40 * $s;
    }
    $x1 = max(0, (int) floor($x1)); $y1 = max(0, (int) floor($y1)); $x2 = min($W, (int) ceil($x2)); $y2 = min($H, (int) ceil($y2));
    $w = $x2 - $x1; $h = $y2 - $y1;
    if ($w < 2 || $h < 2) return;
    $n = 5;
    $avg = array_fill(0, $n, array(0, 0, 0, 0));
    for ($x = 0; $x < $w; $x++) for ($y = 0; $y < $h; $y++) {
        $c = imagecolorat($gd, $x1 + $x, $y1 + $y); $i = (int) ($x * $n / $w);
        $avg[$i][0] += $c >> 16 & 255; $avg[$i][1] += $c >> 8 & 255; $avg[$i][2] += $c & 255; $avg[$i][3]++;
    }
    foreach ($avg as &$v) $v = array($v[0] / max(1, $v[3]), $v[1] / max(1, $v[3]), $v[2] / max(1, $v[3]));
    unset($v);
    $soft = max(1, 5 * $s);
    for ($x = 0; $x < $w; $x++) {
        $t = min($n - 1, max(0, ($x + .5) * $n / $w - .5)); $i = min($n - 2, (int) $t); $t -= $i;
        for ($y = 0; $y < $h; $y++) {
            // край рамки мягкий; у края самого снимка растушёвки нет
            $d = min($x1 ? $x : $w, $x2 < $W ? $w - 1 - $x : $w, $y1 ? $y : $h, $y2 < $H ? $h - 1 - $y : $h);
            $k = min(1, $d / $soft);
            $c = imagecolorat($gd, $x1 + $x, $y1 + $y); $rgb = 0;
            foreach (array(16, 8, 0) as $j => $shift) {
                $v = $avg[$i][$j] * (1 - $t) + $avg[$i + 1][$j] * $t;
                $rgb |= (int) round(($c >> $shift & 255) * (1 - $k) + $v * $k) << $shift;
            }
            imagesetpixel($gd, $x1 + $x, $y1 + $y, $rgb);
        }
    }
}

/** Водяной знак: watermark.png — готовый слой 1920×1920 (broskiplay.ru и аватарка по диагонали), берём его середину. */
function shot_watermark($gd) {
    $mark = imagecreatefrompng(__DIR__ . '/watermark.png');
    if (!$mark) return false;
    $W = imagesx($gd); $H = imagesy($gd);
    $k = min(1, max($W, $H) / 1920); // маленький снимок — знак той же доли кадра
    imagealphablending($gd, true);
    $ok = imagecopyresampled($gd, $mark, 0, 0, (int) ((1920 - $W / $k) / 2), (int) ((1920 - $H / $k) / 2), $W, $H, (int) ($W / $k), (int) ($H / $k));
    imagedestroy($mark);
    return $ok;
}

function shot_upright($im) {
    $o = $im->getImageOrientation();
    if (in_array($o, array(2, 5, 4, 7), true)) $im->flopImage();
    $turn = array(3 => 180, 4 => 180, 6 => 90, 7 => 90, 5 => 270, 8 => 270);
    if (isset($turn[$o])) $im->rotateImage('#000', $turn[$o]);
    $im->setImagePage(0, 0, 0, 0);
    $im->setImageOrientation(Imagick::ORIENTATION_TOPLEFT);
}

// Стандартный профиль sRGB (LittleCMS)
const SRGB_ICC = 'AAACTGxjbXMEQAAAbW50clJHQiBYWVogB+oADAAQAAsAEQALYWNzcEFQUEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAA2Y3BydAAAAUAAAABMd3RwdAAAAYwAAAAUY2hhZAAAAaAAAAAsclhZWgAAAcwAAAAUYlhZWgAAAeAAAAAUZ1hZWgAAAfQAAAAUclRSQwAAAggAAAAgZ1RSQwAAAggAAAAgYlRSQwAAAggAAAAgY2hybQAAAigAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAaAAAAHABzAFIARwBCACAAYgB1AGkAbAB0AC0AaQBuAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADAAAAAcAE4AbwAgAGMAbwBwAHkAcgBpAGcAaAB0ACwAIAB1AHMAZQAgAGYAcgBlAGUAbAB5WFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsNYWVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c';
