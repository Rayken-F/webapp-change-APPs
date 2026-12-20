"use strict";
// Use a private in-memory service only. Optional pinned native copy stays outside Git.
const assert=require("node:assert/strict");
const path=require("node:path"),fs=require("node:fs");
const {chromium}=require("playwright");
const {service}=require("../../DS-Backend-Private/DS-Portal/DafuWarehouse/Portal080/field091/service.cjs");
const root=path.resolve(process.env.DAFU_ROOT||path.join(__dirname,".."));
const production=process.env.DS_WAREHOUSE_PROD==="1";
const origin="https://warehouse.test",dir=production?"ds-app/":"ds-app-warehouse-rc/",url=origin+"/"+dir;
const assets=dir+(production?"warehouse-091/":"");
const copy=process.env.DAFU_COPY?JSON.parse(fs.readFileSync(process.env.DAFU_COPY,"utf8")):undefined;
const backend=service({},copy);
const {post,env,token}=backend;
const plan=post({action:"plan"}).machines;
const machine=plan.find(m=>m.model==="1482").machine;
const reused=plan.find(m=>m.model==="流用").machine;
const items=post({action:"catalog"}).items;
const part=items.find(p=>p.partNumber===post({action:"catalog"}).equipment.models["1482"].rows.find(r=>r[3]===81&&!r[5])[0]);
const opening=items.filter(p=>p.partNumber===part.partNumber&&p.unit===part.unit)
  .reduce((sum,p)=>sum+p.quantity,0);
