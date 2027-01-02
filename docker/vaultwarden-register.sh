#!/usr/bin/env bash
# Open the loopback-only vault for a bounded signup window.
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose --profile vaultwarden)
service=(up -d --no-deps vaultwarden)
restore() {
  trap - EXIT
  trap '' INT TERM HUP
  echo "Restoring configured Vaultwarden signup policy..."
  "${compose[@]}" "${service[@]}" || {
    echo "Restore failed. Run npm run vaultwarden:start immediately." >&2
    exit 1
  }
  "${compose[@]}" exec -T vaultwarden sh -c 'echo "SIGNUPS_ALLOWED=$SIGNUPS_ALLOWED"'
}
trap restore EXIT
trap 'exit 130' INT TERM HUP
VAULTWARDEN_SIGNUPS_ALLOWED=true "${compose[@]}" "${service[@]}"
url=$("${compose[@]}" exec -T vaultwarden printenv DOMAIN)
for attempt in {1..30}; do
  if curl -fs --cacert .secrets/tls/public/ca.pem "${url%/}/alive" >/dev/null; then
    echo "Register at ${url%/}/#/register"
    echo "Press Enter when finished. Registration closes automatically after five minutes unless enabled in .env."
    read -r -t 300 || true
    exit 0
  fi
  sleep 1
done
echo "Vaultwarden did not become ready." >&2
exit 1
