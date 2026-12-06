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
# The smallest plans have 1 GB of memory and no swap: npm ci and the build can run out.
if [ "$(swapon --noheadings | wc -l)" -eq 0 ]; then
  sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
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
# Keep pm2's logs from filling the small disk.
pm2 describe pm2-logrotate >/dev/null 2>&1 || { pm2 install pm2-logrotate >/dev/null && pm2 set pm2-logrotate:max_size 10M >/dev/null && pm2 set pm2-logrotate:retain 5 >/dev/null; }

[ -d "$APP_DIR/.git" ] || git clone https://github.com/mithunscodes/GlowUp.git "$APP_DIR"
cd "$APP_DIR"
git pull --ff-only
npm ci
# Don't replace a running server with code whose tests fail (they need no network or keys).
npm test >/dev/null || { echo "Tests failed: not deploying this version"; exit 1; }
npm run build

if [ ! -f "$HOME/glowup.env" ]; then
  cp deploy/glowup.env.example "$HOME/glowup.env"
  chmod 600 "$HOME/glowup.env"
  echo "Created ~/glowup.env from the example: fill in the keys, then: pm2 restart glowup"
fi
if ! grep -q '^GLOWUP_PUBLIC_URL=' "$HOME/glowup.env"; then
  # A file copied from elsewhere may not end in a newline: don't glue the new line onto its last one.
  [ -z "$(tail -c1 "$HOME/glowup.env")" ] || echo >> "$HOME/glowup.env"
  echo "GLOWUP_PUBLIC_URL=https://$HOST" >> "$HOME/glowup.env"
fi

GLOWUP_ENV="$HOME/glowup.env" pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null

sed "s/{HOST}/$HOST/" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy

for i in $(seq 1 15); do
  curl -sf http://localhost:8787/api/health >/dev/null && break
  [ "$i" = 15 ] && { echo "Glow-Up did not answer on :8787: see pm2 logs glowup"; exit 1; }
  sleep 2
done
echo "Glow-Up: https://$HOST"
