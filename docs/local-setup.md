# Local setup

## Development launcher

Run `npm ci` and `npm run dev` from the repository root. The launcher creates a Python environment for OCR and sets a random `WEB_VNC_PASSWORD` in the private `.env` file if you haven't supplied one.

- Rebuild the containers with `npm run dev -- --build`.
- Change the dashboard port with `npm run dev -- --port 5175`.
- Run only the frontend with `npm run dev:web` if the API is already running.

## Run with Docker Compose

For manual Docker Compose usage, configure a private VNC password in an untracked `.env` file, then start the stack:

```sh
test -f .env || cp .env.example .env
# Edit .env and set WEB_VNC_PASSWORD before starting.
docker compose up --build
```

Open http://localhost:5173. The interactive browser viewer is embedded in the application review panel, with a full-window option. The Node server authenticates to VNC using `WEB_VNC_PASSWORD` without exposing the value through the API. Override the dashboard port with `MOYA_WEB_PORT=5174`.

Compose uses `docker/Dockerfile` for the React/Vite `web` service and the Node/Playwright/Python `api` service. The API installs the pinned `resume-ocr` wheel and invokes its module as a subprocess. No OCR HTTP service, private OCR network, or source-directory mount is required. The frontend remains free of Python and OCR dependencies. Rebuild the API image after changing its Python dependency.

**Interactive browser review:** Docker launches Chromium in an Xvfb desktop with noVNC (password protected). Only the dashboard is published on the host loopback interface. VNC services are internal to the API container. Before final submission you must open the viewer, inspect the actual employer form, complete any mandatory fields, check the review acknowledgment, and explicitly click **Confirm & submit**. VNC password authentication uses a legacy protocol (only the first eight password bytes are significant); do not expose VNC ports externally or use this setup across an untrusted network. Node authenticates internally, and the embedded viewer never receives or stores the environment password. The display is shared among application sessions.

## Run without Docker

Requires Node.js 22.13+ (for built-in node:sqlite), Chromium for Playwright, Python 3.12–3.14 and Poetry for the local PDF OCR environment.

```sh
npm ci
npx playwright install chromium
# Install Poetry first (e.g. pipx install poetry)
python -m venv .venv
npm run build:python
# Set PYTHON_EXECUTABLE to the installed environment reported by the build.
```

For advanced host-only development without the Docker noVNC viewer, run these in two terminals:

```sh
PYTHON_EXECUTABLE="$(cd packages/resume && poetry env info --executable)" npm run dev:server
npm run dev --workspace apps/playground
```

Open http://localhost:5173.

## Storage and backups

SQLite stores résumé data, applications, notes and statuses. The app saves edits automatically. If another tab saves a conflicting change, reload before editing again.

- Docker uses `./sqlite-data/job_application_autofill.sqlite` on the host. Rebuilding containers leaves this directory intact.
- Outside Docker, the default is `./data/job_application_autofill.sqlite` relative to the API working directory. Set `MOYA_DB_PATH` to override it.
- If you still use `moyaapply.sqlite`, keep the current path until you migrate the file. Changing the path alone creates an empty database.

Stop the API before copying the database and its WAL files, or use SQLite’s online backup command. Keep backups private. SQLite excludes original PDFs, screenshots and live browser sessions.

### Migrate from the previous Docker named volume

If you already have saved applications from before this change, stop the application **before** copying the SQLite database and its WAL files:

```sh
docker compose down
mkdir -p sqlite-data
# Check that the old named volume exists before attempting migration.
docker volume inspect moyaapply_moya_data
# Copy all database files (including SQLite WAL/SHM files) to the host folder.
docker run --rm \
  -v moyaapply_moya_data:/from:ro \
  -v "$PWD/sqlite-data:/to" \
  alpine:3.20 sh -c 'cp -a /from/. /to/'
```

Run `npm run dev` and verify your saved résumé and application history. Keep the old volume until you confirm the migration; `docker compose down` does not delete it. This step is needed only when migrating from the previous named-volume configuration.

## Application pages and viewer connection

Apply opens a dedicated page identified by the saved application UUID. New IDs use
UUID v5 of the trimmed Company, Role and Job URL tuple; adding the same tuple is
blocked as a duplicate. Existing saved IDs remain unchanged. Each page retrieves
only the browser session for its application, and different jobs can have open
sessions at the same time. Application status updates are saved individually.

The Node API authenticates with x11vnc using `WEB_VNC_PASSWORD` from `.env`.
The browser uses a session-checked WebSocket proxy without receiving the password
in an API response, URL, or browser storage. Browser windows have separate
application contexts but share the local virtual desktop; focusing an application
viewer brings that job's browser window forward.

Set `NODE_ENV=development` in the root `.env` for local development. Compose passes
it to the API and web services, defaulting to `development` when absent. Changing
it requires recreating the containers. Setting `NODE_ENV=production` alone does
not replace the current Vite development server with a production deployment.

## Security

Keep the dashboard on localhost. Anyone with dashboard access can read personal data. Never expose the web, API or VNC ports through a public tunnel or proxy.

Keep résumé files, database copies and secrets out of Git. Check staged files before committing, especially JSON exports. The API processes documents locally and removes temporary application files when the session closes.
