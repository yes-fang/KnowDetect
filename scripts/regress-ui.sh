#!/usr/bin/env bash
# 前端回归闸门：27 道真实错题的 DOM 断言
# 用法： bash wn-src/scripts/regress-ui.sh [--strict]
set -uo pipefail
exec python3   "$(dirname "$0")/regress-ui.py" "$@"
