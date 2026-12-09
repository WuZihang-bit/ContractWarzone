#!/usr/bin/env bash
# 契约战域 · 像素战术版（Contract Warzone）· 部署脚本
# 作者：yuan · 许可：MIT（见仓库根目录 LICENSE）
set -euo pipefail

PORT="${1:-5173}"
BIND_HOST="${2:-0.0.0.0}"
APP_DIR="/opt/contract-warzone"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "[ERROR] 未检测到 Node.js，请先安装 Node.js 18+，例如："
  echo "  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs"
  exit 1
fi

mkdir -p "$APP_DIR"
cp -rf "$SCRIPT_DIR/index.html" "$SCRIPT_DIR/serve.js" "$SCRIPT_DIR/css" "$SCRIPT_DIR/js" "$APP_DIR/"
chmod -R a+rX "$APP_DIR"

cat >/etc/systemd/system/contract-warzone.service <<EOF
[Unit]
Description=Contract Warzone Pixel-Tactical Server (HTTP + WebSocket)
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN $APP_DIR/serve.js $PORT $BIND_HOST
Restart=always
RestartSec=3
DynamicUser=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
MemoryMax=256M
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now contract-warzone
systemctl restart contract-warzone
systemctl status contract-warzone --no-pager -l || true
echo ""
echo "[OK] Contract Warzone 已在非 root 沙箱模式下启动（监听 ${BIND_HOST}:${PORT}）"
