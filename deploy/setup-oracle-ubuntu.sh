#!/usr/bin/env bash
set -euo pipefail

TARGET_USER="${SUDO_USER:-$USER}"

sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  ca-certificates curl gnupg git openssl cron iptables-persistent \
  age rclone fail2ban unattended-upgrades chrony logrotate

if ! command -v docker >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
  . /etc/os-release
  ARCH="$(dpkg --print-architecture)"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" | \
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
    docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if id "$TARGET_USER" >/dev/null 2>&1; then
  sudo usermod -aG docker "$TARGET_USER"
fi

sudo systemctl enable --now chrony fail2ban

cat <<'EOF' | sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

sudo install -m 0755 -d /etc/ssh/sshd_config.d
cat <<'EOF' | sudo tee /etc/ssh/sshd_config.d/99-aiot-hardening.conf >/dev/null
PasswordAuthentication no
PermitRootLogin prohibit-password
PubkeyAuthentication yes
KbdInteractiveAuthentication no
X11Forwarding no
EOF
if sudo sshd -t 2>/dev/null; then
  sudo systemctl reload ssh 2>/dev/null || sudo systemctl reload sshd 2>/dev/null || true
fi

if ! swapon --show | grep -q '/swapfile'; then
  if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile 2>/dev/null || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
  fi
  sudo swapon /swapfile
fi
if ! grep -q '^/swapfile ' /etc/fstab; then
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

open_port_table() {
  local CMD="$1"
  local PROTO="$2"
  local PORT="$3"
  if ! command -v "$CMD" >/dev/null 2>&1; then
    return
  fi
  if sudo "$CMD" -C INPUT -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT 2>/dev/null; then
    return
  fi
  local REJECT_LINE
  REJECT_LINE="$(sudo "$CMD" -L INPUT --line-numbers -n | awk '$2 == "REJECT" {print $1; exit}')"
  if [ -n "$REJECT_LINE" ]; then
    sudo "$CMD" -I INPUT "$REJECT_LINE" -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT
  else
    sudo "$CMD" -A INPUT -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT
  fi
}

for SPEC in "tcp:80" "tcp:443" "udp:443" "tcp:8883"; do
  PROTO="${SPEC%%:*}"
  PORT="${SPEC##*:}"
  open_port_table iptables "$PROTO" "$PORT"
  open_port_table ip6tables "$PROTO" "$PORT"
  if command -v ufw >/dev/null 2>&1 && sudo ufw status 2>/dev/null | grep -q "Status: active"; then
    sudo ufw allow "${PORT}/${PROTO}" >/dev/null || true
  fi
done
sudo netfilter-persistent save

echo "Hoan tat. Dang xuat SSH roi dang nhap lai (${TARGET_USER}) de dung lenh docker khong can sudo."
echo "Nho mo cong 80/443 va 8883 (MQTTS TLS) trong Security List cua VCN tren Oracle Cloud Console. Khong mo cong 1883."
