#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Thieu .env. Chay truoc: deploy/generate-env.sh <ten-mien>"
  exit 1
fi

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)

"${COMPOSE[@]}" up -d --build --remove-orphans "$@"
"${COMPOSE[@]}" ps
