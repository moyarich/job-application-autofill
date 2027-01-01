#!/bin/sh
set -eu
umask 077
command -v bw >/dev/null || { echo "Rebuild the API with npm run dev -- --build first." >&2; exit 1; }
test "${EMPLOYER_CREDENTIAL_STORE:-}" = bitwarden || { echo "Set EMPLOYER_CREDENTIAL_STORE=bitwarden and recreate the API first." >&2; exit 1; }
server=${MOYA_VAULT_SERVER:-http://vaultwarden}
status=$(bw status)
state=$(printf '%s' "$status" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).status')
if [ "$state" = unauthenticated ]; then
  bw config server "$server"
  bw login --quiet
else
  printf '%s' "$status" | node -e 'if (JSON.parse(require("fs").readFileSync(0,"utf8")).serverUrl !== process.argv[1]) process.exit(1)' "$server" ||
    { echo "CLI already connected to another vault. Check bw status before changing servers." >&2; exit 1; }
fi
tmp=$(mktemp /dev/shm/moya-bw.XXXXXX)
trap 'rm -f "$tmp"' EXIT
bw unlock --raw > "$tmp"
test -s "$tmp"
BW_SESSION=$(cat "$tmp") bw sync --quiet
mv -f "$tmp" /dev/shm/moya-bw-session
echo "Vault unlocked for this API container."
