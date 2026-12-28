"use strict";
// Exercise the RC shell with the browser network fully intercepted. No ledger/OneDrive writes.
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test",rc="/ds-app-warehouse-rc/";
for(const connected of [false,true])test("RC photo workflow "+(connected?"connected":"unpaired"),async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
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
        body:fs.readFileSync(file,"utf8").replace(/const PHOTO_DEPLOYMENT = "[^"]*"/,
          'const PHOTO_DEPLOYMENT = "'+(connected?endpoint:"")+'"')});
      return route.fulfill({path:file});
    }
    if(req.method()!=="POST")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
    const b=req.postDataJSON();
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
  const image=await page.evaluate(()=>document.createElement("canvas").toDataURL("image/png").split(",")[1]);
  const file={name:"IMG_01.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")};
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
  }else{
    await l("#issue-report-status").filter({hasText:"尚未授權"}).waitFor();
    assert.equal(records.length,0);
    await l("#rc-photo-field .rc-remove").click();
    await l("#issue-submit").click();
    await l("#issue-report-status").filter({hasText:"已建立"}).waitFor();
    assert.deepEqual(ops,[]);
  }
  assert.equal(records.length,1);assert.deepEqual(errors,[]);
});
