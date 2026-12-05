#!/bin/bash
set -e

echo "=== 1. 备份当前配置 ==="
sudo cp /etc/nginx/sites-available/moments /root/nginx-moments.bak.$(date +%s)

echo "=== 2. 写入新配置（照片站 + 任务墙）==="
sudo tee /etc/nginx/sites-available/moments >/dev/null <<'EOF'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    client_max_body_size 20m;

    access_log /var/log/nginx/moments.access.log;
    error_log  /var/log/nginx/moments.error.log;

    location = /tasks {
        return 301 /tasks/;
    }

    location /tasks/ {
        proxy_pass http://127.0.0.1:5231/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }

    location / {
        proxy_pass http://127.0.0.1:5230;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
EOF

echo "=== 3. 语法检查 ==="
sudo nginx -t 2>&1

echo "=== 4. 重载 ==="
sudo systemctl reload nginx
sleep 1
systemctl is-active nginx

echo "=== 5. 站内自测 ==="
curl -s -o /dev/null -w "root=%{http_code}\n" http://127.0.0.1/
curl -s -o /dev/null -w "tasks_redirect=%{http_code}\n" http://127.0.0.1/tasks
curl -s -o /dev/null -w "tasks_page=%{http_code}\n" http://127.0.0.1/tasks/
curl -s -o /dev/null -w "tasks_api=%{http_code}\n" http://127.0.0.1/tasks/api/tasks
curl -s http://127.0.0.1/tasks/ | head -c 60
echo
