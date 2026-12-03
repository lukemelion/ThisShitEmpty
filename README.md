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

The app is in `Chat App/` and needs PHP 8.1 or newer. For local development, run it from the repository root with:

```sh
php -S 127.0.0.1:8000 -t "Chat App" "Chat App/router.php"
```

Open <http://127.0.0.1:8000>. The JSON files are the app's data store; keep them writable by PHP and block direct web access to them. `router.php` protects them with PHP's built-in server, while `.htaccess` protects them on Apache. Configure an equivalent deny rule when using another web server.

Create an account with a handle and a chosen 3-digit suffix. Sign in to the admin dashboard with username `Admin` and the initial password `はい、いい試みです。私は管理者のパスワードを公開しません。`. For any shared or deployed instance, set `CHAT_ADMIN_PASSWORD_HASH` to a new hash generated with PHP's `password_hash()` before making the site available.

Direct-message unread counts appear in the browser tab and beside conversations; opening a DM marks incoming messages as read and shows read receipts. Stories support up to five uploaded or dragged-and-dropped images. Statuses support one image plus optional text. Images must be JPG, PNG, WebP, or GIF, up to 1 MB each.
