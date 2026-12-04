#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER"

sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git openssl cron iptables-persistent

open_port() {
  local PROTO="$1"
  local PORT="$2"
  if sudo iptables -C INPUT -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT 2>/dev/null; then
    return
  fi
  local REJECT_LINE
  REJECT_LINE="$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" {print $1; exit}')"
  if [ -n "$REJECT_LINE" ]; then
    sudo iptables -I INPUT "$REJECT_LINE" -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT
  else
    sudo iptables -A INPUT -p "$PROTO" --dport "$PORT" -m state --state NEW -j ACCEPT
  fi
}

open_port tcp 80
open_port tcp 443
open_port udp 443
sudo netfilter-persistent save

echo "Hoan tat. Dang xuat SSH roi dang nhap lai de dung lenh docker khong can sudo."
echo "Nho mo them cong 80/443 trong Security List cua VCN tren Oracle Cloud Console."
