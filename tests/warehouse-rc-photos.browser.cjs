"use strict";
// Exercise the RC shell with the browser network fully intercepted. No ledger/OneDrive writes.
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test",rc="/ds-app-warehouse-rc/";
for(const mode of ["manual","native","connected"])test("RC photo workflow "+mode,async t=>{
  const connected=mode==="connected";
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
  await page.addInitScript(native=>{
    window.shares=[];
    Object.defineProperties(navigator,{
      canShare:{value:native?({files})=>files.length>0 && !(window.single && files.length>1) &&
        files.every(f=>f instanceof File && f.type==="image/jpeg" && f.size>0):undefined},
      share:{value:native?async data=>{
        window.shares.push({active:navigator.userActivation.isActive,keys:Object.keys(data),
          names:data.files.map(f=>f.name),jpeg:data.files.every(f=>f.size>20 && f.type==="image/jpeg")});
        if (window.failShare) throw new DOMException("Mock share",window.failShare);
      }:undefined}
    });
  },mode==="native");
  page.setDefaultTimeout(10000);
  const errors=[],records=[],uploads=[],ops=[];
  const role="OPERATOR",user={account:"DEMO",role,displayName:"測試人員"};
  const data={ok:true,version:"0.9.1",canReview:false,user};
  const endpoint="AKfycbTEST_ISOLATED_RC_ONLY";
  let lost=connected;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url()),reply=json=>route.fulfill({json});
    if(u.origin===origin){
      const file=path.join(root,u.pathname,u.pathname.endsWith("/")?"index.html":"");
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
      if(u.pathname===rc+"warehouse.js")return route.fulfill({contentType:"application/javascript",
        body:fs.readFileSync(file,"utf8").replace(/const PREVIEW_DEPLOYMENT = "[^"]*"/,'const PREVIEW_DEPLOYMENT = ""')
          .replace(/const PHOTO_DEPLOYMENT = "[^"]*"/,
          'const PHOTO_DEPLOYMENT = "'+(connected?endpoint:"")+'"')});
      return route.fulfill({path:file});
    }
    if(req.method()!=="POST")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
    const b=req.postDataJSON();
    if (!connected) assert.doesNotMatch(JSON.stringify(b),/\/9j\/|image\/jpeg|IMG_01|data:image/);
    if(b.api)return reply({ok:true,user:{...user,role:"USER"},permissions:{home_enabled:true,dafu_warehouse_enabled:true},
      sessionToken:"fixture",expiresAt:"2099-01-01 08:00:00",priorities:[],rtMaster:[]});
    if(b.service){
      assert.ok(connected);
      assert.equal(u.href,"https://script.google.com/macros/s/"+endpoint+"/exec");
      assert.equal(b.account,user.account);assert.equal(b.role,role);assert.equal(b.project,"dafu-f18p9-s1");
      assert.equal(b.session_token,"fixture");assert.equal(b.service,"rc-photo-1");
      const common={...data,service:b.service};
      ops.push(b.action);
      if(b.action==="preflight")return reply(common);
      if(b.action==="index")return reply({...common,photos:records.map(r=>({id:r.id,machine:r.machine,count:uploads.length}))});
      assert.equal(b.id,"WH-000001");assert.equal(b.machine,"MC1");
      if(b.action==="preview")return reply({...common,id:b.id,number:b.number,image:uploads[b.number-1]});
      assert.equal(b.action,"upload");assert.match(b.image,/^\/9j\//);
      if(!uploads.includes(b.image))uploads.push(b.image);
      if(lost){lost=false;return route.abort("failed");}
      const number=uploads.indexOf(b.image)+1;
      return reply({...common,id:b.id,count:uploads.length,number,name:"MC1_WH_000001_0"+number+".jpg"});
    }
    assert.ok(["access","plan","list","report"].includes(b.action));
    if(b.action==="report"){
      assert.equal(b.fields.description,"現場確認");
      assert.doesNotMatch(JSON.stringify(b),/\/9j\/|\.jpg|photo/i);
      records.push({...b.fields,id:"WH-000001",status:"pending",at:"2026-12-01T00:00:00Z"});
      return reply({...data,record:records[0]});
    }
    return reply({...data,stock:Array.from({length:412},(_,i)=>["P"+i,"PCS",10,"",0]),base:null,sequence:0,
      items:records,machines:[{machine:"MC1",model:"1378",orders:[],shipping:{equipment:{status:"Processing"}}}]});
  });
  await page.goto(origin+rc);
  await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fixture");
  await page.click("#loginBtn");await page.click("#navMore");await page.click("#openField");
  const frame=page.frameLocator('iframe[data-module-key="dafu"]'),l=s=>frame.locator(s);
  await l(".machine-link").first().waitFor();
  await l("#menu").click();await l("#show-issues").click();
  await l("#issue-machine").fill("MC1");await l("#issue-machine").press("Enter");
  await l("#issue-type-trigger").click();await l("#issue-type-options li").first().click();
  await l("#issue-description").fill("現場確認");
  const sample=async color=>({name:"IMG_01.png",mimeType:"image/png",buffer:Buffer.from(await page.evaluate(color=>{
    const c=document.createElement("canvas"),ctx=c.getContext("2d");
    ctx.fillStyle=color;ctx.fillRect(0,0,300,150);ctx.fillStyle="white";ctx.font="bold 32px sans-serif";
    ctx.fillText("RC TEST",82,85);
    return c.toDataURL("image/png").split(",")[1];
  },color),"base64")});
  const file=await sample("#267e89");
  await l("#rc-photo-field input[multiple]").setInputFiles([file,file]);
  await l("#rc-photo-field .rc-shots img").waitFor();
  await l("#rc-photo-field .rc-shots img").click();
  await l("#issue-cloud-gallery img").waitFor();assert.deepEqual(ops,[]);
  await l("#issue-cloud-close").click();
  await l("#issue-submit").click();
  if(connected){
    await l("#rc-photo-send").filter({hasText:"重試"}).click();
    await l("#rc-photo-status").filter({hasText:"已歸檔 1 張"}).waitFor();
    await l("#rc-photo-close").click();
    await l("#issue-tab-records").click();
    await l("#issue-record-list button").filter({hasText:"查看照片"}).click();
    await l("#issue-cloud-gallery img").waitFor();
    assert.equal(uploads.length,1);assert.equal(ops.filter(a=>a==="upload").length,2);
    assert.ok(ops.includes("preview"));
  }else if (mode==="manual"){
    await l("#issue-report-status").filter({hasText:"尚未建單"}).waitFor();
    assert.equal(records.length,0);
    await l("#rc-photo-field .rc-remove").click();
    await l("#issue-submit").click();
    await l("#issue-report-status").filter({hasText:"已建立"}).waitFor();
    await l("#issue-tab-records").click();
    await l("#issue-record-list button").filter({hasText:"補照片"}).click();
    await l("#rc-photo-more input[multiple]").setInputFiles([file]);
    await l("#rc-share-files a").waitFor();
    assert.ok(await l("#rc-photo-send").isDisabled());
    assert.equal(await l("#rc-share-files a").getAttribute("download"),"WH-000001_01.jpg");
    assert.match(await l("#rc-share-files a").getAttribute("href"),/^data:image\/jpeg;base64,\/9j\//);
    assert.deepEqual(ops,[]);
  }else{
    const send=l("#rc-photo-send"),done=l("#rc-share-done"),start=l("#rc-share-start");
    const shares=()=>send.evaluate(()=>window.shares);
    const notice=text=>l("#rc-share-notice").filter({hasText:text}).waitFor();
    const open=()=>l("#issue-record-list .rc-attach button:not(.rc-import,.rc-thumb)").click();
    await send.waitFor();
    assert.deepEqual(await shares(),[]);
    assert.equal(records.length,1);
    assert.equal(await send.innerText(),"分享至 OneDrive");
    await l("#rc-photo-more input[capture]").setInputFiles(await sample("#6341a6"));
    await l("#rc-share-files a").nth(1).waitFor({state:"attached"});
    await start.fill("0");
    assert.ok(await send.isDisabled());
    await start.fill("1");
    if(process.env.RC_SHOTS) await page.screenshot({path:path.join(process.env.RC_SHOTS,"RC-share.png")});
    await send.evaluate(()=>window.failShare="AbortError");
    await send.tap();
    await notice("已取消分享");
    assert.ok(await done.isHidden());
    assert.equal(await l("#rc-photo-more img").count(),2);
    await l("#rc-photo-close").click();
    await l("#issue-tab-records").click();
    await open();
    assert.equal(await start.inputValue(),"1");
    await send.evaluate(()=>window.failShare="NotAllowedError");
    await send.tap();
    await notice("無法開啟分享");
    assert.ok(await done.isHidden());
    await send.evaluate(()=>window.failShare="");
    assert.ok(await l("#rc-photo-dialog").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await send.tap();
    await notice("無法自動確認");
    const sent=await shares();
    assert.equal(sent.length,3);
    for(const entry of sent)assert.deepEqual(entry,{active:true,keys:["files"],jpeg:true,
      names:["WH-000001_01.jpg","WH-000001_02.jpg"]});
    assert.equal(await start.inputValue(),"1");
    await l("#rc-photo-close").click();
    await open();
    if(process.env.RC_SHOTS) await page.screenshot({path:path.join(process.env.RC_SHOTS,"RC-check.png")});
    await done.click();await done.waitFor({state:"hidden"});
    assert.equal(await start.inputValue(),"3");
    assert.equal(await l("#rc-photo-more img").count(),0);
    await l("#rc-photo-close").click();
    await open();
    assert.equal(await start.inputValue(),"3");
    await l("#rc-photo-more input[multiple]").setInputFiles(file);
    await send.tap();
    assert.deepEqual((await shares()).at(-1).names,["WH-000001_03.jpg"]);
    await start.fill("12");
    assert.ok(await done.isHidden());
    await send.tap();
    assert.deepEqual((await shares()).at(-1).names,["WH-000001_12.jpg"]);
    assert.ok(await send.evaluate(()=>![...Object.values(localStorage),...Object.values(sessionStorage)]
      .some(value=>/data:image|\/9j\//.test(value))));
    await done.click();await done.waitFor({state:"hidden"});
    await page.setViewportSize({width:320,height:568});
    await send.evaluate(()=>window.single=true);
    await l("#rc-photo-more input[multiple]").setInputFiles([file,await sample("#6341a6")]);
    await notice("無法整批分享");
    assert.equal(await l("#rc-share-files a").count(),2);
    assert.ok(await send.isDisabled());
    assert.ok(await l("#rc-photo-dialog").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await l("#rc-photo-more .rc-remove").last().click();
    await send.tap();
    assert.deepEqual((await shares()).at(-1).names,["WH-000001_13.jpg"]);
    assert.ok(await l("#rc-photo-dialog").evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.deepEqual(ops,[]);
  }
  assert.equal(records.length,1);assert.deepEqual(errors,[]);
});
