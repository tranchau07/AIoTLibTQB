#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

if [ $# -lt 1 ]; then
  echo "Cach dung: deploy/generate-env.sh <ten-mien> [simulator|none] [acme-email]" >&2
  echo "Vi du:     deploy/generate-env.sh aiotlib.duckdns.org none ops@example.edu.vn" >&2
  exit 1
fi

if [ -f .env ]; then
  echo "Da ton tai .env, khong ghi de. Xoa hoac doi ten .env neu muon tao lai." >&2
  exit 1
fi

command -v openssl >/dev/null 2>&1 || { echo "Thieu openssl. Cai bang: sudo apt-get install -y openssl" >&2; exit 1; }

DOMAIN="$1"
if ! [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$ ]]; then
  echo "Ten mien khong hop le: $DOMAIN" >&2
  exit 1
fi

SIM_MODE="${2:-none}"
ACME_EMAIL="${3:-admin@${DOMAIN}}"
if ! [[ "$ACME_EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "Email ACME khong hop le: $ACME_EMAIL" >&2
  exit 1
fi

PROFILES=""
SEED_DEMO="false"
if [ "$SIM_MODE" = "simulator" ]; then
  PROFILES="simulator"
  SEED_DEMO="true"
fi

declare -A VALUES=(
  [DOMAIN]="$DOMAIN"
  [ACME_EMAIL]="$ACME_EMAIL"
  [ALERT_EMAIL_FROM]="noreply@${DOMAIN}"
  [COMPOSE_PROFILES]="$PROFILES"
  [SEED_DEMO_MQTT_DEVICES]="$SEED_DEMO"
  [MONGO_ROOT_PASSWORD]="$(openssl rand -hex 24)"
  [MONGO_APP_PASSWORD]="$(openssl rand -hex 24)"
  [ME_BASICAUTH_PASSWORD]="$(openssl rand -hex 16)"
  [JWT_SECRET]="$(openssl rand -hex 64)"
  [INITIAL_ADMIN_PASSWORD]="$(openssl rand -hex 12)"
  [MQTT_PASSWORD]="$(openssl rand -hex 24)"
  [MQTT_ADMIN_PASSWORD]="$(openssl rand -hex 24)"
  [MQTT_DEVICE_PASSWORD]="$(openssl rand -hex 24)"
  [BACKUP_ENCRYPTION_KEY]="$(openssl rand -hex 32)"
)

TMP_FILE="$(mktemp .env.XXXXXX)"
trap 'rm -f "$TMP_FILE"' EXIT

cp .env.production.example "$TMP_FILE"
for KEY in "${!VALUES[@]}"; do
  VAL="${VALUES[$KEY]}"
  ESCAPED_VAL="$(printf '%s' "$VAL" | sed 's/[&|\\]/\\&/g')"
  sed -i "s|^${KEY}=.*|${KEY}=${ESCAPED_VAL}|" "$TMP_FILE"
done

if grep -q "CHANGE_ME" "$TMP_FILE"; then
  echo "Con gia tri CHANGE_ME chua duoc thay. Kiem tra lai .env.production.example." >&2
  exit 1
fi

chmod 600 "$TMP_FILE"
mv "$TMP_FILE" .env
trap - EXIT

echo "Da tao .env cho ten mien: $DOMAIN (ACME email: $ACME_EMAIL, simulator: ${PROFILES:-tat})"
echo "Mat khau tai khoan admin: chay 'grep INITIAL_ADMIN_PASSWORD .env' de xem."
