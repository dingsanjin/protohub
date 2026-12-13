#!/bin/bash
# ProtoHub 每日备份：数据库（在线安全快照）+ uploads 目录，保留最近 7 份
# 用法: bash scripts/backup.sh   （服务器上跑，也可挂 crontab）
# crontab 示例（每天 03:15）: 15 3 * * * /bin/bash /opt/protohub_2026-06-05/scripts/backup.sh >> /opt/protohub-backups/backup.log 2>&1

set -e

BACKUP_DIR="${PROTOHUB_BACKUP_DIR:-/opt/protohub-backups}"
BACKEND_DIR="${PROTOHUB_BACKEND_DIR:-/opt/protohub_2026-06-05/backend}"
# 上传目录真实位置（服务器 .env 的 FILE_STORAGE_PATH，不在 backend 下）
UPLOADS_DIR="${PROTOHUB_UPLOADS_DIR:-/opt/protohub/uploads}"
# 服务器盘 50G（uploads 已 3.3G）：只留 2 份全量；不压缩——原型资产多为图片/字体，gzip 收益 <15% 却慢 5-10 倍
KEEP=2
STAMP=$(date +%Y%m%d-%H%M%S)

mkdir -p "$BACKUP_DIR"

# 1. 在线安全备份数据库（better-sqlite3 backup API，不停服务、不锁库）
DB_SNAPSHOT="$BACKUP_DIR/db-$STAMP.sqlite3"
cd "$BACKEND_DIR"
node -e "require('better-sqlite3')('database/prod.sqlite3').backup('$DB_SNAPSHOT')"

# 2. 打包：库快照 + uploads 整目录（失败时清理快照残留）
TAR_FILE="$BACKUP_DIR/protohub-$STAMP.tar"
tar -cf "$TAR_FILE" -C "$BACKUP_DIR" "db-$STAMP.sqlite3" \
    -C "$(dirname "$UPLOADS_DIR")" "$(basename "$UPLOADS_DIR")" \
  || { rm -f "$DB_SNAPSHOT"; echo "✗ tar failed"; exit 1; }
rm -f "$DB_SNAPSHOT"

# 3. 只留最近 KEEP 份
ls -1t "$BACKUP_DIR"/protohub-*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f

echo "✓ backup ok: $TAR_FILE ($(du -h "$TAR_FILE" | cut -f1))"
