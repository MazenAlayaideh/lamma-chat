# Lamma - the app image. Built and started by docker-compose.yml.
FROM python:3.12-slim

# No .pyc files, logs printed immediately, smaller image
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencies first: Docker caches this step, so after a code change the
# rebuild skips the slow install.
COPY requirements.txt .
RUN pip install -r requirements.txt

# Then the code
COPY app ./app
COPY static ./static
COPY manage.py alembic.ini ./

# Don't run as root: if someone ever broke into the app, they'd get very little.
RUN useradd --create-home --uid 10001 lamma
USER lamma

EXPOSE 8000

# Docker checks this every 30s and marks the container unhealthy if it fails.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f\"http://127.0.0.1:{os.getenv('PORT', '8000')}/api/health\", timeout=4)"

# Hosting platforms (like Render) choose the port with the PORT variable; locally it's 8000.
# "exec" makes the server the main process, so it receives stop signals and shuts down cleanly.
# One process on purpose: connected users live in this process's memory.
CMD ["sh", "-c", "exec fastapi run app/main.py --host 0.0.0.0 --port ${PORT:-8000}"]
