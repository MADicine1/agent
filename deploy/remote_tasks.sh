#!/bin/bash
set -e

echo "=== 1. 写入 tasks 服务 ==="
sudo tee /etc/systemd/system/tasks.service >/dev/null <<'EOF'
[Unit]
Description=Tasks wall
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/tasks
Environment=PORT=5231
Environment=HOST=127.0.0.1
Environment=ADMIN_PASSWORD=task2026Kq9mZ
ExecStart=/usr/bin/node /opt/tasks/server.js
Restart=always
RestartSec=3
User=ubuntu

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable tasks >/dev/null 2>&1
sudo systemctl restart tasks
sleep 2

echo "=== 2. 服务状态 ==="
sudo systemctl is-active tasks
ss -lntp 2>/dev/null | grep 5231 || echo "NOT_LISTENING"

echo "=== 3. 本机自测 ==="
curl -s -o /dev/null -w "page=%{http_code}\n" http://127.0.0.1:5231/
curl -s -o /dev/null -w "api_unauth=%{http_code}\n" http://127.0.0.1:5231/api/tasks

echo "=== 4. 更新备份任务（照片站 + 任务墙）==="
sudo rm -f /etc/cron.d/moments-backup
sudo tee /etc/cron.d/sites-backup >/dev/null <<'EOF'
# 每天 04:00 备份两个站点的数据，保留 7 天
0 4 * * * root mkdir -p /opt/backup && tar -czf /opt/backup/data-$(date +\%F).tar.gz -C /opt moments/data tasks/data && find /opt/backup -name 'data-*.tar.gz' -mtime +7 -delete
EOF
sudo chmod 644 /etc/cron.d/sites-backup
sudo mkdir -p /opt/backup
sudo bash -c "tar -czf /opt/backup/data-\$(date +%F).tar.gz -C /opt moments/data tasks/data"
ls -lh /opt/backup/ | tail -3
echo "备份内容:"
tar -tzf $(ls -t /opt/backup/*.tar.gz | head -1) | head -8

echo "=== 5. 日志 ==="
sudo journalctl -u tasks -n 5 --no-pager | tail -5
