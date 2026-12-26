# syntax=docker/dockerfile:1
# Frontend build: only public Vite configuration is accepted here.
FROM node:22.16.0-bookworm-slim AS web
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --include=dev
COPY frontend/ ./
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_PUBLISHABLE_KEY=""
ARG VITE_SARITA_PHONE=""
ARG VITE_SUPABASE_GOOGLE_ENABLED="false"
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL} \
    VITE_SUPABASE_PUBLISHABLE_KEY=${VITE_SUPABASE_PUBLISHABLE_KEY} \
    VITE_SARITA_PHONE=${VITE_SARITA_PHONE} \
    VITE_SUPABASE_GOOGLE_ENABLED=${VITE_SUPABASE_GOOGLE_ENABLED} \
    VITE_API_BASE_URL=""
RUN npm run build

# Use a supported Python runtime; local source/lock was originally tested on 3.9.6.
FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000 \
    CHARTSENSE_FRONTEND_DIR=/app/frontend/dist
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-compile --requirement backend/requirements.txt \
    && groupadd --system chartsense \
    && useradd --system --gid chartsense --create-home chartsense
COPY backend/ ./backend/
COPY alembic.ini ./alembic.ini
COPY --from=web /build/frontend/dist ./frontend/dist
# Only the existing translation-cache directory needs write access at runtime.
RUN mkdir -p /app/backend/.cache && chown chartsense:chartsense /app/backend/.cache
USER chartsense
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/health',timeout=3).close()"
# No migration is run automatically; review and apply migrations separately.
CMD ["sh", "-c", "exec uvicorn backend.static_frontend:app --host 0.0.0.0 --port ${PORT:-8000}"]
