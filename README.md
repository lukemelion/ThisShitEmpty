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
│       ├── about.txt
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

The JSON files are the app's data store. For local development, they live beside the PHP files; `router.php` protects them with PHP's built-in server and `.htaccess` denies access on Apache. User-shared links in messages, posts, stories, statuses, and comments are rendered as safe clickable HTTP/HTTPS links and open in a new tab.

### Uploading to a PHP website

1. Use a host with PHP 8.1+ and HTTPS. Upload the PHP, HTML, CSS, JavaScript, `about.txt`, and static asset files from `Chat App/` to the site's document root (or a subdirectory). Do not put the JSON data files in the public document root. Keep PHP execution enabled for `Chat.php` and `Signup.php`.
2. Set `CHAT_DATA_DIR` in the PHP runtime to an existing writable directory **outside** the public document root. Copy `Users.json`, `DMs.json`, and `Groups.json` there if you need to preserve current accounts and conversations; do not leave public copies behind. The web server's PHP user must be able to read and write this directory; `750` for the directory and `640` for the JSON files are suitable starting permissions when ownership is configured correctly.
3. Set `CHAT_ADMIN_PASSWORD_HASH` in the PHP runtime to a password hash for a new, strong admin password. Generate a hash with `php -r 'echo password_hash("replace-with-a-new-password", PASSWORD_DEFAULT), PHP_EOL;'`, then configure the resulting hash as an environment variable in your host's PHP settings. Do not use the example password in production.
4. Verify that `CHAT_DATA_DIR` and `CHAT_ADMIN_PASSWORD_HASH` are available to PHP-FPM/Apache, that `https://your-site/Chat.php?action=session` returns JSON, and that direct requests for `Users.json`, `DMs.json`, and `Groups.json` return 403 or 404. Keep HTTPS enabled so login sessions and messages are protected in transit.

Apache's included `.htaccess` denies access to JSON, environment, log, backup, and SQL files; the host must allow `.htaccess` overrides. Nginx ignores `.htaccess`, so configure an equivalent deny rule in the server block, for example:

```nginx
location ~* \.(json|env|log|ini|bak|sql)$ {
    deny all;
}
```

Keep the data directory outside the web root even when using a deny rule. If your shared host cannot set environment variables, configure these variables in its PHP-FPM or hosting control panel; do not put production credentials in a publicly served file.

Create an account with a handle and a chosen 3-digit suffix. The original default admin password is for local setup only; replace it as above before making the site available.

Direct-message unread counts appear in the browser tab and beside conversations; opening a DM marks incoming messages as read and shows read receipts. Messages support text, images, and videos; each message can include up to five media files (JPG, PNG, WebP, GIF, MP4, or WebM) with a 4 MB combined limit. Profile statuses and stories expire after 24 hours; posts do not expire automatically. Statuses, stories, and posts can be shared with everyone or only the author's contacts. A contacts-only item is visible to users the author has added as contacts. The Stories page uses a story-card row and feed layout, with create-story and create-post cards that open the composer in a popup, clickable story/status profiles, profile-picture uploads, and image/video sharing. Authors can delete their own stories and posts. Stories and posts allow up to five media files (JPG, PNG, WebP, GIF, MP4, or WebM), with a 4 MB combined limit. Profile pictures and status images are limited to 1 MB. The About page displays the contents of `Chat App/about.txt`.

Conversation options let you mute a DM or group, hide a DM for yourself, leave a group, or delete a DM for everyone. Only a group creator can delete a group for everyone. Global chat can be muted but its shared history cannot be deleted by an individual. Incoming DM, group, and global messages play `Chat App/notify.wav`.
