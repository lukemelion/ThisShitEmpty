#!/bin/sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP_DIR="$ROOT_DIR/Chat App"
PORT=${PORT:-8000}

if ! command -v php >/dev/null 2>&1; then
  printf '%s\n' "PHP is required to run the chat app." >&2
  exit 1
fi

case "$PORT" in
  ''|*[!0-9]*)
    printf '%s\n' "PORT must be a number." >&2
    exit 2
    ;;
esac

printf 'Starting Ping at http://127.0.0.1:%s (press Ctrl+C to stop)\n' "$PORT"
exec php -S "127.0.0.1:$PORT" -t "$APP_DIR" "$APP_DIR/router.php"
