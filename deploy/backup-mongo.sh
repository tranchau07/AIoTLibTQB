#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env khi chay backup-mongo.sh" >&2
  exit 1
fi

set -a
. ./.env
set +a

BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

LOCK_FILE="$BACKUP_DIR/.backup.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Backup dang chay o tien trinh khac, bo qua." >&2
  exit 1
fi

RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"
REQUIRE_ENCRYPTION="${BACKUP_REQUIRE_ENCRYPTION:-false}"
REQUIRE_OFFSITE="${BACKUP_REQUIRE_OFFSITE:-false}"
ALERT_WEBHOOK="${BACKUP_ALERT_WEBHOOK_URL:-}"
HEALTHCHECK_URL="${BACKUP_HEALTHCHECK_URL:-}"
AGE_PUBKEY="${BACKUP_AGE_PUBLIC_KEY:-}"
ENC_KEY="${BACKUP_ENCRYPTION_KEY:-}"
RCLONE_REMOTE="${BACKUP_RCLONE_REMOTE:-}"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env" >&2
  exit 1
fi

if [ -n "$AGE_PUBKEY" ] && ! command -v age >/dev/null 2>&1; then
  echo "BACKUP_AGE_PUBLIC_KEY da duoc cau hinh nhung thieu binary age trong PATH." >&2
  exit 1
fi

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/aiot-backup-XXXXXX")"
ARCHIVE_BASE="mongo-${DB_NAME}-${TIMESTAMP}.archive.gz"
DR_BASE="dr-bundle-${TIMESTAMP}.tar.gz"
PARTIAL_ARCHIVE="$WORK_DIR/$ARCHIVE_BASE.partial"

json_escape() {
  local RAW="$1"
  RAW="${RAW//\\/\\\\}"
  RAW="${RAW//\"/\\\"}"
  RAW="${RAW//$'\n'/\\n}"
  RAW="${RAW//$'\r'/\\r}"
  RAW="${RAW//$'\t'/\\t}"
  printf '%s' "$RAW"
}

notify_webhook() {
  local STATUS="$1"
  local MESSAGE="$2"
  if [ -n "$ALERT_WEBHOOK" ] && command -v curl >/dev/null 2>&1; then
    local PAYLOAD
    PAYLOAD="$(printf '{"service":"aiot-mongo-backup","status":"%s","db":"%s","timestamp":"%s","message":"%s"}' \
      "$(json_escape "$STATUS")" \
      "$(json_escape "$DB_NAME")" \
      "$(json_escape "$TIMESTAMP")" \
      "$(json_escape "$MESSAGE")")"
    curl -fsS -m 10 -X POST -H "Content-Type: application/json" -d "$PAYLOAD" "$ALERT_WEBHOOK" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  local EXIT_CODE=$?
  rm -rf "$WORK_DIR"
  if [ "$EXIT_CODE" -ne 0 ]; then
    notify_webhook "FAILED" "Backup failed with exit code ${EXIT_CODE}"
  fi
  exit "$EXIT_CODE"
}
trap cleanup EXIT

docker exec \
  -e MONGO_USER="$ROOT_USER" \
  -e MONGO_PWD="$ROOT_PASS" \
  -e MONGO_DB="$DB_NAME" \
  aiot_mongodb sh -c '
    set -eu
    umask 077
    CFG="$(mktemp /tmp/mdcfg.XXXXXX)"
    trap "rm -f \"$CFG\"" EXIT INT TERM
    ESCAPED_PWD="$(printf "%s" "$MONGO_PWD" | sed "s/\\\\/\\\\\\\\/g; s/\"/\\\\\"/g")"
    printf "password: \"%s\"\n" "$ESCAPED_PWD" > "$CFG"
    chmod 600 "$CFG"
    mongodump --username "$MONGO_USER" --config "$CFG" --authenticationDatabase admin --db "$MONGO_DB" --archive --gzip --quiet
  ' > "$PARTIAL_ARCHIVE"

gzip -t "$PARTIAL_ARCHIVE"
mv "$PARTIAL_ARCHIVE" "$WORK_DIR/$ARCHIVE_BASE"
chmod 600 "$WORK_DIR/$ARCHIVE_BASE"

