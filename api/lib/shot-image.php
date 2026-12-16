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
 * Готовый WebP для сайта: длинная сторона до 1920 px, q95, без скрытых данных (EXIF, геолокация); null — не вышло.
 * Сжимает GD: Imagick на Beget не слушается качества (75 и 95 — один и тот же файл) и теряет цветовой профиль.
 */
function shot_webp($blob, $type) {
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
        ob_start();
        $ok = imagewebp($gd, null, 95);
        $out = (string) ob_get_clean();
        imagedestroy($gd);
        return $ok && substr($out, 0, 4) === 'RIFF' && substr($out, 8, 4) === 'WEBP' ? $out : null;
    } catch (Exception $e) { return null; }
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
