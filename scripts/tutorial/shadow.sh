#!/usr/bin/env bash
# 教程截图用「影子实例」：数据库副本 + 8802 端口，生产库零风险。
# 用法: bash scripts/tutorial/shadow.sh start|stop|status
set -euo pipefail

NODE=node
APP=/path/to/knowdetect-app
PROD=$APP/data
SHADOW=/tmp/tut-shadow
PORT=8802
PIDFILE=$SHADOW/server.pid

case "${1:-status}" in
start)
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "已在运行 pid=$(cat "$PIDFILE")"; exit 0
  fi
  mkdir -p "$SHADOW"
  # 1) 一致性快照（含 WAL 内容），不用 cp
  python3 - "$PROD/knowdetect.db" "$SHADOW/knowdetect.db" <<'PY'
import sqlite3, sys
src, dst = sys.argv[1], sys.argv[2]
s = sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=60)
d = sqlite3.connect(dst)
s.backup(d); d.close(); s.close()
print("快照完成")
PY
  # 2) 只读大目录用软链，避免复制 800MB
  for d in bank-import batch-pages batch-pdfs config uploads; do
    [ -e "$PROD/$d" ] && [ ! -e "$SHADOW/$d" ] && ln -s "$PROD/$d" "$SHADOW/$d"
  done
  for f in .nextauth_secret .bank-admin.token; do
    [ -e "$PROD/$f" ] && [ ! -e "$SHADOW/$f" ] && ln -s "$PROD/$f" "$SHADOW/$f"
  done
  # 3) 副本里把 admin 口令设成开发用口令（只影响副本）
  python3 - "$SHADOW/knowdetect.db" <<'PY'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=60)
c.execute('update "User" set password=? where email=?',
          ("$2b$10$zzihZT.m5rvcSR.k/EnIcexcyyaGbObH.O2vsQJTm8If/k/xO1Hru", "admin@example.com"))
c.commit()
print("副本口令已就位")
PY
  # 4) 起实例
  cd "$APP/server"
  WN_SKIP_MIGRATE=1 nohup $NODE launcher.js --data-dir "$SHADOW" --port $PORT > "$SHADOW/server.log" 2>&1 &
  echo $! > "$PIDFILE"
  for i in $(seq 1 40); do
    sleep 1
    code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/login" || true)
    [ "$code" = "200" ] && { echo "影子实例就绪 http://127.0.0.1:$PORT pid=$(cat "$PIDFILE")"; exit 0; }
  done
  echo "启动超时，日志尾部："; tail -20 "$SHADOW/server.log"; exit 1
  ;;
stop)
  if [ -f "$PIDFILE" ]; then
    pid=$(cat "$PIDFILE")
    kill "$pid" 2>/dev/null || true
    sleep 2
    kill -9 "$pid" 2>/dev/null || true
    rm -f "$PIDFILE"
    echo "已停止 pid=$pid"
  else
    echo "无 pid 文件"
  fi
  # 顺手确认 8802 已释放
  ss -ltn 2>/dev/null | grep -q ":$PORT " && echo "警告: $PORT 仍被占用" || echo "$PORT 已释放"
  ;;
status)
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "运行中 pid=$(cat "$PIDFILE")"
  else
    echo "未运行"
  fi
  curl -s -o /dev/null -w "8802 /login = %{http_code}\n" "http://127.0.0.1:$PORT/login" || true
  ;;
esac
