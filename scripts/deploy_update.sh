#!/bin/bash
# 一键全量部署 ProtoHub 到腾讯云
# 用法: bash scripts/deploy_update.sh
# 特点: 全自动 build + 上传 + 重启 + 验证，不用手动 scp / sed / curl

set -e

# ============== 配置 ==============
SERVER_HOST="${PROTOHUB_SERVER_HOST:?请先 export PROTOHUB_SERVER_HOST（目标服务器地址）}"
SERVER_USER="${PROTOHUB_SERVER_USER:?请先 export PROTOHUB_SERVER_USER（SSH 用户名）}"
SERVER_PASS="${PROTOHUB_SERVER_PASS:?请先 export PROTOHUB_SERVER_PASS（服务器 SSH 密码，不入库）}"
REMOTE_FRONTEND_DIR="${PROTOHUB_FRONTEND_DIR:-/opt/protohub}"
REMOTE_BACKEND_DIR="${PROTOHUB_BACKEND_DIR:-/opt/protohub_2026-06-05/backend}"
# nginx 模式=腾讯云（80 反代）；direct 模式=内网服务器（Express 直服 8090，无 nginx）
DEPLOY_MODE="${PROTOHUB_DEPLOY_MODE:-nginx}"
PUBLIC_PORT="${PROTOHUB_PUBLIC_PORT:-80}"

# ============== 检测 ==============
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# 检查依赖
command -v sshpass >/dev/null 2>&1 || { echo "✗ 缺 sshpass。安装: brew install sshpass"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "✗ 缺 node"; exit 1; }

SSH="sshpass -p $SERVER_PASS ssh -o StrictHostKeyChecking=no -o ConnectTimeout=15 -o PreferredAuthentications=password -o PubkeyAuthentication=no $SERVER_USER@$SERVER_HOST"
SCP="sshpass -p $SERVER_PASS scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 -o PreferredAuthentications=password -o PubkeyAuthentication=no"

red()   { printf "\033[31m%s\033[0m\n" "$1"; }
green() { printf "\033[32m%s\033[0m\n" "$1"; }
yellow(){ printf "\033[33m%s\033[0m\n" "$1"; }
blue()  { printf "\033[34m%s\033[0m\n" "$1"; }

# ============== 1. Build ==============
blue "=== [1/4] Build ==="
echo "  - frontend"
VITE_API_BASE=/api npm run build --silent
echo "  - backend"
(cd backend && npm run build --silent)
green "  ✓ build done"

