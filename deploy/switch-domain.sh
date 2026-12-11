#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

usage() {
  echo "Cach dung: deploy/switch-domain.sh <ten-mien-moi> <acme-email> [--simulator] [--skip-recreate] [--skip-verify]" >&2
  echo "Vi du:     deploy/switch-domain.sh aiottqb.cv ops@gmail.com" >&2
  exit 1
}

if [ $# -lt 2 ]; then
  usage
fi

NEW_DOMAIN="$1"
ACME_EMAIL="$2"
shift 2

SIM_MODE="none"
SKIP_RECREATE="false"
SKIP_VERIFY="false"

while [ $# -gt 0 ]; do
  case "$1" in
    --simulator)
      SIM_MODE="simulator"
      ;;
    --skip-recreate)
      SKIP_RECREATE="true"
      ;;
    --skip-verify)
      SKIP_VERIFY="true"
      ;;
    *)
      echo "Tham so khong hop le: $1" >&2
      usage
      ;;
  esac
  shift
done

if [ ! -f .env ]; then
  echo "Khong tim thay .env. Neu la VPS moi, hay chay: deploy/generate-env.sh ${NEW_DOMAIN} ${SIM_MODE} ${ACME_EMAIL}" >&2
  exit 1
fi

if ! [[ "$NEW_DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$ ]]; then
  echo "Ten mien khong hop le: $NEW_DOMAIN" >&2
  exit 1
fi

if ! [[ "$ACME_EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "Email ACME khong hop le: $ACME_EMAIL" >&2
  exit 1
fi

command -v openssl >/dev/null 2>&1 || { echo "Thieu openssl." >&2; exit 1; }

OLD_DOMAIN="$(awk -F= '/^DOMAIN=/{print $2; exit}' .env || true)"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="backups/pre-domain-switch-${TIMESTAMP}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
cp .env "${BACKUP_DIR}/.env"
chmod 600 "${BACKUP_DIR}/.env"
if [ -d deploy/certs/mqtt ]; then
  cp -a deploy/certs/mqtt "${BACKUP_DIR}/mqtt-certs"
fi

update_env_var() {
  local KEY="$1"
  local VAL="$2"
  local TMP_ENV
  TMP_ENV="$(mktemp .env.switch.XXXXXX)"
  if grep -q "^${KEY}=" .env; then
    awk -v key="$KEY" -v val="$VAL" '
      index($0, key "=") == 1 { print key "=" val; next }
      { print }
    ' .env > "$TMP_ENV"
  else
    cat .env > "$TMP_ENV"
    printf '\n%s=%s\n' "$KEY" "$VAL" >> "$TMP_ENV"
  fi
  chmod 600 "$TMP_ENV"
  mv "$TMP_ENV" .env
}

PROFILES=""
SEED_DEMO="false"
if [ "$SIM_MODE" = "simulator" ]; then
  PROFILES="simulator"
  SEED_DEMO="true"
fi

update_env_var "DOMAIN" "$NEW_DOMAIN"
update_env_var "ACME_EMAIL" "$ACME_EMAIL"
update_env_var "ALERT_EMAIL_FROM" "noreply@${NEW_DOMAIN}"
update_env_var "COMPOSE_PROFILES" "$PROFILES"
update_env_var "SEED_DEMO_MQTT_DEVICES" "$SEED_DEMO"

if grep -q '^CORS_ALLOWED_ORIGINS=' .env; then
  update_env_var "CORS_ALLOWED_ORIGINS" "https://${NEW_DOMAIN}"
fi

echo "Da sao luu cau hinh cu (${OLD_DOMAIN:-khong-ro}) vao: ${BACKUP_DIR}"
echo "Da cap nhat .env sang ten mien: ${NEW_DOMAIN} (ACME: ${ACME_EMAIL}, simulator: ${PROFILES:-tat})"

bash deploy/generate-mqtt-certs.sh "$NEW_DOMAIN" --force
echo "SHA-256 fingerprint cua deploy/certs/mqtt/ca.crt (nap lai vao firmware ESP32):"
openssl x509 -in deploy/certs/mqtt/ca.crt -noout -fingerprint -sha256

if [ "$SKIP_RECREATE" = "true" ]; then
  echo "Da bo qua khoi dong lai container (--skip-recreate)."
  exit 0
fi

command -v docker >/dev/null 2>&1 || { echo "Thieu docker." >&2; exit 1; }

COMPOSE_CMD=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
if [ "$SIM_MODE" = "simulator" ]; then
  COMPOSE_CMD+=(--profile simulator)
elif docker ps -a --format '{{.Names}}' | grep -qx 'aiot_simulator'; then
  docker rm -f aiot_simulator >/dev/null
fi

"${COMPOSE_CMD[@]}" up -d --force-recreate --no-build --remove-orphans mosquitto backend caddy
if [ "$SIM_MODE" = "simulator" ]; then
  "${COMPOSE_CMD[@]}" up -d --force-recreate --no-build simulator
fi

CHECK_SERVICES=(aiot_mongodb aiot_mosquitto aiot_backend aiot_frontend aiot_caddy)
if [ "$SIM_MODE" = "simulator" ]; then
  CHECK_SERVICES+=(aiot_simulator)
fi

for SVC in "${CHECK_SERVICES[@]}"; do
  READY="false"
  for _ in $(seq 1 45); do
    STATUS="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$SVC" 2>/dev/null || echo "missing")"
    if [ "$STATUS" = "healthy" ]; then
      READY="true"
      break
    fi
    sleep 2
  done
  if [ "$READY" != "true" ]; then
    echo "Service ${SVC} khong dat trang thai healthy (trang thai cuoi: ${STATUS:-unknown})." >&2
    docker logs --tail 60 "$SVC" >&2 || true
    exit 1
  fi
done

if [ "$SKIP_VERIFY" != "true" ]; then
  VERIFY_ARGS=("$NEW_DOMAIN")
  if [ "$SIM_MODE" = "simulator" ]; then
    VERIFY_ARGS+=(--expect-simulator)
  fi
  bash deploy/verify-prod.sh "${VERIFY_ARGS[@]}"
fi
