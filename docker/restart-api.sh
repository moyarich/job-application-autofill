#!/bin/sh
# Reload the development server without stopping the container holding the vault session.
set -eu
cd /app
server_pid() {
  for file in /proc/[0-9]*/cmdline; do
    if tr '\000' '\n' < "$file" 2>/dev/null | sed -n '2p' | grep -qxF /app/packages/job-application-api/dist/index.js; then
      basename "$(dirname "$file")"
      return
    fi
  done
  return 1
}
previous=$(server_pid) || { echo "Start the development API first." >&2; exit 1; }
npm run build --workspace packages/job-boards
# Trigger the existing Vite watcher after the external board package is complete.
touch -c packages/job-application-api/index.ts
for attempt in $(seq 1 45); do
  if current=$(server_pid) && [ "$previous" != "$current" ] &&
    node -e 'fetch("http://127.0.0.1:4177/api/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'; then
    echo "Development API restarted and healthy."
    exit 0
  fi
  sleep 1
done
echo "Could not verify an API restart. Check docker compose logs api." >&2
exit 1
