#!/bin/bash
# 上线：把源码重建产物（含知识网）部署到 wn-app/server（8801），保留 wn-app/data
# 用法: bash golive.sh
set -uo pipefail
SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SRC=/path/to/knowdetect-src
# 部署标记：build_deploy.sh 会 touch 它，同类脚本（tizhuang_daily.sh）据此让出数据库。
# 结束/失败/被中断都必须清掉，否则搬题队列会天天白等 10 分钟然后跳过。
trap 'rm -f "$SRC/.deploying"' EXIT
APP=/path/to/knowdetect-app
OLD="$APP/server"
PREV="$APP/server.prev"
STAGE="$APP/.deploy-new"
NODE=node
PY=python3
TS=$(date +%Y%m%d_%H%M%S)
BACKUP="$APP/.backup-golive-$TS"

echo "== 0/5 备份现有产物 + 数据库 =="
mkdir -p "$BACKUP"
cp -a "$OLD" "$BACKUP/server" || { echo "备份产物失败"; exit 1; }
"$PY" - "$APP/data/knowdetect.db" "$BACKUP/knowdetect.db" <<'PY'
import sqlite3, sys
src = sqlite3.connect('file:' + sys.argv[1] + '?mode=ro', uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
print('  DB 快照 OK')
PY
cp -a "$APP/data/config" "$BACKUP/config" 2>/dev/null || true
echo "  备份目录: $BACKUP"

echo "== 1/5 组装新产物 =="
if [ ! -f "$SRC/.next/standalone/server.js" ]; then
  echo "!! 构建产物缺失：$SRC/.next/standalone/server.js（构建失败？先 npm run build）"
  exit 1
fi
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -a "$SRC/.next/standalone/." "$STAGE/"
mkdir -p "$STAGE/.next"
cp -a "$SRC/.next/static" "$STAGE/.next/static"
cp -a "$SRC/public" "$STAGE/public"
cp -a "$SRC/prisma" "$STAGE/prisma"
cp -a "$OLD/dist-scripts" "$STAGE/dist-scripts" 2>/dev/null || true
cp -a "$OLD/launcher.js" "$STAGE/launcher.js"
# launcher 需要 prisma CLI（standalone 只带 runtime），从旧产物复制同版本
mkdir -p "$STAGE/node_modules/prisma" "$STAGE/node_modules/@prisma" "$STAGE/node_modules/.prisma"
cp -a "$OLD/node_modules/prisma/." "$STAGE/node_modules/prisma/"
# @prisma/.prisma 用当前源码生成的最新 client；用旧产物会让新表/新字段在线上失效
cp -a "$SRC/node_modules/@prisma/." "$STAGE/node_modules/@prisma/"
cp -a "$SRC/node_modules/.prisma/." "$STAGE/node_modules/.prisma/"
if [ ! -f "$STAGE/server.js" ]; then echo "!! 组装后缺 server.js"; exit 1; fi
if [ ! -f "$STAGE/node_modules/prisma/build/index.js" ]; then echo "!! 缺 prisma CLI"; exit 1; fi
# 首页/图标等静态资源若有覆盖
[ -d "$OLD/icons" ] && cp -a "$OLD/icons" "$STAGE/icons" 2>/dev/null
echo "  组装完成: $(du -sh "$STAGE" | cut -f1)"

echo "== 2/5 停 8801（按 cwd 精确停，普通用户看不到 ss -p）=="
# 本机 /proc/<pid>/cwd 与 fd 读不到（沙箱限制），ss -p 也要 root。
# 因此按「同一用户 + 进程名」定位：ours 的 next-server / launcher.js。
# 注意：ps 会把长用户名截断成 hermes-+，必须用 UID 比较
ME_UID=$(id -u)
app_pids() {
  # 两个坑：① ps 截断用户名 → 用 UID；② awk 自身命令行含 next-server 会自匹配 → 用方括号 + 精确前缀
  ps -eo pid,uid,args | awk -v u="$ME_UID" '
    $2 == u && ($0 ~ /[n]ext-server \(v/ || $0 ~ /[l]auncher\.js --port 8801/) { print $1 }
  '
}
stop_app_procs() {
  local sig="${1:-TERM}"
  for pid in $(app_pids); do
    kill "-$sig" "$pid" 2>/dev/null && echo "  停止 $pid"
  done
}
pkill -f "launcher.js --port 8801" 2>/dev/null
stop_app_procs TERM
sleep 3
# 仍有残留则强杀
if [ -n "$(app_pids)" ]; then
  echo "  仍有本应用进程残留，强杀: $(app_pids | tr '\n' ' ')"
  stop_app_procs KILL
  sleep 2
fi
# 不再强依赖端口探测（可能落在别的用户进程上），改为确认「我们自己的 next-server 已清零」
if [ -n "$(app_pids)" ]; then
  echo "  !! 仍有本应用进程未退出：$(app_pids | tr '\n' ' ') ，中止部署"
  exit 1
fi

echo "== 3/5 切换目录 =="
rm -rf "$PREV"
mv "$OLD" "$PREV" || { echo "移动旧产物失败，中止"; exit 1; }
mv "$STAGE" "$OLD" || { echo "新产物就位失败，回滚"; mv "$PREV" "$OLD"; exit 1; }

echo "== 3.5/5 预跑数据库迁移（此时服务全停、无并发，避免 launcher 启动阶段抢 SQLite 写锁）=="
# 背景：launcher 每次启动都会 prisma migrate deploy。若上一个 next-server 仍在收尾，或
# **每日搬题队列（tizhuang_ai_answer.py）正在写同一个 SQLite 库**，写锁拿不到 →
# "database is locked" → 启动失败 → 脚本自动回滚（2026-11-21 因此宕机 12 分钟）。
# 所以这里要退避重试，不要一次失败就放弃。
migrate_ok=0
for attempt in 1 2 3; do
  if ( cd "$OLD" && DATABASE_URL="file:$APP/data/knowdetect.db" \
          "$NODE" node_modules/prisma/build/index.js migrate deploy 2>&1 | tail -4 ); then
    migrate_ok=1
    break
  fi
  echo "  !! 预迁移第 ${attempt} 次失败（多半是搬题队列/上一个进程占着写锁），20 秒后重试"
  sleep 20
done
if [ "$migrate_ok" != "1" ]; then
  echo "  !! 预迁移 3 次都失败（继续启动，launcher 会再试一次）"
fi

echo "== 4/5 启动 =="
cd "$OLD" || exit 1
nohup env TELEMETRY_DISABLED=true "$NODE" launcher.js --port 8801 --host 0.0.0.0 --data-dir "$APP/data" >> "$APP/launcher.log" 2>&1 &
sleep 8

echo "== 5/5 探活 =="
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 8 http://127.0.0.1:8801/login)
  [ "$code" = "200" ] && break
  sleep 4
done
echo "  /login -> $code"
# 确认新进程真的起来了：本应用 next-server 必须「只有一个」且「启动时间在本次部署之后」
sleep 2
NEW_PIDS=$(app_pids)
NEW_COUNT=$(echo "$NEW_PIDS" | grep -c . || true)
STARTED_AT=$(date -d "@$(( $(date +%s) - 120 ))" '+%Y-%m-%d %H:%M:%S')
FRESH=0
for pid in $NEW_PIDS; do
  lstart=$(ps -o lstart= -p "$pid" 2>/dev/null)
  echo "  进程 $pid 启动于 $lstart"
  [ -n "$lstart" ] && [ "$(date -d "$lstart" +%s 2>/dev/null)" -ge "$(date -d "$STARTED_AT" +%s)" ] && FRESH=$((FRESH+1))
done
# launcher.js 会再拉起一个 next-server 子进程，正常情况就是 2 个（2026-11-20 实测：写死 -ne 1 会误判并回滚）
if [ "$NEW_COUNT" -lt 1 ] || [ "$FRESH" -lt 1 ] || ! ps -eo args | grep -q "[n]ext-server (v"; then
  echo "  !! 新进程未正常接管（数量=$NEW_COUNT，本次启动=$FRESH），按失败处理并回滚"
  bash "$SCRIPT_DIR/rollback.sh" "$BACKUP"
  exit 1
fi
kc=$(curl -s -o /dev/null -w '%{http_code}' -m 8 http://127.0.0.1:8801/kp)
echo "  /kp    -> $kc (307/200 均属正常，未登录会跳转)"
if [ "$code" != "200" ]; then
  echo "!! 启动失败，回滚"
  bash "$SCRIPT_DIR/rollback.sh" "$BACKUP"
  exit 1
fi
# 清理旧上线备份：只保留最近 2 份，防止 .backup-golive-* 无限堆积（每份约 270MB）
echo "== 清理旧上线备份（保留最近 2 份）=="
ls -1d "$APP"/.backup-golive-* 2>/dev/null | sort | head -n -2 | while read -r _old; do
  [ "$_old" = "$BACKUP" ] && continue
  rm -rf "$_old" && echo "  已删 $(basename "$_old")"
done

echo "上线完成。回滚命令: bash $SCRIPT_DIR/rollback.sh $BACKUP"