# job-application-autofill

Standalone **React + TypeScript** job application dashboard with a local **Node.js + Playwright** runner. Not a browser extension.

## Persistent local SQLite storage

job-application-autofill stores your **structured résumé JSON**, application records, statuses and notes in a SQLite database rather than browser localStorage. The local API owns the database, not the PDF extractor. The app loads saved records on startup and automatically saves edits. Writes are atomic and revision-checked to avoid silently overwriting another tab's updates; if a conflict occurs, reload to pick up the saved state.

- **Docker Compose:** SQLite is stored on your computer in `./sqlite-data/job_application_autofill.sqlite` (mounted as `/app/data/job_application_autofill.sqlite` in the container), not in a Docker named volume. The `npm run dev` launcher creates `./sqlite-data/` if it does not exist. Data survives Ctrl+C, `docker compose down`, container rebuilds and Docker Desktop shutdown. Even `docker compose down -v` does **not** delete this bind-mounted directory, although that command can remove other named volumes. Keep `./sqlite-data/` private and back it up.
- **Existing installations (migration required):** Before switching from the old named volume `moyaapply_moya_data`, stop Docker Compose and copy its contents to `./sqlite-data/` (see below). Otherwise the new folder starts with an empty SQLite database while the old data remains in its volume. Do not remove the old volume until you have verified the copy.
- **Legacy database filename:** If your installation still uses `moyaapply.sqlite`, keep `MOYA_DB_PATH` pointed at that file until you have backed it up and migrated it. The renamed default is `job_application_autofill.sqlite`; changing the path alone does not move existing data.
- **Git privacy:** `./sqlite-data/` and common SQLite database/WAL/journal filenames are ignored by Git and excluded from Docker builds. Never `git add -f` this directory.
- **Stopping safely:** `npm run dev:down` and Ctrl+C preserve `./sqlite-data/`. Do not delete it unless you want to lose local applications and résumé data.
- **Without Docker:** database at `./data/job_application_autofill.sqlite` relative to the API process working directory. Override with `MOYA_DB_PATH=/absolute/path/job_application_autofill.sqlite`.
- **Backups:** stop the API and copy the SQLite file (and any WAL file), or use SQLite's online backup command while it is running. The database contains personal résumé information; keep backups private.
- **Scope:** structured résumé and tracked job data persist. Uploaded PDF bytes, live Playwright sessions and screenshots are not stored in SQLite; a PDF can be regenerated from JSON when preparing an application. No browser-localStorage migration is provided because this is a new application.

SQLite uses the built-in Node.js `node:sqlite` module (Node.js 22.13+); no native npm packages or external database server are required.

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

## Connect Airtable

Use **Integrations → Connections** to share tracked applications with an Airtable table. This is optional and does not require an AI model or OpenAI account.

