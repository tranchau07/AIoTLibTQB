#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env khi chay ensure-mongo-app-user.sh" >&2
  exit 1
fi

set -a
. ./.env
set +a

APP_USER="${MONGO_APP_USERNAME:-root}"
APP_PASS="${MONGO_APP_PASSWORD:-}"
ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"
DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env" >&2
  exit 1
fi

if [ "$APP_USER" = "$ROOT_USER" ]; then
  exit 0
fi

if [ -z "$APP_PASS" ]; then
  echo "Thieu MONGO_APP_PASSWORD trong .env cho user ${APP_USER}" >&2
  exit 1
fi

docker exec -i \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_APP_U="$APP_USER" \
  -e M_APP_P="$APP_PASS" \
  -e M_DB="$DB_NAME" \
  aiot_mongodb mongosh --quiet <<'EOF'
const authOk = db.getSiblingDB('admin').auth(process.env.M_ROOT_U, process.env.M_ROOT_P);
if (!authOk) {
  throw new Error('MongoDB root authentication failed');
}
const targetDb = db.getSiblingDB(process.env.M_DB);
const appUser = process.env.M_APP_U;
const appPass = process.env.M_APP_P;
const existing = targetDb.getUser(appUser);
if (!existing) {
  targetDb.createUser({
    user: appUser,
    pwd: appPass,
    roles: [{ role: 'readWrite', db: process.env.M_DB }]
  });
} else {
  targetDb.updateUser(appUser, {
    pwd: appPass,
    roles: [{ role: 'readWrite', db: process.env.M_DB }]
  });
}
EOF
