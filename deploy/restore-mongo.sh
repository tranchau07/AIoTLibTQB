#!/usr/bin/env bash
set -euo pipefail
umask 077

AUTO_YES=false
RAW_INPUT=""
for ARG in "$@"; do
  if [ "$ARG" = "--yes" ] || [ "$ARG" = "-y" ]; then
    AUTO_YES=true
  elif [ -z "$RAW_INPUT" ]; then
    RAW_INPUT="$ARG"
  fi
done

if [ -z "$RAW_INPUT" ] || [ ! -f "$RAW_INPUT" ]; then
  echo "Cach dung: deploy/restore-mongo.sh <duong-dan-backup.archive.gz[.age|.enc]> [--yes]" >&2
  exit 1
fi

INPUT_FILE="$(cd "$(dirname "$RAW_INPUT")" && pwd)/$(basename "$RAW_INPUT")"

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env khi chay restore-mongo.sh" >&2
  exit 1
fi

set -a
. ./.env
set +a

DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"
BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
REQUIRE_ENCRYPTION="${BACKUP_REQUIRE_ENCRYPTION:-false}"
REQUIRE_CHECKSUM="${BACKUP_REQUIRE_CHECKSUM:-false}"
AGE_PUBKEY="${BACKUP_AGE_PUBLIC_KEY:-}"
AGE_IDENTITY="${BACKUP_AGE_IDENTITY_FILE:-}"
ENC_KEY="${BACKUP_ENCRYPTION_KEY:-}"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/aiot-restore-XXXXXX")"
BACKEND_WAS_RUNNING=false
SIM_WAS_RUNNING=false
STOPPED_SERVICES=false

cleanup() {
  local EXIT_CODE=$?
  rm -rf "$WORK_DIR"
  if [ "$STOPPED_SERVICES" = "true" ]; then
    if [ "$BACKEND_WAS_RUNNING" = "true" ]; then
      docker start aiot_backend >/dev/null 2>&1 || true
    fi
    if [ "$SIM_WAS_RUNNING" = "true" ]; then
      docker start aiot_simulator >/dev/null 2>&1 || true
    fi
  fi
  exit "$EXIT_CODE"
}
trap cleanup EXIT

if [ -f "${INPUT_FILE}.sha256" ]; then
  (
    cd "$(dirname "$INPUT_FILE")"
    sha256sum -c "$(basename "${INPUT_FILE}.sha256")"
  )
else
  echo "CANH BAO: Khong tim thay tep checksum ${INPUT_FILE}.sha256" >&2
  if [ "$REQUIRE_CHECKSUM" = "true" ]; then
    echo "BACKUP_REQUIRE_CHECKSUM=true: tu choi khoi phuc khi thieu tep .sha256" >&2
    exit 1
  fi
fi

PLAIN_ARCHIVE="$INPUT_FILE"
case "$INPUT_FILE" in
  *.age)
    if ! command -v age >/dev/null 2>&1; then
      echo "Thieu lenh age de giai ma $INPUT_FILE" >&2
      exit 1
    fi
    if [ -z "$AGE_IDENTITY" ] || [ ! -f "$AGE_IDENTITY" ]; then
      echo "Thieu BACKUP_AGE_IDENTITY_FILE hop le de giai ma .age" >&2
      exit 1
    fi
    PLAIN_ARCHIVE="$WORK_DIR/decrypted.archive.gz"
    age -d -i "$AGE_IDENTITY" -o "$PLAIN_ARCHIVE" "$INPUT_FILE"
    ;;
  *.enc)
    if [ -z "$ENC_KEY" ]; then
      echo "Thieu BACKUP_ENCRYPTION_KEY de giai ma .enc" >&2
      exit 1
    fi
    PLAIN_ARCHIVE="$WORK_DIR/decrypted.archive.gz"
    BACKUP_ENCRYPTION_KEY="$ENC_KEY" openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
      -in "$INPUT_FILE" -out "$PLAIN_ARCHIVE" -pass env:BACKUP_ENCRYPTION_KEY
    ;;
esac

gzip -t "$PLAIN_ARCHIVE"

if [ "$AUTO_YES" != "true" ]; then
  read -r -p "Khoi phuc se GHI DE database '$DB_NAME'. Go 'yes' de tiep tuc: " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo "Da huy."
    exit 1
  fi
fi

