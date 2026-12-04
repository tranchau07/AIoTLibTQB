#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ $# -lt 1 ]; then
  echo "Cach dung: deploy/generate-env.sh <ten-mien> [simulator|none]"
  echo "Vi du:     deploy/generate-env.sh aiotlib.duckdns.org simulator"
  exit 1
fi

if [ -f .env ]; then
  echo "Da ton tai .env, khong ghi de. Xoa hoac doi ten .env neu muon tao lai."
  exit 1
fi

command -v openssl >/dev/null 2>&1 || { echo "Thieu openssl. Cai bang: sudo apt-get install -y openssl"; exit 1; }

DOMAIN="$1"
SIM_MODE="${2:-simulator}"
PROFILES=""
if [ "$SIM_MODE" = "simulator" ]; then
  PROFILES="simulator"
fi

declare -A VALUES=(
  [DOMAIN]="$DOMAIN"
  [COMPOSE_PROFILES]="$PROFILES"
  [MONGO_ROOT_PASSWORD]="$(openssl rand -hex 24)"
  [ME_BASICAUTH_PASSWORD]="$(openssl rand -hex 16)"
  [JWT_SECRET]="$(openssl rand -hex 64)"
  [INITIAL_ADMIN_PASSWORD]="$(openssl rand -hex 12)"
  [MQTT_PASSWORD]="$(openssl rand -hex 24)"
  [MQTT_ADMIN_PASSWORD]="$(openssl rand -hex 24)"
  [MQTT_DEVICE_PASSWORD]="$(openssl rand -hex 24)"
)

TMP_FILE="$(mktemp .env.XXXXXX)"
cp .env.production.example "$TMP_FILE"
for KEY in "${!VALUES[@]}"; do
  sed -i "s|^${KEY}=.*|${KEY}=${VALUES[$KEY]}|" "$TMP_FILE"
done

if grep -q "CHANGE_ME" "$TMP_FILE"; then
  rm -f "$TMP_FILE"
  echo "Con gia tri CHANGE_ME chua duoc thay. Kiem tra lai .env.production.example."
  exit 1
fi

chmod 600 "$TMP_FILE"
mv "$TMP_FILE" .env

echo "Da tao .env cho ten mien: $DOMAIN (simulator: ${PROFILES:-tat})"
echo "Mat khau tai khoan admin: chay 'grep INITIAL_ADMIN_PASSWORD .env' de xem."
