"use strict";
// Real RC shell, trial and navigation. All network traffic stays in the fixture.
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright");
const root=path.resolve(__dirname,".."),origin="https://rc.test";
const columns=["專案代號","請購單號","請購日期","品號","品名","規格","請購數量","採購數量","未交數量",
  "需求日","預交日","採購","結案碼","確認碼","廠商名稱"];
const sample=["ZG-001","3101-00000001","115/08/07","00012","直流電源供應器","24V / 5A","21.500","18.000","0.000",
  "115/09/17","115/09/14","Y","N","Y","測試廠商"];
const useWebkit=process.env.ENGINE==="webkit";
for (const mode of ["入料 KEY IN","Excel 匯入","掃碼查詢","共用庫查詢效能"])
for (const [width,height] of [[1440,900],[390,844],[320,640]]) {
  test("正光 "+mode+" · "+width,async t=>{
    const browser=useWebkit?await webkit.launch():await chromium.launch({
      executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
    t.after(()=>browser.close());
    const mobile=width<600,role=mobile?"OPERATOR":"MANAGER",errors=[],calls=[];
    const reads=[];
    const data={project:"ZG-RC",request:"REQ-001",part:"00ZGRC01",product:"測試支架",spec:"24V",requiredQty:"12.000",vendor:"測試廠商"};
    const rowCount=width===1440?5000:1;
    let failRead=false;
    const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    page.setDefaultTimeout(8000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.context().route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin===origin) {
        const file=path.join(root,u.pathname,u.pathname.endsWith("/")?"index.html":"");
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
        return route.fulfill({path:file});
      }
      if(req.method()!=="POST")return route.fulfill({contentType:"text/html",body:"<!doctype html>"});
      const b=req.postDataJSON(),reply=json=>route.fulfill({json});
      if (b.service==="zg-rc-1") {
        const result={service:b.service,version:"0.9.1",action:b.action,ok:true,user:{account:"DEMO",role},rows:[]};
        if (mode!=="共用庫查詢效能") return reply(result);
        reads.push([b.action,b.part]);
        await new Promise(done=>setTimeout(done,350));
        if (failRead) return route.abort();
        if (b.action==="lookup") return reply({...result,row:b.part===data.part?data:null});
        if (b.action!=="list" || mobile) return route.abort();
        return reply({...result,rows:Array.from({length:rowCount},(_,i)=>({
          ...data,id:String(i),revision:"1",part:i?"P-"+i:data.part,orderedQty:"5.000",openQty:"2.000"
        }))});
      }
      calls.push(b.action||b.api);
      if(b.api==="workstation_home_data")return reply({ok:true,priorities:[],rtMaster:[]});
      if(b.api)return reply({ok:true,user:{account:"DEMO",displayName:"測試帳號",role:"USER"},
        permissions:{home_enabled:true,dafu_warehouse_enabled:true},sessionToken:"fixture",expiresAt:"2099-01-01 08:00:00"});
      return reply({ok:true,version:"0.9.1",user:{account:"DEMO",role,displayName:"測試帳號"},
        canReview:!mobile,canCompletePickup:!mobile,stock:Array.from({length:412},(_,i)=>[String(i).padStart(5,"0"),"PCS",10,"",0]),
        sequence:0,base:null,items:[],notices:[],machines:[
          {machine:"MC1",model:"1378",orders:[],shipping:{equipment:{status:"Processing"}}}]});
    });
    const f=page.frameLocator('iframe[data-module-key="dafu"]'),l=s=>f.locator(s);
    const menu=async key=>{
      if(mobile)await l("#menu").click();
      await l("#show-"+key).click();
    };
    const switchTo=async key=>{
      await l("#switch").click();
      await l(".project."+key).click();
    };
    const snap=async name=>{
      if (process.env.ZG_EVIDENCE) await page.screenshot({path:path.join(process.env.ZG_EVIDENCE,name+"-"+width+".png")});
    };
    const grid=l(".purchaseGrid"),inputs=grid.locator("input, select");
    const values=()=>inputs.evaluateAll(nodes=>nodes.map(e=>e.value));
    const apply=l(".purchaseForm [type=submit]");
    const fits=async()=>{
      for (const selector of ["body","#popup",".purchaseGrid",".purchaseForm .formActions"]) {
        assert.ok(await l(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector+" overflows");
      }
    };
    await page.goto(origin+"/ds-app-warehouse-rc/");
    await page.fill("#loginAccount","DEMO");await page.fill("#loginPassword","fixture");
    await page.click("#loginBtn");await page.click("#navMore");await page.click("#openField");
    await l(".machine-link").first().waitFor();
    await l("#machine-search").fill("MC1");
    const before=calls.slice();
    await switchTo("trial");
    await menu("intake");
    if (mode==="共用庫查詢效能") {
      const tabs=l(".purchaseTabs button"),scan=l("#zg-scan"),results=l(".scanRecord dd");
      const trigger=async code=>{await scan.fill(code);await scan.press("Enter");};
      if (!mobile) {
        await l(".rowLink").first().waitFor();
        assert.equal(await l(".rowLink").count(),30);
        const search=l("#content input[type=search]");
        await search.fill("p-4999");
        assert.equal(await l(".rowLink").count(),1);
        for (let i=0;i<3;i++) {
          await tabs.last().click();
          await trigger(" 00zgRc01 ");
          assert.deepEqual(await results.allTextContents(),Object.values(data));
          await tabs.first().click();
          assert.equal(await search.inputValue(),"p-4999");
        }
        assert.deepEqual(reads,[["list",undefined]]);
        await l("#zg-refresh").click();
        await l(".rowLink").first().waitFor();
        assert.equal(reads.length,2);
        await tabs.last().click();
        await trigger("00zgrc01");
        data.product="最新資料";
        await l(".scanBar button").click();
        await l(".scan-product dd").filter({hasText:data.product}).waitFor();
        assert.deepEqual(reads[2],["lookup",data.part]);
      } else {
        await scan.fill("00zGrC01");
        assert.equal(await scan.inputValue(),data.part);
        await scan.evaluate(input=>{
          for(let i=0;i<3;i++)input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
        });
        await results.first().waitFor();
        assert.deepEqual(await results.allTextContents(),Object.values(data));
        assert.deepEqual(reads,[["lookup",data.part]]);
        failRead=true;
        await trigger("00zgrc01");
        await l(".scanStatus.miss").waitFor();
        assert.equal(await results.count(),0);
        failRead=false;
        await trigger("zgrc01");
        await l(".scanStatus").filter({hasText:"查無"}).waitFor();
        assert.deepEqual(reads.slice(1),[["lookup",data.part],["lookup","ZGRC01"]]);
      }
      assert.deepEqual(errors,[]);
      return;
    }
    await l("#zg-local").click();
    if (mode==="掃碼查詢") {
      await checkScan({l,page,switchTo,menu,snap,inputs,apply,calls,before});
      assert.deepEqual(errors,[]);
      return;
    }
    if (mode==="Excel 匯入") {
      await checkExcel({l,switchTo,menu,snap,values});
      assert.deepEqual(calls,before);
      assert.deepEqual(errors,[]);
      return;
    }
    await l("#tools .primary").click();
    assert.deepEqual(await grid.locator("label").evaluateAll(labels=>labels.map(x=>x.firstChild.textContent)),columns);
    await fits();
    await snap("blank");
    await apply.click();
    assert.match(await l("#popup .error").innerText(),/專案代號/);
    for (let i=0;i<columns.length;i++) {
      const input=inputs.nth(i);
      if(i>=11&&i<=13)await input.selectOption(sample[i]);
      else await input.fill(sample[i]);
    }
    assert.equal(await l(".purchaseForm .error").textContent(),"");
    assert.equal(await inputs.first().getAttribute("aria-invalid"),null);
    await inputs.first().focus();
    await snap("filled");
    await inputs.nth(2).fill("115/02/29");
    await apply.click();
    assert.match(await l("#popup .error").innerText(),/請購日期/);
    await inputs.nth(2).fill("2026-08-07");
    assert.equal(await l(".purchaseForm .error").textContent(),"");
    for (const invalid of ["-1","1.0011","1e9"]) {
      await inputs.nth(8).fill(invalid);
      await apply.click();
      assert.match(await l("#popup .error").innerText(),/未交數量/);
    }
    await inputs.nth(8).fill("0");
    await inputs.nth(6).fill("21.5");
    await inputs.nth(10).fill("1150914");
    await l(".purchaseForm button").filter({hasText:"套用並續填"}).click();
    await l(".purchaseForm .note").filter({hasText:"本機已儲存"}).waitFor();
    assert.deepEqual(await values(),[...sample.slice(0,3),...Array(12).fill("")]);
    await inputs.nth(3).fill(" 00012 ");
    await l(".purchaseForm button").filter({hasText:"套用並續填"}).click();
    assert.match(await l(".purchaseForm .error").innerText(),/00012.*3101-00000001.*重複/);
    assert.equal(await inputs.nth(3).getAttribute("aria-invalid"),"true");
    await fits();
    await snap("duplicate-continue");
    await inputs.nth(3).fill("00013");
    await inputs.nth(4).fill("模組");
    await apply.click();
    const rows=l("#content .rowLink");
    await rows.nth(1).waitFor();
    assert.equal(await rows.count(),2);
    await snap("list");
    const search=l("#content input[type=search]");
    await search.fill("zg-001 00012");
    assert.equal(await rows.count(),1);
    await rows.click();
    assert.deepEqual(await values(),sample);
    await fits();
    await snap("entry");
    await inputs.nth(3).fill("CANCEL");
    await l(".purchaseForm button").filter({hasText:"取消"}).click();
    await rows.click();
    assert.deepEqual(await values(),sample);
    await inputs.nth(3).fill("00013");
    await apply.click();
    assert.match(await l(".purchaseForm .error").innerText(),/00013.*重複/);
    await inputs.nth(3).fill(sample[3]);
    await inputs.nth(14).fill("測試廠商 B");
    await apply.click();
    await menu("inventory");
    assert.match(await l("#content").innerText(),/待建檔/);
    await menu("intake");
    await switchTo("existing");
    assert.equal(await l("#machine-search").inputValue(),"MC1");
    await switchTo("trial");
    await menu("intake");
    await search.fill("廠商 B");
    await rows.click();
    assert.deepEqual(await values(),[...sample.slice(0,14),"測試廠商 B"]);
    page.once("dialog",dialog=>dialog.accept());
    await l(".purchaseForm button").filter({hasText:"移除這筆"}).click();
    await l("#popup").waitFor({state:"hidden"});
    await search.fill("");
    assert.equal(await rows.count(),1);
    await rows.click();
    assert.equal((await values())[3],"00013");
    await l("#close").click();
    if (!mobile) {
      await menu("manage");
      await l(".projectRow button").filter({hasText:"清除試填"}).click();
      await l("#popup .danger").click();
      await menu("intake");
      assert.equal(await rows.count(),0);
      assert.match(await l("#content").innerText(),/請購明細待建檔/);
    }
    assert.deepEqual(calls,before);
    assert.deepEqual(errors,[]);
  });
}

async function checkScan({l,page,switchTo,menu,snap,inputs,apply,calls,before}){
  const scan=l("#zg-scan"),cards=l(".scanRecord"),tabs=l(".purchaseTabs button");
  const fields=[0,1,3,4,5,6,14];
  const read=async(code,key="Enter")=>{
    await scan.pressSequentially(code);
    await scan.press(key);
    assert.ok(await scan.evaluate(e=>e===e.getRootNode().activeElement));
  };
  const valid=path.join(__dirname,"fixtures","zg-import.xlsx");
  await l("#tools .importExcel").click();
  await l(".excelImport input[type=file]").setInputFiles(valid);
  await l(".excelImport .primary").click();
  await l("#popup").waitFor({state:"hidden"});
  await tabs.last().click();
  await read("00012");
  assert.deepEqual(await cards.locator("dt").allTextContents(),fields.map(i=>columns[i]));
  assert.deepEqual(await cards.locator("dd").allTextContents(),fields.map(i=>sample[i]));
  await snap("barcode");
  await read("12","Tab");
  assert.equal(await cards.count(),0);
  assert.match(await l(".scanStatus").innerText(),/查無/);
  await tabs.first().click();
  await l("#tools .primary").click();
  await inputs.nth(1).fill("3101-00000002");
  await inputs.nth(3).fill(sample[3]);
  await inputs.nth(3).press("Enter");
  assert.ok(await inputs.nth(3).evaluate(el=>el===el.getRootNode().activeElement));
  assert.match(await l(".purchaseForm .error").innerText(),/00012.*3101-00000001.*重複/);
  await inputs.nth(3).fill(" 00012 ");
  await apply.click();
  assert.match(await l(".purchaseForm .error").innerText(),/00012.*重複/);
  assert.equal(await inputs.nth(1).inputValue(),"3101-00000002");
  await inputs.nth(3).fill("12");
  await inputs.nth(3).press("Enter");
  assert.ok(await inputs.nth(4).evaluate(el=>el===el.getRootNode().activeElement));
  await inputs.nth(4).fill(sample[4]);
  await inputs.nth(5).fill("24V / 8A");
  await inputs.nth(6).fill("0");
  await inputs.nth(7).fill("9527");
  await inputs.nth(14).fill("測試廠商 B");
  await apply.click();
  await l("#popup").waitFor({state:"hidden"});
  assert.deepEqual(calls,before);
  await page.reload();
  await page.click("#navMore");await page.click("#openField");
  await l(".machine-link").first().waitFor();
  const reloaded=calls.slice();
  await switchTo("trial");
  await menu("intake");
  await l("#zg-local").click();
  await tabs.last().click();
  await read("00012","Tab");
  assert.equal(await cards.count(),1);
  assert.deepEqual(await cards.locator("dd").allTextContents(),fields.map(i=>sample[i]));
  await read("12");
  assert.deepEqual(await cards.locator("dd").allTextContents(),
    [sample[0],"3101-00000002","12",sample[4],"24V / 8A","0.000","測試廠商 B"]);
  assert.doesNotMatch(await l("#content").innerText(),/9527|採購數量|未交數量|請購日期|確認碼/);
  for (const s of ["body",".scanBar",".scanRecord"])
    assert.ok(await l(s).first().evaluate(el=>el.scrollWidth<=el.clientWidth+1),s+" overflows");
  await snap("barcode-unique");
  await scan.press("Escape");
  assert.equal(await cards.count(),0);
  await scan.fill("00012");
  await l(".scanBar button").click();
  assert.equal(await cards.count(),1);
  await switchTo("existing");
  assert.equal(await scan.count(),0);
  assert.deepEqual(calls,reloaded);
}

async function checkExcel({l,switchTo,menu,snap,values}){
  const choose=l(".excelImport input[type=file]"),status=l(".excelImport [role=status]");
  const apply=l(".excelImport .primary"),rows=l("#content .rowLink"),sheet=l(".excelSheet select");
  const valid=path.join(__dirname,"fixtures","zg-import.xlsx");
  const open=async()=>l("#tools .importExcel").click();
  async function finished() {
    await status.filter({hasNotText:"正在讀取"}).waitFor({state:"visible"});
    return status.textContent();
  }
  async function load(file) {
    await choose.setInputFiles(file);
    return finished();
  }
  async function change(index) {
    await sheet.selectOption(String(index));
    return finished();
  }
  async function fits() {
    for (const s of ["body","#titleRow","#popup",".excelScroll"]) {
      assert.ok(await l(s).evaluate(el=>el.scrollWidth<=el.clientWidth+1),s+" overflows");
    }
  }
  await open();
  await snap("excel-start");
  assert.equal(await apply.isDisabled(),true);
  assert.match(await load(path.join(root,"ds-app-warehouse-rc","zg-purchase-template.xlsx")),/找不到可匯入/);
  assert.equal(await apply.isDisabled(),true);
  assert.match(await load(valid),/待匯入 11 筆/);
  assert.equal(await l(".excelMapping dt").count(),15);
  assert.match(await l(".excelMapping").innerText(),/第 3 列表頭.*15 \/ 15/);
  assert.match(await l(".excelWarn").innerText(),/略過 1 筆/);
  await fits();
  await snap("excel-preview");
  const first=l(".excelRows details").first();
  await first.locator("summary").click();
  assert.deepEqual(await first.locator("dd").allTextContents(),sample);
  await fits();
  await l(".excelResult .pager button").last().click();
  assert.equal(await l(".excelRows details").count(),3);
  assert.match(await change(1),/1 列錯誤/);
  assert.match(await l(".excelIssues").innerText(),/第 4 列.*請購日期.*請購數量.*採購數量.*採購請填/);
  assert.equal(await apply.isDisabled(),true);
  await snap("excel-errors");
  assert.match(await change(2),/缺少必填欄位.*請購單號/);
  assert.match(await change(3),/重複欄位.*品號/);
  assert.match(await change(4),/待匯入 1 筆/);
  assert.match(await l(".excelWarn").textContent(),/留白/);
  await l("#close").click();
  assert.equal(await rows.count(),0);
  await open();
  assert.match(await load(valid),/待匯入 11 筆/);
  await apply.click();
  await rows.nth(10).waitFor();
  assert.equal(await rows.count(),11);
  await rows.first().click();
  assert.deepEqual(await values(),sample);
  await l("#close").click();
  await open();
  assert.match(await load(valid),/沒有新明細/);
  assert.ok(await apply.isDisabled());
  // The same D must be caught across other requests, even in a mixed sheet
  // containing otherwise valid additions. No partial saves.
  const XLSX=require("../ds-app-warehouse-rc/vendor/xlsx-0.20.3.min.js");
  const workbook=XLSX.utils.book_new();
  const conflict=XLSX.utils.aoa_to_sheet([columns,
    ["ZG-001","NEW","","X-1"],
    ["ZG-001","OTHER",""," 00012 "],
    ["ZG-002","NEW",""," X-1 "],
    ["ZG-001","NEW","","X-1","改品名"]]);
  XLSX.utils.book_append_sheet(workbook,conflict,"重號");
  const file={name:"duplicate.xlsx",mimeType:"application/octet-stream",buffer:Buffer.from(XLSX.write(workbook,{type:"buffer",bookType:"xlsx"}))};
  assert.match(await load(file),/3 列錯誤.*整批/);
  const issues=await l(".excelIssues li").allTextContents();
  assert.match(issues[0],/第 3 列.*00012.*本機.*3101-00000001/);
  assert.match(issues[1],/第 4 列.*X-1.*第 2 列/);
  assert.match(issues[2],/第 5 列.*X-1.*第 2 列/);
  assert.ok(await apply.isDisabled());
  assert.equal(await l(".excelRows").count(),0);
  await fits();
  await snap("excel-duplicate");
  await l("#close").click();
  assert.equal(await rows.count(),11);
  await open();
  assert.match(await load(valid),/沒有新明細/);
  assert.match(await change(4),/待匯入 1 筆 · 保留原有 11/);
  await apply.click();
  await rows.nth(11).waitFor();
  assert.equal(await rows.count(),12);
  await open();
  assert.match(await load({name:"bad.xlsx",mimeType:"application/octet-stream",buffer:Buffer.from("invalid")}),/不完整/);
  assert.ok(await apply.isDisabled());
  await l("#close").click();
  await switchTo("existing");
  assert.equal(await l("#machine-search").inputValue(),"MC1");
  assert.equal(await l("#tools .importExcel:visible").count(),0);
  await switchTo("trial");
  await menu("intake");
  assert.equal(await rows.count(),12);
  await l("#content input[type=search]").fill("00012");
  assert.equal(await rows.count(),1);
}
