# Ultron — Flue Agent Project

MachineZen agent project built on [Flue](https://flueframework.com), powered by OpenRouter.

## Quick Start

### Prerequisites

- **Bun** >= 1.3 (install via `curl -fsSL https://bun.sh/install | bash`)
- **Node.js** >= 22.19 (required by Flue — install via `nvm`, `fnm`, or direct download)

### Install

```bash
bun install
```

### Environment

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable              | Description                                      |
| --------------------- | ------------------------------------------------ |
| `OPENROUTER_API_KEY`  | Your OpenRouter API key                          |
| `OPENROUTER_MODEL`    | Model specifier (default: OpenRouter free router) |
| `PGHOST`              | PostgreSQL host                                  |
| `PGPORT`              | PostgreSQL port                                  |
| `PGUSER`              | Read-only PostgreSQL user                        |
| `PGPASSWORD`          | PostgreSQL password                              |
| `PGDATABASE`          | PostgreSQL database                              |
| `OTD_ENV`             | OTD database profile: `live` (default) or `test` |
| `OTD_ORGANIZATION_ID` | Optional default organization for the OTD agent  |
| `OTD_OUTPUT_PATH`     | Optional default HTML report path                |

**Model format:** `openrouter/<provider>/<model-id>`. OpenRouter model IDs use **dots** (`.`) not hyphens (`-`) in version numbers:

- Correct: `openrouter/anthropic/claude-sonnet-4.6`
- Incorrect: `openrouter/anthropic/claude-sonnet-4-6`

[Browse available models](https://openrouter.ai/models).

### Run the Hello Agent

```bash
bunx flue run hello --input '{"message":"Say hello to World"}'
```

Or use the npm script:

```bash
bun run run:hello
```

**Output:** The agent writes results to `output/hello.txt` in the sandbox.

## Project Structure

```
agents/
  hello.ts          # Hello-world agent definition
tools/
  sayHello.ts       # Stub tool — returns greeting + timestamp
skills/
  hello/
    SKILL.md          # Minimal hello skill stub
state/
  watermark.json    # Scheduled-run state (last run timestamp)
  watermark.ts      # Read/commit watermark helpers
scripts/
  run-hello.sh      # Cron-ready run script
```

## Scheduled Runs

### OTD risk report

This runs the standalone deterministic report agent; neither Codex nor an
OpenRouter API key is required. After installing the dependencies and configuring
the PostgreSQL values in `.env`, run organization 3 with:

```bash
bun run run:otd-risk:agent --organization-id 3
```

Use the isolated `.env.test` database profile with either form:

```bash
bun run run:otd-risk:agent --organization-id 3 --environment test
OTD_ENV=test bun run run:otd-risk:agent --organization-id 3
```

The test profile uses `.env.test`. If that file retains the placeholder
`OPENROUTER_API_KEY=test`, LLM mode uses the real key loaded from `.env` while
keeping the test database settings.

The launcher uses the database credentials from `.env`. Use `--output <path>` to override the default
`output/otd-risk-org-<organizationId>.html` destination. You can instead set
`OTD_ORGANIZATION_ID` and `OTD_OUTPUT_PATH` in `.env` and run:

```bash
bun run run:otd-risk:agent
```

To route the same operation through a language model, configure
`OPENROUTER_API_KEY` and use `--with-llm`:

```bash
bun run run:otd-risk:agent --organization-id 3 --with-llm
```

The launcher prints the resolved `OPENROUTER_MODEL` before the run. The default is
the fixed free model `openrouter/openai/gpt-oss-20b:free`, which avoids changing
models between skill and tool turns. During execution, each completed model turn
also prints `OpenRouter actual model: <model-id>` using OpenRouter's response
metadata. Change `OPENROUTER_MODEL` in `.env` to select another model.

Runtime telemetry also prints each `Tool used` and `Skill used`, followed by a
deduplicated `Tools used` / `Skills used` summary when the agent finishes. The OTD
agent loads `otd-risk-assessment` and `otd-risk-narrative`, calls
`prepareOtdRiskReport` once for deterministic evidence and classification, asks the
selected model for narratives in bounded batches, validates those narratives, and
calls `generateOtdRiskHtml` once. Invalid or missing model narratives fall back
individually to deterministic wording and are counted in the HTML metadata.

If OpenRouter is unavailable or rate-limited, the launcher falls back to the
deterministic report pipeline and still writes the HTML. It explicitly reports that
the LLM skills were not executed. Add `--strict-llm` when a provider failure should
instead produce a non-zero exit without fallback.

The agent loads open operations once, computes features with bounded concurrency,
and renders the precomputed results without a second feature pass. Classification
is stable across models; narrative wording is model-authored so model comparisons
remain meaningful without allowing a model to alter supplied evidence.

Serve the generated organization 3 report locally with:

```bash
bun run serve:otd-risk --organization-id 3
```

This command opens a local model-selection page. It retrieves the models available
to the server-side OpenRouter key; the key is never sent to the browser. Choose a
model and click **Generate report** to run the Flue agent against the configured
database and refresh the embedded HTML report. Browser refreshes do not create LLM
requests. To bypass the selector and serve the existing report without an LLM,
OpenRouter, or database call, add `--static`.

The command prints `http://127.0.0.1:8000/`. Use `--port <port>` if port 8000 belongs
to another application.

### Cron

```bash
# Edit your crontab
crontab -e

# Add (update the path):
0 * * * * /path/to/ultron/scripts/run-hello.sh >> /var/log/ultron-hello.log 2>&1

# OTD agent; OTD_ENV and OTD_ORGANIZATION_ID come from .env
0 * * * * /path/to/ultron/scripts/run-otd-risk.sh >> /var/log/ultron-otd-risk.log 2>&1
```

### Systemd

```bash
cp ultron-hello.service ultron-hello.timer ~/.config/systemd/user/
# Edit paths in the service file
systemctl --user daemon-reload
systemctl --user enable --now ultron-hello.timer
```

## Code Quality

Biome is the project linter and formatter. TypeScript still handles typechecking.

```bash
bun run lint
bun run format:check
bun run format
bun run typecheck
```

Use `bun run format` to update files in place before committing. `bun run lint` reports
Biome lint violations, and `bun run format:check` fails when tracked files are not formatted.

## CI

CI runs `bun run lint`, `bun run format:check`, and `bun run typecheck` on push/PR to
`main` via GitHub Actions (`.github/workflows/ci.yml`). Any lint, formatting, or type error
fails the build.
