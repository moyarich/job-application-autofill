# Docker development

Start the project from the repository root:

```sh
npm run dev
```

Before starting Docker, npm runs `build:python`: it creates the repository-root
`.venv` if missing, makes Poetry available, builds the OCR wheel, and installs the
pinned API dependency. An existing `.venv` is reused, and the wheel is rebuilt so
local Python changes are included. Setup failure stops startup.

Docker then runs the API and frontend with the development Compose override. The local
checkout is mounted at `/app`; dependencies and workspace build outputs stay in
container-managed volumes. Startup refreshes npm workspace links offline before
building the JavaScript packages. Vite watches the API and frontend source.

## Live frontend updates

Keep `npm run dev` running and run `git pull` in the same checkout from another
terminal. React, TypeScript and CSS changes in the frontend source are detected
by Vite through the bind mount, using 300 ms filesystem polling in Docker.
Vite applies hot module replacement or reloads the browser when necessary.
No image rebuild or container restart is needed for ordinary frontend edits.
Dependency changes and changes to prebuilt workspace packages may require a
restart. The image-based Compose configuration does not provide live updates.

The API image includes Node 22, Playwright Chromium, Xvfb/noVNC, Python 3.14.10,
and the installed `resume-ocr` package. `packages/job-application-api/requirements.txt` pins
its version. A separate build stage creates a wheel, installs locked dependencies,
and installs the wheel without an editable source link. Only the Python runtime
and installed environment are copied to the API image. The Python source project
is absent from the production runtime image and is not needed during extraction.

The Node API handles HTTP and invokes `python -m resume_ocr` as a subprocess.
`PYTHON_EXECUTABLE` points to `/opt/resume-ocr/bin/python`. There is no separate OCR
service or OCR network. The frontend contains no Python, Chromium, or OCR runtime.

SQLite persists at `./sqlite-data`; screenshots use their existing volume. Each user connects an independent Vaultwarden account under **Connections**. `docker-compose.vault.yml` is no longer needed.
API source changes trigger a Vite rebuild and server restart. Changes to resume
or job-board source require restarting to rebuild workspace outputs. Changes to
Python dependencies or code require an API image rebuild:

```sh
npm run dev -- --build
```

An image-based run without source mounts uses the base Compose file:

```sh
docker compose -f docker-compose.yml up -d --build
```

Normal updates should preserve the SQLite and screenshot volumes.

## Optional local LLM

Run `npm run docker:up:llm` to start the application and local LLM server.
Use `npm run llm:start`, `npm run llm:stop`, `npm run llm:status`, and
`npm run llm:logs` to manage the LLM container independently.
The model starts unloaded; load it from the LLM management page.
Model weights persist in the `llm-models` volume. Set `RESUME_LLM_MODEL`
to select a checkpoint and `RESUME_LLM_OFFLINE=1` to prohibit model downloads.
External providers do not require the local LLM container.
