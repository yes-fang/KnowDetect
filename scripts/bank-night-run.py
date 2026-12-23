#!/usr/bin/env python3
"""题库夜间执行器：服务端逐页跑导入任务，不经浏览器。

每轮只处理一页，页间 sleep，load 过高自动等待，支持暂停开关。

用法:
  python3 bank-night-run.py --job <jobId> --user <userId> [--sleep 8] [--max-pages 0] \
      [--load-max 2.0] [--base http://127.0.0.1:8801]

暂停: touch <工作目录>/bank-night.pause   恢复: rm 该文件
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

TOKEN_FILE = "/path/to/knowdetect-app/data/.bank-admin.token"
PAUSE_FILE = "/path/to/knowdetect-app/data/bank-night.pause"


def load1() -> float:
    try:
        return float(open("/proc/loadavg").read().split()[0])
    except Exception:
        return 0.0


def call(base: str, token: str, job: str, user: str, timeout: int = 300) -> dict:
    req = urllib.request.Request(
        base.rstrip("/") + "/api/bank/admin/next-page",
        data=json.dumps({"jobId": job, "userId": user}).encode(),
        headers={"Content-Type": "application/json", "x-admin-token": token},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--user", required=True)
    ap.add_argument("--sleep", type=float, default=8.0, help="每页之间等待秒数")
    ap.add_argument("--max-pages", type=int, default=0, help="本次最多处理页数，0=不限")
    ap.add_argument("--load-max", type=float, default=2.0, help="load 超过则等待（2 核机器建议 2.0）")
    ap.add_argument("--base", default="http://127.0.0.1:8801")
    ap.add_argument("--token-file", default=TOKEN_FILE)
    args = ap.parse_args()

    token = open(args.token_file).read().strip() if os.path.isfile(args.token_file) else ""
    if not token:
        sys.exit(f"缺少 admin token: {args.token_file}")

    done = 0
    t0 = time.time()
    while True:
        if os.path.exists(PAUSE_FILE):
            print("[pause] 检测到暂停开关，等待 60s", flush=True)
            time.sleep(60)
            continue
        l = load1()
        if l > args.load_max:
            print(f"[throttle] load {l:.2f} > {args.load_max}，等待 30s", flush=True)
            time.sleep(30)
            continue

        try:
            r = call(args.base, token, args.job, args.user)
        except urllib.error.HTTPError as e:
            print(f"[error] HTTP {e.code}: {e.read()[:200]!r}，10s 后重试", flush=True)
            time.sleep(10)
            continue
        except Exception as e:  # 网络/超时
            print(f"[error] {type(e).__name__}: {e}，10s 后重试", flush=True)
            time.sleep(10)
            continue

        if r.get("done"):
            print(f"[finish] 任务已无待处理页，本次共处理 {done} 页，用时 {time.time() - t0:.0f}s", flush=True)
            return
        done += 1
        flag = ""
        if r.get("degraded"):
            flag = f" ⚠degraded(missing={r.get('missing')})"
        print(
            f"[page {r.get('pageIndex')}] 新建 {r.get('created')} 题 / 去重跳过 {r.get('skipped')} / "
            f"OCR题号 {r.get('expected')} 个{flag}",
            flush=True,
        )
        if args.max_pages and done >= args.max_pages:
            print(f"[stop] 达到本次上限 {args.max_pages} 页，用时 {time.time() - t0:.0f}s", flush=True)
            return
        time.sleep(args.sleep)


if __name__ == "__main__":
    main()
