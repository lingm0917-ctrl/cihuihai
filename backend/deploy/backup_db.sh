#!/usr/bin/env bash
# WAL-safe hot backup for LexiQuest SQLite database with 14-day retention.
# Uses sqlite3 CLI if available, falling back seamlessly to Python's built-in
# sqlite3.Connection.backup() C-API so zero extra OS packages are required.
# Suggested cron (daily at 03:40):
#   40 3 * * * /var/www/lexiquest/backend/deploy/backup_db.sh >> /var/log/lexiquest-backup.log 2>&1

set -euo pipefail

DB_PATH="${DB_PATH:-/var/www/lexiquest/backend/data/lexiquest.db}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/lexiquest}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"

if [ ! -f "$DB_PATH" ]; then
  echo "[backup_db] ERROR: SQLite database not found at $DB_PATH" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

TMP_RAW="${BACKUP_DIR}/.lexiquest-${TIMESTAMP}.db.tmp"
FINAL_GZ="${BACKUP_DIR}/lexiquest-${TIMESTAMP}.db.gz"

trap 'rm -f "$TMP_RAW"' EXIT

# Online WAL-safe hot backup via SQLite's native backup API
if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$DB_PATH" ".timeout 15000" ".backup '$TMP_RAW'"
else
  python3 - "$DB_PATH" "$TMP_RAW" <<'PYEOF'
import sqlite3, sys
src_path, dst_path = sys.argv[1], sys.argv[2]
src = sqlite3.connect(src_path, timeout=15.0)
dst = sqlite3.connect(dst_path)
try:
    src.backup(dst)
finally:
    dst.close()
    src.close()
PYEOF
fi

gzip -9 -c "$TMP_RAW" > "${FINAL_GZ}.part"
mv "${FINAL_GZ}.part" "$FINAL_GZ"
rm -f "$TMP_RAW"

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'lexiquest-*.db.gz' -mtime +"$RETENTION_DAYS" -delete

echo "[backup_db] OK: wrote $(basename "$FINAL_GZ") ($(du -h "$FINAL_GZ" | cut -f1))"
