<?php
declare(strict_types=1);

$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$requestPath = is_string($requestPath) ? rawurldecode($requestPath) : '/';
if (preg_match('~/(?:Users|DMs|Groups)\.json$~i', $requestPath)) {
    http_response_code(404);
    exit;
}

$file = realpath(__DIR__ . $requestPath);
if ($file !== false && str_starts_with($file, __DIR__ . DIRECTORY_SEPARATOR) && is_file($file)) {
    return false;
}
if ($requestPath === '/') {
    require __DIR__ . '/Index.html';
    exit;
}
http_response_code(404);
