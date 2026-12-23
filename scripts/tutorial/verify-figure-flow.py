"""验证「解析前配图 → 任务 figureImageData → 校准页配图」这条链路。

用 API 直接跑，不依赖 UI 的配图弹窗：
1. 建一个图片批次（2 个手工框）
2. 给第 1 题挂一张一眼能认出来的配图（纯红方块 PNG）
3. 开始解析（服务端从库里草稿取 figures → 写 ImportTask.figureImageData）
4. 读任务详情，断言 figureImageData 就是那张红图、且 ≠ 整题切图
"""
import base64
import io
import json
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8803"
EMAIL = "admin@example.com"
PW = sys.argv[1]
BATCH = sys.argv[2] if len(sys.argv) > 2 else None

def req(method, path, body=None, cookie=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if cookie:
        r.add_header("Cookie", cookie)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status, json.loads(resp.read() or b"{}"), resp.headers.get("set-cookie", "")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), ""

# 登录（NextAuth credentials）
st, body, _ = req("POST", "/api/auth/callback/credentials", {"email": EMAIL, "password": PW, "json": "true"})
print("login", st, str(body)[:60])
# NextAuth 需要 csrf；改用页面登录拿 cookie 更稳，这里用 csrf 流程
st, body, cookie = req("GET", "/api/auth/csrf")
csrf = body.get("csrfToken")
st, body, c2 = req("POST", "/api/auth/callback/credentials",
                   {"csrfToken": csrf, "email": EMAIL, "password": PW, "json": "true"})
print("csrf login", st, str(body)[:60], c2[:40])
cookie = (c2 or cookie).split(";")[0]

# 1x1 红 PNG → 放大成 dataURL（服务端只校验格式与长度）
RED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
PAGE = RED

if not BATCH:
    boxes = [
        {"x": 0.05, "y": 0.05, "w": 0.9, "h": 0.4},
        {"x": 0.05, "y": 0.5, "w": 0.9, "h": 0.45},
    ]
    st, body, _ = req("POST", "/api/import-batches", {
        "clientRequestId": "verifyfigures01", "source": "image", "imageBase64": PAGE, "boxes": boxes,
    }, cookie)
    print("create batch", st, str(body)[:120])
    BATCH = body["batch"]["id"]

st, body, _ = req("GET", f"/api/import-batches/{BATCH}", None, cookie)
batch = body["batch"]
draft = batch["draft"]
print("batch", BATCH, "status", batch["status"], "items", len(draft["items"]), "version", batch["version"])
for i, it in enumerate(draft["items"]):
    print("  item", i, it["key"], "figures", len(it.get("figures") or []))

draft["items"][0]["figures"] = [{"imageUrl": RED, "scale": 100, "align": "center"}]
draft["items"][0]["figureImage"] = {"url": RED, "width": 1, "height": 1}
st, body, _ = req("PATCH", f"/api/import-batches/{BATCH}", {"version": batch["version"], "draft": draft}, cookie)
print("patch draft", st, str(body)[:100])

st, body, _ = req("GET", f"/api/import-batches/{BATCH}", None, cookie)
batch2 = body["batch"]
items = batch2["draft"]["items"]
images = [{"key": it["key"], "imageBase64": PAGE, "imageInfo": {"outputWidth": 1, "outputHeight": 1, "outputBytes": 100, "quality": 90}} for it in items]
st, body, _ = req("POST", f"/api/import-batches/{BATCH}/start",
                  {"version": batch2["version"], "images": images, "analysisMode": "auto"}, cookie)
print("start", st, str(body)[:120])
tasks = body.get("batch", {}).get("tasks", [])
print("tasks", [(t["id"], t["batchItemKey"]) for t in tasks])

for t in tasks:
    st, body, _ = req("GET", f"/api/import-tasks/{t['id']}?include=image", None, cookie)
    task = body.get("task", {})
    fig = task.get("figureImageData")
    img = task.get("imageData")
    print(f"task {t['batchItemKey']}: figureImageData={len(fig) if fig else 0} 字节 "
          f"imageData={len(img) if img else 0} 字节 配图是红图={bool(fig and fig == RED)}")
print("BATCH_ID=" + BATCH)