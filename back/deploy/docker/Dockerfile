FROM python:3.12.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /usr/local/bin/uv
WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY uv.lock pyproject.toml ./
RUN uv sync --frozen --no-dev --no-cache
COPY alembic.ini ./
COPY migrations/ migrations/
COPY src/ src/
USER 10001:10001
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn src.main:app --host 0.0.0.0 --port 8000 --workers 1 --no-access-log"]
