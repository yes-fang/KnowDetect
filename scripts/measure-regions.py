import asyncio, json, sqlite3, time, bcrypt
from playwright.async_api import async_playwright
BASE="http://127.0.0.1:8801"
DB="/path/to/knowdetect-app/data/knowdetect.db"
PAGE="/path/to/knowdetect-app/data/batch-pages/81ff7c5024234f97b6b576b4fd5b4268/page-1.jpg"

def ensure():
    c=sqlite3.connect(DB, timeout=30); now=int(time.time()*1000)
    if not c.execute("select id from User where id='tester84'").fetchone():
        pw=bcrypt.hashpw(b"verify1234", bcrypt.gensalt(rounds=10)).decode()
        c.execute("insert into User (id,email,password,name,createdAt,updatedAt,role,isActive,educationStage) values(?,?,?,?,?,?,?,?,?)",
          ("tester84","ui84@wn.local",pw,"区域测量",now,now,"user",1,"primary"))
        c.execute("insert into Subject (id,name,stage,subjectKey,tagSet,userId,createdAt,updatedAt) values(?,?,?,?,?,?,?,?)",
          ("testersub84","数学","primary","math","renjiao","tester84",now,now))
        c.commit()
    c.close()

async def main():
    ensure()
    img="data:image/jpeg;base64,"+__import__("base64").b64encode(open(PAGE,"rb").read()).decode()
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--no-sandbox"]); ctx=await b.new_context(); pg=await ctx.new_page()
        await pg.goto(BASE+"/login", wait_until="networkidle")
        await pg.fill("#email","ui84@wn.local"); await pg.fill("#password","verify1234")
        await pg.evaluate("()=>document.querySelector('form')?.requestSubmit()"); await pg.wait_for_timeout(4000)
        await pg.goto(BASE+"/homework", wait_until="networkidle"); await pg.wait_for_timeout(1200)
        await pg.evaluate("(l)=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().includes(l)); if(b) b.click()}", "同意并继续")
        await pg.wait_for_timeout(1000)
        body={"clientRequestId":"ui84-%d"%int(time.time()),"source":"image","splitter":"ai","imageBase64":img,"imageInfo":{"count":1},"language":"zh"}
        r=await ctx.request.post(BASE+"/api/import-batches", data=json.dumps(body), headers={"Content-Type":"application/json"}, timeout=120000)
        bid=json.loads(await r.text())["batch"]["id"]
        print("批次:", bid, flush=True)
        for _ in range(60):
            await pg.wait_for_timeout(5000)
            d=await (await ctx.request.get(BASE+f"/api/import-batches/{bid}")).json()
            if d["batch"].get("itemCount",0)>0: break
        # 直接读 DB 草稿，量每个框的纵向区间与相邻关系
        c=sqlite3.connect(DB, timeout=30)
        draft=json.loads(c.execute("select draft from ImportBatch where id=?", (bid,)).fetchone()[0])
        c.close()
        items=draft.get("items") or []
        print("题数:", len(items), flush=True)
        boxes=[]
        for it in items:
            regs=it.get("regions") or []
            if not regs: continue
            top=min(r["y"] for r in regs); bottom=max(r["y"]+r["height"] for r in regs)
            boxes.append((it.get("label") or "?", round(top,3), round(bottom,3), round(sum(r["width"] for r in regs),2)))
        for lbl,top,bot,w in boxes:
            print(f"  题{lbl}: y {top}~{bot}  高 {round(bot-top,3)}  宽合计 {w}", flush=True)
        gaps=[round(boxes[i+1][1]-boxes[i][2],3) for i in range(len(boxes)-1)]
        print("相邻间距(正=有空隙, 负=重叠):", gaps, flush=True)
        print("BATCH="+bid, flush=True)
        await b.close()

asyncio.run(asyncio.wait_for(main(), timeout=280))