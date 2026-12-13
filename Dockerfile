# Backend of Retraction Checker: Flask API and the background worker.
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# The worker is started by app.main as a separate process.
EXPOSE 5003
CMD ["python", "-m", "app.main"]
