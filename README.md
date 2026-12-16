# Resume Tailor

**An AI document generator: structured profile data + a target brief in, a tailored one-page, ATS-friendly LaTeX PDF out.**

Gemini selects, reorders and rewords facts from your structured profile (it references entries by id and cannot invent employers, dates or titles). The result is rendered through a hardened LaTeX template and compiled with TeX Live inside Docker. Available as a web UI, a REST API and an MCP server.

## Features

- **Gemini model fallback chain** (`GEMINI_MODELS`, priority order) with per-attempt timeout and an overall deadline.
  - 5xx / network errors retry the same model once, then fall through to the next model.
  - Timeouts, empty answers and non-`STOP` finish reasons fall through immediately.
  - 429 and 404 put a model on a **skip/cooldown** list (24 h for `limit: 0` quotas and 404, otherwise the API's `retryDelay`, default 60 s); 400/403 skip it for the current call only; an invalid API key aborts the chain.
  - At most 2 concurrent Gemini calls; closing the HTTP request cancels the chain before compile/save.
- **Structured, validated output**: JSON-schema constrained responses parsed with Zod; the model returns ids and rewritten bullets only, and numbers/skills not present in the profile are dropped. The input brief is delimited as untrusted data (prompt-injection guard).
- **LaTeX compile in Docker**: all text is escaped in a single pass, `pdflatex`/`latexmk` run in their own process group with a minimal environment (no API keys), `prlimit` caps, and the group is killed on timeout. Output is deterministically trimmed to one page; A4 or Letter.
- **Security**: Bearer-token auth on all API routes (constant-time compare), Host-header allowlist (DNS-rebinding guard, `421`), capped request bodies, container `pids_limit`/`mem_limit`/tmpfs.
- **Three interfaces**: Next.js UI (`/tailor`, `/history`, `/profile`), REST API, and a stateless MCP endpoint.
- **History**: every PDF and its `.tex` source are saved to `./output` (newest `MAX_SAVED_RESUMES` kept).

## Architecture

```mermaid
flowchart LR
  UI["Web UI (React)"] --> SA["Next.js server actions / API routes"]
  API["REST client / MCP client"] --> SA
  SA --> P["Profile loader (SQLite, read-only)"]
  SA --> G["Gemini client\nmodel fallback chain\ntimeout, retry, skip/cooldown"]
  G --> V["Zod validation + deterministic one-page trim"]
  V --> T["LaTeX template (escaped)"]
  T --> TL["TeX Live in Docker\n(pdflatex / latexmk, prlimit)"]
  TL --> PDF[("PDF + .tex in ./output")]
```

## Tech stack

Next.js 16 (App Router, server actions), React 19, TypeScript, `@google/genai`, Zod, Model Context Protocol SDK, TeX Live, Docker Compose, Vitest.

## Quick start

Requires Docker and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
cp .env.example .env              # set GEMINI_API_KEY and API_TOKEN
cp dossier.env.example dossier.env  # secrets for the bundled profile editor (see below)
docker compose up --build
curl localhost:3001/api/health
```

Open <http://localhost:3001/tailor>. If port 3001 is busy, set `APP_PORT`.

### Profile data source

The app reads structured profile data (basics, skills, experience, projects, education, certifications) from a SQLite file via a read-only adapter in `lib/dossier`. The Compose file bundles the self-hosted Dossier profile editor (`ghcr.io/aientech/dossier`, port 3002) that produces this database; its data is mounted read-only at `/dossier`. Set `DOSSIER_DB_HOST_DIR` to use an existing database instead. The adapter is isolated, so another source can be swapped in by implementing the `Profile` type in `lib/types/profile.ts`.

### Environment variables

| Variable | Default / example | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | (empty) | Gemini API key (required) |
| `GEMINI_MODELS` | `gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite` | Fallback chain, first = highest priority |
| `GEMINI_TIMEOUT_MS` | `60000` | Per-attempt timeout |
| `GEMINI_DEADLINE_MS` | `150000` | Deadline for the whole chain |
| `DOSSIER_DB_HOST_DIR` | `./dossier-data` | Host dir containing `dossier.db`, mounted read-only |
| `DOSSIER_DB_PATH` | `/dossier/dossier.db` | DB path inside the container |
| `API_TOKEN` | `change-me` (rejected) | Bearer token required by the API |
| `APP_PORT` | `3001` | Published host port |
| `PROFILE_USERNAME` | `jdoe` | Username accepted by `/api/tailor` and `/api/profile/[username]` |
| `HOST_OUTPUT_DIR` | unset | Host path of `./output`, shown to MCP clients |
| `ALLOWED_HOSTS` | `localhost:$APP_PORT,127.0.0.1:$APP_PORT,localhost:3000,127.0.0.1:3000` | Host allowlist; keep `127.0.0.1:3000` for the healthcheck |
| `MAX_SAVED_RESUMES` | `200` | Number of saved PDFs retained |

`dossier.env` (git-ignored) holds `DOSSIER_SECRET` and `DOSSIER_PASSWORD` for the profile editor; see `dossier.env.example`.

## API reference

All routes except `/api/health` require `Authorization: Bearer $API_TOKEN`.

| Method | Route | Description |
|---|---|---|
| GET | `/api/health` | Liveness: `pdflatex`, `latexmk`, profile DB and output-dir status |
| POST | `/api/tailor` | Generate a tailored PDF. JSON `{"username","jd","paper"?}` or multipart (`username`, `jd` text or `.txt`/`.md` file, max 200 KB). Returns `application/pdf` with `X-Resume-Url`, `X-Resume-Name`, `X-Model-Used`, `X-Pages`; `?format=json` returns metadata (`name`, `url`, `texUrl`, `model`, `pages`, `attempts`, `analysis`) |
| POST | `/api/compile` | Compile raw LaTeX: `{"latex": "..."}` (max 600 KB) returns a PDF; 422 with log on failure |
| GET | `/api/profile/{username}` | The profile the generator sees |
| GET | `/api/files` | List saved results |
| GET / DELETE | `/api/files/{name}` | Fetch (`?download=1` to force download) or delete a saved `.pdf` / `.tex` / `.json` |
| GET | `/api/ai/models` | Fallback chain, currently skipped models, live models supporting `generateContent` |
| POST | `/api/ai/test` | Smoke-test generation `{"prompt"}` (1-4000 chars); returns `{text, model, attempts}` |
| POST | `/api/mcp` | Stateless Streamable-HTTP MCP endpoint; tools `get_profile`, `tailor_resume`, `list_resumes`, `compile_latex` |

```bash
curl -sS -X POST localhost:3001/api/tailor -H "Authorization: Bearer $API_TOKEN" \
  -H 'Content-Type: application/json' -o resume.pdf \
  -d '{"username":"jdoe","jd":"Senior backend engineer, Node.js, AWS...","paper":"a4"}'

curl -s localhost:3001/api/ai/models -H "Authorization: Bearer $API_TOKEN"
```

`/api/tailor` errors: 400 invalid input, 401 bad token, 404 unknown user, 409 empty profile, 422 LaTeX failure (with log tail), 502 invalid model output, 503 profile source unavailable or all models failed (with `attempts`).

MCP (e.g. Claude Code): `claude mcp add --transport http resume-tailor http://localhost:3001/api/mcp --header "Authorization: Bearer <API_TOKEN>"`

## Testing

```bash
npm install
npm test            # Vitest: fallback/skip logic, schema validation, LaTeX escaping, auth, MCP, storage (no network needed)
npm run lint
npx tsc --noEmit
```

The Gemini client is mocked in tests, so no API key is needed.

## Project structure

```
app/            Next.js UI (tailor, history, profile) and api/* routes
lib/ai/         Gemini fallback chain (gemini.ts) and prompt + validation (tailor.ts)
lib/latex/      escaping, template, sandboxed compile
lib/resume/     input parsing, orchestration, error mapping
lib/dossier/    read-only profile loader (SQLite)
lib/mcp/        MCP server
lib/storage/    saved-PDF store
lib/security/   Host allowlist
proxy.ts        Host-header guard applied to every request
Dockerfile, docker-compose.yml
```

