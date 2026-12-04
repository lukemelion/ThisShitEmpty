<?php
declare(strict_types=1);

const ADMIN_PASSWORD_HASH = '$2y$12$6ZP0ZXeiJzuC/cYaP.qfVOWu/Pw6Jy3lKjT8PmhWdQz8.Bvj1UdN2';

ini_set('session.use_strict_mode', '1');
session_set_cookie_params([
    'httponly' => true,
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'samesite' => 'Strict',
    'path' => '/',
]);
session_start();
if (!isset($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function respond(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function data_store_path(string $filename): string
{
    if (!in_array($filename, ['Users.json', 'DMs.json', 'Groups.json'], true)) {
        throw new InvalidArgumentException('Unknown data store.');
    }
    $configuredDirectory = getenv('CHAT_DATA_DIR');
    $directory = is_string($configuredDirectory) && trim($configuredDirectory) !== ''
        ? (rtrim(trim($configuredDirectory), '/\\') ?: DIRECTORY_SEPARATOR)
        : __DIR__;
    if (!is_dir($directory) || !is_writable($directory)) {
        throw new RuntimeException('The configured chat data directory must exist and be writable by PHP.');
    }
    return $directory . DIRECTORY_SEPARATOR . $filename;
}

function read_store(string $filename, array $default): array
{
    $path = data_store_path($filename);
    $handle = fopen($path, 'c+');
    if ($handle === false) {
        throw new RuntimeException('Unable to open data store.');
    }
    try {
        if (!flock($handle, LOCK_SH)) {
            throw new RuntimeException('Unable to lock data store.');
        }
        $contents = stream_get_contents($handle);
        $decoded = $contents === false || trim($contents) === '' ? $default : json_decode($contents, true);
        flock($handle, LOCK_UN);
        if (!is_array($decoded)) {
            throw new RuntimeException('Data store contains invalid JSON.');
        }
        return $decoded;
    } finally {
        fclose($handle);
    }
}

function update_store(string $filename, array $default, callable $update): mixed
{
    $path = data_store_path($filename);
    $handle = fopen($path, 'c+');
    if ($handle === false) {
        throw new RuntimeException('Unable to open data store.');
    }
    try {
        if (!flock($handle, LOCK_EX)) {
            throw new RuntimeException('Unable to lock data store.');
        }
        rewind($handle);
        $contents = stream_get_contents($handle);
        $data = $contents === false || trim($contents) === '' ? $default : json_decode($contents, true);
        if (!is_array($data)) {
            throw new RuntimeException('Data store contains invalid JSON.');
        }
        $result = $update($data);
        $encoded = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            throw new RuntimeException('Unable to encode data store.');
        }
        rewind($handle);
        if (!ftruncate($handle, 0) || fwrite($handle, $encoded . PHP_EOL) === false) {
            throw new RuntimeException('Unable to write data store.');
        }
        fflush($handle);
        flock($handle, LOCK_UN);
        return $result;
    } finally {
        fclose($handle);
    }
}

function json_body(): array
{
    $body = json_decode(file_get_contents('php://input') ?: '', true);
    return is_array($body) ? $body : [];
}

function require_post(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        respond(['error' => 'Use POST for this action.'], 405);
    }
}

function require_csrf(): void
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || !hash_equals((string)$_SESSION['csrf'], $token)) {
        respond(['error' => 'Your session expired. Refresh and try again.'], 403);
    }
}

function public_user(array $user, bool $includeStatusImage = true, ?string $viewerId = null): array
{
    $statusExpiresAt = (string)($user['statusExpiresAt'] ?? '');
    $statusIsActive = $statusExpiresAt !== '' && strtotime($statusExpiresAt) > time();
    $statusVisibility = (string)($user['statusVisibility'] ?? 'public');
    $canViewStatus = $viewerId === null
        || $viewerId === (string)$user['id']
        || $statusVisibility === 'public'
        || ($statusVisibility === 'contacts' && in_array($viewerId, $user['contacts'] ?? [], true));
    $statusIsVisible = $statusIsActive && $canViewStatus;
    $public = [
        'id' => $user['id'],
        'username' => $user['username'],
        'displayName' => $user['displayName'],
        'status' => $statusIsVisible ? ($user['status'] ?? '') : '',
        'profileImage' => $user['profileImage'] ?? null,
        'hasStatus' => $statusIsVisible && (trim((string)($user['status'] ?? '')) !== '' || !empty($user['statusImage'])),
        'disabled' => (bool)($user['disabled'] ?? false),
    ];
    if ($includeStatusImage) {
        $public['statusImage'] = $statusIsVisible ? ($user['statusImage'] ?? null) : null;
    }
    if ($viewerId === null || $viewerId === (string)$user['id']) {
        $public['statusVisibility'] = $statusVisibility;
        $public['statusExpiresAt'] = $statusIsActive ? $statusExpiresAt : null;
    }
    return $public;
}

