import asyncio, json
from playwright.async_api import async_playwright
BASE="http://127.0.0.1:8801"
DETAIL = """() => {
  const out = {smallButtons: [], tinyText: [], clipped: []};
  document.querySelectorAll('main button, main a, main [role=button], main [role=switch], main [role=checkbox]').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (r.height < 36 || (r.width < 36 && r.height < 36)) {
      out.smallButtons.push({txt: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g,' ').slice(0, 20), w: Math.round(r.width), h: Math.round(r.height)});
    }
  });
  document.querySelectorAll('main *').forEach(el => {
    if (!el.children.length && (el.textContent||'').trim()) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs > 0 && fs < 12 && out.tinyText.length < 25) out.tinyText.push({fs, txt: el.textContent.trim().replace(/\\s+/g,' ').slice(0, 16)});
    }
  });
  return out;
}"""

async def main():
    views=[("P1b-录入编辑器","/import-batches/uiimportbatch85"),
           ("P2-批改结果","/homework/uihwbatch85"),
           ("P3-题库","/bank"),
           ("P5-错题本","/notebooks/testersub85")]
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--no-sandbox"])
        ctx=await b.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
        pg=await ctx.new_page()
        await pg.goto(BASE+"/login", wait_until="networkidle")
        await pg.fill("#email","ui85@wn.local"); await pg.fill("#password","verify1234")
        await pg.evaluate("()=>document.querySelector('form')?.requestSubmit()"); await pg.wait_for_timeout(4000)
        for name,path in views:
            await pg.goto(BASE+path, wait_until="networkidle", timeout=45000)
            await pg.wait_for_timeout(1800)
            await pg.evaluate("(l)=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim().includes(l)); if(b) b.click()}", "同意并继续")
            await pg.wait_for_timeout(1000)
            d=await pg.evaluate(DETAIL)
            print(f"\n=== {name} ===", flush=True)
            seen=set()
            print("【小控件(可点, <36px)】", flush=True)
            for s in d['smallButtons']:
                k=(s['txt'],s['w'],s['h'])
                if k in seen: continue
                seen.add(k)
                print(f"  {s['txt']!r} {s['w']}x{s['h']}", flush=True)
            print("【<12px 文字】", flush=True)
            for t in d['tinyText']:
                print(f"  {t['fs']}px {t['txt']!r}", flush=True)
        await b.close()

asyncio.run(asyncio.wait_for(main(), timeout=220))