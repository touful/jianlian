#!/usr/bin/env bash
# PostgreSQL 备份。显式指定当前实例的数据库容器和专用备份目录。
# 用法：backup-db.sh [保留天数]（默认 14）
set -euo pipefail
umask 077

KEEP_DAYS="${1:-14}"
[[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && (( KEEP_DAYS >= 1 && KEEP_DAYS <= 3650 )) || {
  echo "保留天数必须为 1 至 3650 的整数" >&2; exit 1;
}
BACKUP_DIR="${JIANSHENG_BACKUP_DIR:?请指定独立的备份目录}"
STAMP="$(date +%Y%m%d_%H%M%S)"
CONTAINER="${JIANSHENG_PG_CONTAINER:?请指定本实例的 PostgreSQL 容器}"
[[ "$BACKUP_DIR" == /* && "$BACKUP_DIR" != / && ! -L "$BACKUP_DIR" ]] || exit 1

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# cron 以 >> backup.log 追加输出：超过 1MiB 时改名保留一代，本次之后写入新文件，总量约 2MiB 封顶
LOG="$BACKUP_DIR/backup.log"
if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 1048576 ]; then
  mv -f "$LOG" "$LOG.1"
fi

# 凭据来自容器内环境变量，不在脚本或命令行中落明文密码
# 先写临时文件：pg_dump 成功且 gzip 流完整性校验（gzip -t）通过后才原子改名为正式备份，
# 避免中途失败在正式文件名下留下残缺产物（残缺 gzip 头部有效时非空检查无法识别）
FINAL="$BACKUP_DIR/jiansheng_${STAMP}.sql.gz"
TMP="$BACKUP_DIR/.jiansheng_${STAMP}.sql.gz.part"
if docker exec "$CONTAINER" sh -c \
     'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Z 9' > "$TMP" \
   && [ -s "$TMP" ] \
   && gzip -t "$TMP" 2>/dev/null \
   && mv "$TMP" "$FINAL"; then
  :
else
  rm -f "$TMP"
  echo "备份失败：pg_dump 未完成或产物完整性校验未通过" >&2
  exit 1
fi

# 按保留天数清理旧备份。目标恒为 find 精确路径（限定本目录 jiansheng_*.sql.gz 且超期），
# 两个分支删除范围完全一致，不展开任何通配符
if command -v safe-delete >/dev/null 2>&1; then
  while IFS= read -r -d '' old_backup; do
    safe-delete "$old_backup" --reason "健身记录备份超过保留期" --yes
  done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'jiansheng_*.sql.gz' -mtime "+$KEEP_DAYS" -print0)
else
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'jiansheng_*.sql.gz' -mtime "+$KEEP_DAYS" -print0 | xargs -0 -r rm -f
fi

echo "备份完成：$FINAL（保留 ${KEEP_DAYS} 天）"

# 定期在独立的空数据库中进行恢复演练，详见 docs/development.md。
