"use strict";
// Playwright runs the actual RC shell and iframe. No requests reach a live service.
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test";
const url=origin+"/ds-app-warehouse-rc/";

async function checkProjectMotion(page,l){
  const toggle=l("#switch"),panel=l("#selector");
  // Seek the CSS transitions synchronously so runner speed cannot skip a frame.
  const sample=()=>toggle.evaluate(btn=>{
    const root=btn.getRootNode(),el=root.getElementById("selector");
    const list=root.getElementById("live-overview");
    const measure=()=>[el.offsetHeight,Number(getComputedStyle(el).opacity),list.getBoundingClientRect().top];
    const from=measure();
    btn.click();
    const animations=el.getAnimations({subtree:true});
    for(const animation of animations){
      animation.pause();
      animation.currentTime=145;
    }
    const mid=measure();
    for(const animation of animations)animation.finish();
    return [from,mid,measure()];
  });
  const [closed,opening,open]=await sample();
  assert.deepEqual(closed.slice(0,2),[0,0]);
  assert.ok(open[0]>0 && open[1]===1);
  const [,closing,end]=await sample();
  assert.deepEqual(end,closed);
  for(const [height,opacity,top] of [opening,closing]){
    assert.ok(height>0 && height<open[0]);
    assert.ok(opacity>0 && opacity<1);
    assert.ok(top>closed[2] && top<open[2]);
  }
  await toggle.evaluate(btn=>{btn.click();btn.click();btn.click();});
  await toggle.press("Escape");
  await panel.waitFor({state:"hidden"});
  assert.equal(await toggle.getAttribute("aria-expanded"),"false");
  assert.ok(await panel.evaluate(el=>el.inert));
  // A real timed fold can trigger browser scroll anchoring between frames.
  const y=await l("body").evaluate(()=>{window.scrollTo(0,515);return scrollY;});
  assert.ok(y>0);
  await toggle.click();
  await panel.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  assert.equal(await l("body").evaluate(()=>scrollY),0);
  await l("#hidePicker").click();
  await panel.waitFor({state:"hidden"});
  assert.equal(await l("body").evaluate(()=>scrollY),y);
  // Simulate the browser missing the last frames of a fold. Do not measure
  // layout between finish() and the next frame, which would hide the bug.
  const settled=await toggle.evaluate(async btn=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const root=btn.getRootNode(),el=root.getElementById("selector");
    btn.click();
    for(const a of el.getAnimations({subtree:true})) a.finish();
    await frame();await frame();
    root.getElementById("hidePicker").click();
    const animations=el.getAnimations({subtree:true});
    for(const a of animations){a.pause();a.currentTime=180;}
    await frame();await frame();
    const remaining=el.offsetHeight,before=scrollY,shell=root.querySelector(".projects");
    const fold=animations.find(a=>a.transitionProperty==="grid-template-rows");
    for(const a of animations) a.finish();
    await fold.finished;
    const atFinish=shell.style.overflowAnchor;
    await frame();await frame();await frame();
    return {remaining,before,y:scrollY,height:el.offsetHeight,atFinish,anchor:shell.style.overflowAnchor};
  });
  assert.ok(settled.remaining>0 && settled.remaining<open[0]);
  assert.equal(settled.before,y);
  assert.equal(settled.y,y,"Scroll changed after the last fold frame");
  assert.equal(settled.atFinish,"none","The final frame must remain protected until paint");
  assert.equal(settled.height,0);
  assert.equal(settled.anchor,"");
  await page.emulateMedia({reducedMotion:"reduce"});
  const [,immediate]=await sample();
  assert.deepEqual(immediate,open);
  await l("#hidePicker").click();
  assert.equal(await l("body").evaluate(()=>scrollY),y);
  assert.ok(await panel.isHidden());
  await l("body").evaluate(()=>window.scrollTo(0,0));
  await page.emulateMedia({reducedMotion:"no-preference"});
}

