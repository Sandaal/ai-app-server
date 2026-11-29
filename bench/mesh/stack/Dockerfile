# One image for the nine agent services; each runs one module (see docker-compose.yml).
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY meshlib meshlib
COPY agents agents
COPY setup_keys.py .
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
