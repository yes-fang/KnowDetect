#!/usr/bin/env python3
"""题库批量入库队列执行器（服务端，不依赖浏览器）。

一本一本地做：PDF 拆页 → 建导入任务 → 页级并发抽取 → 记录台账。
并发由多线程各取一页（服务端 claim 保证不重复）；页间 sleep、load 熔断、暂停开关内置。

用法:
  python3 bank-run-queue.py --user <userId> [--kinds paper] [--sleep 3] [--load-max 2.2] \
      [--concurrency 2] [--max-books 2] [--max-pages 0]

台账: manifests/bank-import-ledger.json
暂停: touch /path/to/knowdetect-app/data/bank-night.pause
"""
import argparse
import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_ROOT = os.path.dirname(HERE)
QUEUE = os.path.join(SRC_ROOT, "manifests", "bank-import-queue.tsv")
LEDGER = os.path.join(SRC_ROOT, "manifests", "bank-import-ledger.json")
TOKEN_FILE = "/path/to/knowdetect-app/data/.bank-admin.token"
PAUSE_FILE = "/path/to/knowdetect-app/data/bank-night.pause"
PY = "python3"
DB = "/path/to/knowdetect-app/data/knowdetect.db"
MATERIALS = "/path/to/materials/教辅大合集"

PRINT_LOCK = threading.Lock()


def log(msg: str) -> None:
    with PRINT_LOCK:
        print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def load1() -> float:
    try:
        return float(open("/proc/loadavg").read().split()[0])
    except Exception:
        return 0.0


def load_ledger() -> dict:
    if os.path.isfile(LEDGER):
        try:
            return json.load(open(LEDGER))
        except Exception:
            return {}
    return {}


def save_ledger(ledger: dict) -> None:
    tmp = LEDGER + ".tmp"
    json.dump(ledger, open(tmp, "w"), ensure_ascii=False, indent=1)
    os.replace(tmp, LEDGER)


def read_queue(kinds: set[str]) -> list[dict]:
    rows = []
    with open(QUEUE) as f:
        next(f)
        for line in f:
            pages, subject, kind, source, rel = line.rstrip("\n").split("\t")
            if kinds and kind not in kinds:
                continue
            rows.append({"pages": int(pages), "subject": subject, "kind": kind, "source": source, "rel": rel})
    rows.sort(key=lambda r: r["pages"])
    return rows


def ingest(row: dict, user: str) -> str | None:
    cmd = [
        PY, os.path.join(HERE, "bank-ingest-pdf.py"),
        "--pdf", os.path.join(MATERIALS, row["rel"]),
        "--source", row["source"],
        "--subject", row["subject"],
        "--user", user,
        "--skip-answer-pages",
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1800)
    for line in r.stdout.splitlines():
        if line.startswith("jobId="):
            return line.split("=", 1)[1].strip()
    log(f"  拆页失败: {(r.stderr or r.stdout)[-300:]}")
    return None


def find_existing_job(source: str, subject: str, pages: int) -> str | None:
    """同一本书已经建过任务就复用。

    必须同时匹配「书名 + 学科」：不同学科的教辅经常同名
    （如「孟建平各地期末试卷精选」语文/数学/英语/科学都有），只按书名匹配会把
    科学的书判成"已做过"而整本跳过（实测踩过）。
    注意不能用 totalPages 匹配：横版双页会被拆成两页，任务页数天然比 PDF 页数多。
    """
    try:
        con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=20)
        row = con.execute(
            "select id from BankImportJob where fileName=? and subjectKey=?"
            " and status in ('running','done') order by createdAt desc limit 1",
            (source, subject),
        ).fetchone()
        con.close()
        return row[0] if row else None
    except Exception:
        return None


def mark_page_skipped(job: str, page_index: int, reason: str) -> None:
    """连续失败的毒页：标记为 done+degraded 并记录原因，避免整本卡住。

    直接写库（WAL + busy timeout）；写入后重算该任务的 done/failed 计数与状态。
    """
    try:
        con = sqlite3.connect(DB, timeout=30)
        con.execute("PRAGMA busy_timeout=30000")
        with con:
            con.execute(
                "update BankImportPage set status='done', itemsCount=0, degraded=1, error=?"
                " where jobId=? and pageIndex=?",
                (reason[:300], job, page_index),
            )
            done = con.execute("select count(*) from BankImportPage where jobId=? and status='done'", (job,)).fetchone()[0]
            failed = con.execute("select count(*) from BankImportPage where jobId=? and status='failed'", (job,)).fetchone()[0]
            total = con.execute("select totalPages from BankImportJob where id=?", (job,)).fetchone()[0]
            con.execute(
                "update BankImportJob set donePages=?, failedPages=?, status=? where id=?",
                (done, failed, "done" if done + failed >= total else "running", job),
            )
        con.close()
    except Exception as e:
        log(f"  标记毒页失败 {page_index}: {e}")


