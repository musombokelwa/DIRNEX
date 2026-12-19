FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8766

WORKDIR /app

COPY requirements.txt ./
COPY backend/ ./backend/
COPY database/schema.sql database/seed.sql database/db.py ./database/
COPY frontend/ ./frontend/

RUN pip install --no-cache-dir -r requirements.txt \
    && python3 -m py_compile backend/server.py backend/mailer.py database/db.py \
    && mkdir -p /app/frontend/assets/images/uploads

EXPOSE 8766

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import os, urllib.request; p=os.environ.get('PORT','8766'); urllib.request.urlopen(f'http://127.0.0.1:{p}/api/health', timeout=3)" || exit 1

CMD ["python3", "backend/server.py"]
