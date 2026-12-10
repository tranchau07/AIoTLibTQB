#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

CONFIRM_RESET=false
SKIP_BACKUP=false
KEEP_MQTT_DEVICES=false
NO_RESTART=false
VERIFY_ONLY=false

usage() {
  echo "Usage: deploy/reset-prod-db.sh (--yes-reset-prod-db [--skip-backup] [--keep-mqtt-devices] [--no-restart] | --verify-only)" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --yes-reset-prod-db)
      CONFIRM_RESET=true
      ;;
    --skip-backup)
      SKIP_BACKUP=true
      ;;
    --keep-mqtt-devices)
      KEEP_MQTT_DEVICES=true
      ;;
    --no-restart)
      NO_RESTART=true
      ;;
    --verify-only)
      VERIFY_ONLY=true
      ;;
    *)
      echo "Tham so khong hop le: $1" >&2
      usage
      ;;
  esac
  shift
done

if [ "$VERIFY_ONLY" != "true" ] && [ "$CONFIRM_RESET" != "true" ]; then
  echo "Tu choi xoa DB production: bat buoc truyen co --yes-reset-prod-db." >&2
  usage
fi

if [ ! -f .env ]; then
  echo "Thieu .env khi chay reset-prod-db.sh" >&2
  exit 1
fi

set -a
. ./.env
set +a

ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"
DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
MQTT_USER="${MQTT_USERNAME:-aiot_backend}"
MQTT_ADMIN_USER="${MQTT_ADMIN_USERNAME:-admin}"
MQTT_PASSWD_FILE="/mosquitto/data/password.txt"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env" >&2
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -qx 'aiot_mongodb'; then
  echo "Container aiot_mongodb chua chay. Hay khoi dong mongodb truoc." >&2
  exit 1
fi

print_collection_counts() {
  echo "Trang thai collection trong ${DB_NAME}:"
  docker exec -i \
    -e M_ROOT_U="$ROOT_USER" \
    -e M_ROOT_P="$ROOT_PASS" \
    -e M_DB="$DB_NAME" \
    aiot_mongodb mongosh --quiet <<'MONGO_VERIFY_EOF'
const authOk = db.getSiblingDB('admin').auth(process.env.M_ROOT_U, process.env.M_ROOT_P);
if (!authOk) {
  throw new Error('MongoDB root authentication failed');
}
const targetDb = db.getSiblingDB(process.env.M_DB);
const cols = [
  'permissions',
  'roles',
  'users',
  'rooms',
  'room_furniture_layouts',
  'devices',
  'alerts',
  'telemetry_records',
  'telemetry_hourly',
  'telemetry_daily',
  'invalidated_tokens'
];
for (const c of cols) {
  print(`${c}: ${targetDb.getCollection(c).countDocuments({})}`);
}
MONGO_VERIFY_EOF
}

if [ "$VERIFY_ONLY" = "true" ]; then
  print_collection_counts
  exit 0
fi

if [ "$SKIP_BACKUP" != "true" ]; then
  echo "Dang tao ban sao luu truoc khi reset DB production..."
  bash deploy/backup-mongo.sh
fi

for SVC_NAME in aiot_simulator aiot_backend; do
  if docker ps --format '{{.Names}}' | grep -qx "$SVC_NAME"; then
    echo "Dang dung tam ${SVC_NAME}..."
    docker stop "$SVC_NAME" >/dev/null
  fi
done

echo "Dang xoa rong toan bo collection tuy chinh trong DB ${DB_NAME}..."
docker exec -i \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_DB="$DB_NAME" \
  aiot_mongodb mongosh --quiet <<'MONGO_RESET_EOF'
const authOk = db.getSiblingDB('admin').auth(process.env.M_ROOT_U, process.env.M_ROOT_P);
if (!authOk) {
  throw new Error('MongoDB root authentication failed');
}
const targetDb = db.getSiblingDB(process.env.M_DB);
const infos = targetDb.getCollectionInfos({ type: { $in: ['collection', 'timeseries'] } });
for (const info of infos) {
  if (!info.name || info.name.startsWith('system.')) {
    continue;
  }
  targetDb.getCollection(info.name).drop();
}
MONGO_RESET_EOF

bash deploy/ensure-mongo-app-user.sh
bash deploy/ensure-mongo-schema.sh

if [ "$KEEP_MQTT_DEVICES" != "true" ] && docker ps --format '{{.Names}}' | grep -qx 'aiot_mosquitto'; then
  echo "Dang don tai khoan thiet bi trong Mosquitto (chi giu ${MQTT_USER} va ${MQTT_ADMIN_USER})..."
  docker exec -i aiot_mosquitto sh -s "$MQTT_PASSWD_FILE" "$MQTT_USER" "$MQTT_ADMIN_USER" <<'MOSQ_RESET_EOF'
set -eu
umask 077
PW_FILE="$1"
BACKEND_U="$2"
ADMIN_U="$3"
if [ -f "$PW_FILE" ]; then
  TMP_NEXT="$(mktemp "$(dirname "$PW_FILE")/.mqnext.XXXXXX")"
  trap 'rm -f "$TMP_NEXT"' EXIT INT TERM
  awk -F: -v b="$BACKEND_U" -v a="$ADMIN_U" '$1 == b || $1 == a' "$PW_FILE" > "$TMP_NEXT"
  chmod 0700 "$TMP_NEXT"
  chown mosquitto:mosquitto "$TMP_NEXT"
  mv "$TMP_NEXT" "$PW_FILE"
fi
MOSQ_RESET_EOF
  docker restart aiot_mosquitto >/dev/null
fi

update_env_var() {
  local KEY="$1"
  local VAL="$2"
  local TMP_ENV
  TMP_ENV="$(mktemp .env.tmp.XXXXXX)"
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

update_env_var "COMPOSE_PROFILES" ""
update_env_var "SEED_DEMO_MQTT_DEVICES" "false"

if [ "$NO_RESTART" = "true" ]; then
  echo "Da lam rong DB ${DB_NAME} va tai tao schema/index (bo qua khoi dong lai theo --no-restart)."
  exit 0
fi

export COMPOSE_PROFILES=""
export SEED_DEMO_MQTT_DEVICES="false"
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build --remove-orphans

READY=false
for _ in $(seq 1 30); do
  STATUS="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' aiot_backend 2>/dev/null || echo "missing")"
  if [ "$STATUS" = "healthy" ]; then
    READY=true
    break
  fi
  sleep 3
done

if [ "$READY" != "true" ]; then
  echo "aiot_backend khong dat healthy sau khi reset DB." >&2
  docker logs --tail 60 aiot_backend >&2 || true
  exit 1
fi

print_collection_counts
