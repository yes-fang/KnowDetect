#!/bin/bash
# 构建 + 上线（8801）。产物日志留在工作区，避免 /tmp 被清后无法追溯
set -uo pipefail
export PATH=/path/to/data/nodejs/node-v22.16.0-linux-x64/bin:$PATH
SRC=/path/to/knowdetect-src
LOG=$SRC/.build.log
cd "$SRC" || exit 1
echo "== 构建 $(date +%H:%M:%S) =="
if ! npm run build > "$LOG" 2>&1; then
  echo "BUILD_FAILED"; tail -40 "$LOG"; exit 1
fi
echo "== 上线 =="
bash golive.sh
GOLIVE_RC=$?

# DOM 快照防回归（第 25 条）：部署成功后自动比对 24 道真实题的题目卡片 DOM。
# 只报告、不阻断 —— 排版变化不一定是 bug，但必须是「知道」的变化。
if [ "$GOLIVE_RC" = "0" ] && [ "${SNAPSHOT_CHECK:-1}" = "1" ]; then
  PW=""
  [ -f "$SRC/.snapshots/.verify_pw" ] && PW=$(cat "$SRC/.snapshots/.verify_pw")
  if [ -n "$PW" ]; then
    echo "== DOM 快照比对（24 道题，不阻断部署）=="
    VERIFY_PW="$PW" python3 "$SRC/scripts/dom-snapshot.py" check 2>&1 | tail -18
  else
    echo "== 跳过 DOM 快照：缺 .snapshots/.verify_pw =="
  fi
fi

echo "DONE $(date +%H:%M:%S)"
