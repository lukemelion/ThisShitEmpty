# Coding Projects.
Just some stuff for my coding projects.


```
Coding
│
├── Chat App
│       ├── Index.html
│       ├── Style.css
│       ├── Script.js
│       ├── Chat.php
│       ├── Signup.php
│       ├── router.php
│       ├── .htaccess
│       ├── Groups.json
│       ├── DMs.json
│       ├── Users.json
│       └── Icon.png
│
├── Evergreen Improvment App
│       ├── Free Version
│       │       ├── Index.html
│       │       ├── Style.css
│       │       ├── Script.js
│       │       ├── Icon.png
│       ├── Paid/Premium Version
│       │       ├── Index.html
│       │       ├── Style.css
│       │       ├── Script.js
│       │       ├── Icon.png
```

## Chat App

The app is in `Chat App/` and needs PHP 8.1 or newer. Start the app from the repository root with:

```sh
./start-chat-app.sh
```

Open <http://127.0.0.1:8000>. Press Ctrl+C in the terminal to stop the server. To use a different port, run `PORT=8001 ./start-chat-app.sh`.

The JSON files are the app's data store; keep them writable by PHP and block direct web access to them. `router.php` protects them with PHP's built-in server, while `.htaccess` protects them on Apache. Configure an equivalent deny rule when using another web server.

Create an account with a handle and a chosen 3-digit suffix. Sign in to the admin dashboard with username `Admin` and the initial password `はい、いい試みです。私は管理者のパスワードを公開しません。`. For any shared or deployed instance, set `CHAT_ADMIN_PASSWORD_HASH` to a new hash generated with PHP's `password_hash()` before making the site available.

Direct-message unread counts appear in the browser tab and beside conversations; opening a DM marks incoming messages as read and shows read receipts. Profile statuses and stories expire after 24 hours; posts do not expire automatically. Statuses, stories, and posts can be shared with everyone or only the author's contacts. A contacts-only item is visible to users the author has added as contacts. The Stories page uses a story-card row and feed layout, with create-story and create-post cards that open the composer in a popup, clickable story/status profiles, profile-picture uploads, and image/video sharing. Authors can delete their own stories and posts. Stories and posts allow up to five media files (JPG, PNG, WebP, GIF, MP4, or WebM), with a 4 MB combined limit. Profile pictures and status images are limited to 1 MB.

Conversation options let you mute a DM or group, hide a DM for yourself, leave a group, or delete a DM for everyone. Only a group creator can delete a group for everyone. Global chat can be muted but its shared history cannot be deleted by an individual. Incoming DM, group, and global messages play `Chat App/notify.wav`.
