#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

usage() {
  echo "Cach dung: deploy/verify-prod.sh [ten-mien] [--remote-only] [--expect-simulator]" >&2
  exit 1
}

DOMAIN=""
REMOTE_ONLY="false"
EXPECT_SIMULATOR="false"

while [ $# -gt 0 ]; do
  case "$1" in
    --remote-only)
      REMOTE_ONLY="true"
      ;;
    --expect-simulator)
      EXPECT_SIMULATOR="true"
      ;;
    -h|--help)
      usage
      ;;
    -*)
      echo "Tham so khong hop le: $1" >&2
      usage
      ;;
    *)
      if [ -z "$DOMAIN" ]; then
        DOMAIN="$1"
      else
        echo "Thua tham so: $1" >&2
        usage
      fi
      ;;
  esac
  shift
done

if [ -z "$DOMAIN" ] && [ -f .env ]; then
  DOMAIN="$(awk -F= '/^DOMAIN=/{print $2; exit}' .env || true)"
fi

if [ -z "$DOMAIN" ]; then
  echo "Khong xac dinh duoc ten mien. Truyen ten mien lam tham so hoac cau hinh DOMAIN trong .env." >&2
  exit 1
fi

if ! [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$ ]]; then
  echo "Ten mien khong hop le: $DOMAIN" >&2
  exit 1
fi

PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0

record_pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '[PASS] %s\n' "$1"
}

record_warn() {
  WARN_COUNT=$((WARN_COUNT + 1))
  printf '[WARN] %s\n' "$1"
}

record_fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  printf '[FAIL] %s\n' "$1"
}

run_with_timeout() {
  local SECS="$1"
  shift
  if command -v timeout >/dev/null 2>&1; then
    timeout "$SECS" "$@"
  else
    "$@"
  fi
}

resolve_ipv4() {
  local HOST="$1"
  local IP=""
  if command -v dig >/dev/null 2>&1; then
    IP="$(dig +short A "$HOST" 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)"
  fi
  if [ -z "$IP" ] && command -v getent >/dev/null 2>&1; then
    IP="$(getent ahostsv4 "$HOST" 2>/dev/null | awk '{print $1; exit}' || true)"
  fi
  if [ -z "$IP" ] && command -v nslookup >/dev/null 2>&1; then
    IP="$(nslookup -type=A "$HOST" 2>/dev/null | awk '/^Name:/{in_ans=1; next} in_ans && /^Address:/{gsub(/\r/, "", $2); if ($2 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) {print $2; exit}}' || true)"
  fi
  printf '%s' "$IP"
}

is_cloudflare_proxy_ip() {
  local IP="$1"
  [[ "$IP" =~ ^104\.(1[6-9]|2[0-9]|3[0-1])\. ]] || \
  [[ "$IP" =~ ^172\.(6[4-9]|7[0-1])\. ]] || \
  [[ "$IP" =~ ^188\.114\. ]] || \
  [[ "$IP" =~ ^162\.159\. ]]
}

check_http_status() {
  local LABEL="$1"
  local URL="$2"
  local EXPECTED="$3"
  local CODE
  CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$URL" 2>/dev/null || true)"
  CODE="${CODE:-000}"
  if [ "$CODE" = "$EXPECTED" ]; then
    record_pass "${LABEL}: HTTP ${CODE}"
  else
    record_fail "${LABEL}: ky vong HTTP ${EXPECTED}, nhan HTTP ${CODE}"
  fi
}

echo "=== Kiem chung Production cho ${DOMAIN} (remote_only=${REMOTE_ONLY}, expect_simulator=${EXPECT_SIMULATOR}) ==="

RESOLVED_IP="$(resolve_ipv4 "$DOMAIN")"
if [ -n "$RESOLVED_IP" ]; then
  if is_cloudflare_proxy_ip "$RESOLVED_IP"; then
    record_warn "DNS A ${DOMAIN} -> ${RESOLVED_IP} (co dau hieu Cloudflare Proxy dam may cam; MQTTS 8883 can ban ghi DNS-Only dam may xam)"
  else
    record_pass "DNS A ${DOMAIN} -> ${RESOLVED_IP}"
  fi