async function checkIssueType({page,l,mobile}) {
  const trigger=l("#issue-type-trigger"),list=l("#issue-type-options");
  const options=list.locator('[role="option"]'),select=l("#issue-type");
  const types=["部品NG","部品損傷","單號異常","缺料","其他"];
  const pick=el=>mobile?el.tap():el.click();
  const value=()=>select.evaluate(el=>new FormData(el.form).get("type"));
  assert.ok(await select.isHidden());
  assert.equal(await value(),"");
  assert.equal(await select.evaluate(el=>el.checkValidity()),false);
  assert.equal(await trigger.getAttribute("aria-invalid"),"true");
  await pick(trigger);
  await list.waitFor();
  assert.deepEqual(await options.allTextContents(),types);
  const box=await list.boundingBox(),field=await trigger.boundingBox();
  assert.ok(Math.abs(box.x-field.x)<1 && Math.abs(box.width-field.width)<1);
  assert.ok(box.y>=field.y+field.height && box.y+box.height<=page.viewportSize().height+1);
  assert.ok(box.x>=0 && box.x+box.width<=page.viewportSize().width+1);
  const glass=el=>getComputedStyle(el).backgroundImage;
  assert.equal(await list.evaluate(glass),await l("#issue-machine-options").evaluate(glass));
  assert.match(await list.evaluate(glass),/gradient/);
  await pick(options.first());
  assert.equal(await value(),types[0]);
  assert.ok(await l("#issue-type-error").isHidden());
  assert.ok(await select.evaluate(el=>el.checkValidity()));
  await trigger.press("Space");
  assert.equal(await options.first().getAttribute("aria-selected"),"true");
  await trigger.press("ArrowDown");
  await trigger.press("Escape");
  assert.ok(await list.isHidden());
  assert.equal(await value(),types[0]);
  await trigger.press("ArrowDown");
  await trigger.press("Enter");
  assert.equal(await value(),types[1]);
  assert.equal(await trigger.textContent(),types[1]);
  await pick(trigger);
  await l("#issue-report-title").click();
  assert.ok(await list.isHidden());
  await trigger.press("Enter");
  await trigger.press("Tab");
  assert.ok(await list.isHidden());
  assert.ok(await l("#issue-barcode").evaluate(el=>el===document.activeElement));
  for(let i=2;i<types.length;i++){
    await pick(trigger);
    await pick(options.nth(i));
    assert.equal(await value(),types[i]);
    assert.equal(await trigger.textContent(),types[i]);
    assert.ok(await list.isHidden());
  }
  await select.evaluate(el=>el.form.reset());
  assert.equal(await value(),"");
  assert.equal(await trigger.textContent(),"請選擇異常類型");
  await trigger.press("End");
  await trigger.press("Enter");
  assert.equal(await value(),"其他");
}

async function checkIssuePicker({page,l,menu,mobile}) {
  await menu("issues");
  const input=l("#issue-machine"),list=l("#issue-machine-options");
  const options=list.locator("[aria-selected]");
  assert.equal(await input.getAttribute("list"),null);
  assert.equal(await l("#machine").getAttribute("list"),"issue-machines");
  await checkIssueType({page,l,mobile});
  await l("#issue-description").fill("保留草稿");
  const toggle=l("#issue-machine-toggle");
  if(mobile) await toggle.tap();
  else await toggle.click();
  await list.waitFor();
  assert.equal(await options.count(),47);
  const box=await list.boundingBox(),field=await input.boundingBox();
  assert.ok(Math.abs(box.x-field.x)<1 && Math.abs(box.width-field.width)<1);
  assert.ok(box.y>=field.y+field.height && box.y+box.height<=page.viewportSize().height+1);
  const visible=box.height/(await options.first().boundingBox()).height;
  assert.ok(visible>=6 && visible<8);
  assert.ok(await list.evaluate(el=>el.scrollHeight>el.clientHeight));
  if(mobile) await options.nth(1).tap();
  else await options.nth(1).click();
  assert.equal(await input.inputValue(),"MC2");
  assert.ok(await list.isHidden());
  await input.fill("c1");
  assert.equal(await options.count(),1);
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"),await options.first().getAttribute("id"));
  await input.press("Enter");
  assert.equal(await input.inputValue(),"MC1");
  assert.equal(await input.getAttribute("aria-expanded"),"false");
  await input.fill("無此機番");
  await input.press("Enter");
  assert.match(await list.innerText(),/沒有符合/);
  await input.press("Escape");
  assert.ok(await list.isHidden());
  await input.fill("");
  await input.press("ArrowUp");
  assert.ok(await list.evaluate(el=>el.scrollTop>0));
  await input.press("Enter");
  assert.equal(await input.inputValue(),"TEST-44");
  await input.click();
  await input.press("Tab");
  assert.ok(await list.isHidden());
  const type=l("#issue-type-trigger");
  assert.ok(await type.evaluate(el=>el===document.activeElement));
  await type.press("Enter");
  assert.ok(await l("#issue-type-options").isVisible());
  await input.click();
  assert.ok(await l("#issue-type-options").isHidden());
  await l("#issue-report-title").click();
  assert.ok(await list.isHidden());
  assert.equal(await type.textContent(),"其他");
  assert.equal(await l("#issue-description").inputValue(),"保留草稿");
  await menu("machines");
}

