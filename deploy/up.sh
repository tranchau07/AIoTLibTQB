#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env. Chay truoc: deploy/generate-env.sh <ten-mien>" >&2
  exit 1
fi

for CERT_FILE in deploy/certs/mqtt/ca.crt deploy/certs/mqtt/server.crt deploy/certs/mqtt/server.key; do
  if [ ! -f "$CERT_FILE" ] || [ -d "$CERT_FILE" ]; then
    echo "Thieu chung chi MQTT TLS hop le: ${CERT_FILE}. Chay truoc: deploy/generate-mqtt-certs.sh <ten-mien-hoac-ip>" >&2
    exit 1
  fi
done

LOCAL_BUILD=false
SIMULATOR_ENABLED=false
PROFILE_ARGS=()
UP_ARGS=()

set -a
. ./.env
set +a

if [[ ",${COMPOSE_PROFILES:-}," == *",simulator,"* ]]; then
  SIMULATOR_ENABLED=true
fi

while [ $# -gt 0 ]; do
  ARG="$1"
  if [ "$ARG" = "--local-build" ] || [ "$ARG" = "--build" ]; then
    LOCAL_BUILD=true
  elif [ "$ARG" = "--profile" ]; then
    shift
    if [ $# -eq 0 ]; then
      echo "Thieu ten profile sau --profile" >&2
      exit 1
    fi
    PROFILE_ARGS+=(--profile "$1")
    if [ "$1" = "simulator" ]; then
      SIMULATOR_ENABLED=true
    fi
  elif [[ "$ARG" == --profile=* ]]; then
    PROF_VAL="${ARG#--profile=}"
    PROFILE_ARGS+=(--profile "$PROF_VAL")
    if [ "$PROF_VAL" = "simulator" ]; then
      SIMULATOR_ENABLED=true
    fi
  else
    UP_ARGS+=("$ARG")
  fi
  shift
done

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml "${PROFILE_ARGS[@]}")

if [ "$LOCAL_BUILD" = "false" ]; then
  "${COMPOSE[@]}" pull
fi

"${COMPOSE[@]}" up -d mongodb
MONGO_READY=false
for _ in $(seq 1 30); do
  STATUS="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' aiot_mongodb 2>/dev/null || echo "missing")"
  if [ "$STATUS" = "healthy" ]; then
    MONGO_READY=true
    break
  fi
  sleep 2
done

if [ "$MONGO_READY" != "true" ]; then
  echo "MongoDB khong dat trang thai healthy sau 60s." >&2
  exit 1
fi

bash deploy/ensure-mongo-app-user.sh
bash deploy/ensure-mongo-schema.sh

if [ "$LOCAL_BUILD" = "true" ]; then
  "${COMPOSE[@]}" up -d --build --remove-orphans "${UP_ARGS[@]}"
else
  "${COMPOSE[@]}" up -d --no-build --remove-orphans "${UP_ARGS[@]}"
fi

SERVICES=(aiot_mongodb aiot_mosquitto aiot_backend aiot_frontend aiot_caddy)
if [ "$SIMULATOR_ENABLED" = "true" ]; then
  SERVICES+=(aiot_simulator)
fi

for SVC in "${SERVICES[@]}"; do
  READY=false
  for _ in $(seq 1 45); do
    STATUS="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$SVC" 2>/dev/null || echo "missing")"
    if [ "$STATUS" = "healthy" ] || [ "$STATUS" = "running" ]; then
      READY=true
      break
    fi
    sleep 2
  done
  if [ "$READY" != "true" ]; then
    echo "Service ${SVC} khong san sang (trang thai cuoi: ${STATUS:-unknown})." >&2
    docker logs --tail 60 "$SVC" >&2 || true
    exit 1
  fi
done

"${COMPOSE[@]}" ps
