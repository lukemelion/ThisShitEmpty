<?php
declare(strict_types=1);
require_once __DIR__ . '/Signup.php';

function require_user(): array
{
    if (($_SESSION['role'] ?? '') === 'admin') {
        return ['id' => 'admin', 'username' => 'admin', 'displayName' => 'Admin', 'status' => 'Administrator', 'contacts' => [], 'blocked' => [], 'admin' => true];
    }
    $data = read_store('Users.json', ['users' => [], 'stories' => []]);
    $user = find_user_by_id($data['users'] ?? [], (string)($_SESSION['userId'] ?? ''));
    if ($user === null || !empty($user['disabled'])) {
        respond(['error' => 'Please sign in to continue.'], 401);
    }
    $user['admin'] = false;
    return $user;
}

function user_is_blocked(array $first, array $second): bool
{
    return in_array($second['id'], $first['blocked'] ?? [], true)
        || in_array($first['id'], $second['blocked'] ?? [], true);
}

function find_username(array $users, string $username): ?array
{
    $username = normalize_username($username);
    foreach ($users as $user) {
        if (($user['username'] ?? '') === $username) {
            return $user;
        }
    }
    return null;
}

function chat_id(string $first, string $second): string
{
    $ids = [$first, $second];
    sort($ids, SORT_STRING);
    return 'dm_' . hash('sha256', implode(':', $ids));
}

function require_member(array $group, string $userId): void
{
    if (!in_array($userId, $group['members'] ?? [], true)) {
        respond(['error' => 'You are not a member of this group.'], 403);
    }
}

function require_admin(array $actor): void
{
    if (empty($actor['admin'])) {
        respond(['error' => 'Administrator access is required.'], 403);
    }
}

function validate_images(mixed $images, int $maxCount): array
{
    if (!is_array($images) || count($images) > $maxCount) {
        respond(['error' => "Choose no more than {$maxCount} images."], 422);
    }

    $allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    $validated = [];
    $totalBytes = 0;
    foreach ($images as $image) {
        if (!is_string($image) || !preg_match('~^data:image/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$~', $image, $matches)) {
            respond(['error' => 'Images must be JPG, PNG, WebP, or GIF files.'], 422);
        }
        $bytes = base64_decode($matches[2], true);
        if ($bytes === false || strlen($bytes) > 1024 * 1024) {
            respond(['error' => 'Each image must be 1 MB or smaller.'], 422);
        }
        $totalBytes += strlen($bytes);
        if ($totalBytes > 4 * 1024 * 1024) {
            respond(['error' => 'The combined image size cannot exceed 4 MB.'], 422);
        }
        $imageInfo = getimagesizefromstring($bytes);
        if ($imageInfo === false || !in_array($imageInfo['mime'] ?? '', $allowedMimeTypes, true)
            || $imageInfo[0] > 8000 || $imageInfo[1] > 8000 || $imageInfo[0] * $imageInfo[1] > 40000000) {
            respond(['error' => 'One of the selected files is not a supported image.'], 422);
        }
        $validated[] = $image;
    }
    return $validated;
}