function find_user_by_id(array $users, string $id): ?array
{
    foreach ($users as $user) {
        if (($user['id'] ?? '') === $id) {
            return $user;
        }
    }
    return null;
}

function normalize_username(string $username): string
{
    return strtolower(ltrim(trim($username), '@'));
}

function admin_password_hash(): string
{
    $configured = getenv('CHAT_ADMIN_PASSWORD_HASH');
    return is_string($configured) && $configured !== '' ? $configured : ADMIN_PASSWORD_HASH;
}

function auth_dispatch(): void
{
    $action = $_GET['action'] ?? '';
    if ($action === 'session' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        if (($_SESSION['role'] ?? '') === 'admin') {
            respond(['user' => ['id' => 'admin', 'username' => 'admin', 'displayName' => 'Admin', 'status' => 'Administrator'], 'csrf' => $_SESSION['csrf'], 'admin' => true]);
        }
        $users = read_store('Users.json', ['users' => [], 'stories' => []]);
        $user = find_user_by_id($users['users'] ?? [], (string)($_SESSION['userId'] ?? ''));
        if ($user === null || !empty($user['disabled'])) {
            unset($_SESSION['userId'], $_SESSION['role']);
            respond(['user' => null, 'csrf' => $_SESSION['csrf']]);
        }
        respond(['user' => public_user($user), 'csrf' => $_SESSION['csrf'], 'admin' => false]);
    }
    require_post();
    require_csrf();
    $body = json_body();
    if ($action === 'logout') {
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond(['ok' => true]);
    }
    if ($action === 'login') {
        $username = normalize_username((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($username === 'admin' && password_verify($password, admin_password_hash())) {
            session_regenerate_id(true);
            $_SESSION['role'] = 'admin';
            unset($_SESSION['userId']);
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            respond(['user' => ['id' => 'admin', 'username' => 'admin', 'displayName' => 'Admin', 'status' => 'Administrator'], 'csrf' => $_SESSION['csrf'], 'admin' => true]);
        }
        $data = read_store('Users.json', ['users' => [], 'stories' => []]);
        foreach ($data['users'] ?? [] as $user) {
            if (($user['username'] ?? '') === $username && password_verify($password, (string)($user['passwordHash'] ?? ''))) {
                if (!empty($user['disabled'])) {
                    respond(['error' => 'This account has been disabled.'], 403);
                }
                session_regenerate_id(true);
                $_SESSION['userId'] = $user['id'];
                unset($_SESSION['role']);
                $_SESSION['csrf'] = bin2hex(random_bytes(32));
                respond(['user' => public_user($user), 'csrf' => $_SESSION['csrf'], 'admin' => false]);
            }
        }
        respond(['error' => 'That username and password do not match.'], 401);
    }
    if ($action === 'signup') {
        $name = trim((string)($body['displayName'] ?? ''));
        $base = normalize_username((string)($body['username'] ?? ''));
        $suffix = (string)($body['suffix'] ?? '');
        $password = (string)($body['password'] ?? '');
        if ($name === '' || strlen($name) > 40 || !preg_match('/^[a-z][a-z0-9._-]{0,24}$/', $base) || !preg_match('/^[0-9]{3}$/', $suffix)) {
            respond(['error' => 'Enter a display name, a valid handle, and exactly 3 digits.'], 422);
        }
        if (strlen($password) < 8 || strlen($password) > 200) {
            respond(['error' => 'Your password must be at least 8 characters.'], 422);
        }
        $username = $base . $suffix;
        if ($username === 'admin') {
            respond(['error' => 'That username is reserved.'], 422);
        }
        $user = [
            'id' => bin2hex(random_bytes(16)),
            'username' => $username,
            'displayName' => $name,
            'passwordHash' => password_hash($password, PASSWORD_DEFAULT),
            'status' => '',
            'contacts' => [],
            'blocked' => [],
            'disabled' => false,
            'createdAt' => gmdate(DATE_ATOM),
        ];
        $created = update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($user): bool {
            foreach ($data['users'] ?? [] as $existing) {
                if (($existing['username'] ?? '') === $user['username']) {
                    return false;
                }
            }
            $data['users'][] = $user;
            return true;
        });
        if (!$created) {
            respond(['error' => 'That username is already taken. Try another 3-digit number.'], 409);
        }
        session_regenerate_id(true);
        $_SESSION['userId'] = $user['id'];
        unset($_SESSION['role']);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond(['user' => public_user($user), 'csrf' => $_SESSION['csrf'], 'admin' => false], 201);
    }
    respond(['error' => 'Unknown authentication action.'], 404);
}

if (basename($_SERVER['SCRIPT_NAME'] ?? '') === 'Signup.php') {
    try {
        auth_dispatch();
    } catch (Throwable $error) {
        error_log($error->getMessage());
        respond(['error' => 'The authentication service could not complete your request.'], 500);
    }
}
