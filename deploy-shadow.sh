#!/bin/bash
# 组装并启动 AI全科侦探 的影子副本（8804），用于验证源码重建
# 用法: bash deploy-shadow.sh [start|restart|stop]
set -u
SRC=/path/to/knowdetect-src
SH=/path/to/data/workspace/wn-shadow
LIVE=/path/to/knowdetect-app
NODE=node
PORT=8804

case "${1:-start}" in
  stop)
    P=$(ss -lntp 2>/dev/null | grep ":${PORT}" | grep -oP 'pid=\K[0-9]+' | head -1)
    [ -n "$P" ] && kill "$P" && echo "已停止 $P" || echo "未运行"
    exit 0
    ;;
  restart)
    P=$(ss -lntp 2>/dev/null | grep ":${PORT}" | grep -oP 'pid=\K[0-9]+' | head -1)
    [ -n "$P" ] && kill "$P" && sleep 2
    ;;
esac

if [ ! -d "$SRC/.next/standalone" ]; then
  echo "构建产物不存在: $SRC/.next/standalone"; exit 1
fi

echo "=== 组装部署包 ==="
rm -rf "$SH"
mkdir -p "$SH"
cp -a "$SRC/.next/standalone/." "$SH/"
mkdir -p "$SH/.next"
cp -a "$SRC/.next/static" "$SH/.next/static"
cp -a "$SRC/public" "$SH/public"
cp -a "$SRC/prisma" "$SH/prisma"
cp -a "$LIVE/server/dist-scripts" "$SH/dist-scripts" 2>/dev/null || true
cp -a "$LIVE/server/launcher.js" "$SH/launcher.js"

echo "=== 数据目录（用线上库副本）==="
mkdir -p "$SH/data"
cp -a "$LIVE/data/knowdetect.db" "$SH/data/knowdetect.db"
cp -a "$LIVE/data/config" "$SH/data/config" 2>/dev/null || true

echo "=== 启动 8804（直接 server.js，跳过 prisma migrate）==="
exec bash "$(dirname "$0")/run-shadow.sh"