else
  record_fail "DNS A ${DOMAIN} chua phan giai duoc IPv4"
fi

if command -v curl >/dev/null 2>&1; then
  check_http_status "Trang chu https://${DOMAIN}/" "https://${DOMAIN}/" "200"
  check_http_status "Kiosk https://${DOMAIN}/kiosk" "https://${DOMAIN}/kiosk" "200"
  check_http_status "Public API https://${DOMAIN}/api/v1/public/rooms" "https://${DOMAIN}/api/v1/public/rooms" "200"
  check_http_status "SockJS/WS proxy https://${DOMAIN}/ws-aiot/info" "https://${DOMAIN}/ws-aiot/info" "200"
  check_http_status "Chan cong khai /actuator/health" "https://${DOMAIN}/actuator/health" "404"
  check_http_status "Chan cong khai /actuator/prometheus" "https://${DOMAIN}/actuator/prometheus" "404"

  HEADERS="$(curl -sSI --max-time 15 "https://${DOMAIN}/" 2>/dev/null | tr -d '\r' || true)"
  for HDR in "strict-transport-security" "content-security-policy" "x-frame-options" "x-content-type-options"; do
    if printf '%s\n' "$HEADERS" | grep -qi "^${HDR}:"; then
      record_pass "Security header co mat: ${HDR}"
    else
      record_fail "Thieu security header tren https://${DOMAIN}/: ${HDR}"
    fi
  done
else
  record_fail "Thieu lenh curl de kiem tra HTTPS"
fi

if command -v openssl >/dev/null 2>&1; then
  HTTPS_CERT_OUT="$(run_with_timeout 10 openssl s_client -connect "${DOMAIN}:443" -servername "${DOMAIN}" </dev/null 2>/dev/null || true)"
  if printf '%s\n' "$HTTPS_CERT_OUT" | grep -q 'BEGIN CERTIFICATE'; then
    CERT_PEM="$(printf '%s\n' "$HTTPS_CERT_OUT" | openssl x509 2>/dev/null || true)"
    CERT_ISSUER="$(printf '%s\n' "$CERT_PEM" | openssl x509 -noout -issuer 2>/dev/null || true)"
    if printf '%s\n' "$CERT_PEM" | openssl x509 -noout -checkend 604800 >/dev/null 2>&1; then
      record_pass "HTTPS TLS :443 hop le (${CERT_ISSUER})"
    else
      record_warn "HTTPS TLS :443 sap het han trong <= 7 ngay (${CERT_ISSUER})"
    fi
  else
    record_fail "Khong bat tay duoc HTTPS TLS tai ${DOMAIN}:443"
  fi

  MQTT_TLS_ARGS=(-connect "${DOMAIN}:8883" -servername "${DOMAIN}")
  if [ "$REMOTE_ONLY" != "true" ] && [ -f deploy/certs/mqtt/ca.crt ]; then
    MQTT_TLS_ARGS+=(-CAfile deploy/certs/mqtt/ca.crt)
  fi
  MQTT_OUT="$(run_with_timeout 10 openssl s_client "${MQTT_TLS_ARGS[@]}" </dev/null 2>&1 || true)"
  if printf '%s\n' "$MQTT_OUT" | grep -q 'BEGIN CERTIFICATE'; then
    MQTT_SAN="$(printf '%s\n' "$MQTT_OUT" | openssl x509 -noout -ext subjectAltName 2>/dev/null || true)"
    if printf '%s\n' "$MQTT_SAN" | grep -q "DNS:${DOMAIN}"; then
      record_pass "MQTTS TLS :8883 SAN khop DNS:${DOMAIN}"
    else
      record_fail "MQTTS TLS :8883 SAN khong chua DNS:${DOMAIN} (${MQTT_SAN})"
    fi
    if [ "$REMOTE_ONLY" != "true" ] && [ -f deploy/certs/mqtt/ca.crt ]; then
      if printf '%s\n' "$MQTT_OUT" | grep -q 'Verify return code: 0 (ok)'; then
        record_pass "MQTTS TLS :8883 xac thuc thanh cong voi deploy/certs/mqtt/ca.crt"
      else
        record_fail "MQTTS TLS :8883 khong khop deploy/certs/mqtt/ca.crt"
      fi
    fi
  else
    record_fail "Khong ket noi duoc MQTTS TLS tai ${DOMAIN}:8883"
  fi