function handle_chat_action(): void
{
    $action = (string)($_GET['action'] ?? '');
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if ($action === 'session') {
            auth_dispatch();
        }
        $actor = require_user();
        $usersData = read_store('Users.json', ['users' => [], 'stories' => []]);
        $users = $usersData['users'] ?? [];
        if ($action === 'users') {
            $query = normalize_username((string)($_GET['q'] ?? ''));
            $matches = [];
            foreach ($users as $person) {
                if ($person['id'] === $actor['id'] || !empty($person['disabled']) || user_is_blocked($actor, $person)) {
                    continue;
                }
                if ($query !== '' && !str_contains(normalize_username($person['username']), $query) && !str_contains(strtolower($person['displayName']), strtolower($query))) {
                    continue;
                }
                $person['isContact'] = in_array($person['id'], $actor['contacts'] ?? [], true);
                $matches[] = public_user($person) + ['isContact' => $person['isContact']];
            }
            respond(['users' => $matches]);
        }
        if ($action === 'contacts') {
            $contactIds = $actor['contacts'] ?? [];
            $dmStore = read_store('DMs.json', ['chats' => []]);
            foreach ($dmStore['chats'] ?? [] as $chat) {
                if (empty($chat['messages']) || !in_array($actor['id'], $chat['participants'] ?? [], true)) {
                    continue;
                }
                foreach ($chat['participants'] as $participantId) {
                    if ($participantId !== $actor['id'] && !in_array($participantId, $contactIds, true)) {
                        $contactIds[] = $participantId;
                    }
                }
            }
            $contacts = [];
            foreach ($contactIds as $contactId) {
                $person = find_user_by_id($users, $contactId);
                if ($person !== null && empty($person['disabled']) && !user_is_blocked($actor, $person)) {
                    $contacts[] = public_user($person);
                }
            }
            respond(['contacts' => $contacts]);
        }
        if ($action === 'blocked_users') {
            $blocked = [];
            foreach ($actor['blocked'] ?? [] as $blockedId) {
                $person = find_user_by_id($users, $blockedId);
                if ($person !== null) {
                    $blocked[] = public_user($person);
                }
            }
            respond(['users' => $blocked]);
        }
        if ($action === 'dm_history') {
            $other = find_user_by_id($users, (string)($_GET['userId'] ?? ''));
            if ($other === null || user_is_blocked($actor, $other)) {
                respond(['error' => 'This conversation is unavailable.'], 404);
            }
            $chatId = chat_id($actor['id'], $other['id']);
            $messages = update_store('DMs.json', ['chats' => []], static function (array &$store) use ($chatId, $actor): array {
                if (!isset($store['chats'][$chatId])) {
                    return [];
                }
                foreach ($store['chats'][$chatId]['messages'] as &$message) {
                    if (($message['userId'] ?? '') !== $actor['id']) {
                        $message['seenBy'] ??= [];
                        if (!in_array($actor['id'], $message['seenBy'], true)) {
                            $message['seenBy'][] = $actor['id'];
                        }
                    }
                }
                unset($message);
                return $store['chats'][$chatId]['messages'] ?? [];
            });
            respond(['messages' => $messages]);
        }
        if ($action === 'unread_counts') {
            $store = read_store('DMs.json', ['chats' => []]);
            $counts = [];
            foreach ($store['chats'] ?? [] as $chat) {
                $participants = $chat['participants'] ?? [];
                if (!in_array($actor['id'], $participants, true)) {
                    continue;
                }
                $otherId = null;
                foreach ($participants as $participantId) {
                    if ($participantId !== $actor['id']) {
                        $otherId = $participantId;
                        break;
                    }
                }
                if ($otherId === null) {
                    continue;
                }
                $other = find_user_by_id($users, $otherId);
                if ($other === null || !empty($other['disabled']) || user_is_blocked($actor, $other)) {
                    continue;
                }
                foreach ($chat['messages'] ?? [] as $message) {
                    if (($message['userId'] ?? '') !== $actor['id']
                        && !in_array($actor['id'], $message['seenBy'] ?? [], true)) {
                        $counts[$otherId] = ($counts[$otherId] ?? 0) + 1;
                    }
                }
            }
            respond(['counts' => (object)$counts]);
        }
        if ($action === 'groups') {
            $store = read_store('Groups.json', ['groups' => [], 'global' => []]);
            $groups = [];
            foreach ($store['groups'] ?? [] as $group) {
                if (in_array($actor['id'], $group['members'] ?? [], true)) {
                    $groups[] = ['id' => $group['id'], 'name' => $group['name'], 'memberCount' => count($group['members'] ?? [])];
                }
            }
            respond(['groups' => $groups]);
        }
        if ($action === 'group_history' || $action === 'global_history') {
            $store = read_store('Groups.json', ['groups' => [], 'global' => []]);
            if ($action === 'global_history') {
                respond(['messages' => array_slice($store['global'] ?? [], -200)]);
            }
            $group = $store['groups'][(string)($_GET['groupId'] ?? '')] ?? null;
            if ($group === null) {
                respond(['error' => 'Group not found.'], 404);
            }
            require_member($group, $actor['id']);
            respond(['messages' => array_slice($group['messages'] ?? [], -200)]);
        }
        if ($action === 'stories') {
            $now = time();
            $stories = [];
            foreach ($usersData['stories'] ?? [] as $story) {
                if (strtotime((string)($story['expiresAt'] ?? '')) > $now) {
                    $author = find_user_by_id($users, (string)$story['userId']);
                    if ($author !== null && empty($author['disabled']) && !user_is_blocked($actor, $author)) {
                        $stories[] = ['id' => $story['id'], 'userId' => $author['id'], 'username' => $author['username'], 'displayName' => $author['displayName'], 'text' => $story['text'] ?? '', 'images' => $story['images'] ?? [], 'createdAt' => $story['createdAt']];
                    }
                }
            }
            respond(['stories' => $stories]);
        }
        if ($action === 'admin_data') {
            require_admin($actor);
            $usersCount = count($users);
            $store = read_store('Groups.json', ['groups' => [], 'global' => []]);
            $dmStore = read_store('DMs.json', ['chats' => []]);
            respond([
                'stats' => ['users' => $usersCount, 'groups' => count($store['groups'] ?? []), 'conversations' => count($dmStore['chats'] ?? [])],
                'users' => array_map(static fn(array $person): array => public_user($person) + ['createdAt' => $person['createdAt'] ?? ''], $users),
            ]);
        }
        respond(['error' => 'Unknown action.'], 404);
    }

    require_post();
    require_csrf();
    $body = json_body();
    $actor = require_user();
    $users = (read_store('Users.json', ['users' => [], 'stories' => []]))['users'] ?? [];
    if ($action === 'logout') {
        auth_dispatch();
    }
    if ($action === 'add_contact') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot add contacts.'], 403);
        }
        $result = update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $body): array {
            $target = find_username($data['users'] ?? [], (string)($body['username'] ?? ''));
            if ($target === null || $target['id'] === $actor['id'] || !empty($target['disabled'])) {
                return ['ok' => false, 'error' => 'No active account was found for that username.'];
            }
            $own = null;
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $own = &$user;
                }
            }
            if ($own === null) {
                return ['ok' => false, 'error' => 'Your account could not be found.'];
            }
            if (user_is_blocked($own, $target)) {
                return ['ok' => false, 'error' => 'This contact is blocked. Unblock them first.'];
            }
            if (!in_array($target['id'], $own['contacts'] ?? [], true)) {
                $own['contacts'][] = $target['id'];
            }
            unset($user);
            return ['ok' => true, 'person' => public_user($target)];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], 422);
        }
        respond($result);
    }
    if ($action === 'send_dm') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot send direct messages.'], 403);
        }
        $target = find_user_by_id($users, (string)($body['userId'] ?? ''));
        $text = trim((string)($body['text'] ?? ''));
        if ($target === null || user_is_blocked($actor, $target)) {
            respond(['error' => 'This conversation is unavailable.'], 403);
        }
        if ($text === '' || strlen($text) > 2000) {
            respond(['error' => 'Messages must be between 1 and 2000 characters.'], 422);
        }
        $message = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'username' => $actor['username'], 'displayName' => $actor['displayName'], 'text' => $text, 'seenBy' => [], 'createdAt' => gmdate(DATE_ATOM)];
        update_store('DMs.json', ['chats' => []], static function (array &$store) use ($actor, $target, $message): void {
            $id = chat_id($actor['id'], $target['id']);
            $store['chats'][$id] ??= ['id' => $id, 'participants' => [$actor['id'], $target['id']], 'messages' => []];
            $store['chats'][$id]['messages'][] = $message;
        });
        respond(['message' => $message], 201);
    }
    if ($action === 'create_group') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot create groups.'], 403);
        }
        $name = trim((string)($body['name'] ?? ''));
        $memberNames = is_array($body['members'] ?? null) ? $body['members'] : [];
        if ($name === '' || strlen($name) > 50 || count($memberNames) < 1 || count($memberNames) > 49) {
            respond(['error' => 'Enter a group name and choose between 1 and 49 contacts.'], 422);
        }
        $memberIds = [$actor['id']];
        foreach ($memberNames as $username) {
            $person = find_username($users, (string)$username);
            if ($person === null || !in_array($person['id'], $actor['contacts'] ?? [], true) || user_is_blocked($actor, $person)) {
                respond(['error' => 'Groups can include only your active contacts.'], 422);
            }
            $memberIds[] = $person['id'];
        }
        $group = ['id' => bin2hex(random_bytes(12)), 'name' => $name, 'createdBy' => $actor['id'], 'members' => array_values(array_unique($memberIds)), 'messages' => [], 'createdAt' => gmdate(DATE_ATOM)];
        update_store('Groups.json', ['groups' => [], 'global' => []], static function (array &$store) use ($group): void {
            $store['groups'][$group['id']] = $group;
        });
        respond(['group' => ['id' => $group['id'], 'name' => $group['name'], 'memberCount' => count($group['members'])]], 201);
    }
    if ($action === 'send_group' || $action === 'send_global') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot send messages.'], 403);
        }
        $text = trim((string)($body['text'] ?? ''));
        if ($text === '' || strlen($text) > 2000) {
            respond(['error' => 'Messages must be between 1 and 2000 characters.'], 422);
        }
        $message = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'username' => $actor['username'], 'displayName' => $actor['displayName'], 'text' => $text, 'createdAt' => gmdate(DATE_ATOM)];
        $result = update_store('Groups.json', ['groups' => [], 'global' => []], static function (array &$store) use ($action, $body, $actor, $message): array {
            if ($action === 'send_global') {
                $store['global'][] = $message;
                return ['ok' => true];
            }
            $groupId = (string)($body['groupId'] ?? '');
            if (!isset($store['groups'][$groupId])) {
                return ['ok' => false, 'status' => 404, 'error' => 'Group not found.'];
            }
            if (!in_array($actor['id'], $store['groups'][$groupId]['members'] ?? [], true)) {
                return ['ok' => false, 'status' => 403, 'error' => 'You are not a member of this group.'];
            }
            $store['groups'][$groupId]['messages'][] = $message;
            return ['ok' => true];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], $result['status']);
        }
        respond(['message' => $message], 201);
    }
    if ($action === 'create_story') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot post stories.'], 403);
        }
        $text = trim((string)($body['text'] ?? ''));
        $images = validate_images($body['images'] ?? [], 5);
        if (strlen($text) > 280 || ($text === '' && $images === [])) {
            respond(['error' => 'Add story text or at least one image. Text can be up to 280 characters.'], 422);
        }
        $story = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'text' => $text, 'images' => $images, 'createdAt' => gmdate(DATE_ATOM), 'expiresAt' => gmdate(DATE_ATOM, time() + 86400)];
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($story): void {
            $data['stories'][] = $story;
        });
        respond(['story' => $story], 201);
    }
    if ($action === 'set_status') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts do not have a status.'], 403);
        }
        $status = trim((string)($body['status'] ?? ''));
        $statusImage = validate_images(isset($body['image']) && $body['image'] !== '' ? [$body['image']] : [], 1)[0] ?? null;
        if (strlen($status) > 80) {
            respond(['error' => 'Status must be 80 characters or fewer.'], 422);
        }
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $status, $statusImage): void {
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $user['status'] = $status;
                    $user['statusImage'] = $statusImage;
                    break;
                }
            }
            unset($user);
        });
        respond(['status' => $status, 'statusImage' => $statusImage]);
    }
    if ($action === 'block_user') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot block users.'], 403);
        }
        $targetId = (string)($body['userId'] ?? '');
        $result = update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $targetId): array {
            if ($targetId === $actor['id'] || find_user_by_id($data['users'] ?? [], $targetId) === null) {
                return ['ok' => false, 'error' => 'User not found.'];
            }
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $user['blocked'] ??= [];
                    if (!in_array($targetId, $user['blocked'], true)) {
                        $user['blocked'][] = $targetId;
                    }
                    $user['contacts'] = array_values(array_filter($user['contacts'] ?? [], static fn(string $id): bool => $id !== $targetId));
                }
                if ($user['id'] === $targetId) {
                    $user['contacts'] = array_values(array_filter($user['contacts'] ?? [], static fn(string $id): bool => $id !== $actor['id']));
                }
            }
            unset($user);
            return ['ok' => true];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], 404);
        }
        respond(['ok' => true]);
    }
    if ($action === 'unblock_user') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot unblock users.'], 403);
        }
        $targetId = (string)($body['userId'] ?? '');
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $targetId): void {
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $user['blocked'] = array_values(array_filter($user['blocked'] ?? [], static fn(string $id): bool => $id !== $targetId));
                }
            }
            unset($user);
        });
        respond(['ok' => true]);
    }
    if ($action === 'admin_toggle_user') {
        require_admin($actor);
        $targetId = (string)($body['userId'] ?? '');
        $result = update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($targetId): ?bool {
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $targetId) {
                    $user['disabled'] = empty($user['disabled']);
                    $disabled = $user['disabled'];
                    unset($user);
                    return $disabled;
                }
            }
            unset($user);
            return null;
        });
        if ($result === null) {
            respond(['error' => 'User not found.'], 404);
        }
        respond(['disabled' => $result]);
    }
    respond(['error' => 'Unknown action.'], 404);
}

try {
    handle_chat_action();
} catch (Throwable $error) {
    error_log($error->getMessage());
    respond(['error' => 'The chat service could not complete your request.'], 500);
}
