#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

set -a
. ./.env
set +a

BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_DIR/mongo-${DB_NAME}-${TIMESTAMP}.archive.gz"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker exec aiot_mongodb mongodump \
  --username "$MONGO_ROOT_USERNAME" \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --db "$DB_NAME" \
  --archive --gzip --quiet > "$TARGET.partial"

mv "$TARGET.partial" "$TARGET"
chmod 600 "$TARGET"

find "$BACKUP_DIR" -name "mongo-*.archive.gz" -type f -mtime +"$RETENTION_DAYS" -delete

echo "Sao luu xong: $TARGET ($(du -h "$TARGET" | cut -f1))"
