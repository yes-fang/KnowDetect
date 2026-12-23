#!/usr/bin/env bash
# 预览实例（8803）：用源码树刚构建的产物 + 数据库副本跑，绝不碰 8801。
# 用法: bash scripts/tutorial/preview.sh start|stop|status
set -uo pipefail
NODE=node
SRC=/path/to/knowdetect-src
APP=/path/to/knowdetect-app
STAGE=/tmp/preview-8803
DATA=/tmp/tut-shadow
PORT=8803
PIDFILE=$STAGE/server.pid

case "${1:-status}" in
start)
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then echo "已在运行"; exit 0; fi
  [ -f "$SRC/.next/standalone/server.js" ] || { echo "!! 缺构建产物，先 npm run build"; exit 1; }
  rm -rf "$STAGE"; mkdir -p "$STAGE"
  cp -a "$SRC/.next/standalone/." "$STAGE/"
  mkdir -p "$STAGE/.next"
  cp -a "$SRC/.next/static" "$STAGE/.next/static"
  cp -a "$SRC/public" "$STAGE/public"
  cp -a "$SRC/prisma" "$STAGE/prisma"
  cp -a "$APP/server/launcher.js" "$STAGE/launcher.js"
  # 启动时的「语文系统标签同步」要跑 dist-scripts 里的脚本（golive 也是从旧产物复制）
  cp -a "$APP/server/dist-scripts" "$STAGE/dist-scripts"
  [ -d "$APP/server/icons" ] && cp -a "$APP/server/icons" "$STAGE/icons"
  mkdir -p "$STAGE/node_modules/prisma" "$STAGE/node_modules/@prisma" "$STAGE/node_modules/.prisma"
  cp -a "$APP/server/node_modules/prisma/." "$STAGE/node_modules/prisma/"
  cp -a "$SRC/node_modules/@prisma/." "$STAGE/node_modules/@prisma/"
  cp -a "$SRC/node_modules/.prisma/." "$STAGE/node_modules/.prisma/"
  cd "$STAGE"
  WN_SKIP_MIGRATE=1 nohup $NODE launcher.js --data-dir "$DATA" --port $PORT > "$STAGE/server.log" 2>&1 &
  echo $! > "$PIDFILE"
  for i in $(seq 1 40); do
    sleep 1
    code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/login" || true)
    [ "$code" = "200" ] && { echo "预览就绪 http://127.0.0.1:$PORT pid=$(cat "$PIDFILE")"; exit 0; }
  done
  echo "启动超时"; tail -20 "$STAGE/server.log"; exit 1
  ;;
stop)
  if [ -f "$PIDFILE" ]; then
    pid=$(cat "$PIDFILE"); kill "$pid" 2>/dev/null || true; sleep 2; kill -9 "$pid" 2>/dev/null || true
    rm -f "$PIDFILE"; echo "已停止 $pid"
  else echo "无 pid"; fi
  ;;
status)
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then echo "运行中 $(cat "$PIDFILE")"; else echo "未运行"; fi
  curl -s -o /dev/null -w "8803 /login = %{http_code}\n" "http://127.0.0.1:$PORT/login" || true
  ;;
esac
