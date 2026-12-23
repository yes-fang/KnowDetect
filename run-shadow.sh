#!/bin/bash
# 影子副本启动（跳过 launcher 的 prisma migrate，直接跑 standalone server.js）
set -u
SH=/path/to/data/workspace/wn-shadow
NODE=node
PORT=8804

cd "$SH" || exit 1
[ -f "$SH/data/.nextauth_secret" ] || head -c 32 /dev/urandom | base64 > "$SH/data/.nextauth_secret"
SECRET=$(cat "$SH/data/.nextauth_secret")

export DATABASE_URL="file:$SH/data/knowdetect.db"
export NEXTAUTH_SECRET="$SECRET"
export PORT="$PORT"
export HOSTNAME="0.0.0.0"
export NODE_ENV=production

exec nice -n 5 "$NODE" server.js