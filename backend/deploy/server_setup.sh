#!/usr/bin/env bash
# One-shot Ubuntu 22.04 setup script for LexiQuest (your-domain.example.com -> 127.0.0.1:8100)
set -euo pipefail

APP_ROOT="/var/www/lexiquest"
DOMAIN="${DOMAIN:-your-domain.example.com}"

echo "==> Installing Python venv & Nginx tools if missing..."
sudo apt-get update -y
sudo apt-get install -y python3-venv python3-pip nginx certbot python3-certbot-nginx

echo "==> Setting up Python virtual environment for FastAPI..."
cd "${APP_ROOT}/backend"
python3 -m venv .venv
.venv/bin/pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple
.venv/bin/pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple

if [ ! -f .env ]; then
  cp .env.example .env
  RAND_SECRET=$(python3 -c "import secrets; print(secrets.token_urlsafe(48))")
  sed -i "s|change-me-to-a-long-random-64-char-secret|${RAND_SECRET}|g" .env
  echo "==> Created .env with random JWT_SECRET. Remember to fill LLM_API_KEY & ADMIN_PASSWORD!"
fi

echo "==> Seeding 22-chapter IELTS database (idempotent)..."
.venv/bin/python seeds/seed_db.py

echo "==> Configuring systemd service (127.0.0.1:8100)..."
sudo chown -R www-data:www-data "${APP_ROOT}"
sudo cp deploy/lexiquest-api.service /etc/systemd/system/lexiquest-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now lexiquest-api.service
sudo systemctl status lexiquest-api.service --no-pager

echo "==> Configuring Nginx vhost for ${DOMAIN}..."
sudo cp deploy/nginx.lexi.conf "/etc/nginx/sites-available/${DOMAIN}"
sudo ln -sf "/etc/nginx/sites-available/${DOMAIN}" "/etc/nginx/sites-enabled/${DOMAIN}"
sudo nginx -t
sudo systemctl reload nginx

echo "==> Ready! Run Certbot to enable HTTPS if not already issued:"
echo "    sudo certbot --nginx -d ${DOMAIN} --redirect --non-interactive --agree-tos -m admin@example.com"
