# resume-llm

Extract a résumé profile locally with Qwen2.5 and validate it against a caller-supplied JSON Schema. The package reads PDFs with a text layer and UTF-8 text files. For scanned documents, provide OCR text as input.

Install with Poetry from this directory.

```sh
poetry install
```

Pass the input document and schema path explicitly. The first run can download the public checkpoint. Use `--offline` after it is cached.

```sh
poetry run resume-llm --schema /path/to/resume.schema.json /path/to/resume.pdf
poetry run resume-llm --schema /path/to/resume.schema.json --offline - < resume.txt
poetry run resume-llm --schema /path/to/resume.schema.json --print-schema
```

The output includes contact, summary, experience, skills, education, projects, certifications, languages, awards, extra sections, and source information. Missing values use the schema's empty representation. The extractor preserves unresolved work entries as an additional section.

Load the model once to process multiple documents.

```python
from resume_llm import ResumeExtractor

extractor = ResumeExtractor.from_schema_file("/path/to/resume.schema.json", offline=True)
profile = extractor.extract_file("resume.pdf")
```

Omit the input file to extract a single employment header from standard input. The Python API for this operation is `EmploymentHeaderExtractor`.

## Local HTTP service

From the repository root, install the Python service dependencies in `packages/resume-llm` with `poetry install`, then manage the server with:

```sh
npm run llm:start
npm run llm:status
npm run llm:stop
```

The server uses a private PID file and logs under `.local/resume-llm/`. The stop command targets the managed server process, not arbitrary processes sharing its port. Set `RESUME_LLM_OFFLINE=1` to load only cached model files; `RESUME_LLM_PYTHON` can select an already configured Python interpreter instead of Poetry. To run the server in the foreground, use `poetry run python -m resume_llm.server --schema ../../packages/resume/src/resume-schema/resume.schema.json` from `packages/resume-llm`.

Set `RESUME_LLM_MODEL` in the repository root `.env` to a compatible Hugging Face instruction checkpoint or local model directory. The npm launcher reads `.env` (shell environment values take precedence). Restart the server after changing the checkpoint, then select Start model in LLM management. The Python CLI also accepts `--model`, which overrides the environment. Use an absolute path for local checkpoints. Alternative models must support the existing causal language model and chat template interfaces; extraction quality is not guaranteed.

Add `--offline` to use a cached model. The service starts unloaded and loads the configured model on `POST /start`, then reuses it to handle requests serially. The Node API sends extracted resume text
as `{"text":"..."}` to `POST http://127.0.0.1:4178/parse` by default and
receives a schema-validated resume. Set `RESUME_LLM_URL` to the service **base URL** (default
`http://127.0.0.1:4178`), such as the address of a service on a private container
network. The Node client resolves `parse`, `health`, `start`, and `stop` beneath
the configured base path; for example, `https://example.test/v1` resolves
`parse` to `https://example.test/v1/parse`. New endpoints can use the same
base URL without changing configuration.
Bind the service to loopback or a private network because requests contain resume data.

### Health and readiness

```sh
curl --fail http://127.0.0.1:4178/health
```

The endpoint returns HTTP 200 with status, busy, configuredModel and loadedModel (null until loaded). During extraction, `busy` is `true`; health requests do
not wait for inference. Extraction requests remain serialized. While the HTTP server is running, health remains reachable even when the model is stopped or loading.

## External providers

Set `RESUME_LLM_PROVIDER` to `openai`, `anthropic`, or `openai-compatible`, set `RESUME_LLM_MODEL` to the provider model ID, and supply `RESUME_LLM_API_KEY` in the private server environment. OpenAI and Anthropic use their official API origins by default; remove any local `RESUME_LLM_URL` override. Compatible servers require an explicit base URL (for example `http://127.0.0.1:11434/v1` for Ollama). Set `RESUME_LLM_ALLOW_REMOTE_CHAT=1` to enable external chat. PII filtering is best effort, not a guarantee. Resume extraction is disabled by default for external providers; `RESUME_LLM_ALLOW_REMOTE_EXTRACTION=1` explicitly permits sending raw resume text. External providers do not support local start/stop controls. Status checks use the models endpoint, not inference. Never expose API keys through VITE variables.
