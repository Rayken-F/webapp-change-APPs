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
  at: "2026-12-16T08:00:00Z", reportedBy: "private", description: "local-only",
  photoLinks: i===2 ? ["https://1drv.ms/i/private"] : [], status:i===2?"approved":"returned"
}));
const allRequests = [], errors = [];
let offline = false, corrupt = false;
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
    if(corrupt && body.action==="photos") reply.drive="invalid.host/";
    return route.fulfill({headers:{"Access-Control-Allow-Origin":"*"},json:reply});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5500);
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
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
    assert.ok((await phone.page.locator(".issue-cloud-row").innerText()).includes("WH-000003"));
    assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.equal(allRequests.some(r=>r.action==="photos"),false);
    if(process.env.DAFU_CAPTURES) {
      for(const [kind,client] of [["desktop",pc],["mobile",phone]]) {
        await client.page.addStyleTag({content:".warehouse-header-wrap { position: static!important; }"});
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
    corrupt=true;
    await phone.show();
    await phone.page.locator("#issue-cloud-status[data-error=true]").waitFor();
    await phone.close();
    corrupt=false;
    backend.publish(correct.slice(0,1),true);
    await phone.show();
    await phone.page.getByText(/照片清單已變更/).waitFor();
    await phone.close();
    await phone.page.reload();
    await phone.enter();
    await phone.wait("符合已登記異常單 1 張");
    assert.equal(await phone.page.locator(".issue-cloud-open").count(),1);
    backend.publish(null);
    await phone.update("雲端掃描未完成");
    assert.deepEqual(await phone.counts(),["上次照片 1 張"]);
    assert.equal(await phone.page.locator(".issue-cloud-open").count(),0);
    offline=true;
    await phone.update("連不上");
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
    assert.deepEqual(await phone.counts(),[]);
    await phone.page.locator("#issue-cloud-settings summary").click();
    await phone.page.click("#issue-cloud-forget");
    await phone.page.locator("#issue-cloud-pair:not([hidden])").waitFor({state:"attached"});
    for (const req of allRequests) {
      assert.equal(req.version,"0.7.1");
      assert.ok(["pair","list","photos"].includes(req.action));
      if(req.action==="list"&&req.role==="view") assert.equal(req.keys,undefined);
      if(req.action==="list"&&req.role==="report") assert.deepEqual(req.keys,["BETA-M02/WH-000003"]);
      assert.doesNotMatch(JSON.stringify(req),/private|local-only|1drv|\.jpg|JOB|\.live\.com/i);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS: on-demand PC + touch links, exact per-issue order, two safe new tabs, no referrer, stale and revoked blocked");
    console.log("PASS: PC+phone with separate ledgers, correct issue, read-only viewer, no local data leak, stale/error/empty, reload and revoke");
  }finally{await browser.close();}
})().catch(e=>{ console.error(e);process.exitCode=1; });
