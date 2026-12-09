#!/usr/bin/env bash
# 一键安装：在阿里云轻量应用服务器（Ubuntu 24.04）上，用 root 运行
#   curl -fsSL https://raw.githubusercontent.com/khupc/huafei-weiquan/main/server/install.sh -o install.sh && bash install.sh
# 会安装 Node 22、PostgreSQL、Nginx，下载代码，生成数据库密码和 DATA_KEY，
# 问你要域名和百炼 API-KEY（输入时不显示），然后启动服务。可以重复运行，已有的密钥不会被覆盖。
set -euo pipefail

APP_DIR=/opt/labor
ENV_FILE=/etc/labor-server.env
REPO=${LA_REPO:-https://github.com/khupc/huafei-weiquan.git}
BRANCH=${LA_BRANCH:-main}
# 变量 T7：国内镜像（默认开）。Node 从 npmmirror 下载、npm 依赖走 npmmirror，境外源在阿里云上常常很慢或断。
#   关掉：CN_MIRROR=0 bash install.sh（回到 nodesource 和 npm 官方源）
CN_MIRROR=${CN_MIRROR:-1}
NPM_REGISTRY=https://registry.npmmirror.com
NODE_MIRROR=https://npmmirror.com/mirrors/node/latest-v22.x

[ "$(id -u)" = 0 ] || { echo "请用 root 运行：sudo bash install.sh"; exit 1; }

read -rp "网站域名（还没备案好可以先回车，用服务器公网 IP 测试）： " DOMAIN
read -rsp "百炼 API-KEY（输入时不显示，没有可以先回车，之后再填）： " MODEL_KEY; echo

echo "==> 安装软件"
apt-get update -y
apt-get install -y ca-certificates curl git nginx postgresql openssl
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  if [ "$CN_MIRROR" = 1 ]; then
    NODE_TAR=$(curl -fsSL "$NODE_MIRROR/SHASUMS256.txt" | grep -o 'node-v[0-9.]*-linux-x64.tar.xz' | head -1)
    curl -fsSL "$NODE_MIRROR/$NODE_TAR" -o "/tmp/$NODE_TAR"
    (cd /tmp && curl -fsSL "$NODE_MIRROR/SHASUMS256.txt" | grep " $NODE_TAR\$" | sha256sum -c -)
    tar -xJf "/tmp/$NODE_TAR" -C /usr/local --strip-components=1 && rm -f "/tmp/$NODE_TAR"
  else
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
fi
NODE_BIN=$(command -v node)

echo "==> 下载代码"
# 变量 T15：代码已经手动传到 $APP_DIR（国内服务器连不上 GitHub 时）就不再下载
if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull --ff-only
elif [ -f "$APP_DIR/index.html" ] && [ -f "$APP_DIR/server/package.json" ]; then echo "    $APP_DIR 里已有代码，跳过下载"
else git clone --depth 1 -b "$BRANCH" "$REPO" "$APP_DIR"; fi
id labor >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin labor
if [ "$CN_MIRROR" = 1 ]; then (cd "$APP_DIR/server" && npm ci --omit=dev --registry="$NPM_REGISTRY"); else (cd "$APP_DIR/server" && npm ci --omit=dev); fi

echo "==> 数据库与密钥"
if [ ! -f "$ENV_FILE" ]; then
  DB_PASS=$(openssl rand -hex 16)
  if sudo -u postgres psql -tAc "select 1 from pg_roles where rolname='la'" | grep -q 1; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 -c "alter user la with password '$DB_PASS';"
  else
    sudo -u postgres psql -v ON_ERROR_STOP=1 -c "create user la with password '$DB_PASS';"
  fi
  sudo -u postgres psql -tAc "select 1 from pg_database where datname='la'" | grep -q 1 || sudo -u postgres createdb la -O la
  umask 077
  cat > "$ENV_FILE" <<EOF
DATABASE_URL=postgres://la:$DB_PASS@127.0.0.1/la
DATA_KEY=$(openssl rand -base64 32)
PORT=8080
MODEL_API_KEY=$MODEL_KEY
MODEL_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
MODEL_QUICK=qwen-flash
MODEL_DEFAULT=qwen-plus
MODEL_VISION=qwen3-vl-plus
EOF
  chown root:labor "$ENV_FILE"; chmod 640 "$ENV_FILE"
  echo "!!! 请把 $ENV_FILE 里的 DATA_KEY 另外抄一份保存好，丢了身份信息就解不开了 !!!"
elif [ -n "$MODEL_KEY" ]; then
  sed -i "s|^MODEL_API_KEY=.*|MODEL_API_KEY=$MODEL_KEY|" "$ENV_FILE"
fi
set -a; . "$ENV_FILE"; set +a
(cd "$APP_DIR/server" && "$NODE_BIN" migrate.js)

echo "==> 打开 H5 的服务器模式"
sed -i "s|window.LA_API_BASE = ''|window.LA_API_BASE = '/api'|" "$APP_DIR/index.html"

echo "==> 后端服务"
cat > /etc/systemd/system/labor-server.service <<EOF
[Unit]
Description=labor-server
After=network.target postgresql.service

[Service]
User=labor
WorkingDirectory=$APP_DIR/server
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN server.js
Restart=always

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now labor-server
systemctl restart labor-server

echo "==> Nginx"
cat > /etc/nginx/sites-available/labor <<EOF
server {
  listen 80;
  server_name ${DOMAIN:-_};
  root $APP_DIR;
  index index.html;
  client_max_body_size 10m;
  location ~ /\. { deny all; }
  location /server/ { deny all; }
  # 变量 T6：压缩和缓存（页面脚本约 900KB，压缩后约 260KB，手机流量下首屏快 3 倍左右）；不对外露出测试题集、测试和说明文档
  gzip on; gzip_comp_level 6; gzip_min_length 1024;
  gzip_types text/css application/javascript text/javascript application/json image/svg+xml;
  # 变量 T8：安全响应头（防被别的网站嵌套冒用、防浏览器猜文件类型、外链不带完整网址；麦克风和摄像头只给本站用于录音和拍证据）
  add_header X-Content-Type-Options nosniff always;
  add_header X-Frame-Options SAMEORIGIN always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;
  add_header Permissions-Policy "microphone=(self), camera=(self), geolocation=()" always;
  location ~ ^/(eval|test)/ { deny all; }
  location ~ \.md\$ { deny all; }
  location ~ ^/(web|rules|engine)/.*\.js\$ { add_header Cache-Control "public, max-age=3600"; add_header X-Content-Type-Options nosniff always; }
  location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_read_timeout 120s;
  }
}
EOF
ln -sf /etc/nginx/sites-available/labor /etc/nginx/sites-enabled/labor
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> 每天备份数据库（保留 14 天）"
mkdir -p /var/backups/labor && chown postgres /var/backups/labor
cat > /etc/cron.daily/labor-backup <<'EOF'
#!/bin/sh
sudo -u postgres pg_dump -Fc la > /var/backups/labor/la-$(date +%F).dump
find /var/backups/labor -name 'la-*.dump' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/labor-backup

sleep 1
curl -fsS http://127.0.0.1:8080/api/health >/dev/null && echo "==> 完成：后端已启动" || { echo "后端没起来，看日志：journalctl -u labor-server -n 50"; exit 1; }
[ -n "${MODEL_API_KEY:-}" ] || echo "提醒：还没填百炼 API-KEY，填好后再运行一次本脚本，或改 $ENV_FILE 后 systemctl restart labor-server"
echo "打开 http://${DOMAIN:-服务器公网IP}/ 试用。备案通过后再配 HTTPS 证书（阿里云免费证书，或 apt install certbot python3-certbot-nginx && certbot --nginx）。"