1. Generate a private encryption key with `openssl rand -hex 32`, add it to your untracked `.env` as `MOYA_CONNECTOR_KEY`, and restart the API.
2. Create an [Airtable personal access token](https://airtable.com/create/tokens) restricted to the intended bases. Grant `schema.bases:read` and `data.records:read`; add `data.records:write` only if you want to export or push changes.
3. Add an Airtable connection in the dashboard, enter the token, and choose **Test connection**. Connections are read-only by default.
4. Configure the application mapping: select a base, table, and distinct fields for company, job title, URL and notes. Optionally map all six application statuses to distinct Airtable values.
5. Import new applications or export a selected application (writes must be enabled). Existing matching URLs are skipped, not automatically linked.
6. Use **Check for changes** to review linked records, or **Sync now** to apply non-conflicting changes. Conflicts require explicit review. Optional scheduled sync runs only while the local API is running.

Tokens are encrypted in SQLite using the separate encryption key. Keep the key private and back it up separately; losing it prevents decryption. Disconnecting removes the local token and connection history, but does not revoke the Airtable token. Revoke it in Airtable if needed.

Synchronization sends only mapped application fields to the selected Airtable base, not résumé contents or employer credentials. Notes may contain private information: review them before enabling writes. No records are automatically deleted. Remote concurrent edits can race with updates; inspect history and review records after interrupted or failed runs.

See [connector developer documentation](packages/connectors/README.md) for the SDK and [integration architecture](docs/connectors.md) for implementation details.

## Employer account automation

The dashboard tracks candidate account setup **per local person, ATS provider, and employer tenant**. Workday employers have separate accounts even when they share the Workday platform. Greenhouse, Lever, Ashby, and SmartRecruiters use the same employer-scoped flow **when a particular site requires signup**. An application at the same employer can reuse the existing account.

When a new account is required, the application runner attempts to open the employer's registration form and autofill first name, last name and email. In the review panel, **Autofill account signup** can also fill an optional password and password confirmation. Use **Generate** and **Copy** to save a unique password in your password manager before filling it. The optional password is transmitted to the local API only for that request and is **not saved** in SQLite, browser localStorage, session metadata, or logs.

For safety, the automation checks the exact employer host before entering signup fields. It never checks legal agreement boxes, bypasses CAPTCHA or verification, or submits the Create Account form automatically. Complete those steps in the interactive employer browser, then mark the account as created to reuse it. Some employers use SSO or registration on another domain; those steps remain manual. The app's local profiles **do not require sign-in**.

## Start the complete app with npm

```sh
npm ci
npm run dev
```

Run this from the repository root with **Docker Engine/Desktop and Docker Compose v2 installed and running**. It starts the entire stack: React/Vite, the Node API, SQLite storage, Playwright Chromium, and the interactive noVNC browser viewer. The first start creates a private `.env` with a randomly generated VNC password (printed once and saved in the file), unless `WEB_VNC_PASSWORD` is already configured. Custom passwords are preserved. To change ports, edit `.env`.

Open the dashboard at **http://localhost:5173** and access the browser viewer from an application page; the server uses the VNC password from `.env` internally. Stop the stack with Ctrl+C or `npm run dev:down`. View logs with `npm run dev:logs`. SQLite data remains in the local `./sqlite-data/` directory after a normal stop.

`npm run dev:web` runs **only Vite**; it is useful when the API is already running separately and does not start the full application.

`npm run dev` first creates or reuses the repository-root `.venv`, builds the OCR
wheel with Poetry, and installs the pinned Python dependency before starting Docker.

## Run with Docker Compose

For manual Docker Compose usage, configure a private VNC password in an untracked `.env` file, then start the stack:

```sh
cp .env.example .env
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

## Use résumé JSON without a parser

**Résumé parsing is optional.** The canonical data format lives in [`packages/resume/src/resume-schema/resume.schema.json`](packages/resume/src/resume-schema/resume.schema.json), usable without the extraction pipeline. Download [an example JSON résumé](packages/resume/src/resume-schema/resume.example.json), replace the sample information with your own, and open **Candidate profile → Import JSON** (or **Resume parser → Import résumé JSON**).

Importing does **not** call the OCR/PDF parser or require a résumé file. You can edit the profile, then select **Apply** on a saved job. ATS adapters read `profile.contact`, `profile.experience`, and other structured sections directly; a PDF/DOCX attachment is optional and separate. The backend validates the same JSON contract before launching Playwright. Unsupported form fields remain for interactive browser review.

The JSON contains `contact`, `summary`, `experience`, `skills`, `education`, `projects`, `certifications`, `languages`, `awards`, and `source`. `source.fileName` may be empty. There is no legacy flat-profile format or migration layer.

## Application résumé inputs: JSON + PDF

When adding a job application, paste the public HTTPS posting URL first. Moya reads
the employer's published job metadata (structured JobPosting data or page title)
to suggest the role and company. Both fields are editable, and sites requiring
sign-in may require manual entry.

Each tracked application has its own **Resume** selector. Choose a saved resume
for that application before clicking **Apply**. Moya saves the resume association
in SQLite, opens a review page showing the selected version, and waits for you
to confirm **Open employer application**. Changing the active resume elsewhere
does not change the resume assigned to that application.

The JSON résumé drives ATS autofill; a PDF résumé is attached to the employer's application. You can import a schema-valid résumé JSON directly without using OCR or the extractor. For an application, Moya generates a new PDF from the selected resume version's structured JSON, so the attached PDF matches the fields used for autofill. You can export and review the PDF separately before applying.

If the selected resume contains unsupported characters during PDF generation, application preparation reports an error rather than attaching corrupted text. A file-input mismatch or custom upload widget still requires manual completion in the browser viewer. Final submission always requires explicit browser review and confirmation.

## Generate an ATS-friendly PDF from résumé JSON

Import a JSON résumé conforming to [`packages/resume/src/resume-schema/resume.schema.json`](packages/resume/src/resume-schema/resume.schema.json), or optionally parse a PDF/DOCX into that structure. On the **Candidate profile** page, select **Export PDF**; the same action is available next to the parsed profile preview. The browser generates and downloads a standard US Letter PDF without uploading personal information to an external service.

The standalone generator [`packages/resume/src/create-resume/create-pdf.ts`](packages/resume/src/create-resume/create-pdf.ts) creates a single-column, left-aligned document with ordinary headings, plain text bullets, selectable text, reverse-chronological work experience and automatic page breaks. This PDF generation functionality works directly from JSON; it does **not** depend on the extractor, Python, OCR or a source PDF file.

The built-in font supports Latin text; unsupported Unicode characters produce an actionable error rather than a corrupted résumé. As with any résumé, review the finished PDF and follow the employer's file-format instructions.

## Features

- Add, search, and track job applications (persisted in local SQLite).
- PDF/DOCX resume import via the local API, with contact + skills extraction. PDF uses pypdfium2 for embedded text and RapidOCR/ONNX Runtime for scanned-page OCR; DOCX is extracted with Node's built-in ZIP inflater. OCR is only run for pages with insufficient selectable text.
- Preview and correct parsed candidate details; import/export JSON.
- Select a resume and click Apply on a saved job URL to launch a local Playwright browser session.
- The runner fills recognized text fields and attaches the selected resume, stopping for review.
- Explicit confirm-and-submit action; no automatic submissions. Only HTTPS URLs for Greenhouse, Lever, Ashby, Workday, and SmartRecruiters are allowed.
- Session state and screenshot proof retained locally until browser session is closed.

## ATS adapters, login flows and employer-specific questions

The Playwright runner recognizes **Greenhouse, Lever, Ashby, Workday and SmartRecruiters**. Each supported domain has an adapter with common candidate-field mappings, including full-name-only forms. The runner detects sign-in, registration, SSO redirects and security challenges and pauses for manual completion in the noVNC browser. Passwords, verification codes and CAPTCHA solutions are never collected in the dashboard.

Once login has finished, use **I've finished — continue**. On multi-step forms, advance via the live employer browser and click **Refresh form after next step** to inspect newly visible questions. The dashboard can fill _only answers you provide explicitly_. Dropdowns, text areas and checkboxes are supported where their accessible labels and options match; complex autocomplete widgets and unknown controls remain manual. Voluntary demographic questions and sensitive identifiers are not filled automatically.

A browser-fixture suite covers all five ATS adapters without contacting employers:

```sh
npx --no-install vitest run tests/ats
```

For **opt-in, read-only live job-page diagnostics**, provide public application URLs for the ATS systems you want to inspect, then run:

```sh
ATS_LIVE_URLS='{"greenhouse":"https://boards.greenhouse.io/YOUR-COMPANY/jobs/JOB-ID"}' node tests/ats/live-ats-smoke.ts
```

Replace the example URL with a real, publicly accessible job posting. This check only navigates and discovers fields; it does not authenticate, provide candidate data, or submit applications. Login-gated and employer-customized flows require manual end-to-end testing.

## Security & limitations

**Private local use only:** This application has no user sign-in or remote authentication. The Docker dashboard is bound to `127.0.0.1` on the host, while the VNC service is accessible only inside the API container. Do not publish the web port, VNC port, or API through a public reverse proxy or tunnel. Anyone who can access an authorized local dashboard can access the selected profile's resume information; the client marker and profile header are not an authentication mechanism.

The server sends `Cache-Control: no-store` for API responses and returns generic messages for unexpected failures rather than including resume details in logs or error bodies. `.gitignore` and `.dockerignore` exclude common local PDF/DOCX resumes, SQLite files, and sensitive runtime data. These rules do not protect files already committed to Git history or JSON files deliberately added to the repository; review staged files before committing and keep private resume JSON in `sqlite-data/` or another ignored local directory.

In Docker the API listens on the internal Compose network and checks the dashboard origin and custom header. Resume extraction invokes the installed Python package in the API container; browser automation runs in the same container. Neither uses a cloud service. Uploaded resumes are written to temporary files for applying and removed when the session closes. Profile fields in the UI use localStorage; browser selected file bytes only exist for the current page session.

Field mapping remains rule based, and OCR may misread low-quality scans or complex layouts. Review and correct extracted fields before applying. Playwright supports common text inputs; custom selects, MFA, CAPTCHAs, account logins and unknown questions require manual intervention. It does not bypass anti-bot mechanisms. The browser is headed by default and uses Xvfb/noVNC in Docker; `HEADLESS=true` is supported for scripted testing outside the interactive-review Compose setup.

The screenshot is an approximate visual reference, not proof of real ATS coverage. Always verify the destination, content and application result on the employer website.

## Source structure

- `apps/playground`: React + Vite application
- `packages/job-application-autofill`: typed candidate and job models
- `packages/resume`: shared resume types, Markdown/document rendering, and Node extraction
- `packages/resume/src/extract-resume/index.ts`: Node.js resume extraction and profile heuristics
- `packages/resume-ocr/resume_ocr/pdf_ocr.py`: PDFium extraction and RapidOCR fallback
- `packages/resume-ocr/pyproject.toml`: Poetry dependency groups and OCR environment
- `packages/job-boards/`: separate Greenhouse, Lever, Workday, Ashby and SmartRecruiters modules
- `packages/job-boards/automation.ts`: Playwright review-before-submit sessions
- `packages/connectors`: AI-independent connector SDK and native Airtable / remote MCP adapters
- `packages/resume-api/index.ts`: local JSON HTTP API

## Checks

```sh
npm run checks
```

## PDF OCR tests

```sh
cd packages/resume-ocr
poetry install --with test
poetry run python -m unittest discover -s tests -p 'test_*.py' -v
```

To force a particular Python interpreter for the Node backend, set `PYTHON_EXECUTABLE`. By default, the backend checks available Python interpreters for the installed `resume_ocr` module; it does not inspect the source tree or Poetry environments. PDF extraction is local and does not contact an external parsing API. RapidOCR may initialize its inference models on first OCR use.

### Workday account automation from .env

Set `WORKDAY_USERNAME` and `WORKDAY_PASSWORD` in the ignored root `.env` file.
`WORKDAY_USER_EMAIL` is accepted as a username alias. The legacy
`RESUME_SITE_EMAIL` and `RESUME_SITE_PASSWORD` aliases remain supported.
The employer host comes from the saved job URL; no separate host variable is needed.

Choose **Sign up** (the default) or **Log in** when adding a job. The automation
uses the configured credentials on that job's Workday employer website, fills
account fields, and continues signup/login. Verification and unrelated consent
remain in the employer browser. Credentials are not stored in resume data or
returned to the dashboard.

Recreate the API after editing credentials, using both Compose files for local
development: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --force-recreate api`.
The browser viewer uses its separate `WEB_VNC_PASSWORD`.

### Application pages and viewer connection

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

### Standalone application

The real application is `packages/job-application-autofill`. Its entry point mounts
`src/components/App/App.tsx`; feature UI lives under `src/components/*/`, and
API, file, profile and state helpers live under `src/utils/*/`.

```sh
npm run dev --workspace packages/job-application-autofill
npm run build:app
```

The app serves on port 5173. `apps/playground` is a separate documentation entry
on port 5174. Docker and the browser tests target the real application.

### Workspace builds

All packages under `packages/` use Vite to produce JavaScript in `dist/`.
Run `npm run build:js` to build them in dependency order without provisioning
the Python runtime. TypeScript emits declarations for the packages.
The API runs compiled output: `npm run start --workspace packages/resume-api`.
After building dependencies, `npm run dev:server` rebuilds and starts the API.

## Workday accounts with local Vaultwarden

Start the local server with `npm run vaultwarden:start`. Use a dedicated [Vaultwarden account](http://localhost:8222) for job applications. New vault registrations are disabled by default. All local profiles share this connection. The app matches logins by profile, provider, tenant and host.

### Automatic unlock with Docker secrets

1. Obtain the dedicated account's personal API key in Vaultwarden. Create a private directory outside the checkout, accessible only to your user. Store the client ID, client secret and vault master password in three separate files named `bw_client_id`, `bw_client_secret` and `bw_password`. Each file contains just the value. Restrict permissions to the owner.
2. Add these settings to your local `.env`, replacing the example path. Leave `BW_SESSION` unset.

   ```dotenv
   MOYA_COMPOSE_OVERRIDE=docker-compose.vault.yml
   MOYA_VAULT_SECRETS_DIR=/absolute/path/to/private/directory
   ```

3. Run `npm run dev -- --build`. For direct Compose use, include `-f docker-compose.yml -f docker-compose.vault.yml`. The override enables the credential store and mounts secrets only in the API container. For a remote server, set `MOYA_VAULT_SERVER` to its trusted HTTPS URL.
4. Open **Connections → Vaultwarden → Check connection**. Automatic mode signs in on API startup and unlocks the vault. The CLI cache is isolated in container shared memory. If an established session fails, the API tries a fresh login once before reporting an error. A failed sync never triggers registration.

Anyone with access to the API container can potentially read the mounted secrets and access this dedicated vault. Only enable unattended unlock on a trusted machine. To disable it, remove the override and recreate the API container. Keep the secret files outside the repository and Docker build context.

### Manual unlock

Without the override, set `EMPLOYER_CREDENTIAL_STORE=bitwarden` in `.env`, leave `BW_SESSION` unset and run `npm run dev -- --build`. Run `npm run vaultwarden:unlock` or open `docker/Unlock-Vault.command` on macOS. Repeat after recreating the container.

### Choosing an account action

For Workday with Vaultwarden enabled, **Auto** signs in when a saved login exists. Otherwise it starts registration using the profile email and a generated password. **Log in** skips registration even if a password is missing. **Sign up** also checks for a saved login to prevent duplicate registration. Without the vault, Auto keeps the existing sign-up default.

Complete verification in the employer browser and keep the session open until the signed-in application step. Use **Resume autofill** to retry a failed save. Review answers before submitting.

The CLI connects to the Compose service over the private Docker network using HTTP. Use this setup only on a trusted local machine. Closing the browser before successful verification and saving can lose the generated password and require an employer password reset.

### Workday preferences and existing accounts

In **Application preferences**, create a Workday preference and select it for the saved job. Set the exact employer hostname. Cookie acceptance and the Accenture communications checkbox are separate opt-ins. Enter the referral source exactly as it appears in Workday. Contact information comes from the contact linked to the assigned résumé.

For automatic submission, enter the matching Workday requisition ID in **Automatically apply and submit for this requisition only**. Starting or resuming that job may submit it when the Review step is reached. Leave the field empty for manual submission. The runner pauses for missing answers, verification, or an unrecognized step. After a submission attempt, check Candidate Home before retrying. The runner writes a duplicate-submission marker next to the SQLite database.

To import an existing login, use `npm run vaultwarden:save-workday -- PROFILE_ID JOB_ID` in an interactive terminal. The command uses the email linked to the job’s assigned résumé and prompts for the Workday password with input hidden. Never put the vault master password in `.env`. For an HTTPS Compose override, set `MOYA_COMPOSE_OVERRIDE` to its path for the dev launcher and configure `MOYA_VAULT_SERVER` and `NODE_EXTRA_CA_CERTS` inside the API service.
