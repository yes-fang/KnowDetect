import asyncio, json, pathlib, sqlite3, time, bcrypt
from playwright.async_api import async_playwright
BASE="http://127.0.0.1:8801"
DB="/path/to/knowdetect-app/data/knowdetect.db"
OUT=pathlib.Path("/tmp/ui-mobile"); OUT.mkdir(parents=True, exist_ok=True)
TINY="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
U="tester85"; SUB="testersub85"; HID="uihandout85"; HB="uihwbatch85"; IB="uiimportbatch85"

def seed():
    c=sqlite3.connect(DB, timeout=30); now=int(time.time()*1000)
    for t,cond in (("HandoutBlock","sectionId in (select id from HandoutSection where handoutId=?)"),("HandoutSection","handoutId=?")):
        try: c.execute(f"delete from {t} where {cond}", (HID,))
        except Exception: pass
    for t in ("Handout","HomeworkItem","BankQuestion","ErrorItem","ImportBatch","HomeworkBatch","Subject"):
        try:
            c.execute(f"delete from {t} where userId=?", (U,))
        except Exception:
            pass
    try: c.execute("delete from HomeworkItem where batchId=?", (HB,))
    except Exception: pass
    c.execute("delete from User where id=?", (U,))
    pw=bcrypt.hashpw(b"verify1234", bcrypt.gensalt(rounds=10)).decode()
    c.execute("insert into User (id,email,password,name,createdAt,updatedAt,role,isActive,educationStage) values(?,?,?,?,?,?,?,?,?)",
      (U,"ui85@wn.local",pw,"移动审计",now,now,"user",1,"primary"))
    c.execute("insert into Subject (id,name,stage,subjectKey,tagSet,userId,createdAt,updatedAt) values(?,?,?,?,?,?,?,?)",
      (SUB,"数学","primary","math","renjiao",U,now,now))
    qs=[("用 4 个 9 和 4 个 0 组成八位数，只读出一个零的数是多少？请写出所有可能的答案并说明理由。","99009900"),
        ("计算：24×15=（　　）","360"),
        ("学校买了 8 箱粉笔，每箱 25 盒，一共多少盒？","200 盒")]
    for i,(qt,ans) in enumerate(qs):
        c.execute("insert into ErrorItem (id,shortId,userId,subjectId,originalImageUrl,questionText,answerText,gradeSemester,masteryLevel,createdAt,updatedAt) values(?,?,?,?,?,?,?,?,?,?,?)",
          (f"uie85{i}", f"M-8{i}", U,SUB,TINY,qt,ans,"四年级上册",0,now+i,now+i))
    # 讲义
    c.execute("insert into Handout (id,userId,name,subjectId,gradeSemester,createdAt,updatedAt) values(?,?,?,?,?,?,?)",
      (HID,U,"第四单元·三位数乘两位数",SUB,"四年级上册",now,now))
    sid=f"{HID}-s0"
    c.execute("insert into HandoutSection (id,handoutId,title,sortOrder,createdAt,updatedAt) values(?,?,?,?,?,?)",(sid,HID,"第一讲 口算与估算",0,now,now))
    for j,(ty,txt) in enumerate((("text","## 本讲目标\n1. 掌握 24×15 的两种口算方法\n2. 会用估算检验结果"),
                                 ("question", json.dumps({"source":"bank","id":"uiq850","label":"第 1 题",
                                                          "stem":"计算：24×15=（　　）","answer":"360",
                                                          "analysis":"24×15 = 24×10 + 24×5 = 240 + 120 = 360"}, ensure_ascii=False)))):
        c.execute("insert into HandoutBlock (id,sectionId,type,content,sortOrder,createdAt,updatedAt) values(?,?,?,?,?,?,?)",
          (f"{sid}-b{j}",sid,ty,txt,j,now,now))
    # 题库 4 题
    for i,(qt,ans) in enumerate(qs+[("《暮江吟》的作者是谁？","白居易")]):
        c.execute("insert into BankQuestion (id,userId,subjectKey,gradeSemester,questionText,answerText,questionType,difficulty,status,createdAt,updatedAt) values(?,?,?,?,?,?,?,?,?,?,?)",
          (f"uiq85{i}",U,"math","四年级上册",qt,ans,"calculation",2,"approved",now+i,now+i))
    # 批改批次 + 4 题（含错/对/存疑）
    c.execute("insert into HomeworkBatch (id,userId,status,subjectKey,gradeSemester,imageCount,imagesJson,totalCount,correctCount,wrongCount,pendingCount,createdAt,updatedAt) values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      (HB,U,"pending","math","四年级上册",1,json.dumps([TINY]),4,1,2,1,now,now))
    items=[("计算：24×15=","360","360","correct",""),
           ("学校买了 8 箱粉笔，每箱 25 盒，一共多少盒？","200 盒","200","wrong","学生写 200 盒，单位错"),
           ("用 4 个 9 和 4 个 0 组成八位数，只读出一个零的数是多少？","99009900","9900099","wrong","*"),
           ("《暮江吟》的作者是谁？","白居易","白居易写","unknown","*")]
    for i,(qt,ans,sa,v,an) in enumerate(items):
        c.execute("insert into HomeworkItem (id,batchId,shortId,\"order\",subjectKey,questionText,answerText,studentAnswer,verdict,confidence,analysis,createdAt) values(?,?,?,?,?,?,?,?,?,?,?,?)",
          (f"{HB}-i{i}",HB,f"H-8{i}",i,"math",qt,ans,sa,v,0.9,an or None,now+i))
    # 录入批次：克隆一份真实草稿结构
    src=c.execute("select draft, imageData, imageInfo from ImportBatch where draft is not null and length(imageData)>1000 limit 1").fetchone()
    if src:
        draft, img, info = src
        old=json.loads(draft)
        for it in old.get("items") or []:
            it["image"]=None
        c.execute("insert into ImportBatch (id,userId,source,splitter,status,language,imageData,imageInfo,draft,version,createdAt,updatedAt) values(?,?,?,?,?,?,?,?,?,?,?,?)",
          (IB,U,"image","ai","draft","zh",img,info,json.dumps(old, ensure_ascii=False),1,now,now))
        print("克隆草稿题数:", len(old.get("items") or []), flush=True)
    c.commit(); c.close()

MEASURE = """() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = {vw, vh, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight};
  const wide = [];
  document.querySelectorAll('main *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    if (r.right > vw + 1 || r.left < -1) {
      wide.push({tag: el.tagName.toLowerCase(), cls: (el.className||'').toString().slice(0,70), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width)});
    }
  });
  out.overflowEls = wide.slice(0, 6); out.overflowCount = wide.length;
  const small = [];
  document.querySelectorAll('main button, main a, main [role=button]').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (r.height < 32 || r.width < 32) small.push({txt: (el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,18), w: Math.round(r.width), h: Math.round(r.height)});
  });
  out.smallCount = small.length; out.small = small.slice(0, 6);
  let tiny = 0, tinySample = [];
  document.querySelectorAll('main *').forEach(el => {
    if (!el.children.length && (el.textContent||'').trim()) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs > 0 && fs < 12) { tiny++; if (tinySample.length < 5) tinySample.push({fs, txt: el.textContent.trim().slice(0,20)}); }
    }
  });
  out.tinyFonts = tiny; out.tinySample = tinySample;
  const clipped = [];
  document.querySelectorAll('main *').forEach(el => {
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 2 && (cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis')) {
      clipped.push({tag: el.tagName.toLowerCase(), txt: (el.textContent||'').trim().slice(0,24), sw: el.scrollWidth, cw: el.clientWidth});
    }
  });
  out.clipped = clipped.slice(0, 5); out.clippedCount = clipped.length;
  const fixedEls = [];
  document.querySelectorAll('body *').forEach(el => {
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.position === 'sticky') {
      const r = el.getBoundingClientRect();
      if (r.height > 24 && r.width > 60) fixedEls.push({tag: el.tagName.toLowerCase(), pos: cs.position, top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), cls: (el.className||'').toString().slice(0,50)});
    }
  });
  out.fixed = fixedEls.slice(0, 6);
  return out;
}"""

async def main():
    seed()
    views=[("P1a-录入入口","/import-tasks"),("P1b-录入编辑器",f"/import-batches/{IB}"),
           ("P2-批改结果",f"/homework/{HB}"),("P3-题库","/bank"),
           ("P4-讲义",f"/handouts/{HID}"),("P5-错题本",f"/notebooks/{SUB}")]
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--no-sandbox"])
        ctx=await b.new_context(viewport={"width":390,"height":844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg=await ctx.new_page()
        await pg.goto(BASE+"/login", wait_until="networkidle")
        await pg.fill("#email","ui85@wn.local"); await pg.fill("#password","verify1234")
        await pg.evaluate("()=>document.querySelector('form')?.requestSubmit()"); await pg.wait_for_timeout(4000)
        result={}
        for name,path in views:
            try:
                await pg.goto(BASE+path, wait_until="networkidle", timeout=45000)
                await pg.wait_for_timeout(2000)
                await pg.evaluate("(l)=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().includes(l)); if(b) b.click()}", "同意并继续")
                await pg.wait_for_timeout(1200)
                m=await pg.evaluate(MEASURE)
                await pg.screenshot(path=str(OUT/f"{name}.png"), full_page=True)
                result[name]=m
                print(f"[{name}] {path}", flush=True)
                print(f"  横向溢出: scrollW={m['scrollW']} vw={m['vw']} 越界元素 {m['overflowCount']} | 小按钮 {m['smallCount']} | <12px 文字 {m['tinyFonts']} | 截断 {m['clippedCount']}", flush=True)
                if m['overflowEls']: print("  越界样例:", json.dumps(m['overflowEls'][:3], ensure_ascii=False), flush=True)
                if m['small']: print("  小按钮样例:", json.dumps(m['small'][:4], ensure_ascii=False), flush=True)
                if m['clipped']: print("  截断样例:", json.dumps(m['clipped'][:3], ensure_ascii=False), flush=True)
                if m['fixed']: print("  固定层:", json.dumps(m['fixed'][:3], ensure_ascii=False), flush=True)
            except Exception as e:
                print(f"[{name}] 失败: {type(e).__name__} {str(e)[:120]}", flush=True)
        (OUT/"report.json").write_text(json.dumps(result, ensure_ascii=False, indent=1))
        await b.close()

asyncio.run(asyncio.wait_for(main(), timeout=280))