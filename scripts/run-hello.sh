#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Scheduled run: hello agent"

bunx flue run hello --input '{"message":"Scheduled greeting"}' 2>&1 && echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Run succeeded." || echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Run failed."
