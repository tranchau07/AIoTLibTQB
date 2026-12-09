#!/usr/bin/env bash
set -euo pipefail
umask 077

if [ $# -lt 2 ]; then
  echo "Usage: deploy/mqtt-device-user.sh <add|revoke> <hardwareId> [password|--kick]" >&2
  exit 1
fi

ACTION="$1"
HARDWARE_ID="$2"
THIRD_ARG="${3:-}"
PASSWD_FILE="/mosquitto/data/password.txt"

if ! [[ "$HARDWARE_ID" =~ ^[A-Za-z0-9_.-]{3,64}$ ]]; then
  echo "Invalid hardwareId: must match ^[A-Za-z0-9_.-]{3,64}$" >&2
  exit 1
fi

case "$ACTION" in
  add)
    if [ -n "$THIRD_ARG" ]; then
      DEVICE_PASS="$THIRD_ARG"
    elif [ -n "${MQTT_DEVICE_PASSWORD_INPUT:-}" ]; then
      DEVICE_PASS="$MQTT_DEVICE_PASSWORD_INPUT"
    else
      DEVICE_PASS="$(openssl rand -base64 24 | tr -d '\n/+=')"
    fi
    printf '%s:%s\n' "$HARDWARE_ID" "$DEVICE_PASS" | docker exec -i aiot_mosquitto sh -c '
      set -eu
      umask 077
      PW_FILE="$1"
      HW_ID="$2"
      TMP_ENTRY="$(mktemp /tmp/mqentry.XXXXXX)"
      TMP_NEXT="$(mktemp /tmp/mqnext.XXXXXX)"
      trap "rm -f \"$TMP_ENTRY\" \"$TMP_NEXT\"" EXIT INT TERM
      cat > "$TMP_ENTRY"
      chmod 0600 "$TMP_ENTRY"
      mosquitto_passwd -U "$TMP_ENTRY"
      touch "$PW_FILE"
      awk -F: -v target="$HW_ID" "$1 != target" "$PW_FILE" > "$TMP_NEXT"
      cat "$TMP_ENTRY" >> "$TMP_NEXT"
      mv "$TMP_NEXT" "$PW_FILE"
      chown mosquitto:mosquitto "$PW_FILE"
      chmod 0700 "$PW_FILE"
      kill -HUP 1
    ' _ "$PASSWD_FILE" "$HARDWARE_ID"
    echo "MQTT user provisioned: hardwareId=${HARDWARE_ID}"
    if [ -z "$THIRD_ARG" ] && [ -z "${MQTT_DEVICE_PASSWORD_INPUT:-}" ]; then
      echo "Generated MQTT password (store securely on device): ${DEVICE_PASS}"
    fi
    ;;
  revoke)
    docker exec aiot_mosquitto sh -c '
      set -eu
      if [ -f "$1" ]; then
        if grep -q "^${2}:" "$1"; then
          mosquitto_passwd -D "$1" "$2"
        else
          echo "MQTT user not found in password file: $2" >&2
        fi
        chown mosquitto:mosquitto "$1"
        chmod 0700 "$1"
        kill -HUP 1
      fi
    ' _ "$PASSWD_FILE" "$HARDWARE_ID"
    if [ "$THIRD_ARG" = "--kick" ]; then
      docker restart aiot_mosquitto >/dev/null
      echo "MQTT user revoked and broker restarted to terminate active sessions: hardwareId=${HARDWARE_ID}"
    else
      echo "MQTT user revoked (re-run with --kick to terminate any currently open TCP session): hardwareId=${HARDWARE_ID}"
    fi
    ;;
  *)
    echo "Unknown action: $ACTION (expected add or revoke)" >&2
    exit 1
    ;;
esac
