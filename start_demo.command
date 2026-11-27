#!/bin/zsh
# Uruchamia całą aplikację Retraction Checker do prezentacji.
cd "$(dirname "$0")"

echo "1/3 Docker (GROBID + MailHog)..."
if ! docker info >/dev/null 2>&1; then
  open -a Docker
  echo "   Czekam na Docker Desktop..."
  until docker info >/dev/null 2>&1; do sleep 2; done
fi
docker compose up -d

echo "2/3 Backend Flask (port 5003)..."
source .venv/bin/activate
python -m app.main > outputs/backend_demo.log 2>&1 &
BACKEND_PID=$!
trap "kill $BACKEND_PID 2>/dev/null" EXIT

echo "3/3 Frontend (http://localhost:5173)..."
cd frontend
( sleep 4; open http://localhost:5173 ) &
npm run dev
