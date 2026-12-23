#!/bin/bash
# zhipu 余额恢复看门狗：探测到可用后自动续跑 C 阶段全量
# 用法: setsid nohup bash watch-zhipu-and-resume.sh > watch-zhipu.log 2>&1 &
set -uo pipefail
cd "$(dirname "$0")" || exit 1
KEY=$(grep -E '^CUSTOM_MAGPIE_API_KEY=' /path/to/data/.env | cut -d= -f2- | tr -d '"' | tr -d "'")
MODEL="zhipu/glm-5.2"
INTERVAL=300          # 5 分钟探测一次
MAX_HOURS=48          # 最多守 48 小时
START=$(date +%s)

echo "[$(date '+%F %T')] 看门狗启动，探测 $MODEL，间隔 ${INTERVAL}s"

while : ; do
  elapsed=$(( ($(date +%s) - START) / 3600 ))
  if [ "$elapsed" -ge "$MAX_HOURS" ]; then
    echo "[$(date '+%F %T')] 超过 ${MAX_HOURS} 小时仍不可用，退出"
    exit 2
  fi

  code=$(curl -s -o /tmp/zp.$$ -w '%{http_code}' -m 60 -X POST \
    http://localhost:3430/v1/chat/completions \
    -H "Content-Type: application/json" -H "Authorization: Bearer $KEY" \
    -d "{\"model\":\"$MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"回复OK\"}],\"max_tokens\":20,\"stream\":false}")
  body=$(head -c 200 /tmp/zp.$$ | tr -d '\n'); rm -f /tmp/zp.$$
  echo "[$(date '+%F %T')] http=$code  ${body:0:80}"

  if [ "$code" = "200" ]; then
    echo "[$(date '+%F %T')] zhipu 已恢复，开始续跑剩余题目"
    python3 full-teacher-audit.py --model "$MODEL" --workers 3 --stop-after-fails 10
    rc=$?
    echo "[$(date '+%F %T')] 续跑结束 rc=$rc"
    exit 0
  fi

  sleep "$INTERVAL"
done