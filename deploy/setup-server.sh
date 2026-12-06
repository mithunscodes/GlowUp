#!/bin/bash
# Set up Glow-Up on a fresh Ubuntu 24.04 server (AWS Lightsail or any VPS).
#   bash deploy/setup-server.sh <public-ip-or-domain>
# Installs Node 22, pm2 and Caddy, builds the app, runs it on :8787 behind HTTPS.
# With an IP and no domain, it uses <ip-with-dashes>.sslip.io so HTTPS still works.
# Keys go in ~/glowup.env on the server (see deploy/glowup.env.example), never in git.
set -euo pipefail
TARGET="${1:?give the server public IP or domain}"
if [[ "$TARGET" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then HOST="$(echo "$TARGET" | tr . -).sslip.io"; else HOST="$TARGET"; fi
APP_DIR="$HOME/GlowUp"

export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg git debian-keyring debian-archive-keyring apt-transport-https

if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi
command -v pm2 >/dev/null || sudo npm install -g pm2

[ -d "$APP_DIR/.git" ] || git clone https://github.com/mithunscodes/GlowUp.git "$APP_DIR"
cd "$APP_DIR"
git pull --ff-only
npm ci
npm run build

if [ ! -f "$HOME/glowup.env" ]; then
  cp deploy/glowup.env.example "$HOME/glowup.env"
  chmod 600 "$HOME/glowup.env"
  echo "Created ~/glowup.env from the example: fill in the keys, then: pm2 restart glowup"
fi
grep -q '^GLOWUP_PUBLIC_URL=' "$HOME/glowup.env" || echo "GLOWUP_PUBLIC_URL=https://$HOST" >> "$HOME/glowup.env"

GLOWUP_ENV="$HOME/glowup.env" pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null

sed "s/{HOST}/$HOST/" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy
echo "Glow-Up: https://$HOST"
