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
  echo "Cach dung: deploy/restore-dr-bundle.sh <duong-dan-dr-bundle.tar.gz[.age|.enc]> [--yes]" >&2
  exit 1
fi

INPUT_FILE="$(cd "$(dirname "$RAW_INPUT")" && pwd)/$(basename "$RAW_INPUT")"

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

AGE_IDENTITY="${BACKUP_AGE_IDENTITY_FILE:-}"
ENC_KEY="${BACKUP_ENCRYPTION_KEY:-}"
REQUIRE_CHECKSUM="${BACKUP_REQUIRE_CHECKSUM:-false}"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/aiot-dr-restore-XXXXXX")"
cleanup() {
  local EXIT_CODE=$?
  rm -rf "$WORK_DIR"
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
    echo "BACKUP_REQUIRE_CHECKSUM=true: tu choi khoi phuc DR bundle khi thieu .sha256" >&2
    exit 1
  fi
fi

PLAIN_TAR="$INPUT_FILE"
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
    PLAIN_TAR="$WORK_DIR/dr-bundle.tar.gz"
    age -d -i "$AGE_IDENTITY" -o "$PLAIN_TAR" "$INPUT_FILE"
    ;;
  *.enc)
    if [ -z "$ENC_KEY" ]; then
      echo "Thieu BACKUP_ENCRYPTION_KEY de giai ma .enc" >&2
      exit 1
    fi
    PLAIN_TAR="$WORK_DIR/dr-bundle.tar.gz"
    BACKUP_ENCRYPTION_KEY="$ENC_KEY" openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
      -in "$INPUT_FILE" -out "$PLAIN_TAR" -pass env:BACKUP_ENCRYPTION_KEY
    ;;
esac

gzip -t "$PLAIN_TAR"

if tar -tzf "$PLAIN_TAR" | grep -Eq '(^/|^\.\./|/\.\./|/\.\.$)'; then
  echo "DR bundle chua duong dan khong an toan, da chan giai nen." >&2
  exit 1
fi

EXTRACT_DIR="$WORK_DIR/extracted"
mkdir -p "$EXTRACT_DIR"
tar -xzf "$PLAIN_TAR" -C "$EXTRACT_DIR"

if [ "$AUTO_YES" != "true" ]; then
  read -r -p "Khoi phuc DR bundle se GHI DE .env, deploy/certs/mqtt, acl.conf va Mosquitto password.txt. Go 'yes' de tiep tuc: " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo "Da huy."
    exit 1
  fi
fi

if [ -f "$EXTRACT_DIR/.env" ]; then
  cp "$EXTRACT_DIR/.env" .env
  chmod 600 .env
  echo "Da khoi phuc .env (chmod 600)."
fi

if [ -d "$EXTRACT_DIR/certs/mqtt" ]; then
  mkdir -p deploy/certs/mqtt
  cp -a "$EXTRACT_DIR/certs/mqtt/." deploy/certs/mqtt/
  if [ -f deploy/certs/mqtt/server.key ]; then
    chmod 600 deploy/certs/mqtt/server.key
  fi
  if [ -f deploy/certs/mqtt/ca.key ]; then
    chmod 600 deploy/certs/mqtt/ca.key
  fi
  echo "Da khoi phuc deploy/certs/mqtt/."
fi

if [ -f "$EXTRACT_DIR/mosquitto/acl.conf" ]; then
  mkdir -p mosquitto/config
  cp "$EXTRACT_DIR/mosquitto/acl.conf" mosquitto/config/acl.conf
  echo "Da khoi phuc mosquitto/config/acl.conf."
fi

if [ -f "$EXTRACT_DIR/mosquitto/password.txt" ]; then
  if docker ps --format '{{.Names}}' | grep -qx 'aiot_mosquitto'; then
    docker exec -i aiot_mosquitto sh -c '
      set -eu
      umask 077
      PW_FILE="/mosquitto/data/password.txt"
      TMP_NEXT="$(mktemp /mosquitto/data/.mqrestore.XXXXXX)"
      trap "rm -f \"$TMP_NEXT\"" EXIT INT TERM
      cat > "$TMP_NEXT"
      chmod 0700 "$TMP_NEXT"
      chown mosquitto:mosquitto "$TMP_NEXT"
      mv "$TMP_NEXT" "$PW_FILE"
    ' < "$EXTRACT_DIR/mosquitto/password.txt"
    docker kill --signal=HUP aiot_mosquitto >/dev/null
    echo "Da khoi phuc /mosquitto/data/password.txt va reload Mosquitto."
  else
    mkdir -p backups
    cp "$EXTRACT_DIR/mosquitto/password.txt" backups/restored-mosquitto-password.txt
    chmod 600 backups/restored-mosquitto-password.txt
    echo "aiot_mosquitto chua chay: da luu tam password.txt tai backups/restored-mosquitto-password.txt (chmod 600)."
  fi
fi

echo "Khoi phuc DR bundle hoan tat tu: $INPUT_FILE"
