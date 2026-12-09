#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ $# -lt 1 ]; then
  echo "Usage: deploy/generate-mqtt-certs.sh <domain> [--force]"
  exit 1
fi

DOMAIN="$1"
FORCE="${2:-}"
CERT_DIR="deploy/certs/mqtt"

if ! [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "Invalid domain: $DOMAIN"
  exit 1
fi

command -v openssl >/dev/null 2>&1 || { echo "Missing openssl"; exit 1; }

if [ -f "${CERT_DIR}/server.crt" ] && [ "$FORCE" != "--force" ]; then
  echo "MQTT TLS certificates already exist in ${CERT_DIR}. Pass --force to regenerate."
  exit 0
fi

umask 077
mkdir -p "$CERT_DIR"
TMP_EXT="$(mktemp)"
trap 'rm -f "$TMP_EXT" "${CERT_DIR}/server.csr" "${CERT_DIR}/ca.srl"' EXIT

cat > "$TMP_EXT" <<EOF
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:${DOMAIN},DNS:mosquitto,IP:127.0.0.1
EOF

openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -nodes \
  -keyout "${CERT_DIR}/ca.key" \
  -out "${CERT_DIR}/ca.crt" \
  -subj "/CN=AIoTLibTQB-MQTT-Root-CA"

openssl req -newkey rsa:2048 -nodes \
  -keyout "${CERT_DIR}/server.key" \
  -out "${CERT_DIR}/server.csr" \
  -subj "/CN=${DOMAIN}"

openssl x509 -req -in "${CERT_DIR}/server.csr" \
  -CA "${CERT_DIR}/ca.crt" -CAkey "${CERT_DIR}/ca.key" -CAcreateserial \
  -out "${CERT_DIR}/server.crt" \
  -days 825 -sha256 -extfile "$TMP_EXT"

chmod 600 "${CERT_DIR}/ca.key" "${CERT_DIR}/server.key"
chmod 644 "${CERT_DIR}/ca.crt" "${CERT_DIR}/server.crt"

echo "Generated MQTTS TLS certificates in ${CERT_DIR} for SAN: DNS:${DOMAIN}, DNS:mosquitto, IP:127.0.0.1"
echo "Embed ${CERT_DIR}/ca.crt into ESP32 firmware."
