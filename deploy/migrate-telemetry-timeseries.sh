#!/usr/bin/env bash
set -euo pipefail
umask 077

AUTO_YES=false
BATCH_SIZE="${MIGRATE_BATCH_SIZE:-5000}"

for ARG in "$@"; do
  if [ "$ARG" = "--yes" ] || [ "$ARG" = "-y" ]; then
    AUTO_YES=true
  fi
done

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env khi chay migrate-telemetry-timeseries.sh" >&2
  exit 1
fi

set -a
. ./.env
set +a

DB_NAME="${MONGO_DATABASE:-aiot_identity_db}"
ROOT_USER="${MONGO_ROOT_USERNAME:-root}"
ROOT_PASS="${MONGO_ROOT_PASSWORD:-}"

if [ -z "$ROOT_PASS" ]; then
  echo "Thieu MONGO_ROOT_PASSWORD trong .env" >&2
  exit 1
fi

COLL_TYPE="$(docker exec \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_DB="$DB_NAME" \
  aiot_mongodb mongosh --quiet --eval '
    if (!db.getSiblingDB("admin").auth(process.env.M_ROOT_U, process.env.M_ROOT_P)) {
      throw new Error("MongoDB auth failed");
    }
    const targetDb = db.getSiblingDB(process.env.M_DB);
    const info = targetDb.getCollectionInfos({ name: "telemetry_records" });
    if (!info || info.length === 0) {
      print("MISSING");
    } else {
      print(info[0].type || "collection");
    }
  ' | tail -n 1 | tr -d '\r')"

if [ "$COLL_TYPE" = "timeseries" ]; then
  echo "telemetry_records da la TimeSeries collection. Khong can migrate."
  exit 0
fi

if [ "$COLL_TYPE" = "MISSING" ]; then
  echo "telemetry_records chua ton tai. Tao moi bang ensure-mongo-schema.sh..."
  bash deploy/ensure-mongo-schema.sh
  exit 0
fi

LEGACY_NAME="telemetry_records_legacy_$(date +%Y%m%d_%H%M%S)"

if [ "$AUTO_YES" != "true" ]; then
  read -r -p "Chuyen doi telemetry_records -> TimeSeries (giu ban goc tai '${LEGACY_NAME}'). Go 'yes' de tiep tuc: " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo "Da huy."
    exit 1
  fi
fi

BACKEND_WAS_RUNNING=false
SIM_WAS_RUNNING=false
STOPPED_SERVICES=false

cleanup() {
  local EXIT_CODE=$?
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

docker exec \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_DB="$DB_NAME" \
  -e LEGACY_NAME="$LEGACY_NAME" \
  aiot_mongodb mongosh --quiet --eval '
    if (!db.getSiblingDB("admin").auth(process.env.M_ROOT_U, process.env.M_ROOT_P)) {
      throw new Error("MongoDB auth failed");
    }
    const targetDb = db.getSiblingDB(process.env.M_DB);
    targetDb.getCollection("telemetry_records").renameCollection(process.env.LEGACY_NAME, false);
    print("Renamed telemetry_records -> " + process.env.LEGACY_NAME);
  '

bash deploy/ensure-mongo-schema.sh

docker exec \
  -e M_ROOT_U="$ROOT_USER" \
  -e M_ROOT_P="$ROOT_PASS" \
  -e M_DB="$DB_NAME" \
  -e LEGACY_NAME="$LEGACY_NAME" \
  -e BATCH_SIZE="$BATCH_SIZE" \
  aiot_mongodb mongosh --quiet --eval '
    if (!db.getSiblingDB("admin").auth(process.env.M_ROOT_U, process.env.M_ROOT_P)) {
      throw new Error("MongoDB auth failed");
    }
    const targetDb = db.getSiblingDB(process.env.M_DB);
    const src = targetDb.getCollection(process.env.LEGACY_NAME);
    const dst = targetDb.getCollection("telemetry_records");
    const batchSize = Math.max(100, parseInt(process.env.BATCH_SIZE || "5000", 10));
    const expected = src.countDocuments({ timestamp: { $type: "date" } });
    const cursor = src.find({ timestamp: { $type: "date" } }).sort({ timestamp: 1 });
    let batch = [];
    let copied = 0;
    while (cursor.hasNext()) {
      batch.push(cursor.next());
      if (batch.length >= batchSize) {
        dst.insertMany(batch, { ordered: false });
        copied += batch.length;
        batch = [];
      }
    }
    if (batch.length > 0) {
      dst.insertMany(batch, { ordered: false });
      copied += batch.length;
    }
    const actual = dst.countDocuments({});
    print("Backfill complete: sourceValid=" + expected + ", copied=" + copied + ", targetCount=" + actual);
    if (actual < expected) {
      throw new Error("Backfill count mismatch: expected >= " + expected + ", got " + actual);
    }
  '

if [ "$BACKEND_WAS_RUNNING" = "true" ]; then
  docker start aiot_backend >/dev/null
fi
if [ "$SIM_WAS_RUNNING" = "true" ]; then
  docker start aiot_simulator >/dev/null
fi
STOPPED_SERVICES=false

echo "Migrate TimeSeries thanh cong. Collection cu duoc giu lai tai: ${LEGACY_NAME}"
