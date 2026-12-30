"use strict";
// Real RC shell, synthetic JPEGs and isolated responses. No real account, Drive or stock requests.
const {test}=require("node:test"),assert=require("node:assert/strict");
const {setTimeout:delay}=require("node:timers/promises");
const path=require("node:path"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test",rc="/ds-app-warehouse-rc/";
const user={account:"DEMO",role:"OPERATOR",displayName:"測試人員"};
const base={ok:true,user,version:"0.9.1",canReview:false};
const tickets=Array.from({length:60},(_,i)=>({id:"WH-"+String(i+1).padStart(6,"0"),
  machine:"MC1",at:"2026-12-01T00:00:00.000Z",status:"returned",type:"其他",description:"RC 照片測試",reportedBy:"測試人員"}));
async function device(t,mobile=false,initial=tickets.slice(0,1),safari=false) {
  const browser=safari?await require("playwright").webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:560},
    isMobile:mobile,hasTouch:mobile,...(safari?require("playwright").devices["iPhone 13"]:{}),serviceWorkers:"block"});
  page.setDefaultTimeout(6000);
  const errors=[],s={tickets:initial,numbers:[1,2],reads:[],indexes:0,active:0,peak:0,errors};
  page.on("pageerror",e=>errors.push(e.message));
  const jpg=await page.evaluate(()=>[false,true].map(portrait=>{
    const c=document.createElement("canvas"),ctx=c.getContext("2d");
    c.width=portrait?480:960;c.height=portrait?960:480;
    ctx.fillStyle="#176b68"; ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle="white";ctx.font="bold 104px sans-serif";ctx.textAlign="center";
    ctx.fillText(portrait?"02":"01",c.width/2,c.height/2+36);
    ctx.strokeStyle="#6ce3bd";ctx.lineWidth=10;ctx.strokeRect(8,8,c.width-16,c.height-16);
    return c.toDataURL("image/jpeg").split(",")[1];
  }));
  await page.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),reply=json=>route.fulfill({json});
    if (url.origin===origin) {
      const file=path.join(root,url.pathname,url.pathname.endsWith("/")?"index.html":"");
      if (!file.startsWith(root+path.sep)) return route.abort();
      return route.fulfill({path:file});
    }
    if (req.method()!=="POST") return route.fulfill({body:"<!doctype html>"});
    const b=req.postDataJSON();
    if (b.api) return reply({ok:true,user:{...user,role:"USER"},permissions:{home_enabled:true,dafu_warehouse_enabled:true},
      sessionToken:"fixture",expiresAt:"2099-01-01 08:00:00",priorities:[],rtMaster:[]});
    if (!b.service) {
      assert.ok(["access","plan","list"].includes(b.action));
      return reply({...base,items:s.tickets,stock:Array.from({length:412},(_,i)=>["P"+i,"PCS",10,"",0]),base:null,sequence:0,
        machines:[{machine:"MC1",model:"1378",orders:[],shipping:{equipment:{status:"Processing"}}}]});
    }
    assert.equal(b.service,"rc-preview-1");
    const common={...base,service:b.service};
    if (b.action==="index") {
      s.indexes++;
      if (s.indexWait) await s.indexWait;
      if (s.deny) return reply({...common,ok:false,code:"DENIED"});
      return reply({...common,photos:s.tickets.map(r=>({...r,numbers:s.numbers}))});
    }
    assert.equal(b.action,"preview");
    assert.ok(b.numbers.length<=3);
    s.reads.push([b.id,...b.numbers]);
    s.peak=Math.max(s.peak,++s.active);
    if (s.wait) await delay(s.wait);
    s.active--;
    if (s.fail) return route.abort();
    return reply({...common,id:b.id,machine:b.machine,at:b.at,images:b.numbers.map(number=>({number,image:jpg[(number-1)%2]}))});
  });
  await page.goto(origin+rc);
  await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fixture");
  await page.click("#loginBtn");await page.click("#navMore");await page.click("#openField");
  const frame=page.frameLocator('iframe[data-module-key="dafu"]'),l=selector=>frame.locator(selector);
  await l(".machine-link").first().waitFor();
  const menu=async key=>{if(mobile)await l("#menu").click();await l("#show-"+key).click();};
  const open=async()=>{await menu("issues");await l("#issue-tab-records").click();};
  const update=()=>l("#issue-records .issue-refresh").click();
  const shots=l("#issue-record-list .rc-thumb");
  const shot=async name=>{if(process.env.RC_SHOTS)await page.screenshot({path:path.join(process.env.RC_SHOTS,name+".png")});};
  return {page,s,l,menu,open,update,shots,shot};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<2,a+" vs "+b);
