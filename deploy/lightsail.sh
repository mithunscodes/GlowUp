#!/bin/bash
# Create a Lightsail server for Glow-Up and set it up, from a Mac with the AWS CLI signed in.
#   bash deploy/lightsail.sh            # shows the plan and the monthly price, creates nothing
#   bash deploy/lightsail.sh --yes      # creates it
#   GLOWUP_ENV=~/path/.env bash deploy/lightsail.sh --yes   # also copies the keys up (never into git)
# Region: AWS_REGION if set, else ap-southeast-2 (Sydney), the region our AWS
# project allows. The CLI's own configured region is ignored on purpose.
set -euo pipefail
NAME="${GLOWUP_INSTANCE:-glowup}"
REGION="${AWS_REGION:-ap-southeast-2}"
# Lightsail key pairs belong to one region, so the saved key is per region too.
KEY="$HOME/.ssh/glowup-lightsail-$REGION.pem"
aws() { command aws --region "$REGION" "$@"; }

aws sts get-caller-identity --query Arn --output text >/dev/null || {
  echo "The AWS CLI is not signed in. Run:  aws login --region $REGION   (then run this again)"; exit 1; }
ZONE="$(aws lightsail get-regions --include-availability-zones --query "regions[?name=='$REGION'].availabilityZones[0].zoneName" --output text)"
# Smallest Linux plan with at least 1 GB of memory (the build needs it) and a public
# IPv4 address: the cheapest plans are IPv6-only ("_ipv6_" ids), which sslip.io,
# Let's Encrypt over IPv4 and many visitors can't reach.
read -r BUNDLE PRICE RAM <<<"$(aws lightsail get-bundles --query "bundles[?isActive && contains(supportedPlatforms, 'LINUX_UNIX') && ramSizeInGb >= \`1\` && !contains(bundleId, 'ipv6')] | sort_by(@, &price)[0].[bundleId, price, ramSizeInGb]" --output text)"
BLUEPRINT="$(aws lightsail get-blueprints --query "blueprints[?starts_with(blueprintId, 'ubuntu_24')].blueprintId | [0]" --output text)"
echo "Plan: $NAME in $ZONE, $BLUEPRINT, bundle $BUNDLE ($RAM GB) at \$$PRICE a month, plus a free static IP while attached."
[ "${1:-}" = "--yes" ] || { echo "Nothing created. Run again with --yes to create it."; exit 0; }

if [ ! -f "$KEY" ]; then
  if aws lightsail get-key-pair --key-pair-name "$NAME-key" >/dev/null 2>&1; then
    echo "Lightsail already has a key pair $NAME-key in $REGION, but $KEY is missing on this Mac."
    echo "Delete it in the Lightsail console (or set GLOWUP_INSTANCE to a new name) and run this again."
    exit 1
  fi
  mkdir -p "$HOME/.ssh"
  aws lightsail create-key-pair --key-pair-name "$NAME-key" --query privateKeyBase64 --output text > "$KEY"
  chmod 600 "$KEY"
fi
OLD_BUNDLE="$(aws lightsail get-instance --instance-name "$NAME" --query instance.bundleId --output text 2>/dev/null || true)"
case "$OLD_BUNDLE" in *ipv6*)
  echo "The existing server $NAME is on an IPv6-only plan ($OLD_BUNDLE) and can't be reached over IPv4."
  echo "Delete it (aws lightsail delete-instance --instance-name $NAME --region $REGION) and run this again."
  exit 1;;
esac
CREATED=""
if ! aws lightsail get-instance --instance-name "$NAME" >/dev/null 2>&1; then
  CREATED=1
  aws lightsail create-instances --instance-names "$NAME" --availability-zone "$ZONE" \
    --blueprint-id "$BLUEPRINT" --bundle-id "$BUNDLE" --key-pair-name "$NAME-key" >/dev/null
fi
until [ "$(aws lightsail get-instance-state --instance-name "$NAME" --query state.name --output text)" = running ]; do sleep 5; done
aws lightsail get-static-ip --static-ip-name "$NAME-ip" >/dev/null 2>&1 || aws lightsail allocate-static-ip --static-ip-name "$NAME-ip" >/dev/null
# Attaching fails harmlessly when it is already attached: check where it ended up instead.
aws lightsail attach-static-ip --static-ip-name "$NAME-ip" --instance-name "$NAME" >/dev/null 2>&1 || true
ATTACHED="$(aws lightsail get-static-ip --static-ip-name "$NAME-ip" --query staticIp.attachedTo --output text)"
[ "$ATTACHED" = "$NAME" ] || { echo "The static IP $NAME-ip is attached to '$ATTACHED', not $NAME. Attach it in the Lightsail console and run this again."; exit 1; }
aws lightsail put-instance-public-ports --instance-name "$NAME" --port-infos \
  fromPort=22,toPort=22,protocol=tcp fromPort=80,toPort=80,protocol=tcp fromPort=443,toPort=443,protocol=tcp >/dev/null
IP="$(aws lightsail get-static-ip --static-ip-name "$NAME-ip" --query staticIp.ipAddress --output text)"
# A new server behind the same static IP has a new host key: forget the old one.
[ -z "$CREATED" ] || ssh-keygen -R "$IP" >/dev/null 2>&1 || true
echo "Server $IP: waiting for SSH…"
for i in $(seq 1 60); do
  ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=5 -o BatchMode=yes "ubuntu@$IP" true 2>/dev/null && break
  [ "$i" = 60 ] && { echo "No SSH on $IP after 5 minutes. Check the server in the Lightsail console, and that port 22 is open."; exit 1; }
  sleep 5
done
if [ -n "${GLOWUP_ENV:-}" ]; then
  # The keys go straight to the server's home folder, readable by its user only.
  ssh -i "$KEY" "ubuntu@$IP" 'umask 077; cat > glowup.env' < "$GLOWUP_ENV"
  echo "Copied the keys to the server."
fi
ssh -i "$KEY" "ubuntu@$IP" "git clone -q https://github.com/mithunscodes/GlowUp.git 2>/dev/null || true; bash GlowUp/deploy/setup-server.sh $IP"
HOST="$(echo "$IP" | tr . -).sslip.io"
if [ -n "${GLOWUP_ENV:-}" ]; then
  echo "Checking https://$HOST from here (the certificate can take a minute)…"
  sleep 20
  node "$(dirname "$0")/../scripts/check-deploy.mjs" "https://$HOST" || echo "Some checks failed: see above, and: ssh -i $KEY ubuntu@$IP pm2 logs glowup"
else
  echo "Next: copy the keys:  ssh -i $KEY ubuntu@$IP 'umask 077; cat > glowup.env' < <your .env>"
  echo "then run the setup again (it adds GLOWUP_PUBLIC_URL and restarts):  ssh -i $KEY ubuntu@$IP 'bash GlowUp/deploy/setup-server.sh $IP'"
fi
