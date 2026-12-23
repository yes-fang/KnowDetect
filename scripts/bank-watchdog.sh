#!/usr/bin/env bash
# 题库夜跑看门狗：队列执行器意外退出就重启；有暂停开关或队列跑完则退出。
set -u
export PATH=/path/to/data/nodejs/node-v22.16.0-linux-x64/bin:$PATH
SRC=/path/to/knowdetect-src
PY=python3
OWNER="cmw8ru2um0000yvrq2lw9hvpb"
PAUSE=/path/to/knowdetect-app/data/bank-night.pause
LOG=/tmp/ab/watchdog.log
QUEUE_LOG=/tmp/ab/queue-run.log
LEDGER=$SRC/manifests/bank-import-ledger.json

echo "[$(date +%H:%M:%S)] watchdog 启动" >>"$LOG"
while true; do
  hour=$((10#$(date +%H)))
  if [ "$hour" -ge 8 ] && [ "$hour" -lt 23 ]; then
    if pgrep -f "scripts/bank-run-queue.py" >/dev/null; then
      pkill -f "scripts/bank-run-queue.py" && echo "[$(date +%H:%M:%S)] 进入白天时段，停止执行器（08:00-23:00 白天不跑）" >>"$LOG"
    fi
    sleep 600
    continue
  fi
  if [ -f "$PAUSE" ]; then
    echo "[$(date +%H:%M:%S)] 检测到暂停开关，watchdog 退出" >>"$LOG"
    exit 0
  fi

  if pgrep -f "bank-run-queue.py --user $OWNER" >/dev/null; then
    sleep 120
    continue
  fi

  # 队列是否已跑完（台账里 paper 类全部有记录）
  remaining=$("$PY" - <<PYEOF
import json, os
SRC = "$SRC"
queue = os.path.join(SRC, "manifests", "bank-import-queue.tsv")
ledger = os.path.join(SRC, "manifests", "bank-import-ledger.json")
rows = [l.split("\t") for l in open(queue).read().splitlines()[1:]]
paper = [r for r in rows if len(r) >= 5 and r[2] == "paper"]
done = json.load(open(ledger)) if os.path.isfile(ledger) else {}
print(sum(1 for r in paper if (done.get(r[4]) or {}).get("status") != "done"))
PYEOF
)
  if [ "${remaining:-0}" = "0" ]; then
    echo "[$(date +%H:%M:%S)] 队列已全部完成，watchdog 退出" >>"$LOG"
    exit 0
  fi

  echo "[$(date +%H:%M:%S)] 执行器不在运行（剩余 ${remaining} 本），重启" >>"$LOG"
  cd "$SRC" || exit 1
  nohup "$PY" scripts/bank-run-queue.py \
    --user "$OWNER" --kinds paper,other,drill --sleep 2 --load-max 2.8 --concurrency 3 \
    >>"$QUEUE_LOG" 2>&1 &
  sleep 60
done