async function layout(l) {
  const stage=l(".issue-cloud-stage"),img=stage.locator("img");
  await img.waitFor();
  const box=await stage.boundingBox(),photo=await img.boundingBox();
  assert.ok(await l("#issue-cloud-photos").evaluate(d=>d.scrollHeight<=d.clientHeight+1 && d.scrollWidth<=d.clientWidth+1));
  near(photo.x+photo.width/2,box.x+box.width/2);
  near(photo.y+photo.height/2,box.y+box.height/2);
  assert.ok(photo.width<=box.width+1 && photo.height<=box.height+1);
  return {box,photo,img};
}
test("RC gallery fits both orientations, steps from fit, drags to both edges and resets",async t=>{
  const {page,s,l,open,shots,shot}=await device(t);
  await open();
  await l("#issue-record-list .rc-history").first().scrollIntoViewIfNeeded();
  await shots.first().click();
  const {box,photo,img}=await layout(l);
  const plus=l('[aria-label="放大"].rc-zoom');
  await plus.click();
  near((await img.boundingBox()).width,photo.width*1.25);
  assert.equal(await l(".rc-scale").innerText(),"125% · 還原");
  await l(".issue-cloud-controls button").filter({hasText:"下一張"}).click();
  const portrait=await layout(l);
  assert.ok(portrait.photo.height>portrait.photo.width);
  await shot("rc-fit-desktop");
  await plus.click();
  async function pan(dy){
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x,y+dy,{steps:5});await page.mouse.up();
    return img.boundingBox();
  }
  near((await pan(200)).y,portrait.box.y);
  const bottom=await pan(-220);
  near(bottom.y+bottom.height,portrait.box.y+portrait.box.height);
  await shot("rc-pan-desktop");
  await l(".rc-scale").click();await layout(l);
  await page.keyboard.press("ArrowLeft");await layout(l);
  for(let i=0;i<8;i++)await plus.click();
  assert.ok(await plus.isDisabled());
  await page.keyboard.press("0");await layout(l);
  await l("#issue-cloud-close").click();
  assert.deepEqual(s.reads,[[tickets[0].id,1,2]]);
  assert.deepEqual(s.errors,[]);
});
// A rotation can change the shell inset between two Playwright calls.
// Check both rectangles in one frame and reject even a temporary loss of the bar.
async function rotatePhoto(page,l,width,height,inset) {
  await page.setViewportSize({width,height});
  await page.waitForFunction(w=>document.querySelector('iframe[data-module-key="dafu"]').contentWindow.innerWidth===w,width);
  const metrics=await l(".issue-cloud-stage").evaluate(async stage=>{
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const box=stage.getBoundingClientRect(),img=stage.querySelector("img").getBoundingClientRect();
    const d=stage.closest("dialog");
    return {inset:window.frameElement.getBoundingClientRect().top,w:innerWidth,h:innerHeight,
      dx:img.x+img.width/2-box.x-box.width/2,dy:img.y+img.height/2-box.y-box.height/2,
      fits:img.width>0 && img.height>0 && img.width<=box.width+1 && img.height<=box.height+1,
      overflow:d.scrollHeight>d.clientHeight+1 || d.scrollWidth>d.clientWidth+1};
  });
  assert.equal(metrics.inset,inset);
  assert.equal(metrics.w,width);
  near(metrics.h,height-inset);
  near(metrics.dx,0);near(metrics.dy,0);
  assert.ok(metrics.fits && !metrics.overflow);
  assert.equal(await l(".issue-cloud-position").innerText(),"2 / 2");
  assert.equal(await l(".rc-scale").innerText(),"100% · 還原");
}
test("RC touch pinch and horizontal pan, swipe at fit, rotate to landscape",async t=>{
  const {page,s,l,open,shots,shot}=await device(t,true);
  let phase="records";
  try {
    const inset=await page.locator("#dsModuleContextBar").evaluate(e=>e.getBoundingClientRect().height);
    assert.ok(inset>0);
    await open();
    await page.locator("#toast").waitFor({state:"hidden"});
    phase="scroll";
    const cdp=await page.context().newCDPSession(page);
    await shots.first().scrollIntoViewIfNeeded();
    const thumb=await shots.first().boundingBox();
    const overThumb=(type,dy)=>cdp.send("Input.dispatchTouchEvent",{type:"touch"+type,touchPoints:
      type==="End"?[]:[{id:0,x:thumb.x+thumb.width/2,y:thumb.y+thumb.height/2+dy}]});
    await overThumb("Start",0);await overThumb("Move",-50);await overThumb("End");
    assert.equal(await l("#issue-cloud-photos").isVisible(),false);
    phase="open";
    await shots.first().tap();
    const {box,img}=await layout(l);
    const x=box.x+box.width/2,y=box.y+box.height/2;
    const touch=(type,...xs)=>cdp.send("Input.dispatchTouchEvent",{type:"touch"+type,touchPoints:xs.map((x,id)=>({id,x,y}))});
    phase="pinch";
    await touch("Start",x-40);
    await touch("Start",x-40,x+40);
    await touch("Move",x-60,x+60);
    await touch("Move",x-80,x+80);
    await touch("End");
    await l(".rc-scale").filter({hasText:"200%"}).waitFor();
    phase="pan";
    await touch("Start",x-95);await touch("Move",x+115);await touch("End");
    near((await img.boundingBox()).x,box.x);
    assert.equal(await l(".issue-cloud-position").innerText(),"1 / 2");
    await shot("rc-pan-mobile");
    phase="reset";
    await l(".rc-scale").tap();
    await l(".rc-scale").filter({hasText:"100%"}).waitFor();
    phase="swipe";
    await touch("Start",x+90);await touch("Move",x-90);await touch("End");
    await l(".issue-cloud-position").filter({hasText:"2 / 2"}).waitFor();
    await layout(l);await shot("rc-fit-mobile");
    phase="landscape";
    await rotatePhoto(page,l,844,390,inset);
    phase="narrow";
    await rotatePhoto(page,l,320,640,inset);
    phase="close";
    await l("#issue-cloud-close").tap();
    await l("#issue-cloud-photos").waitFor({state:"hidden"});
    assert.equal(await page.locator("iframe[data-rc-gallery]").count(),0);
    phase="reopen";
    await page.setViewportSize({width:390,height:844});
    // Suppress the browser's compatibility click following touchend.
    await shots.first().evaluate(b=>b.addEventListener("touchend",e=>e.preventDefault(),{once:true}));
    await shots.first().tap();
    await layout(l);
    assert.equal(await l(".issue-cloud-position").innerText(),"1 / 2");
    assert.deepEqual(s.errors,[]);
  } catch (error) {
    t.diagnostic("U02 stage "+phase);
    if(process.env.RC_PROJECT_EVIDENCE) await page.screenshot({
      path:path.join(process.env.RC_PROJECT_EVIDENCE,"gallery-touch.png"),timeout:2500
    }).catch(()=>{});
    throw error;
  }
});
// Additional WebKit simulation uses native taps. The two-finger test above stays Chromium-only.
if(process.env.RC_GALLERY_WEBKIT==="1")test("RC WebKit photo taps and rotation",async t=>{
  const {page,s,l,open,shots}=await device(t,true,undefined,true);
  await open();
  await page.locator("#toast").waitFor({state:"hidden"});
  await shots.first().tap();await layout(l);
  const inset=await page.locator("#dsModuleContextBar").evaluate(e=>e.getBoundingClientRect().height);
  assert.ok(inset>0);
  await l('[aria-label="放大"].rc-zoom').tap();
  assert.equal(await l(".rc-scale").innerText(),"125% · 還原");
  await l(".rc-scale").tap();
  await l(".issue-cloud-controls button").filter({hasText:"下一張"}).tap();
  await layout(l);
  await rotatePhoto(page,l,844,390,inset);
  await rotatePhoto(page,l,320,640,inset);
  await l("#issue-cloud-close").tap();
  await shots.first().tap();await layout(l);
  assert.deepEqual(s.errors,[]);
});
test("slow index and 13 s photo read survive leaving and returning without duplicate requests",async t=>{
  const {s,l,menu,open,shots,update}=await device(t);
  let release;
  s.indexWait=new Promise(resolve=>{release=resolve;});s.wait=13000;
  await open();await l("#issue-record-list .field-hint").filter({hasText:"讀取預覽圖"}).waitFor();
  await delay(180);
  await menu("machines");await l(".machine-link").first().waitFor();
  release();await delay(300);
  assert.equal(s.reads.length,1);
  await menu("issues");await l("#issue-tab-workbench").click();await l("#issue-tab-records").click();
  await menu("machines");await l(".machine-link").first().waitFor();
  assert.equal(s.active,1);
  await delay(13100);assert.equal(s.active,0);
  const start=Date.now();
  await menu("issues");
  await l("#issue-record-list .rc-history").first().scrollIntoViewIfNeeded();
  await shots.nth(1).waitFor({timeout:1800});
  t.diagnostic("Warm return including navigation "+(Date.now()-start)+" ms");
  assert.equal(s.indexes,1);assert.deepEqual(s.reads,[[tickets[0].id,1,2]]);
  await update();await delay(250);
  assert.equal(s.indexes,2);assert.equal(s.reads.length,1);
  s.numbers=[];await update();await shots.first().waitFor({state:"detached"});
  await delay(150);assert.equal(await shots.count(),0);
  assert.deepEqual(s.errors,[]);
});
test("60 tickets x 12 photos, bounded reads, viewport release, LRU eviction and revocation",async t=>{
  const {page,s,l,open,shots,update}=await device(t,false,tickets);
  s.numbers=Array.from({length:12},(_,i)=>i+1);s.wait=160;
  await page.setViewportSize({width:1440,height:1420});
  await open();
  const cards=l("#issue-record-list .rc-history");
  const visit=async i=>{
    const card=cards.nth(i);
    await card.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    await card.locator(".rc-thumb").nth(2).waitFor();
  };
  await visit(0);
  await cards.nth(0).locator(".rc-thumb").nth(2).click();
  await l(".issue-cloud-stage img").waitFor();
  await l(".issue-cloud-controls button").filter({hasText:"下一張"}).click();
  await l(".issue-cloud-stage img").waitFor();
  assert.deepEqual(s.reads.find(row=>row.includes(4)),[tickets[0].id,4]);
  await l("#issue-cloud-close").click();
  for (const i of [8,17,25,32,48,59]) await visit(i);
  assert.ok(await shots.count()<30);
  assert.equal(await cards.first().locator("img").count(),0);
  assert.ok(s.reads.length<50);
  assert.equal(s.peak,2);
  assert.equal(s.indexes,1);
  assert.ok(s.reads.every(([,n])=>n===1 || n===4));
  const before=s.reads.length;
  await visit(0);
  assert.ok(s.reads.slice(before).some(row=>row[0]===tickets[0].id));
  t.diagnostic("720 available, "+s.reads.length+" requests after eight views, peak "+s.peak);
  assert.ok(await cards.first().evaluate(()=>![localStorage,sessionStorage].some(store=>JSON.stringify(store).includes("/9j/"))));
  s.deny=true;
  await update();
  await page.locator('iframe[data-module-key="dafu"]').waitFor({state:"detached"});
  assert.deepEqual(s.errors,[]);
});
test("a failed photo can be retried, and a late response cannot revive a removed ticket",async t=>{
  const {s,l,open,shots,update}=await device(t);
  s.fail=true;s.wait=200;
  await open();
  await l("#issue-record-list .rc-history").first().scrollIntoViewIfNeeded();
  const retry=l(".rc-history button").filter({hasText:"重試預覽"});
  await retry.waitFor();
  s.fail=false;await retry.click();await shots.nth(1).waitFor();
  s.numbers=[1,2,3];s.wait=1200;
  await update();
  await l("#issue-record-list .rc-history strong").filter({hasText:/3 張|讀取照片/}).scrollIntoViewIfNeeded();
  await l("#issue-record-list .rc-history strong").filter({hasText:/讀取照片/}).waitFor();
  assert.deepEqual(s.reads.at(-1),[tickets[0].id,3]);
  s.tickets=[];await update();
  await l("#issue-record-list").filter({hasText:"目前沒有異常單"}).waitFor();
  await delay(1300);
  assert.equal(await shots.count(),0);
  s.tickets=tickets.slice(0,1);s.wait=0;
  await update();await l("#issue-record-list .rc-history").scrollIntoViewIfNeeded();await shots.nth(2).waitFor();
  assert.deepEqual(s.reads.at(-1),[tickets[0].id,1,2,3]);
  assert.deepEqual(s.errors,[]);
});
test("RC metadata and photo ages are independent and ticket timestamps separate reused numbers",async t=>{
  const {page,s,l,open,shots,update}=await device(t);
  await page.setViewportSize({width:1440,height:980});
  await open();
  await shots.nth(1).waitFor();
  const advance=ms=>l("body").evaluate((_,ms)=>{
    const previous=Date.now;
    Date.now=()=>previous()+ms;
  },ms);
  const returnToList=async()=>{
    await l("#issue-tab-workbench").click();
    await l("#issue-tab-records").click();
    await shots.nth(1).waitFor();
    await delay(200);
  };
  await advance(62000);await returnToList();
  assert.equal(s.indexes,2);assert.equal(s.reads.length,1);
  await advance(300000);await returnToList();
  assert.equal(s.indexes,3);assert.equal(s.reads.length,2);
  s.tickets=[{...tickets[0],at:"2026-12-02T00:00:00.000Z"}];
  await update();await delay(250);await shots.nth(1).waitFor();
  assert.equal(s.reads.length,3);
  assert.deepEqual(s.errors,[]);
});