if docker ps --format '{{.Names}}' | grep -qx 'aiot_backend'; then
  BACKEND_WAS_RUNNING=true
fi
if docker ps --format '{{.Names}}' | grep -qx 'aiot_simulator'; then
  SIM_WAS_RUNNING=true
fi

STOPPED_SERVICES=true
if [ "$SIM_WAS_RUNNING" = "true" ]; then
  docker stop aiot_simulator >/dev/null
fi
if [ "$BACKEND_WAS_RUNNING" = "true" ]; then
  docker stop aiot_backend >/dev/null
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
PRE_BASE="pre-restore-${DB_NAME}-$(date +%Y%m%d-%H%M%S).archive.gz"
PRE_PLAIN="$WORK_DIR/$PRE_BASE"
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
  ' > "$PRE_PLAIN"
gzip -t "$PRE_PLAIN"
chmod 600 "$PRE_PLAIN"

PRE_SNAPSHOT=""
if [ -n "$AGE_PUBKEY" ]; then
  if ! command -v age >/dev/null 2>&1; then
    echo "BACKUP_AGE_PUBLIC_KEY da cau hinh nhung thieu binary age de ma hoa pre-restore snapshot." >&2
    exit 1
  fi
  PRE_SNAPSHOT="$BACKUP_DIR/${PRE_BASE}.age"
  age -r "$AGE_PUBKEY" -o "${PRE_SNAPSHOT}.partial" "$PRE_PLAIN"
  mv "${PRE_SNAPSHOT}.partial" "$PRE_SNAPSHOT"
  chmod 600 "$PRE_SNAPSHOT"
elif [ -n "$ENC_KEY" ]; then
  PRE_SNAPSHOT="$BACKUP_DIR/${PRE_BASE}.enc"
  BACKUP_ENCRYPTION_KEY="$ENC_KEY" openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
    -in "$PRE_PLAIN" -out "${PRE_SNAPSHOT}.partial" -pass env:BACKUP_ENCRYPTION_KEY
  mv "${PRE_SNAPSHOT}.partial" "$PRE_SNAPSHOT"
  chmod 600 "$PRE_SNAPSHOT"
else
  if [ "$REQUIRE_ENCRYPTION" = "true" ]; then
    echo "BACKUP_REQUIRE_ENCRYPTION=true nhung khong co khoa ma hoa cho pre-restore snapshot." >&2
    exit 1
  fi
  PRE_SNAPSHOT="$BACKUP_DIR/${PRE_BASE}"
  mv "$PRE_PLAIN" "$PRE_SNAPSHOT"
  chmod 600 "$PRE_SNAPSHOT"
fi

(
  cd "$BACKUP_DIR"
  sha256sum "$(basename "$PRE_SNAPSHOT")" > "$(basename "$PRE_SNAPSHOT").sha256"
  chmod 600 "$(basename "$PRE_SNAPSHOT").sha256"
)

docker exec -i \
  -e MONGO_USER="$ROOT_USER" \
  -e MONGO_PWD="$ROOT_PASS" \
  -e MONGO_DB="$DB_NAME" \
  aiot_mongodb sh -c '
    set -eu
    umask 077
    CFG="$(mktemp /tmp/mrcfg.XXXXXX)"
    trap "rm -f \"$CFG\"" EXIT INT TERM
    ESCAPED_PWD="$(printf "%s" "$MONGO_PWD" | sed "s/\\\\/\\\\\\\\/g; s/\"/\\\\\"/g")"
    printf "password: \"%s\"\n" "$ESCAPED_PWD" > "$CFG"
    chmod 600 "$CFG"
    mongorestore --username "$MONGO_USER" --config "$CFG" --authenticationDatabase admin --nsInclude "${MONGO_DB}.*" --drop --archive --gzip
  ' < "$PLAIN_ARCHIVE"

bash deploy/ensure-mongo-app-user.sh
bash deploy/ensure-mongo-schema.sh

if [ "$BACKEND_WAS_RUNNING" = "true" ]; then
  docker start aiot_backend >/dev/null
fi
if [ "$SIM_WAS_RUNNING" = "true" ]; then
  docker start aiot_simulator >/dev/null
fi
STOPPED_SERVICES=false

echo "Khoi phuc xong tu: $INPUT_FILE (snapshot an toan truoc restore: $PRE_SNAPSHOT)"
