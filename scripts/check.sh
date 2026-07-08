#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKIP_INSTALL=false

for arg in "$@"; do
  case "$arg" in
    --skip-install)
      SKIP_INSTALL=true
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      echo "Usage: bash ./scripts/check.sh [--skip-install]" >&2
      exit 2
      ;;
  esac
done

run_step() {
  local name="$1"
  shift
  echo "==> $name"
  "$@"
}

cd "$ROOT_DIR/api"
if [ "$SKIP_INSTALL" = false ]; then
  run_step "API install" uv sync --extra dev
fi
run_step "API lint" uv run ruff check app tests
run_step "API format check" uv run ruff format --check app tests
run_step "API typecheck" uv run mypy app
run_step "API tests" uv run pytest --cov=app --cov-report=term-missing

cd "$ROOT_DIR/desktop"
if [ "$SKIP_INSTALL" = false ]; then
  run_step "Desktop install" npm ci
fi
run_step "Desktop quality gate" npm run check

cd "$ROOT_DIR/mobile"
if [ "$SKIP_INSTALL" = false ]; then
  run_step "Mobile install" npm ci
fi
run_step "Mobile quality gate" npm run check