DR_STAGE="$WORK_DIR/dr-stage"
mkdir -p "$DR_STAGE"
cp .env "$DR_STAGE/.env"
if [ -d deploy/certs/mqtt ]; then
  mkdir -p "$DR_STAGE/certs"
  cp -a deploy/certs/mqtt "$DR_STAGE/certs/mqtt"
fi
mkdir -p "$DR_STAGE/mosquitto"
if [ -f mosquitto/config/acl.conf ]; then
  cp mosquitto/config/acl.conf "$DR_STAGE/mosquitto/acl.conf"
fi
if docker ps --format '{{.Names}}' | grep -qx 'aiot_mosquitto'; then
  docker cp aiot_mosquitto:/mosquitto/data/password.txt "$DR_STAGE/mosquitto/password.txt" >/dev/null
fi
tar -czf "$WORK_DIR/$DR_BASE" -C "$DR_STAGE" .
gzip -t "$WORK_DIR/$DR_BASE"
chmod 600 "$WORK_DIR/$DR_BASE"

FINAL_FILES=()

encrypt_and_stage() {
  local SRC_FILE="$1"
  local BASE_NAME
  BASE_NAME="$(basename "$SRC_FILE")"
  local DEST_FILE=""

  if [ -n "$AGE_PUBKEY" ]; then
    DEST_FILE="$BACKUP_DIR/${BASE_NAME}.age"
    age -r "$AGE_PUBKEY" -o "${DEST_FILE}.partial" "$SRC_FILE"
    mv "${DEST_FILE}.partial" "$DEST_FILE"
    chmod 600 "$DEST_FILE"
    rm -f "$SRC_FILE"
  elif [ -n "$ENC_KEY" ]; then
    DEST_FILE="$BACKUP_DIR/${BASE_NAME}.enc"
    BACKUP_ENCRYPTION_KEY="$ENC_KEY" openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
      -in "$SRC_FILE" -out "${DEST_FILE}.partial" -pass env:BACKUP_ENCRYPTION_KEY
    mv "${DEST_FILE}.partial" "$DEST_FILE"
    chmod 600 "$DEST_FILE"
    rm -f "$SRC_FILE"
  else
    if [ "$REQUIRE_ENCRYPTION" = "true" ]; then
      echo "BACKUP_REQUIRE_ENCRYPTION=true nhung khong co BACKUP_AGE_PUBLIC_KEY hoac BACKUP_ENCRYPTION_KEY" >&2
      exit 1
    fi
    DEST_FILE="$BACKUP_DIR/${BASE_NAME}"
    mv "$SRC_FILE" "$DEST_FILE"
    chmod 600 "$DEST_FILE"
  fi

  (
    cd "$BACKUP_DIR"
    sha256sum "$(basename "$DEST_FILE")" > "$(basename "$DEST_FILE").sha256"
    chmod 600 "$(basename "$DEST_FILE").sha256"
  )
  FINAL_FILES+=("$DEST_FILE" "${DEST_FILE}.sha256")
}

encrypt_and_stage "$WORK_DIR/$ARCHIVE_BASE"
encrypt_and_stage "$WORK_DIR/$DR_BASE"

if [ -n "$RCLONE_REMOTE" ]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "Thieu rclone de dong bo off-site toi $RCLONE_REMOTE" >&2
    if [ "$REQUIRE_OFFSITE" = "true" ]; then
      exit 1
    fi
  else
    OFFSITE_OK=true
    for F in "${FINAL_FILES[@]}"; do
      if ! rclone copy "$F" "$RCLONE_REMOTE"; then
        OFFSITE_OK=false
      fi
    done
    if [ "$OFFSITE_OK" != "true" ] && [ "$REQUIRE_OFFSITE" = "true" ]; then
      echo "Dong bo off-site toi $RCLONE_REMOTE that bai" >&2
      exit 1
    fi
  fi
fi

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "mongo-*.archive.gz*" -o -name "dr-bundle-*.tar.gz*" -o -name "pre-restore-*.archive.gz*" \) -mtime +"$RETENTION_DAYS" -delete

if [ -n "$HEALTHCHECK_URL" ] && command -v curl >/dev/null 2>&1; then
  curl -fsS -m 10 "$HEALTHCHECK_URL" >/dev/null 2>&1 || true
fi

echo "Sao luu xong: ${FINAL_FILES[0]} ($(du -h "${FINAL_FILES[0]}" | cut -f1))"
