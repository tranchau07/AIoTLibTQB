#!/usr/bin/env bash
set -euo pipefail
umask 077

PASSWD_FILE="/mosquitto/data/password.txt"

usage() {
  echo "Usage: deploy/mqtt-device-user.sh <add|rotate|revoke|list> [hardwareId] [password|--password-stdin|--kick]" >&2
  exit 1
}

if [ $# -lt 1 ]; then
  usage
fi

ACTION="$1"

if [ "$ACTION" = "list" ]; then
  docker exec aiot_mosquitto sh -c '
    set -eu
    if [ ! -f "$1" ]; then
      exit 0
    fi
    awk -F: "NF >= 2 {print \$1}" "$1" | sort
  ' _ "$PASSWD_FILE"
  exit 0
fi

if [ $# -lt 2 ]; then
  usage
fi

HARDWARE_ID="$2"
shift 2

if ! [[ "$HARDWARE_ID" =~ ^[A-Za-z0-9_.-]{3,64}$ ]]; then
  echo "Invalid hardwareId: must match ^[A-Za-z0-9_.-]{3,64}$" >&2
  exit 1
fi

KICK_CLIENT=false
PASSWORD_STDIN=false
INLINE_PASS=""

while [ $# -gt 0 ]; do
  case "$1" in
    --kick)
      KICK_CLIENT=true
      ;;
    --password-stdin)
      PASSWORD_STDIN=true
      ;;
    *)
      if [ -z "$INLINE_PASS" ]; then
        INLINE_PASS="$1"
      else
        echo "Unexpected argument: $1" >&2
        usage
      fi
      ;;
  esac
  shift
done

provision_or_rotate() {
  local MODE="$1"
  local DEVICE_PASS=""
  local GENERATED=false

  if [ "$PASSWORD_STDIN" = "true" ]; then
    IFS= read -r DEVICE_PASS || true
    if [ -z "$DEVICE_PASS" ]; then
      echo "Empty password received from stdin." >&2
      exit 1
    fi
  elif [ -n "$INLINE_PASS" ]; then
    DEVICE_PASS="$INLINE_PASS"
  elif [ -n "${MQTT_DEVICE_PASSWORD_INPUT:-}" ]; then
    DEVICE_PASS="$MQTT_DEVICE_PASSWORD_INPUT"
  else
    DEVICE_PASS="$(openssl rand -base64 24 | tr -d '\n/+=')"
    GENERATED=true
  fi

  printf '%s:%s\n' "$HARDWARE_ID" "$DEVICE_PASS" | docker exec -i aiot_mosquitto sh -c '
    set -eu
    umask 077
    PW_FILE="$1"
    HW_ID="$2"
    TMP_ENTRY="$(mktemp /tmp/mqentry.XXXXXX)"
    TMP_NEXT="$(mktemp "$(dirname "$PW_FILE")/.mqnext.XXXXXX")"
    trap "rm -f \"$TMP_ENTRY\" \"$TMP_NEXT\"" EXIT INT TERM
    cat > "$TMP_ENTRY"
    chmod 0600 "$TMP_ENTRY"
    mosquitto_passwd -U "$TMP_ENTRY"
    touch "$PW_FILE"
    awk -F: -v target="$HW_ID" "\$1 != target" "$PW_FILE" > "$TMP_NEXT"
    cat "$TMP_ENTRY" >> "$TMP_NEXT"
    chmod 0700 "$TMP_NEXT"
    chown mosquitto:mosquitto "$TMP_NEXT"
    mv "$TMP_NEXT" "$PW_FILE"
  ' _ "$PASSWD_FILE" "$HARDWARE_ID"

  if [ "$KICK_CLIENT" = "true" ]; then
    docker restart aiot_mosquitto >/dev/null
    echo "MQTT user ${MODE} and broker restarted: hardwareId=${HARDWARE_ID}"
  else
    docker kill --signal=HUP aiot_mosquitto >/dev/null
    echo "MQTT user ${MODE}: hardwareId=${HARDWARE_ID}"
  fi

  if [ "$GENERATED" = "true" ]; then
    echo "Generated MQTT password (store securely on device): ${DEVICE_PASS}"
  fi
}

case "$ACTION" in
  add)
    provision_or_rotate "provisioned"
    ;;
  rotate)
    provision_or_rotate "rotated"
    ;;
  revoke)
    docker exec aiot_mosquitto sh -c '
      set -eu
      umask 077
      PW_FILE="$1"
      HW_ID="$2"
      if [ -f "$PW_FILE" ]; then
        if awk -F: -v target="$HW_ID" "\$1 == target {found=1} END {exit !found}" "$PW_FILE"; then
          TMP_NEXT="$(mktemp "$(dirname "$PW_FILE")/.mqnext.XXXXXX")"
          trap "rm -f \"$TMP_NEXT\"" EXIT INT TERM
          awk -F: -v target="$HW_ID" "\$1 != target" "$PW_FILE" > "$TMP_NEXT"
          chmod 0700 "$TMP_NEXT"
          chown mosquitto:mosquitto "$TMP_NEXT"
          mv "$TMP_NEXT" "$PW_FILE"
        else
          echo "MQTT user not found in password file: $HW_ID" >&2
        fi
      fi
    ' _ "$PASSWD_FILE" "$HARDWARE_ID"
    if [ "$KICK_CLIENT" = "true" ]; then
      docker restart aiot_mosquitto >/dev/null
      echo "MQTT user revoked and broker restarted to terminate active sessions: hardwareId=${HARDWARE_ID}"
    else
      docker kill --signal=HUP aiot_mosquitto >/dev/null
      echo "MQTT user revoked (re-run with --kick to terminate any currently open TCP session): hardwareId=${HARDWARE_ID}"
    fi
    ;;
  *)
    echo "Unknown action: $ACTION (expected add, rotate, revoke, or list)" >&2
    exit 1
    ;;
esac