else
  record_fail "Thieu lenh openssl de kiem tra chung chi TLS"
fi

if [ "$REMOTE_ONLY" != "true" ]; then
  if command -v docker >/dev/null 2>&1; then
    for SVC in aiot_mongodb aiot_mosquitto aiot_backend aiot_frontend aiot_caddy; do
      STATUS="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$SVC" 2>/dev/null || echo "missing")"
      if [ "$STATUS" = "healthy" ]; then
        record_pass "Container ${SVC}: healthy"
      else
        record_fail "Container ${SVC}: ${STATUS}"
      fi
    done

    CADDY_IP="$(docker inspect --format='{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' aiot_caddy 2>/dev/null || true)"
    if [ "$CADDY_IP" = "172.28.0.10" ]; then
      record_pass "Caddy static IP khop trusted proxy: ${CADDY_IP}"
    else
      record_fail "Caddy IP (${CADDY_IP:-rong}) khong khop 172.28.0.10"
    fi

    SIM_RUNNING="$(docker ps --format '{{.Names}}' 2>/dev/null | grep -cx 'aiot_simulator' || true)"
    if [ "$EXPECT_SIMULATOR" = "true" ]; then
      if [ "$SIM_RUNNING" = "1" ]; then
        record_pass "Container aiot_simulator dang chay dung ky vong"
      else
        record_fail "Container aiot_simulator khong chay du da bat --expect-simulator"
      fi
    else
      if [ "$SIM_RUNNING" = "0" ]; then
        record_pass "Production sach: container aiot_simulator da tat"
      else
        record_fail "Container aiot_simulator van dang chay o che do production sach"
      fi
      if [ -f .env ]; then
        SEED_VAL="$(awk -F= '/^SEED_DEMO_MQTT_DEVICES=/{print $2; exit}' .env || true)"
        if [ "${SEED_VAL:-false}" = "false" ]; then
          record_pass "SEED_DEMO_MQTT_DEVICES=false trong .env"
        else
          record_fail "SEED_DEMO_MQTT_DEVICES=${SEED_VAL} (can false o production sach)"
        fi
      fi
      DEMO_USERS="$(bash deploy/mqtt-device-user.sh list 2>/dev/null | grep -E '^ESP32_TQB_411_' || true)"
      if [ -z "$DEMO_USERS" ]; then
        record_pass "Mosquitto khong con tai khoan demo ESP32_TQB_411_*"
      else
        record_fail "Mosquitto van con tai khoan demo: ${DEMO_USERS}"
      fi
    fi

    EXPOSED_INTERNAL="$(docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null | grep -E '0\.0\.0\.0:(1883|3000|8080|27017)->|:::(1883|3000|8080|27017)->' || true)"
    if [ -z "$EXPOSED_INTERNAL" ]; then
      record_pass "Khong co cong noi bo (1883/3000/8080/27017) bi mo cong khai"
    else
      record_fail "Phat hien cong noi bo mo cong khai: ${EXPOSED_INTERNAL}"
    fi
  else
    record_fail "Thieu docker de kiem tra container cuc bo (dung --remote-only neu chay tu xa)"
  fi
fi

echo "=== Tong ket: PASS=${PASS_COUNT}, WARN=${WARN_COUNT}, FAIL=${FAIL_COUNT} ==="
if [ "$FAIL_COUNT" -gt 0 ]; then
  exit 1
fi
