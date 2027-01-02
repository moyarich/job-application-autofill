# Local setup

## Development launcher

Run `npm ci` and `npm run dev` from the repository root. The launcher creates a Python environment for OCR and sets a random `WEB_VNC_PASSWORD` in the private `.env` file if you haven't supplied one.

The dashboard uses port 5173, API 5174, local model 5175, Vaultwarden 5176
and database viewer 5177. The launcher includes the bundled model server
when using the default local provider. Set `COMPOSE_PROFILES=vaultwarden,db-viewer,llm`
in your private `.env` to start all five services in either mode. Configure
TLS and a viewer password first. Remove `llm` if switching to an external provider.
The model server starts without loading weights.

- Rebuild the containers with `npm run dev -- --build`.
- Change the dashboard port with `npm run dev -- --port 5180`.
- Run only the frontend with `npm run dev:web` if the API is already running.

## Run with Docker Compose

For manual Docker Compose usage, configure a private VNC password in an untracked `.env` file, then start the stack:

```sh
test -f .env || cp .env.example .env
# Edit .env and set WEB_VNC_PASSWORD before starting.
npm run secrets:setup
docker compose up --build
```

Open http://localhost:5173. The interactive browser viewer is embedded in the application review panel, with a full-window option. The Node server authenticates to VNC using `WEB_VNC_PASSWORD` without exposing the value through the API. Override the dashboard port with `JAA_WEB_PORT=5180`.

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

## Local encryption key

The development launcher provisions `.secrets/encryption_key` automatically. For manual Compose startup, run `npm run secrets:setup` first. The key is excluded from Git and Docker builds and mounted only in the API container. Back it up separately from the database. If the key is missing while a workspace database exists, restore it rather than generating a replacement. This provisions the key for future per-user vault encryption; it does not yet change vault authentication.

Each signed-in account can connect its own Vaultwarden credentials in **Connections**. The API encrypts optional automatic-unlock credentials with the local key; manual-unlock secrets are not persisted. The legacy shared vault Compose override is removed. See [Workday accounts](workday.md).

## Accounts and storage

Create an account with a username and a password of 15–256 characters. The first account can start and stop the local model. Every account owns exactly one profile. Rename the display name on **Profile**. To change users, sign out in the sidebar. Save your password in a password manager. There is currently no password recovery option.

The API stores Argon2id password hashes and keeps sessions in memory. Restarting it signs everyone out. Sessions expire after 30 minutes of inactivity. After five minutes, sensitive actions such as deletion and submitting applications require password confirmation. Only one session at a time can use the shared employer desktop. Close your application browser or sign out to release it.

SQLite schema 22 starts fresh. Docker uses `./sqlite-data/workspace-v22.sqlite`. Outside Docker the default is `data/workspace-v22.sqlite` relative to the API process. Remove any old `JAA_DB_PATH` override or point it at an empty file. Older databases remain untouched and cannot be imported or opened by this version.

Stop the API before copying the database and its WAL files. Protect backups like the original database. Registration is open to anyone who can reach the dashboard, so keep the service on localhost.

### Database viewer

Start the optional read-only SQLite viewer:

```sh
docker compose --profile db-viewer up -d db-viewer
````

Open http://localhost:5177 to inspect tables and run read-only queries. Set `JAA_DB_VIEWER_PORT` to override the port. Stop it with `docker compose --profile db-viewer stop db-viewer` when finished. The viewer bypasses application account permissions and exposes all users' records to anyone with local access; never publish it externally. It is disabled by default.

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

Keep the dashboard on localhost. Never expose the web, API or VNC ports through a public tunnel or proxy.

Keep résumé files, database copies and secrets out of Git. Check staged files before committing, especially JSON exports. The API processes documents locally and removes temporary application files when the session closes.

## App environment variables

Use the `JAA_` prefix (Job Application Autofill) for app-specific settings.
When upgrading, rename existing `MOYA_` keys to `JAA_` and keep their values.
Rebuild existing images after migrating so they read the new names.

## Optional Vaultwarden HTTPS

Both launch modes use the TLS configuration in `docker-compose.yml`.
The development launcher adds `docker-compose.dev.yml` for source mounts and
live reload. Remove any old `COMPOSE_FILE` and `MOYA_COMPOSE_OVERRIDE` entries
that pointed to a separate HTTPS file.

Before enabling the vault, place these files in the Git-ignored directory
`.secrets/tls/`. Keep the private key readable only by its owner.

- `server.pem` is the server certificate covering both `localhost` and `vaultwarden`.
- `server-key.pem` is its matching private key.
- `public/ca.pem` is the issuing CA certificate. Only this subdirectory is
  mounted for API trust. Keep the CA private key outside the project.

Trust the issuing CA in your browser. Set `COMPOSE_PROFILES=vaultwarden` in
`.env` and start with `docker compose up -d` or `npm run dev`. Recreate the
API after adding the CA. Open https://localhost:5176 and use
`https://vaultwarden:80` for the internal service in Connections. The existing
container port 80 serves TLS. The dashboard stays on localhost HTTP.

For first-time registration, run `npm run vaultwarden:register` and follow the [vault setup steps](workday.md#create-a-local-vault-account).
