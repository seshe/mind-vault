#!/bin/sh
# Ensure the SQLite database and encryption key are ready, then start Next.js.
set -eu

DB_PATH="/app/db/custom.db"
TEMPLATE_PATH="/app/db-template/custom.db"
MIGRATE_SCRIPT="/app/prisma/migrate.js"

mkdir -p /app/db

node -e '
const raw = (process.env.MINDVAULT_KEY || "").trim();
const hex = /^[0-9a-fA-F]{64}$/.test(raw);
let base64 = false;
try {
  const decoded = Buffer.from(raw, "base64");
  base64 = decoded.length === 32 && decoded.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "");
} catch {}
if (!hex && !base64) {
  console.error("[mindvault] MINDVAULT_KEY is missing or invalid. Run ./install.sh --docker.");
  process.exit(1);
}
'

if [ ! -f "$DB_PATH" ]; then
  echo "[mindvault] initializing database…"
  if [ -f "$TEMPLATE_PATH" ]; then
    cp "$TEMPLATE_PATH" "$DB_PATH"
  fi
fi

if [ ! -f "$MIGRATE_SCRIPT" ]; then
  echo "[mindvault] migration script is missing"
  exit 1
fi

node "$MIGRATE_SCRIPT"
echo "[mindvault] starting on http://${HOSTNAME:-127.0.0.1}:${PORT:-3000}"
exec "$@"
