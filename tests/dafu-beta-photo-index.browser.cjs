"use strict";
// Run with DAFU_PHOTO_BACKEND pointing at the private, local test harness.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { render } = require("../tools/build-dafu-beta.cjs");
const { service } = require(process.env.DAFU_PHOTO_BACKEND || "../../DS-Backend-Private/DS-Portal/DafuWarehouse/PhotoSync071/test.cjs");
const backend = service();
const base = "https://warehouse.test/DS-DAFU-WAREHOUSE-BETA/";
const ledger = "ds-dafu-public-beta:0.2:demo-ledger";
const issues = ["部品損傷","單號異常","部品NG"].map((type, i) => ({
  type, id:"WH-00000"+(i+1), machine:i===2?"BETA-M02":"BETA-M01",
  at: "2026-12-16T08:00:00Z", reportedBy: "範例主管", description: "COVER刮傷",
  reviewedAt:"2026-12-16T09:00:00Z",reviewedBy:"審核員",barcode:"DSP123456",
  part:"1234",reference:"P123",fabrication:"AA1",tracking:"J01",item:"上蓋",spec:"C-1",
  internalNote:"local-only",
  photoLinks: i===2 ? ["https://1drv.ms/i/private"] : [], status:i===2?"approved":"returned"
}));
const allRequests = [], errors = [];
let offline = false, corrupt = false, serverVersion;
async function header(page, backendText, result = "") {
  const header = page.locator("#warehouse-version");
  assert.ok((await header.innerText()).includes("前端 0.7.5"));
  assert.equal(await header.locator("#warehouse-backend").innerText(), "後端 " + backendText);
  const badge = header.locator("#warehouse-compatibility");
  assert.equal(await badge.isVisible(), !!result);
  assert.equal(await badge.textContent(), result);
}
async function checkIssueTabs(page, mobile) {
  const original = page.viewportSize();
  const sizes = mobile ? [[320,568],[375,812],[430,737],[932,430]] : [[1366,768],[800,600],[1920,1080]];
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const refresh = page.locator("#issue-records .issue-refresh");
    await refresh.evaluate(button => button.scrollIntoView({block:"start"}));
    const visible = await refresh.evaluate((button, mobile) => {
      const rect = button.getBoundingClientRect();
      const header = document.querySelector(".warehouse-header-wrap").getBoundingClientRect();
      const tabs = document.querySelector(".issue-tabs").getBoundingClientRect();
      const pinned = mobile ? header.bottom <= 0 && Math.abs(tabs.top) < 1
        : header.top === 0 && Math.abs(tabs.top - header.bottom) < 1;
      return scrollY > 0 && pinned && tabs.bottom <= rect.top &&
        button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }, mobile);
    assert.ok(visible, "Refresh stays tappable after scrolling at " + width);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    for (const tab of ["review", "workbench", "records"]) {
      const button = page.locator("#issue-tab-" + tab);
      assert.ok(await button.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
      }), "Pinned tab stays tappable at " + width);
      if (mobile) await button.tap();
      else await button.click();
      const panel = page.locator("#issue-" + tab);
      await panel.waitFor();
      assert.ok(await panel.evaluate((el, mobile) => {
        const bar = document.querySelector(".issue-tabs").getBoundingClientRect();
        const top = mobile ? 0 : document.querySelector(".warehouse-header-wrap").getBoundingClientRect().bottom;
        const gap = el.getBoundingClientRect().top - bar.bottom;
        return Math.abs(bar.top - top) < 1 && gap >= 0 && gap <= 12;
      }, mobile), "Switching to " + tab + " reveals the start of the panel at " + width);
    }
    if (!mobile) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.locator("#issue-tab-records").press("Home");
      await page.locator("#issue-workbench").waitFor();
      assert.ok(await page.locator("#issue-workbench").evaluate(el => {
        const gap = el.getBoundingClientRect().top - document.querySelector(".issue-tabs").getBoundingClientRect().bottom;
        return gap >= 0 && gap <= 12;
      }), "Keyboard navigation keeps the form visible at " + width);
      await page.locator("#issue-tab-workbench").press("ArrowRight");
      await page.locator("#issue-records").waitFor();
    }
    await page.locator("#warehouse-compatibility").filter({hasText:"✓ 一致"}).waitFor();
  }
  await page.setViewportSize(original);
  await page.evaluate(() => window.scrollTo(0,0));
  assert.equal(await page.locator(".warehouse-header-wrap").evaluate(el => el.getBoundingClientRect().top), 0);
}
const destinations = [];
async function open(browser, role) {
  const mobile = role === "view";
  const context = await browser.newContext(mobile ? {isMobile:true,hasTouch:true,viewport:{width:375,height:812}} : {});
  await context.route("**/*", async route => {
    const req=route.request();
    if(req.url()===base)return route.fulfill({contentType:"text/html",body:render()});
    if(req.url().startsWith("https://onedrive.live.com/")){
      destinations.push([req.url(),req.headers().referer]);
      return route.fulfill({contentType:"text/html",body:"OneDrive test stub"});
    }
    assert.match(req.url(),/^https:\/\/script\.google\.com\/macros\/s\/d+\/exec$/);
    assert.equal(req.method(),"POST");
    assert.equal(req.headers()["content-type"],"text/plain;charset=utf-8");
    const body = req.postDataJSON();
    allRequests.push(body);
    if(offline)return route.abort();
    // Simulate the final Apps Script ContentService JSON response.
    const reply = backend.post(body);
    if (body.action === "list" && serverVersion !== undefined) reply.serverVersion = serverVersion;
    if(corrupt && body.action==="photos") reply.drive="invalid.host/";
    if(corrupt && body.action==="preview") reply.images=["https://example.com/a","javascript:void(0)"];
    return route.fulfill({headers:{"Access-Control-Allow-Origin":"*"},json:reply});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5500);
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
  await header(page,"未配對");
  if(!mobile)await page.evaluate(([k,issues])=>localStorage.setItem(k,JSON.stringify({issues})),[ledger,issues]);
  const click=id=>page.locator("#"+id).click();
  const enter=async()=>{
    await click("warehouse-menu");
    await click("show-issues");
    await click("issue-tab-records");
  };
  await enter();
  await page.locator("#issue-cloud-settings summary").click();
  const requestsBefore = allRequests.length;
  await page.fill("#issue-cloud-code",backend.settings.get("DAFU071_JOB"));
  await page.click("#issue-cloud-pair button");
  await page.getByText(/請貼上 DAFU071_PAIR/).waitFor();
  assert.equal(allRequests.length, requestsBefore);
  await page.fill("#issue-cloud-code",backend.pair(role));
  await page.click("#issue-cloud-pair button");
  const wait=text=>page.locator("#issue-list-scan").filter({hasText:text}).waitFor();
  const update=async text=>{
    await page.click("#issue-records .issue-refresh");
    await wait(text);
    await page.locator("#issue-records .issue-refresh:enabled").waitFor();
  };
  const counts=()=>page.locator("#issue-records .issue-photo-count").allTextContents();
  const show=async()=>{
    const button=page.locator("#issue-records .issue-cloud-open");
    if(mobile)await button.tap();
    else await button.click();
    await page.locator("#issue-cloud-photos[open]").waitFor();
  };
  const close=async()=>{
    await click("issue-cloud-close");
    await page.locator("#issue-cloud-photos").waitFor({state:"hidden"});
    assert.equal(await page.locator("#issue-cloud-links a").count(),0);
  };
  return {page,wait,update,counts,enter,show,close};
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.EDGE_EXECUTABLE || undefined});
  try {
    const original = ["BETA-M02_WH_000001_01.jpg","BETA-M02_WH_000001_02.jpg"];
    const correct = original.map(x=>x.replace("000001","000003"));
    backend.publish(original);
    const pc=await open(browser,"report");
    await pc.wait("符合已登記異常單 0 張");
    assert.deepEqual(await pc.counts(),["雲端照片 0 張"]);
    assert.equal(await pc.page.locator(".issue-cloud-open").count(),0);
    backend.publish(correct);
    await pc.update("符合已登記異常單 2 張");
    await pc.wait("部分照片連結尚未同步");
    assert.equal(await pc.page.locator(".issue-cloud-open").count(),0);
    // IDs in this scan belong to two distinct issues. Show only the registered one.
    backend.publish([...original, ...correct].reverse(),true);
    await pc.update("讀到 4 張");
    assert.deepEqual(await pc.counts(),["雲端照片 2 張"]);
    assert.deepEqual(await pc.page.evaluate(k=>JSON.parse(localStorage.getItem(k)).issues,ledger),issues);
    assert.equal(await pc.page.locator("#issue-record-list a[href*=private]").count(),1);
    const phone=await open(browser,"view");
    await phone.wait("符合已登記異常單 2 張");
    assert.deepEqual(await phone.counts(),["雲端照片 2 張"]);
    assert.ok((await phone.page.locator("#issue-cloud-manual").innerText()).includes("不會啟動 GitHub Actions"));
    assert.equal(await phone.page.locator("#issue-list-scan").innerText(),await pc.page.locator("#issue-list-scan").innerText());
    await checkIssueTabs(phone.page, true);
    await checkIssueTabs(pc.page, false);
    for(const client of [pc,phone]) await header(client.page,"0.7.5","✓ 一致");
    for (const [reported, label, badge] of [["0.7.4","0.7.4","不一致"], [null,"未回報版本",""],
      ["<img onerror=x>","未回報版本",""], [undefined,"0.7.5","✓ 一致"]]) {
      serverVersion = reported;
      const start = allRequests.length;
      await phone.update("異常單 3 筆");
      assert.deepEqual(allRequests.slice(start).map(r=>r.action),["list"]);
      await header(phone.page, label, badge);
      assert.deepEqual(await phone.counts(),["雲端照片 2 張"]);
    }
    const cards=phone.page.locator(".issue-result[data-scope=cloud]");
    assert.equal(await cards.count(),3);
    const shared=cards.filter({hasText:"WH-000003"});
    for(const s of ["BETA-M02","部品NG","COVER刮傷","範例主管","已核准","審核員","DSP123456","1234","P123","AA1","J01","上蓋","C-1"]){
      assert.ok((await shared.innerText()).includes(s),s);
    }
    assert.equal(await cards.locator("a,button:not(.issue-cloud-open)").count(),0);
    assert.equal(await phone.page.evaluate(k=>localStorage.getItem(k),ledger),null);
    assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.equal(allRequests.some(r=>r.action==="photos"),false);
    if(process.env.DAFU_CAPTURES) {
      for(const [kind,client] of [["desktop",pc],["mobile",phone]]) {
        await client.page.screenshot({path:process.env.DAFU_CAPTURES+"/header-"+kind+".png"});
        await client.page.locator("#issue-records").screenshot({path:process.env.DAFU_CAPTURES+"/cloud-"+kind+".png"});
      }
    }
    const expected=[2,1].map(i=>"https://onedrive.live.com/?cid=1234567890ABCDEF&id=1234567890ABCDEF!s"+String(i).padStart(32,"0"));
    for(const client of [pc,phone]){
      await client.show();
      const links=client.page.locator("#issue-cloud-links a");
      await links.nth(1).waitFor();
      assert.equal(allRequests.at(-1).action,"photos");
      assert.equal(allRequests.at(-1).key,"BETA-M02/WH-000003");
      assert.deepEqual(await links.evaluateAll(as=>as.map(a=>a.href)),expected);
      assert.ok(await links.evaluateAll(as=>as.every(a=>a.target==="_blank"&&a.rel==="noopener noreferrer")));
      assert.equal(await client.page.evaluate(()=>JSON.stringify(localStorage).includes("1234567890ABCDEF")),false);
      assert.equal(destinations.length,0);
      if(client===phone){
        assert.ok(await client.page.locator("#issue-cloud-photos").evaluate(d=>d.scrollWidth<=d.clientWidth+1));
        if(process.env.DAFU_CAPTURES)await client.page.screenshot({path:process.env.DAFU_CAPTURES+"/cloud-picker.png"});
        for(let i=0;i<2;i++){
          const [tab]=await Promise.all([client.page.waitForEvent("popup"),links.nth(i).tap()]);
          await tab.waitForLoadState();
          assert.equal(await tab.evaluate(()=>window.opener),null);
          await tab.close();
        }
        assert.deepEqual(destinations,expected.map(url=>[url,undefined]));
      }
      await client.close();
    }
    const key="BETA-M02/WH-000003";
    const imgs=await pc.page.evaluate(()=>["#09749a","#ac422c"].map((color,i)=>{
      const c=document.createElement("canvas");
      c.width=620; c.height=480;
      const g=c.getContext("2d");
      g.fillStyle=color; g.fillRect(0,0,c.width,c.height); g.fillStyle="white";
      g.font="bold 40px sans-serif"; g.fillText("TEST  0"+(i+1),215,245);
      return c.toDataURL("image/jpeg").split(",")[1];
    }));
    const previewScan=backend.publish(correct,true,{[key]:imgs});
    assert.equal(previewScan.ok,true);
    await phone.update("符合已登記異常單 2 張");
    await pc.update("符合已登記異常單 2 張");
    const oldDestinations=destinations.length;
    for(const client of [pc,phone]){
      const page=client.page;
      await client.show();
      const photo=page.locator("#issue-cloud-gallery img");
      await photo.waitFor();
      await photo.evaluate(el=>el.decode());
      assert.ok((await photo.getAttribute("src")).endsWith(imgs[0]));
      assert.equal(allRequests.at(-1).action,"preview");
      assert.equal(await page.locator("#issue-cloud-links a").count(),0);
      if(client===phone && process.env.DAFU_CAPTURES) await page.screenshot({path:process.env.DAFU_CAPTURES+"/preview.png"});
      await page.getByRole("button",{name:"下一張"}).click();
      assert.ok((await photo.getAttribute("src")).endsWith(imgs[1]));
      await page.getByRole("button",{name:"放大",exact:true}).click();
      assert.ok(await page.locator(".issue-cloud-stage").evaluate(e=>e.scrollWidth>e.clientWidth));
      await page.getByRole("button",{name:"還原",exact:true}).click();
      await page.locator(".issue-cloud-stage").evaluate(el=>{
        for(const [type,x] of [["touchstart",60],["touchend",200]]) {
          const point=new Touch({identifier:1,target:el,clientX:x,clientY:90});
          el.dispatchEvent(new TouchEvent(type,{touches:type==="touchstart"?[point]:[],changedTouches:[point]}));
        }
      });
      assert.ok((await photo.getAttribute("src")).endsWith(imgs[0]));
      assert.ok(await page.locator("#issue-cloud-photos").evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      await client.close();
      assert.equal(await photo.count(),0);
      assert.ok(!await page.evaluate(img=>JSON.stringify(localStorage).includes(img),imgs[0]));
    }
    assert.equal(destinations.length,oldDestinations);
    corrupt=true;
    await phone.show();
    await phone.page.locator("#issue-cloud-status[data-error=true]").waitFor();
    await phone.close();
    corrupt=false;
    // A mobile draft with identical keys must not hide or mutate the reporting PC's card.
    await phone.page.evaluate(([k,rows])=>localStorage.setItem(k,JSON.stringify({issues:rows})),[ledger,[{...issues[2],description:"local-only"}]]);
    await phone.update("異常單 3 筆");
    assert.ok((await shared.innerText()).includes("COVER刮傷"));
    assert.ok((await phone.page.locator("#issue-record-list").innerText()).includes("local-only"));
    await phone.page.evaluate(k=>localStorage.removeItem(k),ledger);
    await phone.update("異常單 3 筆");
    backend.publish(correct.slice(0,1),true);
    await phone.show();
    await phone.page.getByText(/照片清單已變更/).waitFor();
    await phone.close();
    await phone.page.reload();
    await header(phone.page,"待確認（開啟異常單）");
    await phone.enter();
    await phone.wait("符合已登記異常單 1 張");
    assert.equal(await phone.page.locator(".issue-cloud-open").count(),1);
    backend.publish(null);
    await phone.update("雲端掃描未完成");
    assert.deepEqual(await phone.counts(),["上次照片 1 張"]);
    assert.equal(await phone.page.locator(".issue-cloud-open").count(),0);
    offline=true;
    await phone.update("連不上");
    await header(phone.page,"查詢失敗");
    assert.deepEqual(await phone.counts(),[]);
    offline=false;
    backend.publish([]);
    await phone.update("讀到 0 張");
    assert.deepEqual(await phone.counts(),["雲端照片 0 張"]);
    assert.equal(await phone.page.locator(".issue-cloud-open").count(),0);
    backend.publish(correct,true);
    await phone.update("讀到 2 張");
    backend.app.revokePhotoDevices();
    await phone.show();
    await phone.page.locator("#issue-cloud-status").filter({hasText:"撤銷"}).waitFor();
    await phone.close();
    await phone.update("撤銷");
    await header(phone.page,"授權失效");
    assert.deepEqual(await phone.counts(),[]);
    await phone.page.locator("#issue-cloud-settings summary").click();
    await phone.page.click("#issue-cloud-forget");
    await phone.page.locator("#issue-cloud-pair:not([hidden])").waitFor({state:"attached"});
    await header(phone.page,"未配對");
    for (const req of allRequests) {
      assert.equal(req.version,"0.7.5");
      assert.ok(["pair","list","photos","preview"].includes(req.action));
      if(req.role==="view") {
        assert.equal(req.keys,undefined);
        assert.equal(req.records,undefined);
      }
      if(req.action==="list"&&req.role==="report") assert.deepEqual(req.keys,["BETA-M02/WH-000003"]);
      assert.doesNotMatch(JSON.stringify(req),/private|local-only|1drv|\.jpg|JOB|\.live\.com/i);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS: pinned desktop and mobile tabs, visible panel starts, refresh and keyboard navigation");
    console.log("PASS: header matches only validated versions, mismatch, missing, malformed, offline, reload, revoke, forget, single request");
    console.log("PASS: full read-only cards, no attachments, mobile draft collision, lazy preview, swipe, zoom, cleanup, no sign-in requests");
    console.log("PASS: on-demand PC + touch links, exact per-issue order, two safe new tabs, no referrer, stale and revoked blocked");
    console.log("PASS: PC+phone with separate ledgers, correct issue, read-only viewer, no local data leak, stale/error/empty, reload and revoke");
  }finally{await browser.close();}
})().catch(e=>{ console.error(e);process.exitCode=1; });
