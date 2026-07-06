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

| Variable              | Description                                    |
| ---------------------- | ---------------------------------------------- |
| `OPENROUTER_API_KEY`   | Your OpenRouter API key                        |
| `OPENROUTER_MODEL`     | Model specifier in Pi format                   |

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

### Cron

```bash
# Edit your crontab
crontab -e

# Add (update the path):
0 * * * * /path/to/ultron/scripts/run-hello.sh >> /var/log/ultron-hello.log 2>&1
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
