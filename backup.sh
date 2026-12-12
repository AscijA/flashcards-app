#!/usr/bin/env bash
# Daily consistent SQLite + uploads backup for Flashcards Web App
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/flashcards-app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/flashcards-backups}"
KEEP_DAYS="${KEEP_DAYS:-7}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# Safe online SQLite backup via Python stdlib (no locking issues under WAL)
python3 - "$APP_DIR/data/flashcards.db" "$STAGE/flashcards.db" <<'PY'
import sqlite3, sys
src_path, dst_path = sys.argv[1], sys.argv[2]
src = sqlite3.connect(src_path, timeout=30.0)
dst = sqlite3.connect(dst_path)
with dst:
    src.backup(dst)
dst.close()
src.close()
PY

if [ -d "$APP_DIR/data/uploads" ]; then
  cp -a "$APP_DIR/data/uploads" "$STAGE/uploads"
fi

ARCHIVE="$BACKUP_DIR/flashcards-backup-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$STAGE" .
chmod 600 "$ARCHIVE"

# Keep only last KEEP_DAYS days of backups
find "$BACKUP_DIR" -name 'flashcards-backup-*.tar.gz' -type f -mtime +"$KEEP_DAYS" -delete
echo "Backup created: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"
