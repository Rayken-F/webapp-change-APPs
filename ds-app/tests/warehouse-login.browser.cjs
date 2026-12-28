"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,"../.."),origin="https://ds.test";
const frameSelector='iframe[data-module-key="dafu"]';

for(const [width,height,initial] of [[1366,768,"MANAGER"],[390,844,"OPERATOR"]]){
  test("DS verified profile, lazy warehouse and return dock "+initial,async t=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
    t.after(()=>browser.close());
    const mobile=width<600,viewport={width,height};
    const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    page.setDefaultTimeout(5000);
    const calls=[],errors=[],ds=[],shot=async name=>{
      if(process.env.DS_WAREHOUSE_CAPTURE)await page.screenshot({path:path.join(process.env.DS_WAREHOUSE_CAPTURE,"ds-"+width+"-"+name+".png")});
    };
    page.on("pageerror",err=>errors.push(err.message));
    let enabled=true,role=initial,deny=false;
    await page.route("**/*",async r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin===origin){
        const file=path.join(root,url.pathname,url.pathname.endsWith("/")?"index.html":"");
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return r.abort();
        return r.fulfill({path:file});
      }
      if(req.method()!=="POST")return r.fulfill({contentType:"text/html",body:"<!doctype html>"});
      const b=req.postDataJSON(),reply=json=>r.fulfill({json,headers:{"access-control-allow-origin":"*"}});
      if(b.api){
        ds.push(b.api);
        if(b.api==="workstation_home_data")return reply({ok:true,priorities:[],rtMaster:[]});
        return reply({ok:true,user:{account:"DEMO",displayName:"展示人員",role:mobile?"ADMIN":"OPERATOR",dafu_warehouse_role:role},
          permissions:{dafu_warehouse_enabled:enabled,home_enabled:!mobile},sessionToken:"fixture",expiresAt:"2099-01-01 08:00:00"});
      }
      calls.push(b);
      if(deny)return reply({ok:false,version:"0.9.1",code:"DENIED"});
      const manager=role==="MANAGER";
      const orders=[{kind:"parts",pallet:"P-TEST",box:""}];
      return reply({ok:true,version:"0.9.1",user:{account:"DEMO",role,displayName:"展示人員"},canReview:manager,
        canCompletePickup:manager,stock:Array.from({length:412},(_,i)=>["P"+i,"PCS",10,"",0]),
        sequence:0,base:null,items:[],notices:[],machines:[{machine:"JISKA1",model:"1378",orders,
          shipping:{equipment:{status:"Processing"},parts:{status:"Delivery",orders}}}]});
    });
    const frame=page.frameLocator(frameSelector),dock=page.locator(".bottom-nav");
    const reauth=()=>page.evaluate(()=>window.DS_PORTAL_BRIDGE.reauthenticate());
    const checkEntry=async()=>{
      await page.click("#navMore");
      await page.locator("#openField:enabled").waitFor();
      assert.match(await page.textContent("#fieldStatus"),new RegExp(role));
      assert.equal(await page.isVisible("#retryField"),false);
    };
    const enter=async()=>{
      await page.click("#openField");
      await frame.locator(".machine-link").first().waitFor();
      assert.equal(await frame.locator("#complete-pickup").isEnabled(),role==="MANAGER");
      assert.ok(await dock.isHidden());
    };
    await page.goto(origin+"/ds-app/");
    await page.fill("#loginAccount","DEMO");
    await page.fill("#loginPassword","fixture-only");
    await page.click("#loginBtn");
    await checkEntry();
    await checkEntry();
    assert.deepEqual(calls,[]);
    assert.equal(ds.filter(api=>api==="workstation_login").length,1);
    await page.reload();
    await checkEntry();
    assert.equal(ds.filter(api=>api==="workstation_bootstrap").length,1);
    assert.deepEqual(calls,[]);
    await shot("entry");
    await enter();
    assert.equal(calls.filter(b=>b.action==="plan").length,1);
    assert.ok(!calls.some(b=>b.action==="access"));
    const search=frame.locator("#machine-search");
    await search.fill("JIS");
    await page.setViewportSize({width,height:height-210});
    await search.blur();
    await page.setViewportSize(viewport);
    await page.waitForTimeout(200);
    assert.ok(await dock.isHidden());
    const box=await page.locator(frameSelector).boundingBox();
    assert.ok(Math.abs(box.y+box.height-height)<=2,JSON.stringify(box));
    await shot("warehouse");
    const back=frame.locator("#return-to-portal");
    const pos=await back.boundingBox();
    assert.ok(pos.x>width/2 && pos.y<130,JSON.stringify(pos));
    await back.click();
    await dock.waitFor();
    assert.match(await page.textContent("#fieldStatus"),new RegExp(initial));
    await enter();
    assert.equal(await search.inputValue(),"JIS");
    assert.equal(calls.filter(b=>b.action==="plan").length,1);
    // A trial project must not inherit DS orders or contact the shared ledger.
    const field=selector=>frame.locator(selector);
    if(mobile)await field("#menu").click();
    await field("#show-shipping").click();
    const shipping=field("#content input[type=search]");
    await shipping.fill("P-TEST");
    await field("#content select").selectOption("Delivery");
    const reads=calls.length;
    await field("#switch").click();
    await field(".project.trial").click();
    assert.match(await field("#content").innerText(),/出貨與提貨待建檔/);
    assert.doesNotMatch(await field("#content").innerText(),/P-TEST|JISKA1/);
    await field("#switch").click();
    await field(".project.existing").click();
    assert.equal(await field("#show-shipping").getAttribute("aria-current"),"page");
    assert.equal(await shipping.inputValue(),"P-TEST");
    assert.equal(await field("#content select").inputValue(),"Delivery");
    assert.equal(calls.length,reads);
    await field("#content .rowLink").click();
    assert.equal(await field("#resume-machine").innerText(),"JISKA1");
    assert.equal(await field("#resume-model").innerText(),"1378");
    assert.match(await field("#resume-parts-orders").innerText(),/P-TEST/);
    await field("#back-to-machines").click();
    if(!mobile){
      await page.setViewportSize({width,height:420});
      await page.locator("html.ds-keyboard-open").waitFor({state:"attached"});
      await back.click();
      await dock.waitFor();
      await page.setViewportSize(viewport);
      await enter();
    }
    role=mobile?"MANAGER":"OPERATOR";
    await reauth();
    assert.equal(await page.locator(frameSelector).count(),0);
    await dock.waitFor();
    await checkEntry();
    await enter();
    deny=true;
    await frame.locator("#refresh-machines").click();
    await dock.waitFor();
    assert.equal(await page.locator(frameSelector).count(),0);
    assert.ok(await page.locator("#openField").isHidden());
    deny=false;
    await reauth();
    await enter();
    enabled=false;
    await reauth();
    assert.ok(await dock.isVisible());
    assert.equal(await page.locator(frameSelector).count(),0);
    assert.ok(await page.locator("#fieldBox").isHidden());
    enabled=true;
    for(role of ["ADMIN",undefined]){
      await reauth();
      await page.click("#navMore");
      assert.ok(await page.locator("#fieldBox").isHidden());
    }
    role=initial;
    await reauth();
    await checkEntry();
    await page.route("**/warehouse-091/warehouse.html?*",r=>r.fulfill({status:503,body:""}));
    await page.click("#openField");
    await page.locator(frameSelector).waitFor({state:"detached"});
    await dock.waitFor();
    await page.locator("#openField:enabled").waitFor();
    assert.ok(calls.every(b=>b.session_token==="fixture"&&!b.password&&["plan","list","catalog"].includes(b.action)));
    assert.deepEqual(errors,[]);
  });
}