// Only the offline fixture uses a different catalog. Pin its own expected
// opening in the intercepted response, leaving the published asset intact.
const totals=new Map();
if(!copy)for(const p of items){
  const key=p.partNumber+"|"+p.unit;
  totals.set(key,(totals.get(key)||0)+p.quantity);
}
const fixtureDigest=require("node:crypto").createHash("sha256").update(JSON.stringify([...totals])).digest("hex");
const format=n=>n.toLocaleString("zh-TW");
const src=fs.readFileSync(path.join(root,assets,"warehouse.js"),"utf8");
const endpoint="https://script.google.com/macros/s/"+src.match(/const DEPLOYMENT = "(AKfy[\w-]+)"/)[1]+"/exec";
const errors=[];
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
 const shot=async(page,name)=>{
   if(process.env.DAFU_PREVIEWS)await page.screenshot({path:path.join(process.env.DAFU_PREVIEWS,name+".png")});
 };
 let pc,mobile,holdPlan,planReads=0;
 const batches=[];
 let checks=0;
 let accessFails=false, loginCalls=0, flag, spoof=false;
 try{
 async function visit(width,height){
   const page=await browser.newPage({viewport:{width,height},serviceWorkers:"block"});
   page.setDefaultTimeout(4800);
   page.on("console",msg=>{if(msg.type()==="error"&&!msg.text().includes("Failed to load resource"))console.error(msg.text().slice(0,180));});
   page.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
   await page.route("**/*",async route=>{
     const request=route.request(),u=new URL(request.url());
     if(u.origin===origin){
       const file=u.pathname.slice(1).replace(/\/$/,"/index.html");
       assert.ok((production&&(file.startsWith(dir)||file.startsWith("ds-app-grinding-recovery-rc/")))||[dir+"index.html",dir+"warehouse.js",dir+"warehouse.html",dir+"rc.css",dir+"app.js","ds-app/icons/icon-192.png","ds-app/shell-ux.js","ds-app/shell-ux.css","ds-app/app.css","ds-app/rt-schedule-board.js","ds-app/rt-schedule-model.js","ds-app/rt-schedule-board.css","ds-app/config.js","ds-app/auth-bridge.js","ds-app/auth-transport.js"].includes(file),file);
       if(!copy && file===assets+"warehouse.html"){
         const body=fs.readFileSync(path.join(root,file),"utf8").replace(/digest!=="[a-f0-9]{64}"/,'digest!=="'+fixtureDigest+'"');
         return route.fulfill({contentType:"text/html",body});
       }
       return route.fulfill({path:path.join(root,file)});
     }
     if(request.method()==="GET" && u.searchParams.get("api")==="workstation_bridge")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
     const body=request.postDataJSON();
     if(body.api){
       assert.ok(request.url()!==endpoint && u.hostname==="script.google.com");
       assert.ok(["workstation_login","workstation_bootstrap","workstation_home_data"].includes(body.api));
       if(body.api==="workstation_login"){assert.equal(body.user_id,"DEMO");loginCalls++;}
       else assert.equal(body.session_token,token);
       if(body.api==="workstation_home_data")return route.fulfill({json:{ok:true,priorities:[],rtMaster:[]}});
       return route.fulfill({json:{ok:true,user:{account:"DEMO",displayName:"測試人員",role:"USER"},sessionToken:token,
         permissions:{home_enabled:width===1440,production_priority_edit_enabled:true,dafu_warehouse_enabled:flag},
         expiresAt:new Date(Date.now()+86400000).toISOString().slice(0,19).replace("T"," ")}});
     }
     assert.equal(request.url(),endpoint);
     assert.ok(!("password" in body));
     assert.equal(body.session_token,token);assert.equal(body.version,"0.9.1");
     if(body.action==="access"){
       checks++;
       if(accessFails || !await page.evaluate(()=>navigator.onLine))return route.abort("internetdisconnected");
     }
     if(body.action==="receive")batches.push(body.rows.length);
     if(body.action==="plan"){
       planReads++;
       if(await holdPlan==="fail")return route.fulfill({status:503,body:""});
     }
     if(["move","receive","review","report"].includes(body.action))assert.equal(body.account,"DEMO");
     const data=post(body);if(spoof&&data.user)data.user.account="WRONG";
     if(!data.ok)console.log("service error",body.action,data.code);
     return route.fulfill({json:data});
   });
   await page.goto(url);
   if(width===1440){
     await shot(page,"login");
     const before=planReads;
     await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fake-only");
     await page.uncheck("#rememberLogin");await page.click("#loginBtn");await page.waitForSelector("#navMore");
     assert.equal(planReads,before);assert.equal(await page.locator("#addPriorityBtn").isHidden(),!production);
     await page.click("#navMore");
   }else{
     await page.evaluate(t=>localStorage.setItem("ds_iqcc_session_v2",t),token);
     await page.reload();if(!production)await page.click("#reuseDS");
   }
   await page.waitForSelector("#openField:enabled");
   await page.waitForTimeout(260);
   await shot(page,"more"+width);
   assert.equal(await page.locator("#openField strong").innerText(),"鼎世倉儲管理");
   if(production){
     assert.match(await page.locator("#openField").innerText(),/RC 測試帳/);
     assert.ok(await page.locator("#moreGrid.no-other-tools").isHidden());
   }
   assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
   await page.click("#openField");
   const f=page.frameLocator("#moduleFrameHost iframe"),l=s=>f.locator(s);
   await l(".machine-link").first().waitFor();
   assert.match(await l("h1").first().textContent(),/鼎世倉儲管理/);
   if(production){
     assert.match(await l("h1").first().textContent(),/RC 測試帳/);
     await page.waitForTimeout(270);
     const menuRect=await l("#warehouse-menu").boundingBox(),navRect=await page.locator("#appShell .bottom-nav").boundingBox();
     assert.ok(menuRect.y+menuRect.height<=navRect.y,JSON.stringify({menuRect,navRect}));
     await shot(page,"station"+width);
   }
   const menu=async view=>{await l("#warehouse-menu").click();await l("#show-"+view).click();};
   const pick=async id=>{await l("#machine-search").fill(id);await f.getByRole("button",{name:id,exact:true}).click();};
   const fits=async()=>assert.ok(await l("body").evaluate(x=>x.scrollWidth<=innerWidth+1));
   return {page,f,l,menu,pick,fits};
 }
 const a=pc=await visit(1440,960),b=mobile=await visit(390,844);
 const ship=async(client,kind,pallet)=>{
   await client.l("#ship-"+kind).click();
   await client.l("#ship-pallet").fill(pallet);
   await client.l("#ship-boxes").fill(pallet+"-B1,"+pallet+"-B2");
   await client.l("#ship-save").click();
   await client.l("#resume-"+kind+"-orders").filter({hasText:pallet}).waitFor();
 };
 // More → warehouse → DS → warehouse keeps one frame and no second login.
 await a.fits();await b.fits();
 assert.equal(loginCalls,1);
 const startReads=planReads;
 await a.l("#machine-search").fill(machine);
 await a.l("#return-to-portal").click();
 await a.page.waitForSelector("#moreModule");
 await a.page.click("#navHome");await a.page.click("#navMore");await a.page.click("#openField");
 assert.equal(await a.l("#machine-search").inputValue(),machine);
 assert.equal(await a.page.locator("#moduleFrameHost iframe").count(),1);
 if(!production)assert.equal(await a.page.locator("#loginPassword").inputValue(),"");
 assert.equal(loginCalls,1);assert.equal(planReads,startReads);
 await a.l("#machine-search").fill("");
 assert.equal(await a.page.evaluate(()=>localStorage.getItem("ds_iqcc_session_v2")),null);
 assert.ok(await b.page.evaluate(()=>!localStorage.getItem("ds-integration-091-session")&&!sessionStorage.getItem("ds-integration-091-session")));
 assert.ok(await b.page.evaluate(()=>!location.href.includes("session_token")&&!document.querySelector("#moduleFrameHost iframe").src.includes("session_token")));
 console.log("PASS DS single login, session reuse, one module frame, no warehouse load at home, retained view");
 for(const device of [a,b])assert.ok(await device.l("#field-to-top").isHidden());
 assert.equal(await a.l(".machine-link").count(),plan.length);
 assert.ok(await a.l("#complete-pickup").isDisabled());
 await shot(a.page,"list");await shot(b.page,"list-phone");
 // A drawing that only needed a purchase cross-reference still shows its
 // original quantity, and remains excluded from stock movements.
 const reference=post({action:"catalog"}).equipment.models["1378"].rows
   .find(r=>r[3]===2 && r[4].endsWith("（規格對照待覆核）"));
 await a.pick(plan.find(m=>m.model==="1378").machine);
 await a.l("#parts-status").filter({hasText:"同料號"}).waitFor();
 await a.l("#field-part-search").fill(reference[0]);
 assert.equal(await a.l("#parts-rows .reference").innerText(),"不扣庫");
 assert.equal(await a.l("#parts-rows td:nth-child(2)").innerText(),"2");
 assert.doesNotMatch(await a.l("#parts-rows").textContent(),/待覆核/);
 assert.match(await a.l("#field-part-stats").innerText(),/2,145 PCS[\s\S]*1,176 PCS[\s\S]*35 項 \/ 969 PCS/);
 await a.l("#back-to-machines").click();
 await a.l("#machine-search").fill("");
 // While a single refresh is blocked, switch models and open a drawing.
 // The late response must update the selected machine without closing it.
 let release;
 const reads=planReads;
 holdPlan=new Promise(resolve=>release=resolve);
 await a.l("#refresh-machines").click();
 await a.pick(plan.find(m=>m.model==="1378").machine);
 await a.l("#parts-rows .pending").first().waitFor();
 await a.l("#back-to-machines").click();
 await a.pick(machine);
 await a.l("#field-part-search").fill(part.partNumber);
 await a.l("#parts-rows summary").click();
 assert.match(await a.l("#parts-rows").innerText(),/81\s+更新中/);
 assert.equal(planReads,reads+1);
 await shot(a.page,"parts-pending");
 release();
 await a.l("#parts-status").filter({hasText:"同料號"}).waitFor();
 assert.equal(await a.l("#resume-machine").innerText(),machine);
 assert.equal(await a.l("#parts-rows details[open]").count(),1);
 assert.equal(await a.l("#parts-rows td:nth-child(3)").innerText(),format(opening));
 holdPlan=new Promise(resolve=>release=resolve);
 await a.l("#refresh-resume").click();
 await a.l("#parts-rows .pending").waitFor();
 release("fail");
 await a.l("#parts-status").filter({hasText:"重試"}).waitFor();
 assert.match(await a.l("#parts-rows").innerText(),/81\s+待更新/);
 holdPlan=null;
 await a.l("#refresh-resume").click();
 await a.l("#parts-status").filter({hasText:"同料號"}).waitFor();
 assert.equal(await a.l("#parts-rows td:nth-child(3)").innerText(),format(opening));
 if(copy){
   // No physical counts yet. Compare the equipment and inventory views
   // across two sessions on the first Ready movement and its reversal.
   const compare=async qty=>{
     const expected=format(qty);
     await a.l("#parts-rows td:nth-child(3)").filter({hasText:expected}).waitFor();
     assert.equal(await a.l("#parts-rows td:nth-child(2)").innerText(),"81");
     await b.l("#inventory-refresh").click();
     await b.l("#inventory-status").filter({hasText:"符合 1 筆"}).waitFor();
     assert.equal(await b.l("#inventory-rows td:nth-child(5) strong").innerText(),expected);
   };
   await b.menu("inventory");
   await b.l("#inventory-rows strong").first().waitFor();
   await b.l("#inventory-search").fill(part.partNumber);
   await compare(opening);
   await ship(a,"equipment","P-00");await a.l("#ship-close").click();
   await compare(opening-81);
   await a.l("#ship-equipment").click();await a.l("#ship-cancel").click();
   await a.l("#ship-cancel-confirm").click();await a.l("#ship-close").click();
   await compare(opening);
   await b.l("#inventory-search").fill("");
   await b.menu("machines");
 }
 await a.l("#back-to-machines").click();
 await a.l("#machine-search").fill("");
 async function checkPinned(tabs,scrollTop=650){
   const layout=await tabs.evaluate((group,y)=>{
     window.scrollTo(0,y);
     const header=document.querySelector(".warehouse-header");
     const pinned=innerWidth<=720?document.getElementById("warehouse-menu"):header;
     const buttons=[...group.querySelectorAll("button")].filter(b=>b.offsetWidth);
     const rect=group.getBoundingClientRect();
     return {gap:rect.top-pinned.getBoundingClientRect().bottom,
       endPadding:rect.right-buttons.at(-1).getBoundingClientRect().right,
       fits:rect.left>=0&&rect.right<=innerWidth&&buttons.every(b=>b.offsetHeight>=44&&b.scrollWidth<=b.clientWidth+1),
       background:getComputedStyle(header.parentElement).backgroundImage,blur:getComputedStyle(header).backdropFilter};
   },scrollTop);
   assert.ok(Math.abs(layout.gap-8)<1,JSON.stringify(layout));
   assert.ok(Math.abs(layout.endPadding-5)<1);
   assert.ok(layout.fits);
   assert.equal(layout.background,"none");
   assert.match(layout.blur,/blur/);
 }
 async function checkColumns(table,tabs){
   const bar=await tabs.evaluate(el=>el.getBoundingClientRect().toJSON());
   const result=await table.evaluate(el=>{
     const head=el.tHead, row=el.tBodies[0].rows[1];
     const labels=[...row.cells].map(cell=>getComputedStyle(cell,"::before"));
     const rect=node=>node.getBoundingClientRect();
     if(innerWidth<=720)return {
       pinned:labels.every(s=>s.position==="sticky"&&s.content!=="none"),
       top:parseFloat(labels[0].top)
     };
     const aligned=[...head.rows[0].cells].every((th,i)=>{
       const h=rect(th),cell=rect(row.cells[i]);
       return Math.abs(h.left-cell.left)<1&&Math.abs(h.width-cell.width)<1&&
         document.elementFromPoint(h.left+h.width/2,h.top+h.height/2)===th;
     });
     return {top:rect(head).top,pinned:aligned&&getComputedStyle(head).position==="sticky"};
   });
   assert.ok(result.pinned);
   assert.ok(Math.abs(result.top-bar.y-bar.height-8)<1,JSON.stringify({bar,result}));
 }
 async function backToTop(device,keyboard=false){
   const button=device.f.getByRole("button",{name:"回到頂端",exact:true});
   await button.waitFor();
   const frame=await (await button.elementHandle()).ownerFrame();
   const reads=planReads;
   assert.ok(await button.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return getComputedStyle(el).position==="fixed"&&r.width>=44&&r.height>=44&&
       innerWidth-r.right<=32&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+22,r.y+22));
   }));
   if(keyboard)await button.press("Enter");else await button.click();
   await frame.waitForFunction(()=>window.scrollY===0);
   assert.ok(await device.l("#field-to-top").isHidden());
   if(keyboard)assert.equal(await frame.evaluate(()=>document.activeElement.id),"warehouse-menu");
   assert.equal(planReads,reads);
 }
 for(const device of [a,b]){
   await device.pick(machine);
   await device.l("#parts-rows summary").first().waitFor();
   const resume=device.l("#machine-resume .resume-tabs");
   assert.deepEqual(await resume.locator("button").allTextContents(),["設備 Parts 清單","異常單","設備日誌"]);
   await checkPinned(resume,1500);
   await checkColumns(device.l(".parts-table"),resume);
   await shot(device.page,device===a?"resume-pinned":"resume-pinned-phone");
   await backToTop(device);
   assert.equal(await device.l("#resume-machine").innerText(),machine);
   await checkPinned(resume,1500);
   for(const [tab,key] of [["issues",null],["log","ArrowRight"],["parts","Home"]]){
     if(key)await resume.locator('[aria-selected="true"]').press(key);
     else await device.l("#tab-"+tab).click();
     await device.l("#panel-"+tab).waitFor();
     const box=await resume.evaluate(group=>{
       const panel=group.parentNode.querySelector('[role="tabpanel"]:not([hidden])');
       const rect=group.getBoundingClientRect();
       return [rect.top-parseFloat(getComputedStyle(group).top),panel.getBoundingClientRect().top-rect.bottom];
     });
     assert.ok(Math.abs(box[0])<1&&Math.abs(box[1]-10)<1,tab+" offsets "+box);
   }
   await device.l("#back-to-machines").click();
   await device.l("#machine-search").fill("");
   await device.menu("issues");
   const issues=device.l("#issue-view .issue-tabs");
   await checkPinned(issues);
   for(const id of ["issue-tab-records","issue-tab-workbench"]){
     await device.l("#"+id).click();
     const gap=await issues.evaluate(el=>{
       const panel=el.parentNode.querySelector('[role="tabpanel"]:not([hidden])');
       return panel.getBoundingClientRect().top-el.getBoundingClientRect().bottom;
     });
     assert.ok(Math.abs(gap-10)<1,id+" panel gap "+gap);
   }
   await device.menu("inventory");
   await device.l("#inventory-rows strong").first().waitFor();
   const group=device.l("#inventory-view .field-switch");
   await checkPinned(group,1500);
   await checkColumns(device.l(".field-table"),group);
   for(const id of ["stock-count","stock-history","stock-view"]){
     await device.l("#"+id).click();
     const gap=await group.evaluate(el=>el.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().bottom);
     assert.ok(Math.abs(gap-10)<1,id+" panel gap "+gap);
     await checkPinned(group,1500);
     if(id!=="stock-history"||copy)await checkColumns(device.l(".field-table"),group);
     if(id==="stock-count"&&device===a){
       const offset=await device.l("#inventory-rows input").nth(10).evaluate(el=>{
         el.scrollIntoView({block:"start"});
         return el.getBoundingClientRect().top-el.closest("table").tHead.getBoundingClientRect().bottom;
       });
       assert.ok(Math.abs(offset-8)<1,"count input offset "+offset);
     }
     if(id==="stock-count"){
       const input=device.l("#inventory-rows input").nth(10);
       await input.fill("17");
       await checkPinned(group,1500);
       assert.ok(await device.l("#field-to-top").evaluate(el=>{
         const button=el.getBoundingClientRect(),bar=document.getElementById("count-bar").getBoundingClientRect();
         return button.left>=bar.right||button.bottom<=bar.top;
       }));
       await backToTop(device,device===a);
       assert.equal(await input.inputValue(),"17");
       assert.equal(await device.l("#stock-count").getAttribute("aria-pressed"),"true");
       await input.fill("");
       await checkPinned(group,1500);
     }
   }
   await device.menu("machines");
 }
 await a.menu("inventory");
 const search=a.l("#inventory-search"),rows=a.l("#inventory-rows");
 await rows.locator("strong").first().waitFor();
 const tabs=["庫存總覽","庫存盤點","盤點紀錄"];
 assert.deepEqual(await a.l("#inventory-view .field-switch button").allTextContents(),tabs);
 assert.equal(await a.l("#stock-purchase").count(),0);
 assert.doesNotMatch(await a.l("#inventory-view").innerText(),/採購|料件資料庫/);
 assert.match(await a.page.title(),production?/^鼎世工作台$/:/鼎世倉儲管理整合測試 0\.9\.1/);
 assert.deepEqual(await a.l("#stock-head th").allTextContents(),
   ["料件編號／品名規格","大類／類型與規格分組","製番／追番","專案名稱","剩餘庫存","未出貨需求","短缺量","上次盤點"]);
 assert.equal(await rows.locator("input").count(),0);
 await shot(a.page,"overview");
 if(copy){
   assert.match(await a.l("#inventory-status").innerText(),/共 412 筆/);
   await search.fill(part.purchase);
   assert.equal(await rows.locator("td.empty").innerText(),"找不到符合的料件");
   const shared=items.find(p=>p.unit===part.unit && items.some(q=>q.partNumber===p.partNumber &&
     q.unit===p.unit && q.fabrication!==p.fabrication) && !["費用與配給","加工與運務"].includes(p.category));
   await search.fill(shared.partNumber+" "+shared.fabrication);
   const sharedRow=rows.locator("tr").filter({hasText:shared.partNumber}).first();
   assert.equal(await sharedRow.locator("td:nth-child(3) strong").innerText(),shared.fabrication);
   await sharedRow.locator("summary").click();
   assert.ok(await sharedRow.locator("details[open] small").count()>0);
   await search.fill(items[905].spec+" "+part.partNumber);
   assert.equal(await rows.locator("td:nth-child(4)").innerText(),items[905].spec);
 }
 await search.fill(part.partNumber+" "+part.tracking);
 assert.equal(await rows.locator("tr").count(),1);
 assert.deepEqual(await rows.locator("td:nth-child(2) > *").allTextContents(),[part.category,part.type+" · "+part.spec]);
 assert.deepEqual(await rows.locator("td:nth-child(3) > *").allTextContents(),[part.fabrication,"追番 "+part.tracking]);
 if(!copy)assert.equal(await rows.locator("td:nth-child(4)").innerText(),"未提供");
 if(copy){
   assert.equal(await rows.locator("td:nth-child(5) strong").innerText(),format(opening));
   assert.match(await rows.locator("td:last-child").innerText(),/期初/);
   await a.l("#inventory-refresh").click();
   await a.l("#inventory-status").filter({hasText:"符合 1 筆"}).waitFor();
   assert.equal(await rows.locator("td:nth-child(5) strong").innerText(),format(opening));
 }
 await a.l("#stock-history").click();await a.l("#inventory-rows").filter({hasText:"首次盤點"}).waitFor();
 assert.equal(await rows.locator("input").count(),0);
 if(copy){
   assert.equal(await rows.locator("tr").count(),1);
   assert.equal(await rows.locator("td:nth-child(3)").innerText(),format(opening));
   assert.match(await rows.innerText(),/首次盤點/);
 }
 await a.l("#history-count").click();
 const count=a.l("#inventory-rows input").first();
 await count.fill("0");assert.ok(await a.l("#count-bar").isVisible());
 await count.fill("");assert.ok(await a.l("#count-bar").isHidden());
 await count.fill("100");
 await a.l("#stock-view").click();
 assert.ok(await a.l("#count-bar").isHidden());
 assert.equal(await rows.locator("input").count(),0);
 await a.l("#stock-count").click();
 assert.equal(await count.inputValue(),"100");
 assert.equal(await rows.locator("td:last-child").innerText(),format(100-opening));
 await shot(a.page,"count-input");
 await a.l("#count-review").click();await a.l("#count-note").fill("週盤");
 await a.l("#count-send").click();await a.l("#count-dialog").waitFor({state:"hidden"});
 await a.l("#inventory-status").filter({hasText:"盤點已儲存"}).waitFor();
 await shot(a.page,"count");await a.l("#stock-history").click();await a.l("#inventory-rows").filter({hasText:"首次盤點"}).waitFor();
 assert.match(await a.l("#inventory-rows").innerText(),/週盤/);
 assert.equal(await rows.locator("tr").count(),2);
 assert.equal(await rows.locator("td:nth-child(3)").first().innerText(),"100");
 if(copy){
   assert.equal(await rows.locator("td:nth-child(2)").first().innerText(),format(opening));
   assert.equal(await rows.locator("td:nth-child(4)").first().innerText(),format(100-opening));
 }
 await shot(a.page,"history");
 await a.l("#stock-view").click();
 assert.equal(await rows.locator("td:nth-child(5) strong").innerText(),"100");
 assert.doesNotMatch(await rows.locator("td:last-child").innerText(),/未盤點/);
 await shot(a.page,"overview-saved");
 await a.menu("machines");await a.pick(machine);
 await a.l("#field-part-filter").selectOption("skip");
 assert.equal(await a.l("#parts-rows tr").count(),33);
 assert.equal(await a.l("#parts-rows .reference").count(),23);
 await a.l("#field-part-filter").selectOption("hold");
 assert.equal(await a.l("#parts-rows .hold").count(),10);
 await a.l("#field-part-filter").selectOption("drawing");
 assert.deepEqual(await a.l(".parts-table th").allTextContents(),["料件編號／品名規格","需求量","剩餘庫存","數量核對"]);
 await a.l("#parts-rows summary").first().evaluate(el=>el.scrollIntoView({block:"start"}));
 assert.ok(await a.l(".resume-tabs").evaluate(el=>{
   const tabs=el.getBoundingClientRect(),header=document.querySelector(".warehouse-header").getBoundingClientRect();
   const part=document.querySelector("#parts-rows summary").getBoundingClientRect();
   const columns=document.querySelector(".parts-table thead").getBoundingClientRect();
   return Math.abs(tabs.top-header.bottom-8)<1&&Math.abs(columns.top-tabs.bottom-8)<1&&part.top>=columns.bottom;
 }));
 await shot(a.page,"parts-list");
 await a.l("#field-part-search").fill("no-such-part-number");
 assert.equal(await a.l("#parts-rows td.empty").getAttribute("colspan"),"4");
 await a.l("#field-part-search").fill(part.partNumber);
 assert.match(await a.l("#parts-rows").innerText(),/100\s+充足/);
 const summary=a.l("#parts-rows summary");
 assert.deepEqual(await summary.locator("strong,small").allTextContents(),[part.partNumber,part.item,
   part.fabrication+" · 追番 "+(part.tracking||"未填")]);
 assert.equal(await a.l("#parts-rows td").count(),4);
 await summary.press("Enter");
 const details=a.l("#parts-rows details[open] > small");
 assert.equal(await details.first().innerText(),"類別 · "+part.category);
 assert.match(await details.last().innerText(),/^圖紙 · .+/);
 await summary.click();
 assert.equal(await a.l("#parts-rows details[open]").count(),0);
 await shot(a.page,"parts");
 await ship(a,"equipment","P-09");
 await a.l("#parts-rows").filter({hasText:"短缺"}).waitFor();
 assert.match(await a.l("#parts-rows").innerText(),/19\s+短缺/);
 await b.l("#refresh-machines").click();
 await b.l("#machine-rows").filter({hasText:"Ready"}).waitFor();
 await b.l("#machine-search").fill("P-09-B1");
 assert.equal(await b.l(".machine-link").count(),1);
 await b.l(".machine-link").click();await b.l("#field-part-search").fill(part.partNumber);
 await b.l("#parts-rows").filter({hasText:"短缺"}).waitFor();
 await b.fits();
 await b.l("#tab-parts").evaluate(el=>el.scrollIntoView({block:"start"}));
 const columns=await b.l("#parts-rows tr:first-child td:nth-last-child(-n+3)").evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().top));
 assert.equal(columns.length,3);assert.equal(new Set(columns).size,1);
 await shot(b.page,"parts-phone");
 await b.l("#parts-rows summary").click();
 await b.l("#parts-rows details[open] > small").first().waitFor();
 await b.fits();
 await b.l("#parts-rows summary").click();
 await b.l("#ship-equipment").click();await b.l("#ship-cancel").click();await b.l("#ship-cancel-confirm").click();
 await b.l("#parts-rows").filter({hasText:"充足"}).waitFor();
 await b.l("#ship-close").click();
 await ship(b,"equipment","P-10");await ship(b,"parts","P-20");
 await b.l("#ship-close").click();await b.l("#tab-issues").click();
 await b.l("#report-from-resume").click();
 assert.equal(await b.l("#issue-machine").inputValue(),machine);
 await b.l("#issue-type").selectOption("單號異常");
 await b.l("#issue-reference").fill("P-20");
 await b.l("#issue-description").fill("請核對 P 單");
 await b.l("#issue-submit").click();
 await b.l("#issue-report-status").filter({hasText:"已建立"}).waitFor();
 await b.menu("machines");
 await b.l("#resume-issues").filter({hasText:"請核對 P 單"}).waitFor();
 assert.match(await b.l("#resume-issues").innerText(),/P-20/);
 await b.l("#tab-log").click();
 await b.l("#machine-events").filter({hasText:"回補"}).waitFor();
 assert.match(await b.l("#machine-events").innerText(),/提報異常/);
 await b.menu("inventory");await b.l("#inventory-search").fill(part.partNumber);
 await b.l("#inventory-rows strong").first().waitFor();
 assert.deepEqual(await b.l("#inventory-view .field-switch button").allTextContents(),tabs);
 assert.equal(await b.l("#inventory-view .field-switch button").evaluateAll(buttons=>
   new Set(buttons.map(button=>button.getBoundingClientRect().top)).size),1);
 assert.equal(await b.l("#inventory-rows input").count(),0);
 assert.equal(await b.l("#inventory-rows td:nth-child(5) strong").innerText(),"19");
 await b.fits();await shot(b.page,"overview-phone");
 await b.l("#stock-history").click();await b.l("#inventory-rows").filter({hasText:"週盤"}).waitFor();assert.match(await b.l("#inventory-rows").innerText(),/週盤/);
 await b.l("#stock-count").click();await b.l("#inventory-rows input").first().waitFor();
 await b.fits();await shot(b.page,"count-phone");
 const staleCount=b.l("#inventory-rows input").first();
 await staleCount.fill("15");
 assert.equal(await b.l("#inventory-rows td:last-child").innerText(),"-4");
 await a.menu("intake");await a.l("#barcode").fill("DSP123456");await a.l("#barcode").press("Enter");
 await a.l("#part-category").selectOption({label:part.category});
 await a.l("#part-type").selectOption({label:part.type});
 const value=await a.l("#part-specification").evaluate((el,num)=>[...el.options].find(o=>o.text.includes(num)).value,part.partNumber);
 await a.l("#part-specification").selectOption(value);
 await a.l("#machine").fill(machine);await a.l("#quantity").fill("5");
 await a.l("#save").click();
 await a.l("#sync-message").filter({hasText:"已同步"}).waitFor();
 await shot(a.page,"intake");
 await a.menu("machines");await a.l("#refresh-resume").click();
 await a.l("#parts-rows").filter({hasText:"24"}).waitFor();
 assert.equal(post({action:"plan"}).balances[part.partNumber+"|PCS"].value,24);
 await b.l("#count-review").click();await b.l("#count-send").click();
 await b.l("#count-message").filter({hasText:"其他人已更新"}).waitFor();
 await b.l("#count-back").click();await b.l("#inventory-refresh").click();
 await b.l("#inventory-rows").filter({hasText:"已異動"}).waitFor();
 assert.equal(post({action:"plan"}).balances[part.partNumber+"|PCS"].value,24);
 await a.l("#back-to-machines").click();await a.pick(reused);
 assert.ok(await a.l("#ship-equipment").isHidden());
 await a.l("#return-to-portal").click();await b.l("#return-to-portal").click();
 for(const dev of [a,b]){
    await dev.page.click("#userButton");await dev.page.click("#logoutBtn");
    await dev.page.waitForSelector("#loginView");
    assert.equal(await dev.page.locator("#moduleFrameHost iframe").count(),0);
 }
 assert.equal(await b.page.evaluate(()=>localStorage.getItem("ds_iqcc_session_v2")),production?null:token);
 assert.ok(await a.page.evaluate(()=>!localStorage.getItem("ds-integration-091-session")));
 await a.page.close();await b.page.close();
 env.role="MANAGER";
 const other=plan.find(m=>m.model==="1378").machine;
 const single=backend.move({id:crypto.randomUUID(),action:"prepare",machine:other,kind:"parts",revision:0,pallet:"P-30",boxes:[]});
 assert.ok(backend.move({id:crypto.randomUUID(),action:"complete",
   selections:[{machine:other,kind:"parts",revision:single.sequence}]}).ok);
 const c=pc=await visit(1366,900),d=mobile=await visit(390,844);
 await d.pick(machine);
 await d.l("#field-part-search").fill(part.partNumber);
 await d.l("#field-part-filter").selectOption("short");
 await d.l("#parts-rows .short").waitFor();
 assert.ok(await d.l("#field-taken").isHidden());
 const beforePickup=post({action:"plan"}).balances;
 await c.l("#machine-search").fill(machine);
 await c.l("#complete-pickup").click();await c.l("#machine-rows input").first().check();
 await shot(c.page,"pickup");
 await c.l("#review-pickup").click();await c.l("#confirm-pickup").click();
 await c.l("#machine-rows").filter({hasText:"Delivery"}).waitFor();
 assert.match(await c.l("#machine-rows").innerText(),/Ready/);
 assert.deepEqual(post({action:"plan"}).balances,beforePickup);
 await c.pick(machine);
 await d.l("#refresh-resume").click();
 for(const device of [c,d]){
   const {l}=device;
   await l("#field-taken").waitFor();
   assert.equal(await l("#field-taken").innerText(),"Taken delivery");
   assert.equal(await l("#resume-machine").innerText(),machine);
   await l("#field-part-search").fill(part.partNumber);
   await l("#parts-rows .delivery").waitFor();
   await l("#parts-status").filter({hasText:"同料號"}).waitFor();
   assert.deepEqual(await l("#parts-rows td[data-label]").allTextContents(),["81","24","Delivery"]);
   assert.equal(await l("#field-part-filter").inputValue(),"drawing");
   assert.doesNotMatch(await l("#parts-status").innerText(),/再組一台/);
   await l("#field-part-search").fill("");
   assert.equal(await l("#parts-rows .delivery").count(),113);
   await l("#resume-machine").evaluate(()=>scrollTo(0,0));
   await device.fits();
   await shot(device.page,device===c?"delivery":"delivery-phone");
   await l("#field-part-filter").selectOption("all");
   const checks=await l("#parts-rows td:last-child").allTextContents();
   assert.ok(checks.length>=113 && checks.every(text=>text==="Delivery"));
   await l("#back-to-machines").click();
   await device.pick(other);
   await l("#parts-rows summary").first().waitFor();
   assert.ok(await l("#field-taken").isHidden());
   assert.equal(await l("#parts-rows .delivery").count(),0);
   assert.ok(await l('#field-part-filter option[value="short"]').isEnabled());
 }
 assert.deepEqual(post({action:"plan"}).balances,beforePickup);
 // Another session changes the shared balance immediately after pickup.
 // Opening the delivered resume must not reuse the previous plan's balance.
 const stockKey=part.partNumber+"|"+part.unit;
 const receipt=post({action:"receive",rows:[{id:crypto.randomUUID(),barcode:"DSP123457",
   partChoice:{partNumber:part.partNumber,unit:part.unit},machine:other,quantity:7}]});
 assert.equal(receipt.results[0].state,"synced");
 const checkDelivered=async quantity=>{
   await d.l("#parts-status").filter({hasText:"同料號"}).waitFor();
   assert.deepEqual(await d.l("#parts-rows td[data-label]").allTextContents(),["81",String(quantity),"Delivery"]);
   assert.ok(await d.l("#field-taken").isVisible());
   assert.equal(post({action:"plan"}).balances[stockKey].value,quantity);
 };
 await d.l("#back-to-machines").click();
 await d.pick(machine);
 await d.l("#field-part-search").fill(part.partNumber);
 await checkDelivered(31);
 const recount=quantity=>{
   const revision=post({action:"plan"}).balances[stockKey].revision;
   assert.ok(backend.move({id:crypto.randomUUID(),action:"count",lines:[{key:stockKey,quantity,revision}]}).ok);
 };
 await d.l("#tab-log").click();
 recount(100);
 await d.l("#tab-parts").click();
 await checkDelivered(100);
 await ship(c,"equipment","P-40");
 await d.l("#refresh-resume").click();
 await checkDelivered(6);
 await c.l("#ship-cancel").click();await c.l("#ship-cancel-confirm").click();
 await c.l("#resume-equipment-orders").filter({hasText:"尚未建檔"}).waitFor();
 await d.l("#refresh-resume").click();
 await checkDelivered(100);
 recount(0);
 await d.l("#refresh-resume").click();
 await checkDelivered(0);
 await d.menu("inventory");
 await d.l("#inventory-rows strong").first().waitFor();
 await d.l("#inventory-search").fill(part.partNumber+" "+part.tracking);
 assert.equal(await d.l("#inventory-rows td:nth-child(5) strong").innerText(),"0");
 console.log("PASS Delivery demand 81, shared balance 24 -> 31 -> 100 -> 6 -> 100 -> 0");
 await c.menu("issues");await c.l("#issue-tab-review").click();await c.f.getByRole("button",{name:"退回",exact:true}).click();
 await c.l("#issue-tab-records").click();await c.l("#issue-record-list").filter({hasText:"已退回"}).waitFor();
 assert.deepEqual(errors,[]);
 console.log("PASS two browser contexts, plan",plan.length,"catalog",items.length,"count 100, Ready 19, cancel 100, re-prepare 19, KEY IN 24, Delivery 24, P/B, log, review, holds, reuse");
 // Switching back from another tab after the permission freshness window
 // used to hide an open intake form before the operator could save it.
 env.role="OPERATOR";
 const intake=pc=await visit(780,900);
 const {page,l}=intake;
 const now=Date.now(), initialBatches=batches.length, writes=env.writes;
 const resume=async ms=>{
   await page.clock.setFixedTime(now+ms);
   await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
 };
 await intake.menu("intake");
 await l("#part-category option").nth(1).waitFor({state:"attached"});
 await page.context().setOffline(true);
 await l("#sync-message").filter({hasText:"目前離線"}).waitFor();
 const initialChecks=checks;
 for(let n=1;n<=5;n++){
   await l("#barcode").fill("DSP65400"+n);await l("#barcode").press("Enter");
   await l("#part-category").selectOption({label:part.category});
   await l("#part-type").selectOption({label:part.type});
   await l("#part-specification").selectOption(await l("#part-specification").evaluate(
     (select,num)=>[...select.options].find(o=>o.text.includes(num)).value,part.partNumber));
   await l("#machine").fill(machine);await l("#quantity").fill("1");
   if(n===1 || n===4){
     await resume(n*61000);
     assert.ok(await l("#save").isVisible(),"offline return hid intake");
     assert.equal(await l("#barcode").inputValue(),"DSP65400"+n);
   }
   await l("#save").click();
   await l("#pending-count").filter({hasText:String(n)}).waitFor();
 }
 assert.equal(env.writes,writes);
 assert.equal(checks,initialChecks);
 assert.equal(await l("#synced-count").innerText(),"0");
 await page.context().setOffline(false);
 await l("#synced-count").filter({hasText:"5"}).waitFor();
 assert.equal(await l("#pending-count").innerText(),"0");
 assert.deepEqual(batches.slice(initialBatches),[5]);
 assert.equal(checks,initialChecks+1);
 assert.equal(env.writes,writes+1);
 assert.equal(post({action:"plan"}).balances[stockKey].value,5);
 assert.match(await page.locator("#fieldTiming").textContent(),/入料 5 筆 · 雲端確認/);
 // A brief connection failure while the browser reports online also keeps
 // the form, while an explicit rejection still removes the module.
 accessFails=true;
 const failed=page.waitForEvent("requestfailed",req=>req.url()===endpoint && req.postDataJSON().action==="access");
 await resume(360000);await failed;
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 assert.ok(await l("#save").isVisible());
 assert.ok(await page.locator("#moreModule").isHidden());
 accessFails=false;env.enabled=false;
 await resume(420000);
 await page.locator("#moreModule").waitFor();
 assert.ok(await page.locator("#openField").isHidden());
 assert.equal(await page.locator("#moduleFrameHost iframe").count(),0);
 assert.deepEqual(errors,[]);
 console.log("PASS offline intake retained, 5 receipts in one write, transient reconnect and revoked access");
 env.enabled=true;
 flag=false;
 const n=planReads;
 await page.reload();await page.waitForSelector("#moreModule");
 if(production)assert.equal(await page.locator("#openField").count(),0);
 else await page.locator("#fieldStatus").filter({hasText:"未開放"}).waitFor();
 assert.equal(planReads,n);assert.equal(await page.locator("#moduleFrameHost iframe").count(),0);
 flag=true;spoof=true;
 await page.reload();await page.locator("#fieldStatus").filter({hasText:"帳號或倉管等級"}).waitFor();
 assert.equal(await page.locator("#moduleFrameHost iframe").count(),0);
 spoof=false;await page.click("#retryField");await page.click("#openField");
 await l(".machine-link").first().waitFor();
 await page.evaluate(()=>{
   localStorage.removeItem("ds_iqcc_session_v2");
   dispatchEvent(new StorageEvent("storage",{key:"ds_iqcc_session_v2"}));
 });
 await page.locator("#loginView").waitFor();
 assert.equal(await page.locator("#moduleFrameHost iframe").count(),0);
 assert.deepEqual(errors,[]);
 console.log("PASS DS disabled flag, mismatched warehouse account, retry and removal of shared DS session");
 }catch(error){
   for(const p of [pc,mobile])if(p && !p.page.isClosed()){
     await shot(p.page,"failed-"+p.page.viewportSize().width);
     console.log((await p.l("body").innerText().catch(()=>"")).slice(0,450));
   }
   throw error;
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
