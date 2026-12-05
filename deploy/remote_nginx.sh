#!/bin/bash
set -e

echo "=== 1. 备份原有 default 配置 ==="
if [ -f /etc/nginx/sites-enabled/default ]; then
  sudo cp /etc/nginx/sites-enabled/default /root/nginx-default.bak 2>/dev/null || true
  echo "backed up"
fi

echo "=== 2. 写入站点配置 ==="
sudo tee /etc/nginx/sites-available/moments >/dev/null <<'EOF'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    client_max_body_size 20m;

    access_log /var/log/nginx/moments.access.log;
    error_log  /var/log/nginx/moments.error.log;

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

echo "=== 3. 启用站点，停用 default ==="
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/moments /etc/nginx/sites-enabled/moments

echo "=== 4. 语法检查 ==="
sudo nginx -t 2>&1

echo "=== 5. 重载 ==="
sudo systemctl reload nginx
sleep 1
systemctl is-active nginx

echo "=== 6. 通过 80 端口自测 ==="
curl -s -o /dev/null -w "root_page=%{http_code}\n" http://127.0.0.1/
curl -s http://127.0.0.1/ | head -c 80
echo
curl -s -o /dev/null -w "api=%{http_code}\n" http://127.0.0.1/api/notes
