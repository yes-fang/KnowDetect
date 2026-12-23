#!/usr/bin/env bash
# 每 10 分钟把进度写一行到 /tmp/ab/progress.log，便于事后一眼看曲线
set -u
PY=python3
SRC=/path/to/knowdetect-src
OUT=/tmp/ab/progress.log
while true; do
  line=$("$PY" "$SRC/scripts/bank-report.py" 2>/dev/null | sed -n '2,4p' | tr '\n' ' ')
  load=$(cut -d' ' -f1 /proc/loadavg)
  echo "[$(date +%H:%M)] load=$load $line" >>"$OUT"
  sleep 600
done