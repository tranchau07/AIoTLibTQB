#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env. Chay truoc: deploy/generate-env.sh <ten-mien>"
  exit 1
fi

LOCAL_BUILD=false
EXTRA_ARGS=()
for ARG in "$@"; do
  if [ "$ARG" = "--local-build" ] || [ "$ARG" = "--build" ]; then
    LOCAL_BUILD=true
  else
    EXTRA_ARGS+=("$ARG")
  fi
done

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)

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
  echo "MongoDB khong dat trang thai healthy sau 60s."
  exit 1
fi

bash deploy/ensure-mongo-app-user.sh
bash deploy/ensure-mongo-schema.sh

if [ "$LOCAL_BUILD" = "true" ]; then
  "${COMPOSE[@]}" up -d --build --remove-orphans "${EXTRA_ARGS[@]}"
else
  "${COMPOSE[@]}" up -d --no-build --remove-orphans "${EXTRA_ARGS[@]}"
fi

for SVC in aiot_mongodb aiot_mosquitto aiot_backend aiot_frontend aiot_caddy; do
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
