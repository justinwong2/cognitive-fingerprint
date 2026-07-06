# Cognitive Fingerprint API image.
# Uses the official uv image (uv + CPython 3.12) and installs from the locked
# dependency set in uv.lock for reproducible builds.
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim

# uv runtime behavior:
#  - compile bytecode for faster cold starts
#  - copy (not hardlink) since the build cache lives on a different mount
#  - pin the project venv to a known path and put it on PATH
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# 1) Dependency layer: only files that affect resolution, so this cache survives
#    application source changes. README.md is required by the wheel build metadata.
COPY pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-install-project --no-dev

# 2) Application layer: copy source and install the project itself.
COPY app ./app
COPY config ./config
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev

# Run as an unprivileged user.
RUN useradd --create-home --uid 10001 appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# Bind to 0.0.0.0 so the port is reachable from outside the container.
# No --reload here: this is the runtime image, not the local dev loop.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
