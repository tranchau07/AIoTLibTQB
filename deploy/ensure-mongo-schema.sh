#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env khi chay ensure-mongo-schema.sh"
  exit 1
fi

set -a
. ./.env
set +a

ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"
DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
ALLOW_LEGACY="${ALLOW_LEGACY_TELEMETRY_COLLECTION:-false}"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env"
  exit 1
fi

{
  cat <<'AUTH_EOF'
const authOk = db.getSiblingDB('admin').auth(process.env.M_ROOT_U, process.env.M_ROOT_P);
if (!authOk) {
  throw new Error('MongoDB root authentication failed');
}
AUTH_EOF
  cat deploy/mongo-init/02-create-timeseries-and-indexes.js
} | docker exec -i \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_DB="$DB_NAME" \
  -e ALLOW_LEGACY_TELEMETRY_COLLECTION="$ALLOW_LEGACY" \
  aiot_mongodb mongosh --quiet
