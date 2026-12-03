#!/usr/bin/env bash
# Creates .env with random local secrets. Refuses to overwrite an existing file and never prints the values.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -e .env ]; then
  echo ".env already exists; leaving it unchanged"
  exit 0
fi

random() { openssl rand -base64 "$1" | tr -d '=+/\n' | cut -c1-"$2"; }

umask 077
sed \
  -e "s|^POSTGRES_USER=.*|POSTGRES_USER=threatintel|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(random 24 24)|" \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(random 48 48)|" \
  -e "s|^SERVICE_TOKEN=.*|SERVICE_TOKEN=$(random 36 36)|" \
  -e "s|^SEED_ADMIN=.*|SEED_ADMIN=true|" \
  -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$(random 24 20)|" \
  .env.example > .env
echo "Wrote .env. Read ADMIN_PASSWORD from the file to sign in as the seeded admin."
