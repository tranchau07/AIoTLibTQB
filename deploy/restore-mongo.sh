#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ $# -lt 1 ] || [ ! -f "$1" ]; then
  echo "Cach dung: deploy/restore-mongo.sh backups/mongo-<db>-<thoi-gian>.archive.gz"
  exit 1
fi

set -a
. ./.env
set +a

DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"

read -r -p "Khoi phuc se GHI DE database '$DB_NAME'. Go 'yes' de tiep tuc: " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  echo "Da huy."
  exit 1
fi

docker exec -i aiot_mongodb mongorestore \
  --username "$MONGO_ROOT_USERNAME" \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --nsInclude "${DB_NAME}.*" \
  --drop --archive --gzip < "$1"

echo "Khoi phuc xong tu: $1"
