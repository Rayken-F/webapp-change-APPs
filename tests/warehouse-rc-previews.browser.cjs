"use strict";
// Two isolated browser profiles. All requests are intercepted, including Google and the DS ledger.
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test",rc="/ds-app-warehouse-rc/";
const endpoint="AKfycbTEST_ISOLATED_RC_ONLY";
const user={account:"DEMO",role:"OPERATOR",displayName:"測試人員"};
const identity={id:"WH-000001",machine:"MC1",at:"2026-12-01T00:00:00.000Z"};
const record={...identity,status:"returned",type:"其他",description:"RC 預覽測試 · 示範圖片",reportedBy:"測試人員"};
const data={ok:true,user,version:"0.9.1",canReview:false,items:[record]};
const token="a".repeat(12)+"."+"b".repeat(24);
function mock(){
  const pics=new Map();
  const reply={...data,...identity,service:"rc-preview-1"};
  return {setup(){},post(b){
    if(b.action==="reserve")return {...reply,first:Math.max(0,...pics.keys(),b.minimum-1)+1,count:b.count,batch:b.batch};
    if(b.action==="index")return {...reply,photos:[{...identity,numbers:[...pics.keys()]}]};
    if(b.action==="preview"&&b.numbers.some(n=>!pics.has(n)))return {...reply,ok:false,code:"PHOTO_MISSING"};
    if(b.action==="preview")return {...reply,images:b.numbers.map(number=>({number,image:pics.get(number)}))};
    if(pics.has(b.number)&&pics.get(b.number)!==b.image)return {...reply,ok:false,code:"PHOTO_CONFLICT"};
    pics.set(b.number,b.image);
    return {...reply,number:b.number,name:b.name};
  }};
}
test("RC JPG match, private previews, new device, attachment and local fallback",async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  t.after(()=>browser.close());
  const server=process.env.RC_PREVIEW_FIXTURE?require(process.env.RC_PREVIEW_FIXTURE)(()=>data):mock();
  server.setup();
  const errors=[],writes=[],reads=[];
  let drop=false, faults=[], attempts=[];
  async function device(mobile,connected=true){
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:980},
      isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    page.setDefaultTimeout(6500);
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>Object.defineProperties(navigator,{
      canShare:{value:()=>true},share:{value:async ({files})=>{window.sent=files.map(f=>f.name);}}
    }));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url()),reply=json=>route.fulfill({json});
      if(u.origin===origin){
        const file=path.join(root,u.pathname,u.pathname.endsWith("/")?"index.html":"");
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
        if(u.pathname===rc+"warehouse.js")return route.fulfill({contentType:"application/javascript",
          body:fs.readFileSync(file,"utf8").replace(/const PREVIEW_DEPLOYMENT = "[^"]*"/,
            'const PREVIEW_DEPLOYMENT = "'+(connected?endpoint:"")+'"')});
        return route.fulfill({path:file});
      }
      if(req.method()!=="POST")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
      const b=req.postDataJSON();
      if(b.service){
        assert.ok(connected);
        assert.equal(u.href,"https://script.google.com/macros/s/"+endpoint+"/exec");
        assert.equal(b.service,"rc-preview-1");assert.equal(b.session_token,token);
        assert.equal(b.project,"dafu-f18p9-s1");assert.equal(b.role,user.role);assert.equal(b.account,user.account);
        assert.ok(["index","save","preview","reserve"].includes(b.action));
        if(b.action!=="index")for(const [k,v] of Object.entries(identity))assert.equal(b[k],v);
        if(b.action==="reserve"){assert.equal(b.count,1);assert.equal(b.minimum,8);assert.ok(!b.image);}
        if(b.action==="save"){
          attempts.push(b.number);
          const failure=faults.shift();
          if(failure==="busy")return reply({...data,service:b.service,ok:false,code:"PHOTO_SERVICE"});
          if(failure==="offline")return route.abort("failed");
          if(failure==="html")return route.fulfill({contentType:"text/html",body:"<html>unavailable</html>"});
        }
        const result=server.post(b);
        if(b.action==="save"){
          assert.match(b.image,/^\/9j\//);assert.ok(b.image.length<=320000);
          writes.push(b);
          if(drop){drop=false;return route.abort("failed");}
        }
        if(b.action==="preview")reads.push(b.numbers);
        return reply(result);
      }
      assert.doesNotMatch(req.postData(),/\/9j\/|\.jpg|image\/jpeg/);
      if(b.api)return reply({ok:true,user:{...user,role:"USER"},permissions:{home_enabled:true,dafu_warehouse_enabled:true},
        sessionToken:token,expiresAt:"2099-01-01 08:00:00",priorities:[],rtMaster:[]});
      assert.ok(["access","plan","list"].includes(b.action));
      return reply({...data,stock:Array.from({length:412},(_,i)=>["P"+i,"PCS",10,"",0]),base:null,sequence:0,
        machines:[{machine:"MC1",model:"1378",orders:[],shipping:{equipment:{status:"Processing"}}}]});
    });
    await page.goto(origin+rc);
    await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fixture");
    await page.click("#loginBtn");await page.click("#navMore");await page.click("#openField");
    const frame=page.frameLocator('iframe[data-module-key="dafu"]'),l=s=>frame.locator(s);
    await l(".machine-link").first().waitFor();
    if(mobile)await l("#menu").click();
    await l("#show-issues").click();await l("#issue-tab-records").click();
    const card="#issue-record-list .rc-attach ";
    await l(card+".rc-import").waitFor();
    await l(card+".field-hint").filter({hasText:"讀取預覽圖"}).waitFor({state:"hidden"});
    const select=files=>l(card+"input[type=file]").setInputFiles(files);
    const shots=l(card+".rc-thumb");
    return {page,l,shots,select,save:l("#rc-import-save"),info:l("#rc-import-info"),card};
  }
  const pc=await device(false);
  const picture=async number=>({name:"WH-000001_0"+number+".jpg",mimeType:"image/jpeg",
    buffer:Buffer.from(await pc.page.evaluate(n=>{
      const c=document.createElement("canvas"),ctx=c.getContext("2d");c.width=1800;c.height=1200;
      ctx.fillStyle=n===1?"#207d77":"#63469f";ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle="white";ctx.font="bold 480px sans-serif";ctx.textAlign="center";ctx.fillText("0"+n,900,765);
      return c.toDataURL("image/jpeg").split(",")[1];
    },number),"base64")});
  const a=await picture(1),b=await picture(2);
  for(const files of [[a,{...b,name:"WH-000010_02.jpg"}],[a,a]]){
    await pc.select(files);await pc.info.filter({hasText:/不符|重複編號/}).waitFor();
    assert.ok(await pc.save.isDisabled());await pc.l("#rc-import-close").click();
  }
  assert.equal(writes.length,0);
  await pc.select([b,a]);await pc.info.filter({hasText:"已配對 2 張"}).waitFor();
  assert.deepEqual(await pc.l("#rc-import-strip figcaption").allTextContents(),["01","02"]);
  // First response lost after commit. Second slot unavailable twice before commit.
  drop=true;faults=[null,"busy","busy"];await pc.save.click();
  await pc.save.filter({hasText:"重試儲存"}).waitFor();
  assert.match(await pc.info.innerText(),/WH-000001_02.jpg.*1 \/ 2.*P05/);
  assert.deepEqual(attempts,[1,2,2]);
  assert.deepEqual(reads,[[1],[2],[2]]);
  // Manual retry skips confirmed 01. Retry only an authenticated missing slot.
  faults=["offline"];await pc.save.click();
  await pc.shots.nth(1).waitFor();
  assert.deepEqual(writes.map(w=>w.name),[a.name,b.name]);
  assert.deepEqual(attempts,[1,2,2,2,2]);
  assert.notEqual(writes[0].image,a.buffer.toString("base64"));
  const capture=async (d,name)=>{
    await d.shots.last().scrollIntoViewIfNeeded();
    assert.ok(await d.l(d.card+".rc-history").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.RC_SHOTS)await d.page.screenshot({path:path.join(process.env.RC_SHOTS,"RC-drive-"+name+".png")});
  };
  await capture(pc,"desktop");
  faults=["html"];await pc.select([{...b,name:a.name}]);await pc.info.filter({hasText:"已配對"}).waitFor();await pc.save.click();
  await pc.info.filter({hasText:"未覆蓋"}).waitFor();
  assert.equal(attempts.length,6);assert.equal(writes.length,2);
  await pc.l("#rc-import-close").click();
  const mobile=await device(true);
  await mobile.shots.nth(1).waitFor();
  assert.deepEqual(reads.at(-1),[1,2]);
  await capture(mobile,"mobile");
  const l=mobile.l;
  await mobile.shots.first().tap();
  const img=l("#issue-cloud-gallery img");
  await img.waitFor();
  assert.equal(await img.evaluate(async el=>{await el.decode();return el.naturalWidth;}),960);
  assert.equal(await img.getAttribute("src"),"data:image/jpeg;base64,"+writes[0].image);
  await l("#issue-cloud-gallery button").filter({hasText:"下一張"}).tap();await img.waitFor();
  assert.equal(await img.getAttribute("src"),"data:image/jpeg;base64,"+writes[1].image);
  await l("#issue-cloud-close").click();
  assert.ok(await mobile.shots.first().evaluate(()=>!JSON.stringify(localStorage).includes("/9j/")));
  const before=writes.length;
  await l(mobile.card+"button").filter({hasText:"補照片"}).click();
  assert.equal(await l("#rc-share-start").inputValue(),"3");
  await l("#rc-share-start").fill("8");
  await l("#rc-photo-more input[multiple]").setInputFiles([b]);
  await l("#rc-photo-send").tap();
  const done=l("#rc-share-done");await done.waitFor();
  assert.deepEqual(await done.evaluate(()=>window.sent),["WH-000001_08.jpg"]);
  assert.equal(writes.length,before);
  await done.tap();await done.waitFor({state:"hidden"});
  assert.equal(writes.at(-1).number,8);
  assert.match(writes.at(-1).batch,/^\d{13}-[a-f0-9]{32}$/);
  await l("#rc-photo-close").click();await mobile.shots.nth(2).waitFor();
  const local=await device(true,false);
  await local.select([b,a]);await local.info.filter({hasText:"雲端尚未連線"}).waitFor();
  await local.save.click();await local.shots.nth(1).waitFor();
  assert.equal(writes.length,before+1);
  assert.deepEqual(errors,[]);
});
