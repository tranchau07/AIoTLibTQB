#!/usr/bin/env bash
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CRON_USER="${BACKUP_CRON_USER:-${SUDO_USER:-ubuntu}}"
CRON_FILE="/etc/cron.d/aiot-mongo-backup"
LOG_FILE="/var/log/aiot-mongo-backup.log"
LOGROTATE_DST="/etc/logrotate.d/aiot-backup"

if [ "$CRON_USER" = "root" ]; then
  echo "Khong chay backup cron duoi quyen root. Dat BACKUP_CRON_USER la tai khoan van hanh thuoc nhom docker." >&2
  exit 1
fi

if ! id "$CRON_USER" >/dev/null 2>&1; then
  echo "Tai khoan cron khong ton tai: $CRON_USER" >&2
  exit 1
fi

if ! id -nG "$CRON_USER" | tr ' ' '\n' | grep -qx 'docker'; then
  echo "Tai khoan ${CRON_USER} chua thuoc nhom docker. Chay truoc: sudo usermod -aG docker ${CRON_USER}" >&2
  exit 1
fi

sudo touch "$LOG_FILE"
sudo chown "${CRON_USER}:${CRON_USER}" "$LOG_FILE"
sudo chmod 0640 "$LOG_FILE"

cat <<EOF | sudo tee "$CRON_FILE" >/dev/null
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 2 * * * ${CRON_USER} cd "${DEPLOY_DIR}" && ./deploy/backup-mongo.sh >> "${LOG_FILE}" 2>&1
EOF

sudo chmod 0644 "$CRON_FILE"

sudo cp "${DEPLOY_DIR}/deploy/logrotate-aiot-backup" "$LOGROTATE_DST"
sudo chmod 0644 "$LOGROTATE_DST"

echo "Installed daily MongoDB backup cron as ${CRON_USER} at 02:00 -> ${CRON_FILE} (logrotate -> ${LOGROTATE_DST})"
