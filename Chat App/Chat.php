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

function conversation_is_muted(array $user, string $kind, string $id): bool
{
    return in_array($kind . ':' . $id, $user['mutedConversations'] ?? [], true);
}

function require_member(array $group, string $userId): void
{
    if (!in_array($userId, $group['members'] ?? [], true)) {
        respond(['error' => 'You are not a member of this group.'], 403);
    }
}

function can_view_audience(array $author, array $viewer, string $visibility): bool
{
    if (($author['id'] ?? '') === ($viewer['id'] ?? '')) {
        return true;
    }
    if ($visibility === 'public') {
        return true;
    }
    return $visibility === 'contacts'
        && in_array($viewer['id'] ?? '', $author['contacts'] ?? [], true);
}

function validate_visibility(mixed $visibility): string
{
    if (!is_string($visibility) || !in_array($visibility, ['public', 'contacts'], true)) {
        respond(['error' => 'Choose whether everyone or only your contacts can see this.'], 422);
    }
    return $visibility;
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
        if ($imageInfo === false || ($imageInfo['mime'] ?? '') !== 'image/' . $matches[1] || !in_array($imageInfo['mime'] ?? '', $allowedMimeTypes, true)
            || $imageInfo[0] > 8000 || $imageInfo[1] > 8000 || $imageInfo[0] * $imageInfo[1] > 40000000) {
            respond(['error' => 'One of the selected files is not a supported image.'], 422);
        }
        $validated[] = $image;
    }
    return $validated;
}

function validate_media(mixed $media, int $maxCount): array
{
    if (!is_array($media) || count($media) > $maxCount) {
        respond(['error' => "Choose no more than {$maxCount} media files."], 422);
    }

    $validated = [];
    $totalBytes = 0;
    foreach ($media as $item) {
        if (!is_array($item) || !in_array($item['type'] ?? null, ['image', 'video'], true) || !is_string($item['data'] ?? null)) {
            respond(['error' => 'Each upload must be an image or video file.'], 422);
        }
        $type = $item['type'];
        $pattern = $type === 'image'
            ? '~^data:image/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$~'
            : '~^data:video/(mp4|webm);base64,([A-Za-z0-9+/]+={0,2})$~';
        if (!preg_match($pattern, $item['data'], $matches)) {
            respond(['error' => $type === 'image' ? 'Images must be JPG, PNG, WebP, or GIF files.' : 'Videos must be MP4 or WebM files.'], 422);
        }
        $bytes = base64_decode($matches[2], true);
        $maxBytes = $type === 'image' ? 1024 * 1024 : 4 * 1024 * 1024;
        if ($bytes === false || strlen($bytes) > $maxBytes) {
            respond(['error' => $type === 'image' ? 'Each image must be 1 MB or smaller.' : 'Each video must be 4 MB or smaller.'], 422);
        }
        $totalBytes += strlen($bytes);
        if ($totalBytes > 4 * 1024 * 1024) {
            respond(['error' => 'The combined upload size cannot exceed 4 MB.'], 422);
        }
        if ($type === 'image') {
            $imageInfo = getimagesizefromstring($bytes);
            if ($imageInfo === false || ($imageInfo['mime'] ?? '') !== 'image/' . $matches[1]
                || $imageInfo[0] > 8000 || $imageInfo[1] > 8000 || $imageInfo[0] * $imageInfo[1] > 40000000) {
                respond(['error' => 'One of the selected files is not a supported image.'], 422);
            }
        } elseif (($matches[1] === 'mp4' && strpos(substr($bytes, 0, 32), 'ftyp') === false)
            || ($matches[1] === 'webm' && (!str_starts_with($bytes, "\x1A\x45\xDF\xA3") || strpos(substr($bytes, 0, 256), 'webm') === false))) {
            respond(['error' => 'One of the selected files is not a valid MP4 or WebM video.'], 422);
        }
        $validated[] = ['type' => $type, 'data' => $item['data']];
    }
    return $validated;
}