for (const [width,height,role] of [[1440,900,"MANAGER"],[390,844,"OPERATOR"]]){
  test("RC projects, drafts and sidebar at "+width,async t=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
    let page,completed=false;
    t.after(async ()=>{
      // Optional, local-only failure evidence from the isolated fixture.
      const dir=process.env.RC_PROJECT_EVIDENCE;
      if(dir && page && !completed) await page.screenshot({
        path:path.join(dir,"projects-"+width+".png"),timeout:3000
      }).catch(()=>{});
      await browser.close();
    });
    const mobile=width<600,manager=role==="MANAGER",calls=[],errors=[];
    page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    page.on("pageerror",e=>errors.push(e.message));
    const orders=[{kind:"parts",pallet:"P-RC",box:"B-RC"}];
    let deny=false,drop=mobile?"projects.css":"projects.js",cssPending,releaseCss;
    const holdStyles=()=>{cssPending=new Promise(resolve=>{releaseCss=resolve;});};
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin===origin){
        if(drop && u.pathname.endsWith("/"+drop)){
          drop="";
          return route.abort("failed");
        }
        if(cssPending && u.pathname.endsWith("/projects.css"))await cssPending;
        const file=path.join(root,u.pathname,u.pathname.endsWith("/")?"index.html":"");
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
        return route.fulfill({path:file});
      }
      if(req.method()!=="POST")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
      const b=req.postDataJSON(),reply=json=>route.fulfill({json});
      if(b.api){
        if(b.api==="workstation_home_data")return reply({ok:true,priorities:[],rtMaster:[]});
        return reply({ok:true,user:{account:"DEMO",displayName:"測試帳號",role:"USER"},
          permissions:{home_enabled:true,dafu_warehouse_enabled:true},sessionToken:"fixture",expiresAt:"2099-01-01 08:00:00"});
      }
      if (b.service==="zg-rc-1") {
        assert.equal(b.action,"list");
        assert.ok(manager);
        return reply({service:b.service,version:"0.9.1",action:b.action,ok:true,user:{account:"DEMO",role},rows:[]});
      }
      calls.push(b.action);
      if(deny)return reply({ok:false,version:"0.9.1",code:"DENIED"});
      return reply({ok:true,version:"0.9.1",user:{account:"DEMO",role,displayName:"測試帳號"},
        canReview:manager,canCompletePickup:manager,stock:Array.from({length:412},(_,i)=>["P"+i,"PCS",10,"",0]),
        sequence:0,base:null,items:[],notices:[],machines:[
          {machine:"MC1",model:"1378",orders,shipping:{equipment:{status:"Processing"},parts:{status:"Ready",orders}}},
          {machine:"MC2",model:"1482",orders:[],shipping:{equipment:{status:"Delivery"}}},
          {machine:"MC3",model:"流用",orders:[],shipping:{}},
          ...Array.from({length:44},(_,i)=>({machine:"TEST-"+(i+1),model:"1378",orders:[],shipping:{equipment:{status:"Processing"}}}))
        ]});
    });
    const f=page.frameLocator('iframe[data-module-key="dafu"]'),l=s=>f.locator(s);
    const dock=page.locator(".bottom-nav");
    const fits=async()=>assert.ok(await l("body").evaluate(x=>x.scrollWidth<=innerWidth+1));
    const menu=async key=>{
      if(mobile)await l("#menu").click();
      await l("#show-"+key).click();
    };
    await page.goto(url);
    await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fixture");
    await page.click("#loginBtn");await page.click("#navMore");await page.click("#openField");
    // Simulate a lost RC asset once, then recover through the visible controls.
    if(mobile){
      await l("section[role=alert]").filter({hasText:"倉儲樣式載入失敗"}).waitFor();
      holdStyles();
      await l("section[role=alert] button").first().click();
    }else{
      await page.locator("#fieldStatus").filter({hasText:"倉儲介面載入失敗"}).waitFor();
      assert.ok(await dock.isVisible());
      await page.click("#retryField");holdStyles();await page.click("#openField");
    }
    try{
      await l("#nav svg").first().waitFor({state:"attached"});
      assert.ok(await l("#warehouse-loading").isVisible());
      assert.ok(await l(".projects").isHidden());
      assert.ok(await l("#sidebarArt svg").isHidden());
    }finally{releaseCss();}
    await l(".machine-link").first().waitFor();
    assert.ok(await l("#warehouse-loading").isHidden());
    assert.equal(await l("#nav svg").first().evaluate(el=>getComputedStyle(el).fill),"none");
    assert.equal(await l("#complete-pickup").isEnabled(),manager);
    assert.ok(await dock.isHidden());
    assert.equal(await l("#show-manage").count(),Number(manager));
    assert.equal(await l("#add").isVisible(),false);
    assert.deepEqual(await l(".metric strong").allTextContents(),["47台","45台","0台","1台"]);
    await checkProjectMotion(page,l);
    await checkIssuePicker({page,l,menu,mobile});
    await fits();
    if(mobile){
      const cdp=await page.context().newCDPSession(page);
      const swipe=async (from,to,open,y=350)=>{
        for(let i=0;i<=7;i++)await cdp.send("Input.dispatchTouchEvent",{
          type:i?"touchMove":"touchStart",touchPoints:[{x:from+(to-from)*i/7,y}]
        });
        await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
        await l("#menu[aria-expanded="+open+"]").waitFor({state:"attached"});
        await l("#rail").waitFor({state:open?"visible":"hidden"});
        assert.equal(await l("#shell").evaluate(x=>x.inert),open);
      };
      await swipe(26,240,true);await swipe(245,45,false);
      // An immediate reversal can hit the backdrop instead of the list.
      // Also test a swipe starting on a button in the settled scroll area.
      await swipe(26,240,true);
      await l("#sideList").evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      for(const target of ["#sideList","#show-issues"]){
        assert.equal(await l(target).evaluate(el=>getComputedStyle(el).touchAction),"pan-y pinch-zoom");
      }
      const button=await l("#show-issues").boundingBox();
      assert.ok(button.width>210);
      const start=Math.round(button.x+button.width-30);
      await swipe(start,start-200,false,Math.round(button.y+button.height/2));
      await l("#menu").click();await l("#dismiss").click();
    }else{
      const railWidth=()=>l("#rail").evaluate(async x=>{
        x.getBoundingClientRect();
        await Promise.all(x.getAnimations().map(a=>a.finished.catch(()=>{})));
        return x.offsetWidth;
      });
      const before=await railWidth();
      await l("#collapse").click();
      assert.ok(await railWidth()<before/2);
      await l("#collapse").click();assert.equal(await railWidth(),before);
      // A shorter desktop window must not leave the frame under the fold.
      await page.setViewportSize({width:1120,height:420});
      await l("body").evaluate(()=>scrollTo(0,600));
      await l("#field-to-top").click();
      await l("#field-to-top").waitFor({state:"hidden"});
      await fits();
    }
    await l(".metric.Delivery").click();assert.deepEqual(await l(".machine-link").allTextContents(),["MC2"]);
    await l(".metric.all").click();
    await l("#ready-list").click();
    await l("#content td").first().waitFor();
    assert.match(await l("#content").innerText(),/B-RC/);
    assert.equal(await l("#content select").inputValue(),"Ready");
    // The shipping list has its own search and filter outside the ledger views.
    const shippingSearch=l('#content input[type="search"]');
    await shippingSearch.fill("P-RC");
    await l("#switch").click();
    await l(".project.trial").click();
    assert.match(await l("#content").innerText(),/出貨與提貨待建檔/);
    assert.doesNotMatch(await l("#content").innerText(),/P-RC/);
    if(mobile){
      await l("#menu").click();
      await l("#jumpList .jumpTo").first().click();
    }else{
      await l("#switch").click();
      await l(".project.existing").click();
    }
    assert.equal(await l("#show-shipping").getAttribute("aria-current"),"page");
    assert.ok(await l("#live-project").isHidden());
    assert.equal(await shippingSearch.inputValue(),"P-RC");
    assert.equal(await l("#content select").inputValue(),"Ready");
    assert.deepEqual(await l("#content .rowLink").allTextContents(),["MC1"]);
    await menu("machines");
    await l("#machine-search").fill("MC1");
    const beforeTrial=calls.length;
    await l("#switch").click();
    assert.match(await l(".project.existing").innerText(),/412/);
    assert.match(await l(".project.trial").innerText(),/清冊待建檔/);
    assert.equal(await l("#add").isVisible(),manager);
    await l(".project.trial").click();
    assert.ok(await l("#live-project").isHidden());
    assert.equal(await l("#mode").textContent(),"僅試填");
    await l("#tools .primary").click();
    await l(".names input").last().fill("RC-試填");
    await l(".line.machines input").first().fill("MC1");
    await l(".line.stock input").first().fill("P0");
    await l(".line.stock input").nth(2).fill("123");
    await l("#popup form button[type=submit]").click();
    assert.equal(await l("#content .rowLink").textContent(),"MC1");
    await menu("inventory");
    assert.match(await l("#content").innerText(),/123/);
    await menu("intake");
    await l("#zg-local").click();
    await l(".entry input").first().fill("DEMO-ONLY");
    await l(".entry button").click();
    assert.match(await l("#body").innerText(),/RC-試填/);
    await l("#close").click();await fits();
    if(manager){
      await menu("manage");
      await l("#tools .primary").click();
      await l(".names input").first().fill("大福");
      await l(".names input").last().fill("f18p9 s1");
      await l("#popup form button[type=submit]").click();
      assert.match(await l("#popup .error").innerText(),/同名/);
      await l(".names input").last().fill("RC-2");
      await l("#popup form button[type=submit]").click();
      await l("#switch").click();await l("#clients").selectOption("正光");
      assert.equal(await l("#cards .project").count(),1);
      await l("#clients").selectOption("");
      await l(".project.existing").click();
    }else{
      await l("#menu").click();await l("#jumpList .jumpTo").first().click();
    }
    assert.equal(await l("#machine-search").inputValue(),"MC1");
    assert.equal(await l("#live-project").isVisible(),true);
    assert.equal(calls.length,beforeTrial);
    await l("#return-to-portal").click();await dock.waitFor();
    await page.click("#openField");await l("#machine-search").waitFor();
    assert.equal(await l("#machine-search").inputValue(),"MC1");
    assert.deepEqual(errors,[]);
    assert.ok(calls.every(k=>["plan","access","list"].includes(k)),calls.join(","));
    deny=true;
    await l("#refresh-machines").click();
    await page.locator('iframe[data-module-key="dafu"]').waitFor({state:"detached"});
    assert.ok(await dock.isVisible());
    completed=true;
  });
}
