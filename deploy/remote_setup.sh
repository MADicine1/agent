#!/bin/bash
set -e

APP_DIR=/opt/moments
ADMIN_PW='sg2026Kq7mNp'

echo "=== 1. 写入 systemd 服务 ==="
sudo tee /etc/systemd/system/moments.service >/dev/null <<EOF
[Unit]
Description=Moments personal timeline
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
Environment=PORT=5230
Environment=HOST=127.0.0.1
Environment=ADMIN_PASSWORD=$ADMIN_PW
ExecStart=/usr/bin/node $APP_DIR/server.js
Restart=always
RestartSec=3
User=ubuntu

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable moments >/dev/null 2>&1
sudo systemctl restart moments
sleep 2

echo "=== 2. 服务状态 ==="
sudo systemctl is-active moments
ss -lntp 2>/dev/null | grep 5230 || echo "NOT_LISTENING"

echo "=== 3. 本机自测 ==="
curl -s -o /dev/null -w "http_code=%{http_code}\n" http://127.0.0.1:5230/ || true
curl -s http://127.0.0.1:5230/api/notes | head -c 120
echo
echo "=== 4. 日志 ==="
sudo journalctl -u moments -n 8 --no-pager | tail -8
