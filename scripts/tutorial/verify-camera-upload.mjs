import { chromium } from "playwright";
const BASE="http://127.0.0.1:8803";
const b = await chromium.launch({args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const ctx = await b.newContext({viewport:{width:390,height:844},is_mobile:true,has_touch:true,permissions:["camera"]});
const p = await ctx.newPage();
const captured = {post:null, pages:[], finish:false};
await p.route("**/api/homework", async route => {
  if (route.request().method()==="POST") {
    const body = JSON.parse(route.request().postData()||"{}");
    captured.post = { images: (body.images||[]).length, bytes: (body.images||[]).reduce((s,x)=>s+x.length,0), prefix:(body.images||[])[0]?.slice(0,22) };
    return route.fulfill({status:200, contentType:"application/json", body: JSON.stringify({id:"mockbatch0001", imageCount:2})});
  }
  return route.continue();
});
await p.route("**/api/homework/*/page", async route => { captured.pages.push(JSON.parse(route.request().postData()||"{}").index); return route.fulfill({status:200,contentType:"application/json",body:"{}"}); });
await p.route("**/api/homework/*/finish", async route => { captured.finish=true; return route.fulfill({status:200,contentType:"application/json",body:"{}"}); });
await p.route("**/homework/mockbatch0001**", async route => route.fulfill({status:200,contentType:"text/html",body:"<html><body>MOCK-DETAIL-OK</body></html>"}));

await p.goto(`${BASE}/login`,{waitUntil:"domcontentloaded"});
await p.waitForTimeout(1500);
await p.fill('input[name="email"]',"admin@example.com");
await p.fill('input[name="password"]',process.env.PW);
await p.click('button[type="submit"]');
await p.waitForFunction(()=>!location.pathname.includes("/login"),null,{timeout:60000});
await p.waitForTimeout(1200);
await p.goto(`${BASE}/homework`,{waitUntil:"networkidle"});
await p.waitForTimeout(800);
await p.click('button:has-text("拍照批改")');
await p.waitForTimeout(2500);
await p.click('button[aria-label="拍照"]');
await p.waitForTimeout(600);
await p.click('button[aria-label="拍照"]');
await p.waitForTimeout(600);
await p.click('button:has-text("完成（2）")');
await p.waitForTimeout(4000);
console.log("POST /api/homework:", JSON.stringify(captured.post));
console.log("逐页批改 index:", JSON.stringify(captured.pages), "finish:", captured.finish);
console.log("跳转到详情:", p.url().includes("mockbatch0001"), "| 页面:", (await p.innerText("body")).slice(0,40));
await b.close();
