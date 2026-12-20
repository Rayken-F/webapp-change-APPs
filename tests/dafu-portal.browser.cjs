"use strict";
// No live requests, credentials, or changes to either DS or the access sheet.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const {service}=require(process.env.DAFU_SERVICE_TEST || "../../DS-Backend-Private/DS-Portal/DafuWarehouse/Portal080/v085/test.cjs");
const root=path.resolve(process.env.DAFU_ROOT || path.join(__dirname,".."));
const origin="https://warehouse.test", url=origin+"/ds-app-dafu-beta/";
const sessionKey="ds_iqcc_session_v2";
const fakePassword="test-only-secret";
const take=async(page,name)=>{
  if(process.env.DAFU_PREVIEWS) await page.screenshot({path:path.join(process.env.DAFU_PREVIEWS,name+".png")});
};
async function main(){
  const browser=await chromium.launch({executablePath:process.env.EDGE_EXECUTABLE || "/usr/bin/chromium",args:["--no-sandbox"]});
  const errors=[], actions=[], svc=service();
  const {env,post,token}=svc;
  let late, check, badVersion=false, loginCount=0, failNext, expiresAt, useRpc=false;
  let blockPlan, blockCatalog;
  const tabKey="ds-dafu-beta-tab-v1";
  const staticFiles=["ds-app-dafu-beta/index.html","ds-app-dafu-beta/warehouse.html","ds-app/config.js",
    "ds-app/auth-transport.js","ds-app-dafu-beta/portal.js","ds-app-dafu-beta/portal.css","ds-app/auth-bridge.js"];
  const script=fs.readFileSync(path.join(root,staticFiles[4]),"utf8");
  const src=script;
  assert.match(src,/const DEPLOYMENT = "AKfy[\w-]{30,200}"/);
  const testEndpoint="https://script.google.com/macros/s/"+src.match(/const DEPLOYMENT = "([\w-]+)"/)[1]+"/exec";
  const auth=fs.readFileSync(path.join(root,staticFiles[2]),"utf8").match(/AUTH_API_URL: "([^"]+)"/)[1];
  assert.notEqual(testEndpoint,auth);
  async function pageAt(width,height){
    const page=await browser.newPage({viewport:{width,height},serviceWorkers:"block"});
    page.setDefaultTimeout(4500);
    page.on("pageerror",e=>{console.error("PAGE",e.message);errors.push(e.message)});
    page.on("console",m=>{if(m.type()==="error")console.error("console",m.text().slice(0,150))});
    await page.route("**/*",async route=>{
      const r=route.request(), dest=r.url();
      try{
        if(dest.startsWith(origin+"/")){
          const file=new URL(dest).pathname.slice(1).replace(/\/$/,"/index.html");
          assert.ok(staticFiles.includes(file),file);
          if(file===staticFiles[4])return route.fulfill({contentType:"application/javascript",body:src});
          return route.fulfill({path:path.join(root,file)});
        }
        if(dest.startsWith(auth+"?")){
          assert.equal(r.method(),"GET");
          const query=new URL(dest).searchParams;
          assert.equal(query.get("api"),"workstation_bridge");
          assert.ok(query.get("bridge_nonce"));
          if (!useRpc) return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
          return route.fulfill({contentType:"text/html",body:'<iframe src="https://script.googleusercontent.com/mock?'+query+'"></iframe>'});
        }
        if (useRpc && dest.startsWith("https://script.googleusercontent.com/mock?")) {
          return route.fulfill({contentType:"text/html",body:`<script>
            const nonce=new URL(location.href).searchParams.get("bridge_nonce");
            const send=(type,id,data)=>top.postMessage({channel:"DS_AUTH_BRIDGE_K4",nonce,type,id,data},"https://warehouse.test");
            onmessage=({data:m})=>{
              if (m.nonce!==nonce) return;
              if (m.type==="PING") send("PONG",m.id,true);
              if (m.type==="AUTH" && m.payload.api==="workstation_login" && m.payload.user_id==="demo")
                send("RESULT",m.id,{ok:true,sessionToken:${JSON.stringify(token)},user:{account:"DEMO"},permissions:{}});
            };
            send("READY");
          </script>`});
        }
        const body=r.postDataJSON();
        assert.equal(r.method(),"POST");
        if(dest===auth){
          assert.equal(body.api,"workstation_login");
          assert.equal(body.user_id,"demo");
          assert.equal(body.password,fakePassword);
          loginCount++;
          return route.fulfill({json:{ok:true,sessionToken:token,user:{account:"DEMO"},permissions:{},expiresAt}});
        }
        assert.equal(dest,testEndpoint);
        assert.ok(!r.postData().includes(fakePassword));
        assert.equal(body.session_token,token);assert.equal(body.version,"0.8.5");
        if(body.action==="dispatch") {
          assert.equal(body.account,"DEMO");assert.ok(["OPERATOR","MANAGER"].includes(body.role));
        } else assert.ok(!("role" in body) && !("account" in body));
        actions.push(body.action);
        if (body.action==="plan" && blockPlan) await blockPlan;
        if (body.action==="catalog" && blockCatalog) await blockCatalog;
        if (failNext===body.action) {
          failNext=null;
          return route.fulfill({json:{ok:false,code:"AUTH_SERVICE",version:"0.8.5"}});
        }
        const data=post(body);
        if(badVersion)data.version="0.7.5";
        if(late) {check();await late;}
        return await route.fulfill({json:data});
      }catch(e){errors.push(e.message);console.error(e.message);await route.abort().catch(()=>{});}
    });
    return page;
  }
  async function reuse(page){
    await page.goto(url);
    await page.evaluate(([k,t])=>localStorage.setItem(k,t),[sessionKey,token]);
    await page.reload();
    await page.click("#reuse");
  }
  // With the local projection fixture, use two isolated tabs backed by one
  // in-memory service. Neither mutates a Google spreadsheet or real ledger.
  async function checkDispatch(){
    env.enabled=true;env.role="OPERATOR";useRpc=false;
    const models=post({action:"catalog"}).equipment?.models;
    if (!models) return;
    const model=svc.records.生產計劃表.find(r=>models[r[1]]?.missing?.length);
    assert.ok(model);
    const table=models[model[1]];
    const hold=table.rows.filter(r=>r[5]==="hold");
    const heldPart=hold.reduce((a,b)=>a[3]>b[3]?a:b);
    const formatted=rows=>rows.reduce((sum,r)=>sum+r[3],0).toLocaleString("zh-TW")+" PCS";
    const number=table.rows.find(r=>!r[5] && r[3]>5 && table.rows.filter(x=>x[0]===r[0]).length===1)[0];
    const pc=await pageAt(1366,890),mobile=await pageAt(375,812);
    async function visit(page){
      await reuse(page);
      await page.click("#enter");
      const f=page.frameLocator("#module iframe");
      await f.getByRole("button",{name:model[0],exact:true}).click();
      await f.locator(".issued-total").filter({hasText:"未登錄"}).waitFor();
      assert.equal(await f.locator(".hold-total strong").innerText(),formatted(hold));
      assert.equal(await f.locator(".bom-total strong").innerText(),formatted(table.rows));
      await f.locator("#dispatch-stats").scrollIntoViewIfNeeded();
      await take(page,page===pc?"desktop-stats":"mobile-stats");
      await f.locator("#demand-filter").selectOption("hold");
      assert.equal(await f.locator("#parts-rows button").count(),0);
      assert.ok((await f.locator("#parts-count").innerText()).startsWith(new Set(hold.map(r=>r[0])).size+" 個料號"));
      await f.locator("#parts-search").fill(heldPart[0]);
      assert.ok((await f.locator(".part-demand").innerText()).includes(formatted([heldPart])));
      assert.match(await f.locator(".part-dispatch").innerText(),/待覆核/);
      await f.locator("#parts-rows summary").click();
      await take(page,page===pc?"desktop-hold":"mobile-hold");
      await f.locator("#demand-filter").selectOption("unrecorded");
      await f.locator("#parts-search").fill(number);
      await f.locator("#parts-rows summary").click();
      await f.locator(".dispatch-panel button").click();
      assert.equal(await f.locator("#dispatch-quantity").inputValue(),"");
      assert.ok(await f.locator("#dispatch-dialog").evaluate(d=>d.scrollWidth<=d.clientWidth));
      await take(page,page===pc?"desktop-entry":"mobile-entry");
      return f;
    }
    const a=await visit(pc), b=await visit(mobile);
    async function save(f,value,note=""){
      await f.locator("#dispatch-quantity").fill(value);
      await f.locator("#dispatch-note").fill(note);
      await f.locator("#dispatch-save").click();
    }
    await save(a,"-1");
    await a.locator("#dispatch-feedback").filter({hasText:"整數"}).waitFor();
    await save(a,"3");
    await a.locator("#dispatch-message").filter({hasText:"3 PCS"}).waitFor();
    assert.equal(await a.locator("#parts-rows summary").count(),0);
    await save(b,"2");
    await b.locator("#dispatch-feedback").filter({hasText:"已有變更"}).waitFor();
    await b.locator("#dispatch-cancel").click();
    await b.locator("#parts-refresh").click();
    await b.locator(".issued-total").filter({hasText:"3 PCS"}).waitFor();
    await b.locator("#demand-filter").selectOption("recorded");
    await b.locator("#parts-rows summary").click();
    await b.locator(".dispatch-panel button").click();
    await save(b,"5");
    await b.locator("#dispatch-message").filter({hasText:"5 PCS"}).waitFor();
    assert.match(await b.locator(".issued-total").innerText(),/5 PCS/);
    await b.locator(".dispatch-panel button").click();
    await save(b,"0");
    await b.locator("#dispatch-feedback").filter({hasText:"說明"}).waitFor();
    await save(b,"0","隨件供應 <b>");
    await b.locator("#dispatch-message").filter({hasText:"0 PCS"}).waitFor();
    assert.equal(await b.locator(".dispatch-history p").count(),3);
    assert.match(await b.locator(".dispatch-history").innerText(),/隨件供應 <b>/);
    assert.equal(await b.locator(".dispatch-history b").count(),0);
    assert.equal(await b.locator(".bom-total strong").innerText(),formatted(table.rows));
    await b.locator(".dispatch-history").scrollIntoViewIfNeeded();
    await take(mobile,"mobile-history");
    for(const width of [320,390,680,720,851,990,1366]){
      await mobile.setViewportSize({width,height:790});
      assert.ok(await b.locator("#machine-parts").evaluate(el=>el.scrollWidth<=el.clientWidth && document.body.scrollWidth<=innerWidth),String(width));
    }
    await a.locator("#parts-refresh").click();
    await a.locator(".issued-total").filter({hasText:"0 PCS"}).waitFor();
    assert.ok(await mobile.evaluate(()=>[localStorage,sessionStorage].every(s=>!JSON.stringify(s).includes("隨件供應"))));
    await pc.close();await mobile.close();
    console.log("PASS protected holds and dispatch entry, cumulative corrections, explicit zero, two devices, stale edits, responsive layout");
  }
  async function checkParts(page,f,tag){
    const [one,two]=svc.records.生產計劃表.slice(1,3).map(r=>r[0]);
    const data=svc.records.料件資料庫.slice(1);
    const [number,,,,,order,,code,track,unit]=data[0];
    const forCode=data.filter(r=>r[7]===code);
    const forTrack=forCode.filter(r=>r[8]===track);
    const forPart=forTrack.filter(r=>r[0]===number && r[9]===unit);
    // Private test projection has an agreed shared preview. The default
    // synthetic plan must not inherit it, even with only one fabrication.
    const another=data.find(r=>r[7]!==code);
    const override=another?.[7]||code;
    const forOverride=data.filter(r=>r[7]===override);
    const go=name=>f.getByRole("button",{name,exact:true}).click();
    const back=()=>f.locator("#back-to-machines").click();
    async function checkEquipment(){
      await back();
      await f.locator("#machine-search").fill("");
      const buttons=f.locator("#equipment-filter button");
      await buttons.filter({hasText:"設備 41 台"}).click();
      assert.equal(await f.locator(".machine-link").count(),41);
      await buttons.filter({hasText:"流用 6 台"}).click();
      assert.equal(await f.locator(".machine-link").count(),6);
      await f.locator(".machine-link").first().click();
      assert.match(await f.locator("#parts-state").innerText(),/無設備需求/);
      assert.ok(await f.locator("#parts-results").isHidden());
      assert.equal(await f.locator("#parts-rows details").count(),0);
      await back();
      await buttons.first().click();
      await f.locator("#demand-import summary").click();
      const input=f.locator("#demand-input"), apply=f.locator("#demand-apply");
      const row=[one,code,number,track,unit,"13","試算圖 <b>"].join("\t");
      await input.fill(row);
      await apply.click();
      await f.locator("#demand-feedback").filter({hasText:"已套用 1 筆"}).waitFor();
      await input.fill(row+"\n"+row);
      await apply.click();
      await f.locator("#demand-feedback").filter({hasText:"整批未套用"}).waitFor();
      await go(one);
      await f.locator("#demand-status").filter({hasText:"含本頁試算 1 組"}).waitFor();
      assert.equal(await f.locator("#demand-filter").inputValue(),"provided");
      await f.locator("#parts-search").fill(number+" "+track);
      const note=f.locator("#parts-rows .part-demand").filter({hasText:"試算圖"});
      assert.match(await note.innerText(),/13 PCS／台/);
      assert.match(await note.innerText(),/試算圖 <b>/);
      await f.locator("#parts-search").fill(order);
      assert.match(await note.innerText(),/13 PCS／台/);
      await f.locator("#parts-search").fill("");
      await f.locator("#demand-filter").selectOption("excluded");
      assert.match(await f.locator("#parts-count").innerText(),/8 個料號 · 33 筆/);
      await back();
      await go(two);
      await f.locator("#demand-status").filter({hasText:/單機用量小計|現有圖紙小計/}).waitFor();
      assert.doesNotMatch(await f.locator("#demand-status").innerText(),/本頁試算/);
      await f.locator("#demand-filter").selectOption("");
      await back();
      await f.locator("#demand-clear").click();
      await f.locator("#demand-import summary").click();
      await f.locator("#machine-search").fill(one.toLowerCase());
      await go(one);
      await f.locator("#demand-status").filter({hasText:/單機用量小計|現有圖紙小計/}).waitFor();
      assert.doesNotMatch(await f.locator("#demand-status").innerText(),/本頁試算/);
      await f.locator("#demand-filter").selectOption("");
      assert.ok(await page.evaluate(()=>[localStorage,sessionStorage].every(s=>!JSON.stringify(s).includes("試算圖"))));
    }
    const count=async rows=>{
      const msg=new Set(rows.map(r=>r[0])).size+" 個料號 · "+rows.length+" 筆採購明細";
      await f.locator("#parts-count").filter({hasText:msg}).waitFor();
    };
    assert.match(await f.locator("#warehouse-version").innerText(),/前端 0\.8\.5/);
    assert.equal(await f.locator("#warehouse-compatibility").innerText(),"✓ 一致");
    async function checkDefault(){
      if (another) {
        await f.locator("#parts-state").filter({hasText:"共用料件"}).waitFor();
        await f.locator("#demand-filter").selectOption("");
        await count(forCode);
        assert.equal(await f.locator("#parts-fab").inputValue(),code);
        assert.equal(forCode.length,598);
        assert.equal(new Set(forCode.map(r=>r[0])).size,339);
      } else {
        await f.locator("#parts-state").filter({hasText:"待確認"}).waitFor();
        assert.ok(await f.locator("#parts-results").isHidden());
        assert.equal(await f.locator("#parts-rows details").count(),0);
      }
      assert.ok(await f.locator("#parts-clear").isHidden());
    }
    await checkDefault();
    if (another) await checkEquipment();
    await take(page,tag+"-default");
    if (!another) await f.locator("#parts-fab").selectOption(code);
    await count(forCode);
    assert.equal(await f.locator("#parts-rows details").count(),25);
    await f.locator("#parts-next").click();
    assert.match(await f.locator("#parts-page").innerText(),/第 2／/);
    await f.locator("#parts-search").fill(number+" "+track);
    const detail=f.locator("#parts-rows details").first();
    assert.equal(await detail.locator("strong").first().innerText(),number);
    assert.match(await detail.locator(".parts-qty").innerText(),new RegExp("^"+forPart.reduce((n,r)=>n+r[10],0)+" "+(unit||"單位未填")));
    await detail.locator("summary").click();
    assert.equal(await detail.locator(".parts-line").count(),forPart.length);
    assert.ok((await detail.innerText()).includes(order));
    assert.equal(await f.locator("#parts-rows img").count(),0);
    assert.ok(await f.locator("#machine-parts").evaluate(el=>el.scrollWidth<=el.clientWidth && document.body.scrollWidth<=innerWidth));
    await take(page,tag+"-detail");
    await f.locator("#parts-search").fill("not-in-catalog-84932");
    assert.equal(await f.locator("#parts-rows details").count(),0);
    for (const key of new Set(data.map(r=>r[7]))) {
      if (key===code) continue;
      await f.locator("#parts-fab").selectOption(key);
      await count(data.filter(r=>r[7]===key));
    }
    if (another) await f.locator("#parts-fab").selectOption(override);
    await back();
    assert.equal(await f.locator("#machine-search").inputValue(),one.toLowerCase());
    await f.locator("#machine-search").fill(override);
    await f.locator("#machine-list-status").filter({hasText:"1／47"}).waitFor();
    await go(one);
    await count(forOverride);
    assert.equal(await f.locator("#parts-search").inputValue(),"");
    await take(page,tag+"-parts");
    await back();
    await f.locator("#machine-search").fill("");
    await go(two);
    await checkDefault();
    await back();
    await f.locator("#link-import summary").click();
    const apply=async(text,expected)=>{
      await f.locator("#link-input").fill(text);
      await f.locator("#link-apply").click();
      await f.locator("#link-feedback").filter({hasText:expected}).waitFor();
    };
    const pair=[two,code,track].join("\t");
    await apply(pair+"\n"+one+"\tinvalid","查無此製番");
    await apply(pair+"9","追番與製番不符");
    await apply(pair+"\n"+two+"\t"+code,"不能同時指定");
    assert.equal(await f.locator(".link-badge").count(),1);
    if (another) {
      const pairs=svc.records.生產計劃表.slice(1).map(([name])=>name+"\t"+(name===two?code:"")+"\t");
      await apply([...pairs,two+"\t"+another[7]+"\t"].join("\n"),"已試配 1 台");
      await go(two);
      await count(data.filter(r=>[code,another[7]].includes(r[7])));
      await back();
    }
    await apply(["機番\t製番\t追番",one+"\t\t",pair,pair].join("\r\n"),"已試配 1 台");
    await f.locator("#link-import summary").click();
    await go(two);
    await count(forTrack);
    assert.ok(await f.locator("#parts-fab").isDisabled());
    await f.locator("#parts-clear").click();
    await checkDefault();
    await back();
    await go(one);
    await count(forOverride);
    env.movedTab=true;
    await f.locator("#parts-refresh").click();
    await f.locator("#parts-state").filter({hasText:"分頁或欄位"}).waitFor();
    assert.equal(await f.locator("#parts-rows details").count(),0);
    env.movedTab=false;
    await f.locator("#parts-refresh").click();
    await count(forOverride);
    await f.locator("#warehouse-menu").click();
    await f.locator("#show-machines").click();
    await f.locator(".link-badge").filter({hasText:override}).first().waitFor();
    await go(one);
    await count(forOverride);
    await f.locator("#parts-clear").click();
    await checkDefault();
    assert.ok(await page.evaluate(code=>[localStorage,sessionStorage].every(s=>!JSON.stringify(s).includes(code)),code));
    console.log("PASS",tag,"machine link isolation, tracking, order sums, batch validation and retry");
  }
  async function open(page){
    assert.match(await page.title(),/Concept 版 0\.8\.5/);
    assert.match(await page.locator("#shell .badge").innerText(),/Concept 版 0\.8\.5/);
    await page.click("#enter");
    const f=page.frameLocator("#module iframe");
    await f.locator("#machine-search").waitFor();
    assert.equal(await f.locator("#warehouse-backend").innerText(),"後端 0.8.5");
    assert.equal(await f.locator(".beta-tag").innerText(),"Concept 版");
    assert.equal(await f.locator("#show-inventory").textContent(),"料件資料庫");
    assert.ok(await f.locator("#authorization-message").isHidden());
    const tag=page.viewportSize().width<600?"mobile":"pc";
    const sample=svc.records.生產計劃表[1];
    await f.locator("#machine-list-status").filter({hasText:"47／47"}).waitFor();
    await take(page,tag+"-plan");
    await f.locator("#machine-search").fill(sample[0].toLowerCase());
    await f.getByRole("button",{name:sample[0],exact:true}).click();
    assert.equal(await f.locator("#resume-model").innerText(),sample[1]);
    assert.equal(await f.locator("#resume-start").innerText(),"2026-10-03");
    assert.equal(await f.locator("#resume-delivery").innerText(),"2026-11-06");
    assert.equal(await f.locator("#ship-form,#show-intake,#report-from-resume").count(),0);
    await checkParts(page,f,tag);
    await f.locator("#back-to-machines").click();
    await f.locator("#warehouse-menu").click();
    await f.locator("#show-inventory").click();
    await f.locator("#inventory-status").filter({hasText:/947 筆採購明細 · 422 個料號/}).waitFor();
    assert.equal(await f.locator("#inventory-rows tr").count(),25);
    assert.equal(await f.locator("#inventory-rows img").count(),0);
    assert.ok(await f.locator("#inventory-view").evaluate(el=>el.scrollWidth<=innerWidth));
    await take(page,tag+"-catalog");
    await f.locator("#inventory-next").click();
    assert.match(await f.locator("#inventory-page").innerText(),/第 2／38 頁/);
    await f.locator("#inventory-prev").click();
    const part=svc.records.料件資料庫[1];
    await f.locator("#inventory-category").selectOption(part[2]);
    await f.locator("#inventory-search").fill(part[0]+" "+part[8]);
    const row=f.locator("#inventory-rows tr").first();
    assert.ok((await row.innerText()).includes(part[8]));
    assert.ok((await row.innerText()).includes(part[5]));
    assert.ok((await row.innerText()).includes(part[9]||"單位未填"));
    assert.equal(await f.locator("#inventory-rows img").count(),0);
    await f.locator("#inventory-search").fill("no-such-item-582");
    await f.locator("#inventory-rows .empty").waitFor();
    await f.locator("#inventory-search").fill("");
    env.movedTab=true;
    await f.locator("#inventory-refresh").click();
    await f.locator("#inventory-status").filter({hasText:"分頁或欄位"}).waitFor();
    assert.equal(await f.locator("#inventory-rows [data-label]").count(),0);
    env.movedTab=false;
    await f.locator("#inventory-refresh").click();
    await f.locator("#inventory-status").filter({hasText:"947 筆"}).waitFor();
    assert.ok(await page.evaluate(name=>[localStorage,sessionStorage].every(s=>!JSON.stringify(s).includes(name)),part[5]));
    console.log("PASS",tag,"plan dates, lookup, copy ACL, catalog search, pagination, stale row removal");
    await f.locator("#warehouse-menu").click();
    await f.locator("#show-issues").click();
    return f;
  }
  async function gallery(page,f,scope,tag){
    const button=f.locator("#issue-"+scope+"-list .issue-cloud-open").first();
    await button.click();
    const dialog=f.locator("#issue-cloud-photos");
    const photo=dialog.locator("img");
    await photo.waitFor();
    await photo.evaluate(img=>img.decode());
    assert.ok((await photo.getAttribute("src")).startsWith("data:image/jpeg;base64,"));
    assert.equal(await dialog.locator("a").count(),0);
    assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await take(page,tag+"-preview");
    await dialog.getByRole("button",{name:"下一張"}).click();
    await dialog.locator(".issue-cloud-position").filter({hasText:"2 / 2"}).waitFor();
    await dialog.getByRole("button",{name:"放大"}).click();
    assert.ok(await dialog.locator(".zoomed").count());
    await dialog.locator("#issue-cloud-close").click();
    await photo.waitFor({state:"detached"});
  }
  async function report(f,text){
    await f.locator("#issue-machine").fill("BETA-M02");
    await f.locator("#issue-type").selectOption({label:"部品NG"});
    await f.locator("#issue-description").fill(text);
    await f.locator("#issue-submit").click();
    await f.locator("#issue-report-status").filter({hasText:/WH-\d{6}/}).waitFor();
  }
  try{
    const pc=await pageAt(1366,830);
    await pc.goto(url+"warehouse.html");
    await pc.locator("#authorization-message").waitFor();
    assert.equal(actions.length,0);
    await pc.goto(url+"?role=MANAGER&endpoint=https://evil.test");
    await take(pc,"login");
    assert.ok(await pc.locator("#reuse").isHidden());
    await pc.fill("#account","demo");await pc.fill("#password",fakePassword);
    await pc.click("#submit");
    await pc.waitForSelector("#enter");
    assert.equal(await pc.inputValue("#password"),"");
    assert.ok(await pc.evaluate(([k,t,p])=>!localStorage.length && sessionStorage.length===1 &&
      JSON.parse(sessionStorage.getItem(k)).token===t && !JSON.stringify(sessionStorage).includes(p),[tabKey,token,fakePassword]));
    assert.match(await pc.innerText("#timing"),/DS 登入 [\d.]+ 秒 · 權限與機台清單 [\d.]+ 秒/);
    assert.match(await pc.innerText("#role"),/OPERATOR/);
    let f=await open(pc);
    assert.ok(await f.locator("#issue-tab-review").isHidden());
    await report(f,"測試刮傷 <img src=x>");
    await f.locator("#issue-tab-records").click();
    await f.locator("#issue-record-list").getByText("測試刮傷 <img src=x>",{exact:true}).waitFor();
    await f.locator("#issue-record-list .issue-photo-count").filter({hasText:"尚未掃描"}).waitFor();
    assert.equal(await f.locator("#issue-cloud-pair").count(),0);
    svc.publish();
    await f.locator(".issue-refresh[data-scope=records]").click();
    await f.locator("#issue-list-scan").filter({hasText:"符合部品NG單 2 張"}).waitFor();
    await f.locator("#issue-record-list .issue-cloud-open").scrollIntoViewIfNeeded();
    await gallery(pc,f,"record","pc");
    svc.publish([]);
    await f.locator("#issue-record-list .issue-cloud-open").click();
    await f.locator("#issue-cloud-status").filter({hasText:"狀態已變更"}).waitFor();
    await f.locator("#issue-cloud-close").click();
    await f.locator(".issue-refresh[data-scope=records]").click();
    await f.locator("#issue-record-list .issue-photo-count").filter({hasText:"0 張"}).waitFor();
    svc.publish();
    await f.locator(".issue-refresh[data-scope=records]").click();
    await f.locator("#issue-record-list .issue-cloud-open").waitFor();
    console.log("PASS pre-scan vs zero, authenticated previews, stale snapshot, zoom and cleanup");
    await take(pc,"operator");
    await f.locator("#return-to-portal").click();
    await pc.click("#exit");
    assert.ok(!await pc.locator("#module iframe").count());
    assert.ok(!await pc.evaluate(t=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(t)),token));
    console.log("PASS direct gate, DS-only credentials, operator report and logout");
    const phone=await pageAt(390,844);
    env.role="MANAGER";
    await reuse(phone);
    await phone.waitForSelector("#enter");
    assert.ok(await phone.evaluate(([k,t])=>!sessionStorage.getItem(k).includes(t),[tabKey,token]));
    await take(phone,"manager");
    f=await open(phone);
    await f.locator("#issue-tab-review").click();
    await f.locator("#issue-review-list .primary-btn").first().waitFor();
    assert.equal(await f.locator("body").evaluate(el=>el.scrollWidth<=innerWidth),true);
    await take(phone,"review");
    await gallery(phone,f,"review","phone");
    await f.locator("#issue-review-list .primary-btn").first().click();
    await f.locator("#issue-review-status").filter({hasText:"已核准"}).waitFor();
    assert.equal(post({action:"list"}).items[0].status,"approved");
    assert.equal(loginCount,1);
    await f.locator("#issue-tab-records").click();
    await f.locator("#issue-record-list .issue-cloud-open").waitFor();
    await f.locator("#issue-record-list .issue-state").filter({hasText:"已核准"}).waitFor();
    await take(phone,"phone-record");
    env.enabled=false;
    await f.locator("#issue-record-list .issue-cloud-open").click();
    await phone.waitForSelector("#status.error");
    assert.match(await phone.innerText("#status"),/Y 欄/);
    assert.equal(await phone.locator("#module iframe").count(),0);
    assert.equal(await phone.evaluate(k=>sessionStorage.getItem(k),tabKey),null);
    assert.equal(await phone.evaluate(k=>localStorage.getItem(k),sessionKey),token);
    console.log("PASS phone reuse, shared review, immediate access check on refresh and revocation");
    env.enabled=true;env.role="";
    await phone.click("#reuse");
    await phone.locator("#status.error").filter({hasText:"Z 欄"}).waitFor();
    env.role="MANAGER";badVersion=true;
    await phone.click("#reuse");
    await phone.locator("#status.error").filter({hasText:"版本"}).waitFor();
    badVersion=false;
    let release;
    late=new Promise(r=>{release=r});
    const called=new Promise(r=>{check=r});
    await phone.click("#reuse");await called;
    await phone.click("#cancel");release();
    late=null;
    await phone.waitForTimeout(150);
    assert.ok(await phone.locator("#enter").isHidden());
    await phone.click("#reuse");await phone.waitForSelector("#enter");
    env.role="OPERATOR";
    await phone.click("#enter");
    await phone.locator("#status.error").filter({hasText:"變動"}).waitFor();
    await phone.click("#reuse");await phone.waitForSelector("#enter");
    await phone.click("#exit");
    assert.equal(await phone.evaluate(k=>localStorage.getItem(k),sessionKey),token);
    env.role="MANAGER";
    await phone.click("#reuse");await phone.waitForSelector("#enter");
    f=await open(phone);
    await report(f,"測試單退回");
    await f.locator("#issue-tab-review").click();
    await f.locator("#issue-review-list").getByRole("button",{name:"退回",exact:true}).click();
    await f.locator("#issue-review-status").filter({hasText:"已退回"}).waitFor();
    assert.equal(post({action:"list"}).items[0].status,"returned");
    await phone.evaluate(k=>{localStorage.removeItem(k);window.dispatchEvent(new StorageEvent("storage",{key:k}));},sessionKey);
    await phone.waitForSelector("#status.error");
    assert.equal(await phone.locator("#module iframe").count(),0);
    assert.ok(actions.every(a=>["access","preview","list","review","report","plan","catalog"].includes(a)));
    assert.ok(actions.filter(a=>a==="preview").length>=4);
    assert.deepEqual(errors,[]);
    console.log("PASS missing role, incorrect version, cancelled session, downgrade and retention of DS login");
    env.role="OPERATOR";
    const ui=await pageAt(390,844);
    async function signin() {
      await ui.fill("#account","demo");await ui.fill("#password",fakePassword);
      await ui.click("#submit");await ui.waitForSelector("#enter");
    }
    async function switchTo(name) {
      await f.locator("#warehouse-menu").click();
      await f.locator("#show-"+name).click();
    }
    const resume=ms=>ui.evaluate(ms=>{
      const now=Date.now;
      Date.now=()=>now()+ms;
      dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));
      dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
      document.dispatchEvent(new Event("visibilitychange"));
      dispatchEvent(new Event("online"));
    },ms);
    const before=actions.length;
    await ui.goto(url);
    let releaseCatalog;
    blockCatalog=new Promise(resolve=>{releaseCatalog=resolve;});
    const requested=ui.waitForRequest(r=>r.url()===testEndpoint && r.postDataJSON().action==="catalog");
    await signin();
    await requested;
    assert.deepEqual(actions.slice(before).sort(),["catalog","plan"]);
    const logins=loginCount;
    await ui.click("#enter");
    f=ui.frameLocator("#module iframe");
    await f.locator("#machine-list-status").filter({hasText:"47／47"}).waitFor();
    await ui.waitForFunction(()=>document.getElementById("timing").textContent.includes("進入倉儲到機台顯示"));
    await f.locator(".machine-link").first().click();
    await f.locator("#parts-state").filter({hasText:"正在讀取"}).waitFor();
    await f.locator("#back-to-machines").click();
    await f.locator("#machine-search").fill("abc");
    await switchTo("inventory");
    await f.locator("#inventory-status").filter({hasText:"正在讀取"}).waitFor();
    assert.doesNotMatch(await ui.textContent("#timing"),/點選料件/);
    blockCatalog=null;
    releaseCatalog();
    await f.locator("#inventory-status").filter({hasText:"947 筆"}).waitFor();
    await ui.waitForFunction(()=>document.getElementById("timing").textContent.includes("點選料件到可查詢"));
    const firstTiming=await ui.textContent("#timing");
    assert.match(firstTiming,/從登入到料件可查詢 [\d.]+ 秒（含操作及停留）/);
    await f.locator("#inventory-next").click();
    await resume(0);
    await switchTo("machines");
    assert.equal(await f.locator("#parts-fab option,#parts-rows details").count(),0);
    assert.equal(await f.locator("#machine-search").inputValue(),"abc");
    await switchTo("inventory");
    await f.locator("#return-to-portal").click();
    assert.equal(await ui.textContent("#timing"),firstTiming);
    await ui.click("#enter");
    await f.locator("#inventory-page").filter({hasText:"第 2／38 頁"}).waitFor();
    assert.deepEqual(actions.slice(before).sort(),["catalog","list","plan"]);
    console.log("PASS one plan/list/catalog, no duplicate enter, background, view or portal requests");
    await switchTo("issues");
    await f.locator("#issue-description").fill("未提交測試");
    failNext="access";
    await resume(61000);
    await ui.locator("#status.error").filter({hasText:"已保留"}).waitFor();
    assert.equal(actions.slice(before).filter(a=>a==="access").length,1);
    await ui.click("#enter");
    await f.locator("#issue-description").waitFor();
    assert.equal(await f.locator("#issue-description").inputValue(),"未提交測試");
    assert.equal(loginCount,logins);
    await switchTo("inventory");
    failNext="catalog";
    await f.locator("#inventory-refresh").click();
    await f.locator("#inventory-status").filter({hasText:"重試"}).waitFor();
    await f.locator("#inventory-refresh").click();
    await f.locator("#inventory-status").filter({hasText:"947 筆"}).waitFor();
    assert.equal(actions.slice(before).filter(a=>a==="catalog").length,3);
    await resume(301000);
    await switchTo("machines");
    await f.locator("#refresh-machines:enabled").waitFor();
    assert.equal(actions.slice(before).filter(a=>a==="plan").length,2);
    console.log("PASS single foreground check, transient retry keeps draft, manual bypass and five-minute expiry");
    failNext="plan";
    await ui.reload();
    await ui.locator("#restore:enabled").waitFor();
    assert.equal(await ui.locator("#module iframe").count(),0);
    await ui.click("#restore");
    await f.locator("#machine-list-status").filter({hasText:"47／47"}).waitFor();
    await ui.reload();
    await f.locator("#machine-list-status").filter({hasText:"47／47"}).waitFor();
    assert.equal(loginCount,logins);
    env.enabled=false;
    await resume(61000);
    await ui.locator("#status.error").filter({hasText:"Y 欄"}).waitFor();
    assert.equal(await ui.evaluate(k=>sessionStorage.getItem(k),tabKey),null);
    assert.equal(await ui.locator("#module iframe").count(),0);
    env.enabled=true;
    await ui.reload();
    await ui.waitForSelector("#submit:enabled");
    assert.ok(await ui.locator("#enter").isHidden());
    console.log("PASS reload re-verifies without a password, retry after outage, revocation clears state");
    expiresAt=new Date(Date.now()+8*3600000+90000).toISOString().slice(0,19).replace("T"," ");
    await signin();
    await resume(100000);
    await ui.locator("#status.error").filter({hasText:"失效"}).waitFor();
    expiresAt=null;
    useRpc=true;
    await ui.addInitScript(()=>addEventListener("message",event=>{
      if (event.data?.type==="READY" && event.origin==="https://script.googleusercontent.com") window.rpcReady=true;
    }));
    const count=loginCount;
    await ui.reload();
    await ui.waitForFunction(()=>window.rpcReady);
    await signin();
    assert.equal(loginCount,count);
    await ui.click("#exit");
    await ui.reload();
    assert.equal(await ui.evaluate(k=>sessionStorage.getItem(k),tabKey),null);
    await signin();
    await ui.evaluate(k=>sessionStorage.removeItem(k),tabKey);
    await resume(0);
    await ui.locator("#status.error").filter({hasText:"變動"}).waitFor();
    assert.ok(await ui.locator("#enter").isHidden());
    console.log("PASS expiry on resume, workstation RPC without credential replay, explicit exit");
    let releasePlan;
    blockPlan=new Promise(resolve=>{releasePlan=resolve;});
    const early=ui.waitForResponse(r=>r.url()===testEndpoint && r.request().postDataJSON().action==="catalog");
    await ui.fill("#account","demo");await ui.fill("#password",fakePassword);
    await ui.click("#submit");
    await (await early).finished();
    assert.ok(await ui.locator("#enter").isHidden());
    assert.equal(await ui.locator("#module iframe").count(),0);
    assert.equal(await ui.evaluate(k=>sessionStorage.getItem(k),tabKey),null);
    env.enabled=false;
    releasePlan();
    blockPlan=null;
    await ui.locator("#status.error").filter({hasText:"Y 欄"}).waitFor();
    assert.equal(await ui.locator("#module iframe").count(),0);
    env.enabled=true;
    await ui.evaluate(()=>Object.defineProperty(navigator,"connection",{value:{saveData:true}}));
    const saved=actions.length;
    await signin();
    await ui.click("#enter");
    await f.locator("#machine-list-status").filter({hasText:"47／47"}).waitFor();
    assert.equal(actions.slice(saved).includes("catalog"),false);
    await switchTo("inventory");
    await f.locator("#inventory-status").filter({hasText:"947 筆"}).waitFor();
    assert.equal(actions.slice(saved).filter(a=>a==="catalog").length,1);
    console.log("PASS parallel reads, visible timings, early result stays gated, save-data on demand");
    await checkDispatch();
    assert.deepEqual(errors,[]);
    console.log("PASS all HTTP requests intercepted, no online services used");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