def call_next(base: str, token: str, job: str, user: str) -> dict:
    req = urllib.request.Request(
        base.rstrip("/") + "/api/bank/admin/next-page",
        data=json.dumps({"jobId": job, "userId": user}).encode(),
        headers={"Content-Type": "application/json", "x-admin-token": token},
    )
    with urllib.request.urlopen(req, timeout=600) as resp:
        return json.loads(resp.read().decode())


class JobRunner:
    """单个任务的页级并发执行器"""

    def __init__(self, job, user, token, base, sleep_s, load_max, max_pages, concurrency):
        self.job, self.user, self.token, self.base = job, user, token, base
        self.sleep_s, self.load_max, self.max_pages = sleep_s, load_max, max_pages
        self.concurrency = max(1, concurrency)
        self.lock = threading.Lock()
        self.stats = {"pages": 0, "created": 0, "dup": 0, "degraded": 0, "failed": 0}
        self.stop = False
        self.fail_counts: dict[int, int] = {}

    def _worker(self) -> None:
        while not self.stop:
            if os.path.exists(PAUSE_FILE):
                log("  暂停开关存在，等待 60s")
                time.sleep(60)
                continue
            l = load1()
            if l > self.load_max:
                log(f"  load {l:.2f} > {self.load_max}，等待 30s")
                time.sleep(30)
                continue
            try:
                r = call_next(self.base, self.token, self.job, self.user)
            except urllib.error.HTTPError as e:
                raw = e.read()[:400].decode(errors="ignore")
                with self.lock:
                    self.stats["failed"] += 1
                # 上游拒绝某页（如 400/500 带 pageIndex）也要计数，否则毒页会无限重试
                pi = None
                try:
                    pi = int(json.loads(raw).get("pageIndex"))
                except Exception:
                    pi = None
                if pi is not None:
                    with self.lock:
                        self.fail_counts[pi] = self.fail_counts.get(pi, 0) + 1
                        attempts = self.fail_counts[pi]
                    log(f"  页 {pi} HTTP {e.code} 失败（第 {attempts} 次）: {raw[:110]}")
                    if attempts >= 3:
                        mark_page_skipped(self.job, pi, raw)
                        log(f"  页 {pi} 连续失败 3 次，已标记为需人工复核并跳过")
                        with self.lock:
                            self.fail_counts.pop(pi, None)
                else:
                    log(f"  HTTP {e.code} {raw[:120]} → 10s 后重试")
                time.sleep(10)
                continue
            except Exception as e:
                log(f"  {type(e).__name__}: {e} → 10s 后重试")
                with self.lock:
                    self.stats["failed"] += 1
                time.sleep(10)
                continue

            if r.get("done"):
                self.stop = True
                return

            with self.lock:
                self.stats["pages"] += 1
                self.stats["created"] += r.get("created", 0) or 0
                self.stats["dup"] += r.get("skipped", 0) or 0
                if r.get("degraded"):
                    self.stats["degraded"] += 1
                if self.max_pages and self.stats["pages"] >= self.max_pages:
                    self.stop = True
                n, created = self.stats["pages"], self.stats["created"]

            if r.get("skipped"):
                log(f"  跳过一页：{r.get('reason')}")
            elif r.get("error"):
                page_index = int(r.get("pageIndex") or -1)
                with self.lock:
                    self.fail_counts[page_index] = self.fail_counts.get(page_index, 0) + 1
                    attempts = self.fail_counts[page_index]
                log(f"  页 {page_index} 失败（第 {attempts} 次）: {str(r.get('error'))[:110]}")
                if attempts >= 3:
                    mark_page_skipped(self.job, page_index, str(r.get("error")))
                    log(f"  页 {page_index} 连续失败 3 次，已标记为需人工复核并跳过")
                    with self.lock:
                        self.fail_counts.pop(page_index, None)
            elif n % 5 == 0 or r.get("degraded"):
                log(
                    f"  页 {r.get('pageIndex')}: +{r.get('created')} 题（累计 {created}）"
                    f" OCR题号 {r.get('expected')}{' ⚠degraded' if r.get('degraded') else ''}"
                )
            if self.stop:
                return
            time.sleep(self.sleep_s)

    def run(self) -> dict:
        threads = [threading.Thread(target=self._worker, daemon=True) for _ in range(self.concurrency)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        return self.stats


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", required=True)
    ap.add_argument("--kinds", default="paper")
    ap.add_argument("--sleep", type=float, default=3.0)
    ap.add_argument("--load-max", type=float, default=2.2)
    ap.add_argument("--concurrency", type=int, default=2)
    ap.add_argument("--max-books", type=int, default=0)
    ap.add_argument("--max-pages", type=int, default=0)
    ap.add_argument("--base", default="http://127.0.0.1:8801")
    args = ap.parse_args()

    token = open(TOKEN_FILE).read().strip() if os.path.isfile(TOKEN_FILE) else ""
    if not token:
        sys.exit(f"缺少 admin token: {TOKEN_FILE}")
    if not os.path.isfile(QUEUE):
        sys.exit(f"缺少队列文件: {QUEUE}")

    # 上次夜跑被打断会留下 status=running 的页，启动时统一放回 pending 续跑
    try:
        con = sqlite3.connect(DB, timeout=30)
        con.execute("PRAGMA busy_timeout=30000")
        with con:
            n = con.execute("update BankImportPage set status='pending' where status='running'").rowcount
        con.close()
        if n:
            log(f"重置上次残留的 running 页 {n} 张为 pending")
    except Exception as e:
        log(f"重置 running 页失败: {e}")

    kinds = {k.strip() for k in args.kinds.split(",") if k.strip()}
    queue = read_queue(kinds)
    ledger = load_ledger()
    # 只跳过真正跑完的书；"running" 的要继续把剩余页跑完
    todo = [r for r in queue if ledger.get(r["rel"], {}).get("status") != "done"]
    log(f"队列 {len(queue)} 本（{','.join(kinds)}），待处理 {len(todo)} 本，并发 {args.concurrency}")

    books_done = pages_total = 0
    for row in todo:
        if os.path.exists(PAUSE_FILE):
            log("暂停开关存在，本轮停止")
            return
        if args.max_books and books_done >= args.max_books:
            log(f"达到本次上限 {args.max_books} 本")
            return
        if args.max_pages and pages_total >= args.max_pages:
            log(f"达到本次页数上限 {args.max_pages} 页")
            return

        log(f"▶ {row['source']}（{row['pages']} 页, {row['subject']}）")
        job = find_existing_job(row["source"], row["subject"], row["pages"])
        if job:
            log(f"  复用已有任务 {job}，跳过拆页")
        else:
            job = ingest(row, args.user)
        if not job:
            ledger[row["rel"]] = {"source": row["source"], "jobId": None, "error": "ingest failed",
                                  "at": time.strftime("%F %T")}
            save_ledger(ledger)
            continue

        # 立刻落台账：中途被杀也知道这本书已经建过任务，不会重复拆页
        ledger[row["rel"]] = {"source": row["source"], "subject": row["subject"], "jobId": job,
                              "expectedPages": row["pages"], "status": "running",
                              "at": time.strftime("%F %T")}
        save_ledger(ledger)

        t0 = time.time()
        stats = JobRunner(
            job, args.user, token, args.base, args.sleep, args.load_max,
            (args.max_pages - pages_total) if args.max_pages else 0, args.concurrency,
        ).run()

        ledger[row["rel"]] = {
            "source": row["source"], "subject": row["subject"], "jobId": job,
            "expectedPages": row["pages"], "pagesProcessed": stats["pages"],
            "created": stats["created"], "duplicate": stats["dup"],
            "degradedPages": stats["degraded"], "pageErrors": stats["failed"],
            "elapsedSec": round(time.time() - t0), "status": "done", "at": time.strftime("%F %T"),
        }
        save_ledger(ledger)
        books_done += 1
        pages_total += stats["pages"]
        log(
            f"✔ {row['source']}：{stats['pages']} 页 / 新建 {stats['created']} 题 / "
            f"重复 {stats['dup']} / 需复核 {stats['degraded']} 页 / 失败 {stats['failed']} / "
            f"{round(time.time() - t0)}s"
        )

    log(f"本轮结束：{books_done} 本，{pages_total} 页")


if __name__ == "__main__":
    main()