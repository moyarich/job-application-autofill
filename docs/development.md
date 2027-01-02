# Development

## Standalone application

The real application is `packages/job-application-autofill`. Its entry point mounts
`src/App.tsx`; feature UI lives under `src/components/*/`, and
API, file, profile and state helpers live under `src/utils/*/`.

```sh
npm run dev --workspace packages/job-application-autofill
npm run build:app
```

The app serves on port 5173. `apps/playground` is a separate documentation entry
on port 5174. Docker and the browser tests target the real application.

## Workspace builds

All packages under `packages/` use Vite to produce JavaScript in `dist/`.
Run `npm run build:js` to build them in dependency order without provisioning
the Python runtime. TypeScript emits declarations for the packages.
The API runs compiled output: `npm run start --workspace packages/job-application-api`.
After building dependencies, `npm run dev:server` rebuilds and starts the API.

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

## Job board tests

A browser-fixture suite covers all five ATS adapters without contacting employers:

```sh
npx --no-install vitest run tests/ats
```

For **opt-in, read-only live job-page diagnostics**, provide public application URLs for the ATS systems you want to inspect, then run:

```sh
ATS_LIVE_URLS='{"greenhouse":"https://boards.greenhouse.io/YOUR-COMPANY/jobs/JOB-ID"}' node tests/ats/live-ats-smoke.ts
```

Replace the example URL with a real, publicly accessible job posting. This check only navigates and discovers fields; it does not authenticate, provide candidate data, or submit applications. Login-gated and employer-customized flows require manual end-to-end testing.