function decorate_user(array $user, array $stories, bool $includeStatusImage = false, ?array $viewer = null): array
{
    $public = public_user($user, $includeStatusImage, $viewer['id'] ?? null);
    $public['hasActiveStory'] = false;
    foreach ($stories as $story) {
        if (($story['userId'] ?? '') === $user['id']
            && strtotime((string)($story['expiresAt'] ?? '')) > time()
            && ($viewer === null || can_view_audience($user, $viewer, (string)($story['visibility'] ?? 'public')))) {
            $public['hasActiveStory'] = true;
            break;
        }
    }
    return $public;
}

function interaction_summary(array $item, string $actorId): array
{
    $reactionCounts = [];
    foreach ($item['reactions'] ?? [] as $reaction) {
        $reactionCounts[$reaction] = ($reactionCounts[$reaction] ?? 0) + 1;
    }
    return [
        'reactionCounts' => $reactionCounts,
        'myReaction' => $item['reactions'][$actorId] ?? '',
        'comments' => array_slice($item['comments'] ?? [], -50),
    ];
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
                $matches[] = decorate_user($person, $usersData['stories'] ?? [], false, $actor) + ['isContact' => $person['isContact']];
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
                    if ($participantId !== $actor['id'] && !in_array($participantId, $actor['hiddenDms'] ?? [], true)
                        && !in_array($participantId, $contactIds, true)) {
                        $contactIds[] = $participantId;
                    }
                }
            }
            $contacts = [];
            foreach ($contactIds as $contactId) {
                $person = find_user_by_id($users, $contactId);
                if ($person !== null && empty($person['disabled']) && !user_is_blocked($actor, $person)
                    && !in_array($contactId, $actor['hiddenDms'] ?? [], true)) {
                    $contacts[] = decorate_user($person, $usersData['stories'] ?? [], false, $actor) + [
                        'muted' => conversation_is_muted($actor, 'dm', $contactId),
                    ];
                }
            }
            respond(['contacts' => $contacts]);
        }
        if ($action === 'conversations') {
            $dmStore = read_store('DMs.json', ['chats' => []]);
            $conversations = [];
            foreach ($dmStore['chats'] ?? [] as $chat) {
                $participants = $chat['participants'] ?? [];
                if (!in_array($actor['id'], $participants, true) || empty($chat['messages'])) {
                    continue;
                }
                $otherId = null;
                foreach ($participants as $participantId) {
                    if ($participantId !== $actor['id']) {
                        $otherId = $participantId;
                        break;
                    }
                }
                if ($otherId === null || in_array($otherId, $actor['hiddenDms'] ?? [], true)) {
                    continue;
                }
                $person = find_user_by_id($users, $otherId);
                $latest = end($chat['messages']);
                $peerMessage = null;
                foreach (array_reverse($chat['messages']) as $message) {
                    if (($message['userId'] ?? '') === $otherId) {
                        $peerMessage = $message;
                        break;
                    }
                }
                if ($person !== null && (!empty($person['disabled']) || user_is_blocked($actor, $person))) {
                    continue;
                }
                $decoratedPerson = $person === null ? null : decorate_user($person, $usersData['stories'] ?? [], false, $actor);
                $conversations[] = [
                    'id' => $otherId,
                    'username' => $person['username'] ?? ($peerMessage['username'] ?? 'unknown'),
                    'displayName' => $person['displayName'] ?? ($peerMessage['displayName'] ?? $peerMessage['username'] ?? 'Former account'),
                    'profileImage' => $person['profileImage'] ?? null,
                    'hasStatus' => $decoratedPerson['hasStatus'] ?? false,
                    'hasActiveStory' => $decoratedPerson['hasActiveStory'] ?? false,
                    'available' => $person !== null,
                    'latestMessage' => (string)($latest['text'] ?? ''),
                    'updatedAt' => (string)($latest['createdAt'] ?? ''),
                    'muted' => conversation_is_muted($actor, 'dm', $otherId),
                ];
            }
            usort($conversations, static fn(array $first, array $second): int => strcmp($second['updatedAt'], $first['updatedAt']));
            respond(['conversations' => $conversations]);
        }
        if ($action === 'blocked_users') {
            $blocked = [];
            foreach ($actor['blocked'] ?? [] as $blockedId) {
                $person = find_user_by_id($users, $blockedId);
                if ($person !== null) {
                    $blocked[] = public_user($person, false, $actor['id']);
                }
            }
            respond(['users' => $blocked]);
        }
        if ($action === 'dm_history') {
            $otherId = (string)($_GET['userId'] ?? '');
            $other = find_user_by_id($users, $otherId);
            if ($other !== null && user_is_blocked($actor, $other)) {
                respond(['error' => 'This conversation is unavailable.'], 404);
            }
            $chatId = chat_id($actor['id'], $otherId);
            $messages = update_store('DMs.json', ['chats' => []], static function (array &$store) use ($chatId, $actor, $other, $otherId): array {
                $participants = $store['chats'][$chatId]['participants'] ?? [];
                if (!isset($store['chats'][$chatId]) || !in_array($actor['id'], $participants, true) || !in_array($otherId, $participants, true)) {
                    return [];
                }
                if ($other === null) {
                    return $store['chats'][$chatId]['messages'] ?? [];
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
            $groupStore = read_store('Groups.json', ['groups' => [], 'global' => []]);
            $counts = [];
            $notifications = [];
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
                if ($otherId === null || in_array($otherId, $actor['hiddenDms'] ?? [], true)) {
                    continue;
                }
                $other = find_user_by_id($users, $otherId);
                if ($other === null || !empty($other['disabled']) || user_is_blocked($actor, $other)) {
                    continue;
                }
                $latest = end($chat['messages']);
                if (is_array($latest) && ($latest['userId'] ?? '') !== $actor['id']) {
                    $notifications['dm:' . $otherId] = (string)($latest['id'] ?? $latest['createdAt'] ?? '');
                }
                foreach ($chat['messages'] ?? [] as $message) {
                    if (($message['userId'] ?? '') !== $actor['id']
                        && !in_array($actor['id'], $message['seenBy'] ?? [], true)) {
                        $counts[$otherId] = ($counts[$otherId] ?? 0) + 1;
                    }
                }
            }
            foreach ($groupStore['groups'] ?? [] as $group) {
                if (!in_array($actor['id'], $group['members'] ?? [], true)) {
                    continue;
                }
                $latest = end($group['messages']);
                if (is_array($latest) && ($latest['userId'] ?? '') !== $actor['id']) {
                    $notifications['group:' . $group['id']] = (string)($latest['id'] ?? $latest['createdAt'] ?? '');
                }
            }
            $latestGlobal = end($groupStore['global']);
            if (is_array($latestGlobal) && ($latestGlobal['userId'] ?? '') !== $actor['id']) {
                $notifications['global:global'] = (string)($latestGlobal['id'] ?? $latestGlobal['createdAt'] ?? '');
            }
            respond([
                'counts' => (object)$counts,
                'notifications' => (object)$notifications,
                'mutedConversations' => array_values($actor['mutedConversations'] ?? []),
            ]);
        }
        if ($action === 'groups') {
            $store = read_store('Groups.json', ['groups' => [], 'global' => []]);
            $groups = [];
            foreach ($store['groups'] ?? [] as $group) {
                if (in_array($actor['id'], $group['members'] ?? [], true)) {
                    $groups[] = [
                        'id' => $group['id'],
                        'name' => $group['name'],
                        'memberCount' => count($group['members'] ?? []),
                        'isOwner' => ($group['createdBy'] ?? '') === $actor['id'],
                        'muted' => conversation_is_muted($actor, 'group', (string)$group['id']),
                    ];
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
                    if ($author !== null && empty($author['disabled']) && !user_is_blocked($actor, $author)
                        && can_view_audience($author, $actor, (string)($story['visibility'] ?? 'public'))) {
                        $stories[] = ['id' => $story['id'], 'userId' => $author['id'], 'username' => $author['username'], 'displayName' => $author['displayName'], 'profileImage' => $author['profileImage'] ?? null, 'text' => $story['text'] ?? '', 'media' => $story['media'] ?? array_map(static fn(string $image): array => ['type' => 'image', 'data' => $image], $story['images'] ?? []), 'createdAt' => $story['createdAt']] + interaction_summary($story, $actor['id']);
                    }
                }
            }
            usort($stories, static fn(array $first, array $second): int => strcmp($second['createdAt'], $first['createdAt']));
            respond(['stories' => $stories]);
        }
        if ($action === 'feed') {
            $hiddenUserIds = [];
            foreach ($actor['blocked'] ?? [] as $blockedId) {
                $hiddenUserIds[] = $blockedId;
            }
            foreach ($users as $person) {
                if (in_array($actor['id'], $person['blocked'] ?? [], true)) {
                    $hiddenUserIds[] = $person['id'];
                }
            }
            $people = [];
            foreach ($users as $person) {
                if (!empty($person['disabled']) || in_array($person['id'], $hiddenUserIds, true)) {
                    continue;
                }
                $people[] = decorate_user($person, $usersData['stories'] ?? [], false, $actor);
            }
            $posts = [];
            foreach ($usersData['posts'] ?? [] as $post) {
                $author = find_user_by_id($users, (string)($post['userId'] ?? ''));
                if ($author !== null && empty($author['disabled']) && !in_array($author['id'], $hiddenUserIds, true)
                    && can_view_audience($author, $actor, (string)($post['visibility'] ?? 'public'))) {
                    $posts[] = ['id' => $post['id'], 'userId' => $author['id'], 'username' => $author['username'], 'displayName' => $author['displayName'], 'profileImage' => $author['profileImage'] ?? null, 'text' => $post['text'] ?? '', 'media' => $post['media'] ?? [], 'createdAt' => $post['createdAt']] + interaction_summary($post, $actor['id']);
                }
            }
            usort($posts, static fn(array $first, array $second): int => strcmp($second['createdAt'], $first['createdAt']));
            respond(['users' => $people, 'posts' => array_slice($posts, 0, 100)]);
        }
        if ($action === 'profile') {
            $person = find_user_by_id($users, (string)($_GET['userId'] ?? ''));
            if ($person === null || !empty($person['disabled']) || user_is_blocked($actor, $person)) {
                respond(['error' => 'This profile is unavailable.'], 404);
            }
            $activeStories = [];
            foreach ($usersData['stories'] ?? [] as $story) {
                if (($story['userId'] ?? '') === $person['id']
                    && strtotime((string)($story['expiresAt'] ?? '')) > time()
                    && can_view_audience($person, $actor, (string)($story['visibility'] ?? 'public'))) {
                    $activeStories[] = ['id' => $story['id'], 'text' => $story['text'] ?? '', 'media' => $story['media'] ?? array_map(static fn(string $image): array => ['type' => 'image', 'data' => $image], $story['images'] ?? []), 'createdAt' => $story['createdAt']] + interaction_summary($story, $actor['id']);
                }
            }
            $profilePosts = [];
            foreach ($usersData['posts'] ?? [] as $post) {
                if (($post['userId'] ?? '') === $person['id']
                    && can_view_audience($person, $actor, (string)($post['visibility'] ?? 'public'))) {
                    $profilePosts[] = ['id' => $post['id'], 'text' => $post['text'] ?? '', 'media' => $post['media'] ?? [], 'createdAt' => $post['createdAt']] + interaction_summary($post, $actor['id']);
                }
            }
            respond(['user' => decorate_user($person, $usersData['stories'] ?? [], true, $actor), 'stories' => $activeStories, 'posts' => $profilePosts]);
        }
        if ($action === 'admin_data') {
            require_admin($actor);
            $usersCount = count($users);
            $store = read_store('Groups.json', ['groups' => [], 'global' => []]);
            $dmStore = read_store('DMs.json', ['chats' => []]);
            respond([
                'stats' => ['users' => $usersCount, 'groups' => count($store['groups'] ?? []), 'conversations' => count($dmStore['chats'] ?? [])],
                'users' => array_map(static fn(array $person): array => public_user($person, false, $actor['id']) + ['createdAt' => $person['createdAt'] ?? ''], $users),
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
            $own['hiddenDms'] = array_values(array_filter(
                $own['hiddenDms'] ?? [],
                static fn(string $id): bool => $id !== $target['id']
            ));
            unset($user);
            return ['ok' => true, 'person' => public_user($target, true, $actor['id'])];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], 422);
        }
        respond($result);
    }
    if ($action === 'delete_conversation') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot manage conversations.'], 403);
        }
        $kind = (string)($body['kind'] ?? '');
        $id = (string)($body['id'] ?? '');
        $scope = (string)($body['scope'] ?? '');
        if ($id === '' || !in_array($kind, ['dm', 'group'], true) || !in_array($scope, ['me', 'everyone'], true)) {
            respond(['error' => 'Choose a valid conversation and delete option.'], 422);
        }
        if ($kind === 'dm') {
            if ($id === $actor['id']) {
                respond(['error' => 'You cannot delete a conversation with yourself.'], 422);
            }
            if ($scope === 'me') {
                update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $id): void {
                    foreach ($data['users'] as &$user) {
                        if (($user['id'] ?? '') === $actor['id']) {
                            $user['hiddenDms'] ??= [];
                            if (!in_array($id, $user['hiddenDms'], true)) {
                                $user['hiddenDms'][] = $id;
                            }
                            break;
                        }
                    }
                    unset($user);
                });
                respond(['ok' => true]);
            }
            $chatId = chat_id($actor['id'], $id);
            $deleted = update_store('DMs.json', ['chats' => []], static function (array &$store) use ($chatId, $actor, $id): bool {
                $chat = $store['chats'][$chatId] ?? null;
                if ($chat === null || !in_array($actor['id'], $chat['participants'] ?? [], true)
                    || !in_array($id, $chat['participants'] ?? [], true)) {
                    return false;
                }
                unset($store['chats'][$chatId]);
                return true;
            });
            if (!$deleted) {
                respond(['error' => 'This direct conversation was not found.'], 404);
            }
            update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $id): void {
                foreach ($data['users'] as &$user) {
                    if (($user['id'] ?? '') !== $actor['id'] && ($user['id'] ?? '') !== $id) {
                        continue;
                    }
                    $otherId = $user['id'] === $actor['id'] ? $id : $actor['id'];
                    $user['contacts'] = array_values(array_filter(
                        $user['contacts'] ?? [],
                        static fn(string $contactId): bool => $contactId !== $otherId
                    ));
                    $user['hiddenDms'] = array_values(array_filter(
                        $user['hiddenDms'] ?? [],
                        static fn(string $hiddenId): bool => $hiddenId !== $otherId
                    ));
                    $muteKey = 'dm:' . $otherId;
                    $user['mutedConversations'] = array_values(array_filter(
                        $user['mutedConversations'] ?? [],
                        static fn(string $key): bool => $key !== $muteKey
                    ));
                }
                unset($user);
            });
            respond(['ok' => true]);
        }

        if ($scope === 'me') {
            $left = update_store('Groups.json', ['groups' => [], 'global' => []], static function (array &$store) use ($actor, $id): bool {
                if (!isset($store['groups'][$id]) || !in_array($actor['id'], $store['groups'][$id]['members'] ?? [], true)) {
                    return false;
                }
                $store['groups'][$id]['members'] = array_values(array_filter(
                    $store['groups'][$id]['members'],
                    static fn(string $memberId): bool => $memberId !== $actor['id']
                ));
                return true;
            });
            if (!$left) {
                respond(['error' => 'You are not a member of this group.'], 404);
            }
            update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $id): void {
                $muteKey = 'group:' . $id;
                foreach ($data['users'] as &$user) {
                    if (($user['id'] ?? '') === $actor['id']) {
                        $user['mutedConversations'] = array_values(array_filter(
                            $user['mutedConversations'] ?? [],
                            static fn(string $key): bool => $key !== $muteKey
                        ));
                        break;
                    }
                }
                unset($user);
            });
            respond(['ok' => true]);
        }
        $deleted = update_store('Groups.json', ['groups' => [], 'global' => []], static function (array &$store) use ($actor, $id): bool {
            if (!isset($store['groups'][$id]) || ($store['groups'][$id]['createdBy'] ?? '') !== $actor['id']) {
                return false;
            }
            unset($store['groups'][$id]);
            return true;
        });
        if (!$deleted) {
            respond(['error' => 'Only the group creator can delete this group for everyone.'], 403);
        }
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($id): void {
            $muteKey = 'group:' . $id;
            foreach ($data['users'] as &$user) {
                $user['mutedConversations'] = array_values(array_filter(
                    $user['mutedConversations'] ?? [],
                    static fn(string $key): bool => $key !== $muteKey
                ));
            }
            unset($user);
        });
        respond(['ok' => true]);
    }
    if ($action === 'mute_conversation') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot mute conversations.'], 403);
        }
        $kind = (string)($body['kind'] ?? '');
        $id = (string)($body['id'] ?? '');
        $muted = ($body['muted'] ?? null) === true;
        if (!in_array($kind, ['dm', 'group', 'global'], true)
            || $id === ''
            || ($kind === 'global' && $id !== 'global')
            || ($kind === 'dm' && $id === $actor['id'])) {
            respond(['error' => 'Choose a valid conversation to mute.'], 422);
        }
        if ($kind === 'group') {
            $groups = read_store('Groups.json', ['groups' => []]);
            $group = $groups['groups'][$id] ?? null;
            if ($group === null || !in_array($actor['id'], $group['members'] ?? [], true)) {
                respond(['error' => 'You are not a member of this group.'], 403);
            }
        }
        $muteKey = $kind . ':' . $id;
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $muteKey, $muted): void {
            foreach ($data['users'] as &$user) {
                if (($user['id'] ?? '') !== $actor['id']) {
                    continue;
                }
                $user['mutedConversations'] ??= [];
                if ($muted && !in_array($muteKey, $user['mutedConversations'], true)) {
                    $user['mutedConversations'][] = $muteKey;
                } elseif (!$muted) {
                    $user['mutedConversations'] = array_values(array_filter(
                        $user['mutedConversations'],
                        static fn(string $key): bool => $key !== $muteKey
                    ));
                }
                break;
            }
            unset($user);
        });
        respond(['ok' => true, 'muted' => $muted]);
    }
    if ($action === 'send_dm') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot send direct messages.'], 403);
        }
        $target = find_user_by_id($users, (string)($body['userId'] ?? ''));
        $text = trim((string)($body['text'] ?? ''));
        if ($target === null || !empty($target['disabled']) || user_is_blocked($actor, $target)) {
            respond(['error' => 'This conversation is unavailable.'], 403);
        }
        $media = validate_media($body['media'] ?? [], 5);
        if (($text === '' && $media === []) || strlen($text) > 2000) {
            respond(['error' => 'Add message text or an image/video. Text can be up to 2000 characters.'], 422);
        }
        $message = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'username' => $actor['username'], 'displayName' => $actor['displayName'], 'text' => $text, 'media' => $media, 'seenBy' => [], 'createdAt' => gmdate(DATE_ATOM)];
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $target): void {
            foreach ($data['users'] as &$user) {
                if (($user['id'] ?? '') === $actor['id']) {
                    $user['hiddenDms'] = array_values(array_filter(
                        $user['hiddenDms'] ?? [],
                        static fn(string $id): bool => $id !== $target['id']
                    ));
                } elseif (($user['id'] ?? '') === $target['id']) {
                    $user['hiddenDms'] = array_values(array_filter(
                        $user['hiddenDms'] ?? [],
                        static fn(string $id): bool => $id !== $actor['id']
                    ));
                }
            }
            unset($user);
        });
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
        $media = validate_media($body['media'] ?? [], 5);
        if (($text === '' && $media === []) || strlen($text) > 2000) {
            respond(['error' => 'Add message text or an image/video. Text can be up to 2000 characters.'], 422);
        }
        $message = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'username' => $actor['username'], 'displayName' => $actor['displayName'], 'text' => $text, 'media' => $media, 'createdAt' => gmdate(DATE_ATOM)];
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
        $visibility = validate_visibility($body['visibility'] ?? 'public');
        $media = isset($body['media'])
            ? validate_media($body['media'], 5)
            : array_map(static fn(string $image): array => ['type' => 'image', 'data' => $image], validate_images($body['images'] ?? [], 5));
        if (strlen($text) > 280 || ($text === '' && $media === [])) {
            respond(['error' => 'Add story text or at least one image or video. Text can be up to 280 characters.'], 422);
        }
        $story = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'text' => $text, 'media' => $media, 'visibility' => $visibility, 'comments' => [], 'reactions' => [], 'createdAt' => gmdate(DATE_ATOM), 'expiresAt' => gmdate(DATE_ATOM, time() + 86400)];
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
        $visibility = validate_visibility($body['visibility'] ?? ($actor['statusVisibility'] ?? 'public'));
        if (strlen($status) > 80) {
            respond(['error' => 'Status must be 80 characters or fewer.'], 422);
        }
        $statusExpiresAt = $status !== '' || $statusImage !== null ? gmdate(DATE_ATOM, time() + 86400) : null;
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $status, $statusImage, $visibility, $statusExpiresAt): void {
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $user['status'] = $status;
                    $user['statusImage'] = $statusImage;
                    $user['statusVisibility'] = $visibility;
                    $user['statusExpiresAt'] = $statusExpiresAt;
                    break;
                }
            }
            unset($user);
        });
        $updated = find_user_by_id((read_store('Users.json', ['users' => []]))['users'] ?? [], $actor['id']);
        respond([
            'status' => $status,
            'statusImage' => $statusImage,
            'visibility' => $visibility,
            'statusExpiresAt' => $statusExpiresAt,
            'user' => $updated === null ? null : public_user($updated),
        ]);
    }
    if ($action === 'set_profile_image') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts do not have a profile picture.'], 403);
        }
        $profileImage = validate_images(isset($body['image']) && $body['image'] !== '' ? [$body['image']] : [], 1)[0] ?? null;
        update_store('Users.json', ['users' => [], 'stories' => []], static function (array &$data) use ($actor, $profileImage): void {
            foreach ($data['users'] as &$user) {
                if ($user['id'] === $actor['id']) {
                    $user['profileImage'] = $profileImage;
                    break;
                }
            }
            unset($user);
        });
        respond(['profileImage' => $profileImage]);
    }
    if ($action === 'create_post') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot create posts.'], 403);
        }
        $text = trim((string)($body['text'] ?? ''));
        $visibility = validate_visibility($body['visibility'] ?? 'public');
        $media = validate_media($body['media'] ?? [], 5);
        if (strlen($text) > 1000 || ($text === '' && $media === [])) {
            respond(['error' => 'Add post text or at least one image or video.'], 422);
        }
        $post = ['id' => bin2hex(random_bytes(12)), 'userId' => $actor['id'], 'text' => $text, 'media' => $media, 'visibility' => $visibility, 'comments' => [], 'reactions' => [], 'createdAt' => gmdate(DATE_ATOM)];
        update_store('Users.json', ['users' => [], 'stories' => [], 'posts' => []], static function (array &$data) use ($post): void {
            $data['posts'] ??= [];
            $data['posts'][] = $post;
        });
        respond(['post' => $post], 201);
    }
    if ($action === 'delete_content') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot delete posts or stories.'], 403);
        }
        $type = (string)($body['type'] ?? '');
        $targetId = (string)($body['targetId'] ?? '');
        if (!in_array($type, ['post', 'story'], true) || $targetId === '') {
            respond(['error' => 'Choose a valid post or story.'], 422);
        }
        $result = update_store('Users.json', ['users' => [], 'stories' => [], 'posts' => []], static function (array &$data) use ($type, $targetId, $actor): array {
            $collection = $type === 'post' ? 'posts' : 'stories';
            $data[$collection] ??= [];
            foreach ($data[$collection] as $index => $item) {
                if (($item['id'] ?? '') !== $targetId) {
                    continue;
                }
                if (($item['userId'] ?? '') !== $actor['id']) {
                    return ['ok' => false, 'status' => 403, 'error' => 'You can only delete your own posts and stories.'];
                }
                array_splice($data[$collection], $index, 1);
                return ['ok' => true];
            }
            return ['ok' => false, 'status' => 404, 'error' => 'Post or story not found.'];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], $result['status']);
        }
        respond(['deleted' => true, 'type' => $type]);
    }
    if ($action === 'react_content' || $action === 'comment_content') {
        if (!empty($actor['admin'])) {
            respond(['error' => 'Admin accounts cannot interact with posts or stories.'], 403);
        }
        $type = (string)($body['type'] ?? '');
        $targetId = (string)($body['targetId'] ?? '');
        if (!in_array($type, ['post', 'story'], true) || $targetId === '') {
            respond(['error' => 'Choose a valid post or story.'], 422);
        }
        $emoji = (string)($body['emoji'] ?? '');
        $text = trim((string)($body['text'] ?? ''));
        if ($action === 'react_content' && !in_array($emoji, ['👍', '❤️', '😂', '😮', '😢', '👏'], true)) {
            respond(['error' => 'Choose one of the available reactions.'], 422);
        }
        preg_match_all('/./us', $text, $characters);
        if ($action === 'comment_content' && ($text === '' || strlen($text) > 2000 || count($characters[0]) > 500)) {
            respond(['error' => 'Comments must be between 1 and 500 characters.'], 422);
        }
        $result = update_store('Users.json', ['users' => [], 'stories' => [], 'posts' => []], static function (array &$data) use ($action, $type, $targetId, $emoji, $text, $actor, $users): array {
            $collection = $type === 'post' ? 'posts' : 'stories';
            $data[$collection] ??= [];
            foreach ($data[$collection] as &$item) {
                if (($item['id'] ?? '') !== $targetId) {
                    continue;
                }
                if ($type === 'story' && strtotime((string)($item['expiresAt'] ?? '')) <= time()) {
                    unset($item);
                    return ['ok' => false, 'status' => 404, 'error' => 'This story has expired.'];
                }
                $author = find_user_by_id($users, (string)($item['userId'] ?? ''));
                if ($author === null || !empty($author['disabled']) || user_is_blocked($actor, $author)
                    || !can_view_audience($author, $actor, (string)($item['visibility'] ?? 'public'))) {
                    unset($item);
                    return ['ok' => false, 'status' => 404, 'error' => 'This post or story is unavailable.'];
                }
                $item['reactions'] ??= [];
                $item['comments'] ??= [];
                if ($action === 'react_content') {
                    if (($item['reactions'][$actor['id']] ?? '') === $emoji) {
                        unset($item['reactions'][$actor['id']]);
                    } else {
                        $item['reactions'][$actor['id']] = $emoji;
                    }
                } else {
                    $item['comments'] = array_slice($item['comments'], -499);
                    $item['comments'][] = [
                        'id' => bin2hex(random_bytes(12)),
                        'userId' => $actor['id'],
                        'username' => $actor['username'],
                        'displayName' => $actor['displayName'],
                        'text' => $text,
                        'createdAt' => gmdate(DATE_ATOM),
                    ];
                }
                $summary = interaction_summary($item, $actor['id']);
                unset($item);
                return ['ok' => true, 'interactions' => $summary];
            }
            unset($item);
            return ['ok' => false, 'status' => 404, 'error' => 'Post or story not found.'];
        });
        if (empty($result['ok'])) {
            respond(['error' => $result['error']], $result['status']);
        }
        respond(['interactions' => $result['interactions']]);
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