# ============== 2. Upload ==============
blue ""
blue "=== [2/4] Upload to $SERVER_HOST ($DEPLOY_MODE mode) ==="
if [ "$DEPLOY_MODE" = "direct" ]; then
  # direct：root 直写目标目录，无 nginx / 无 sudo
  $SSH "mkdir -p $REMOTE_FRONTEND_DIR/assets $REMOTE_BACKEND_DIR/dist"
  $SCP -r dist/assets/* "$SERVER_USER@$SERVER_HOST:$REMOTE_FRONTEND_DIR/assets/"
  $SCP dist/index.html "$SERVER_USER@$SERVER_HOST:$REMOTE_FRONTEND_DIR/index.html"
  $SCP -r backend/dist/* "$SERVER_USER@$SERVER_HOST:$REMOTE_BACKEND_DIR/dist/"
else
  # nginx：assets/ 是 root 拥有，先 scp 到 server /tmp/，再 sudo 移过去
  REMOTE_TMP="/tmp/protohub-deploy-$$"
  $SSH "rm -rf $REMOTE_TMP && mkdir -p $REMOTE_TMP/assets $REMOTE_TMP/backend-dist"
  echo "  - staging in $REMOTE_TMP (on server)"
  $SCP -r dist/assets/* "$SERVER_USER@$SERVER_HOST:$REMOTE_TMP/assets/"
  $SCP dist/index.html "$SERVER_USER@$SERVER_HOST:$REMOTE_TMP/index.html"
  $SCP -r backend/dist/* "$SERVER_USER@$SERVER_HOST:$REMOTE_TMP/backend-dist/"
  echo "  - deploying"
  $SSH "sudo cp -f $REMOTE_TMP/assets/* $REMOTE_FRONTEND_DIR/assets/ && \
       sudo cp -f $REMOTE_TMP/index.html $REMOTE_FRONTEND_DIR/index.html && \
       sudo cp -rf $REMOTE_TMP/backend-dist/* $REMOTE_BACKEND_DIR/dist/ && \
       sudo rm -rf $REMOTE_TMP"
fi
green "  ✓ uploaded"

# ============== 3. Restart ==============
blue ""
blue "=== [3/4] Restart backend ==="
if [ "$DEPLOY_MODE" = "direct" ]; then
  # direct：公司服务器跑在 Docker 里（compose 文件在 /opt/protohub/docker-compose.yml）
  $SSH "docker restart protohub" >/dev/null
else
  $SSH "cd $REMOTE_BACKEND_DIR && sudo -u ubuntu pm2 restart protohub" >/dev/null
fi
sleep 6
green "  ✓ restarted"

# ============== 4. Verify ==============
blue ""
blue "=== [4/4] Verify ==="
fail=0

# 4a. index.html 引用的所有 asset 都是 200 + 正确 MIME
echo "  - check all assets referenced by index.html"
INDEX_URL="http://$SERVER_HOST:$PUBLIC_PORT/"
INDEX_BODY=$(curl -s "$INDEX_URL")
ASSETS=$(echo "$INDEX_BODY" | grep -oE 'assets/[A-Za-z0-9_-]+\.(js|css)' | sort -u)
for asset in $ASSETS; do
    url="$INDEX_URL$asset"
    headers=$(curl -sI "$url")
    status=$(echo "$headers" | head -1 | awk '{print $2}' | tr -d '\r')
    ctype=$(echo "$headers" | grep -i 'content-type:' | head -1 | awk '{print $2}' | tr -d '\r')
    ext="${asset##*.}"
    expected_ct="application/javascript"
    [ "$ext" = "css" ] && expected_ct="text/css"
    if [ "$status" != "200" ]; then
        red "    ✗ $asset: status=$status"
        fail=1
    elif ! echo "$ctype" | grep -qi "$expected_ct"; then
        red "    ✗ $asset: status=200, but ctype=$ctype (expected $expected_ct) — server missing this file?"
        fail=1
    else
        green "    ✓ $asset ($ctype)"
    fi
done

# 4b. 后端 API 还能用
status=$(curl -sI "http://$SERVER_HOST:$PUBLIC_PORT/api/preview/4cjWGw" | head -1 | awk '{print $2}' | tr -d '\r')
if [ "$status" = "200" ]; then
    green "  - ✓ backend API /api/preview/4cjWGw (200)"
else
    red "  - ✗ backend API /api/preview/4cjWGw (status=$status)"
    fail=1
fi

# 4c. 进程在线（nginx 模式查 pm2；direct 模式查 Docker 容器）
if [ "$DEPLOY_MODE" = "direct" ]; then
    if $SSH "docker ps --filter name=protohub --format '{{.Status}}'" 2>/dev/null | grep -q "Up"; then
        green "  - ✓ docker container protohub Up"
    else
        red "  - ✗ docker container protohub NOT running"
        fail=1
    fi
elif $SSH "pm2 list" 2>/dev/null | grep protohub | grep -q online; then
    green "  - ✓ pm2 protohub online"
else
    red "  - ✗ pm2 protohub NOT online"
    fail=1
fi

# ============== 结果 ==============
echo ""
if [ $fail -eq 0 ]; then
    green "✅ Deploy 成功。访问: http://$SERVER_HOST/p/4cjWGw"
else
    red "❌ 部署/验证失败。检查上面的 ✗ 项"
    exit 1
fi
