# hpc-sim API, built for Railway.
#
# This is an OVERLAY: it is applied to a throwaway clone of sakshamio/hpc-sim
# at deploy time and never committed to that repository. It differs from the
# repo's own deploy/api.Dockerfile in one way -- it does not install the Docker
# CLI. The API shells out to `docker exec` only for the Slurm-backed endpoints
# (the shell, sbatch, engine zooms), and there is no Slurm container on Railway,
# so those endpoints cannot work regardless. Leaving the CLI out keeps the image
# small and the deploy quick; the endpoints fail either way.
#
# Build context: the repo root.

FROM python:3.12-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /uvx /usr/local/bin/

ENV UV_LINK_MODE=copy \
    UV_COMPILE_BYTECODE=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv

WORKDIR /app
COPY conductor/ ./conductor/
COPY api/ ./api/

RUN uv sync --project /app/api --no-dev

FROM python:3.12-slim AS runtime

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder /app /app

WORKDIR /app/api

# Railway injects PORT; the compose file uses 8000.
ENV PORT=8000
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
