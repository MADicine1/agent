#!/bin/bash
set -e

echo "=== 1. 创建备份目录 ==="
sudo mkdir -p /opt/moments-backup

echo "=== 2. 写入定时任务 ==="
sudo tee /etc/cron.d/moments-backup >/dev/null <<'EOF'
# 每天 04:00 备份 moments 数据，保留 7 天
0 4 * * * root mkdir -p /opt/moments-backup && tar -czf /opt/moments-backup/data-$(date +\%F).tar.gz -C /opt/moments data && find /opt/moments-backup -name 'data-*.tar.gz' -mtime +7 -delete
EOF
sudo chmod 644 /etc/cron.d/moments-backup

echo "=== 3. 立刻执行一次验证 ==="
sudo bash -c "mkdir -p /opt/moments-backup && tar -czf /opt/moments-backup/data-\$(date +%F).tar.gz -C /opt/moments data"
ls -lh /opt/moments-backup/

echo "=== 4. 备份内容 ==="
tar -tzf $(ls -t /opt/moments-backup/*.tar.gz | head -1) | head -10

echo "=== 5. 磁盘 ==="
df -h / | tail -1
