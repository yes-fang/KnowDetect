#!/bin/bash
# 回滚到指定备份目录：还原线上产物（可选连数据库一起回滚）
# 用法: bash rollback.sh <备份目录> [--with-db]
set -uo pipefail
APP=/path/to/knowdetect-app
NODE=node
PY=python3
B="${1:-}"

if [ -z "$B" ] || [ ! -d "$B/server" ]; then
  echo "用法: bash rollback.sh <备份目录> [--with-db]"
  echo "可用备份:"
  ls -dt "$APP"/.backup-golive-* 2>/dev/null | head -5
  exit 1
fi

echo "== 1/4 停止 8801 =="
pkill -f "launcher.js --port 8801" 2>/dev/null
sleep 2

echo "== 2/4 还原产物 =="
rm -rf "$APP/server.broken"
[ -d "$APP/server" ] && mv "$APP/server" "$APP/server.broken"
cp -a "$B/server" "$APP/server" || { echo "还原失败"; exit 1; }

if [ "${2:-}" = "--with-db" ]; then
  echo "== 3/4 回滚数据库 =="
  cp -a "$APP/data/knowdetect.db" "$APP/data/knowdetect.db.before-rollback" 2>/dev/null || true
  # 备份目录里的库可能是新名，也可能是改名前的旧名（*notebook.db），两种都认
  BDB=""
  for cand in "$B/knowdetect.db" "$B"/*notebook.db; do
    [ -f "$cand" ] && BDB="$cand" && break
  done
  if [ -n "$BDB" ]; then
    cp -a "$BDB" "$APP/data/knowdetect.db" && echo "  已还原数据库（来源 $(basename "$BDB")）"
  else
    echo "  !! 备份里没有数据库文件，保留当前库"
  fi
else
  echo "== 3/4 保留当前数据库（未加 --with-db）=="
fi

echo "== 4/4 启动 =="
# 旧备份里的 launcher 可能仍指向改名前的库文件，统一改到新库，避免「回滚后错题全没了」
[ -f "$APP/server/launcher.js" ] && sed -i -E "s/[a-z-]*notebook\.db/knowdetect.db/" "$APP/server/launcher.js" 2>/dev/null || true
cd "$APP/server" || exit 1
nohup env TELEMETRY_DISABLED=true "$NODE" launcher.js --port 8801 --host 0.0.0.0 --data-dir "$APP/data" >> "$APP/launcher.log" 2>&1 &
sleep 8
for i in 1 2 3 4 5; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 8 http://127.0.0.1:8801/login)
  [ "$code" = "200" ] && break
  sleep 4
done
echo "回滚后 /login -> $code"
[ "$code" = "200" ] && echo "回滚成功" || echo "!! 回滚后仍异常，请查看 $APP/launcher.log"