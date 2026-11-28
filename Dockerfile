FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 REX_DATA_DIR=/data
WORKDIR /app
COPY requirements.lock.txt .
RUN pip install --no-cache-dir -r requirements.lock.txt && useradd --uid 10001 --create-home rex
COPY catalog.py organization.py bili_artwork.py telegram_probe.py creator-profiles.json ./
USER rex
EXPOSE 8766
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8766/healthz', timeout=4)"
CMD ["python", "telegram_probe.py", "--catalog", "--skip-profiles", "--serve", "--headless", "--host", "0.0.0.0"]
