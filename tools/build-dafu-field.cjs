"use strict";
// The new workbench reuses the original warehouse screens and the DS-gated
// issue UI. No plan, catalog, user, sample stock or demo identity ships to Pages.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const base=f=>read("DS-DAFU-WAREHOUSE/"+f);
const field=f=>read("tools/dafu-field/"+f);
const portal=require("./build-dafu-portal.cjs").render();
function segment(s,a,b){
  const start=s.indexOf(a),end=s.indexOf(b,start+a.length);
  assert(start>=0 && end>start,a);
  return s.slice(start,end);
}
function change(s,from,to){
  assert(s.includes(from),from);
  return s.replace(from,()=>to);
}
function machines(){
  let s=base("machines.js");
  s=change(s,'const hasBoxes = [...pallets.values()]','const hasBoxes = kind === "equipment" || [...pallets.values()]');
  s=change(s,segment(s,"  function renderParts(data)", "  function logItem(event)"),field("parts.js"));
  s=change(s,'request("list", {}, controller)','request("list", {force:force===true}, controller)');
  s=change(s,'addEventListener("click", loadMachines)','addEventListener("click", () => loadMachines(true))');
  s=change(s,'    selected = { machine, activeTab:',`    partSearch.value="";
    partFilter.value="drawing";
    visibleParts=null;
    byId("field-parts-tools").hidden=byId("field-drawing").hidden=true;
    selected = { machine, activeTab:`);
  s=change(s,'byId("machine-project").textContent = data.project || "";',`byId("machine-project").textContent =
        "設備待出貨 "+data.machines.filter(r=>r.model!=="流用" && !r.shipping.equipment?.deducted).length+
        " 台　·　待提貨 "+data.machines.flatMap(r=>Object.values(r.shipping)).filter(x=>x.status==="Ready").length+" 項";`);
  s=change(s,'byId("machine-project").hidden = !data.project;', 'byId("machine-project").hidden = false;');
  s=change(s,'。P／B 單對照尚未提供','。登錄出貨後可搜尋 P／B 單');
  s=change(s,'    byId("pickup-switch").hidden = !manager;',`    byId("pickup-switch").hidden = false;
    byId("complete-pickup").textContent=manager?"提貨完成":"提貨完成（主管）";`);
  s=change(s,'  function renderShipmentForm(detail) {',`  function renderShipmentForm(detail) {
    byId("field-taken").hidden = !equipmentDelivered(detail.machine);`);
  s=change(s,'byId("complete-pickup").disabled = pickupSending', 'byId("complete-pickup").disabled = !manager || pickupSending');
  s=change(s,'machine: detail.machine.machine, kind, shared, pallet, boxes,','machine: detail.machine.machine, kind, shared, pallet, boxes, revision: detail.machine.shipping[kind]?.revision||0,');
  s=change(s,'    shared.disabled = locked || kind !== "parts";',`    shared.disabled = reuse || locked || kind !== "parts";
    if(reuse)byId("ship-shared-label").hidden=true;
    byId("field-ship-note").textContent=kind==="equipment"?
      (editing?"變更單號不會再次扣庫。取消出貨會回補原扣量。":"送出即轉 Ready，只扣除「出貨將扣」的用量。僅列需求、待覆核和缺圖的項目不扣庫。未盤點會保留異動，庫存不足會顯示負值。"):
      "單品獨立登錄 P／B 單，不扣設備料。";`);
  s=change(s,'確認後會移除此 P 單的出貨登記。','確認後會移除此 P 單的出貨登記。\${detail.shipKind==="equipment"?"並回補原扣量。":""}');
  s=change(s,'prepare: label + "已備妥（Ready）",','prepare: label + "已備妥（Ready）" + (draft.kind==="equipment"?"，已扣除設備用量":""),');
  s=change(s,'if (detail.activeTab === "parts" && (draft.stock || !draft.action))','if (detail.activeTab === "parts" && synced)');
  s=change(s,'      await loadMachines(true);\n      if (selected === detail','      await loadMachines(!synced);\n      if (selected === detail');
  s=change(s,'      await loadMachines(true);\n    } catch (error) {\n      pickupMessage','      await loadMachines(result.state!=="synced");\n    } catch (error) {\n      pickupMessage');
  s=change(s,'    byId("refresh-resume").disabled = tab === "issues";','    byId("refresh-resume").disabled = false;');
  s=change(s,'      void loadMachines(true);\n      if (selected?.activeTab === "parts") void loadParts(selected);',`      void loadMachines(true);
      if (selected?.activeTab === "issues") issueWorkbench.showResume(selected.machine.machine);
      if (selected?.activeTab === "parts") void loadParts(selected,true);`);
  s=change(s,'if (view === "machines") {','if (view === "machines") {\n      if(selected) void loadMachines();');
  return s;
}
function render(){
  const css=[read("ds-app/app.css"),...["style","machines","issues","glass"].map(s=>base(s+".css")),
    read("tools/dafu-beta-version.css"),field("field.css")].join("\n");
  let html=base("index.html").replace(/^\s*<(?:link|script)\b.*$/gm,"")
    .replace("<title>倉儲管理系統｜DS 工作台</title>",'<title>大福倉儲現場版 · BETA 0.9.1</title>')
    .replace("</head>",()=>`<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<style>${css}</style></head>`)
    .replace('<span class="warehouse-pill" id="warehouse-version" hidden></span>',
      '<span id="warehouse-version"><span>前端 0.9.1</span><span id="warehouse-backend"></span><span id="warehouse-compatibility" data-match="true">✓ 一致</span></span>')
    .replace('<h1>倉儲管理系統</h1>','<h1>大福倉儲 <span class="beta-tag">現場版 BETA</span></h1>')
    .replace('<p id="warehouse-preview-note" class="machine-note" hidden></p>',
      '<p id="warehouse-preview-note" class="machine-note">獨立測試帳 · 設備 Ready 扣庫，取消回補</p><button id="return-to-portal" type="button" class="secondary-btn">回工作台</button>')
    .replace('<dialog class="warehouse-sidebar"',`<button id="field-to-top" type="button" aria-label="回到頂端" title="回到頂端" hidden>
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none">
        <path d="M6 13.5 13 6.5 20 13.5M13 7v13" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M21 1q.4 3.6 4 4-3.6.4-4 4-.4-3.6-4-4 3.6-.4 4-4Z" fill="#ddceff"/>
      </svg>
    </button>
    <dialog class="warehouse-sidebar"`)
    .replace('>庫存管理</button>','>庫存管理與盤點</button>')
    .replace('<p id="ship-pending-stock"', '<p id="field-ship-note" class="machine-note shipment-full"></p><p id="ship-pending-stock"')
    .replace('id="machine" name="machine"', 'id="machine" list="issue-machines" name="machine"')
    .replace('inputmode="none" data-ds-hardware-scanner','inputmode="text" data-ds-hardware-scanner')
    .replace('placeholder="等待掃描"','placeholder="掃描或輸入 DSP 加六碼"')
    .replace('<p id="parts-status"',`<div id="field-parts-tools" hidden>
              <div id="field-part-stats" class="field-stats"></div>
              <div class="field-controls">
                <input type="search" id="field-part-search" aria-label="搜尋設備料件" placeholder="搜尋料號、品名或追番">
                <select id="field-part-filter" aria-label="核對狀態">
                  <option value="drawing">有圖面用量</option><option value="short">短缺</option>
                  <option value="unknown">待盤點</option><option value="skip">不扣庫</option><option value="hold">待覆核</option>
                  <option value="unmapped">待核圖</option><option value="all">全部設備料件</option>
                </select>
              </div>
            </div>
            <details id="field-drawing" hidden></details>
            <p id="parts-status"`);
  // Keep the compact tab group outside the card surface, like the issue workbench.
  const heading='<h1 id="resume-machine" tabindex="-1"></h1>';
  html=change(html,heading,`<div class="field-machine-heading">
            ${heading}
            <span id="field-taken" role="status" hidden>Taken delivery</span>
          </div>`);
  html=change(html,'class="card resume-content"','class="resume-content"');
  for(const tab of ["parts","issues","log"]){
    html=change(html,`<section id="panel-${tab}"`,`<section class="card" id="panel-${tab}"`);
  }
  html=change(html,segment(html,'<th scope="col">類別</th><th scope="col">品名／規格</th>','<th scope="col">需求量</th>'),
    '<th scope="col">料件編號／品名規格</th>');
  const issueStart='    <main class="workspace machine-workspace issue-workspace"';
  html=change(html,segment(html,issueStart,'\n  </div>\n</body>'),
    segment(portal,issueStart,'    <main class="workspace machine-workspace" id="inventory-view"')+field("stock.html"));
  html=change(html,'僅使用 BETA-M01、BETA-M02 或 BETA-M03 提報測試單。條碼查詢沿用測試資料。','請選擇機台清單內的機番。可查詢現場版已入料的條碼，異常單僅存於現場測試帳。');
  html=change(html,'<option>其他</option>','<option>部品損傷</option><option>單號異常</option><option>缺料</option><option>其他</option>');
  html=change(html,'<label for="issue-description">','<label for="issue-reference">P 單或 B 單（選填）</label><input id="issue-reference" name="reference" maxlength="120"></div><div><label for="issue-description">');
  let issues=segment(portal,"  const issueTabs =", "// Pure equipment rules.")
    .replace('const style = issueTabs.parentElement.style;', 'const style = header.parentElement.style;')
    .replace('!["部品NG", "其他"].includes','!["部品NG","部品損傷","單號異常","缺料","其他"].includes')
    .replace('if (record.type === "部品NG") article.append(portalPhotoControl(record));','')
    .replace('renderLists();\n      void refresh();','renderLists();\n      void refresh(true);')
    .replaceAll("ds-dafu-080-","ds-dafu-");
  let intake=base("app.js").replace("const BATCH_SIZE = 50","const BATCH_SIZE = 10")
    .replace('operator, "catalog", {},','operator, "catalog", {force},')
    .replace('if (!barcode.readOnly) barcode.focus({ preventScroll: true });','if (!barcode.readOnly && !$("intake-view").hidden) barcode.focus({ preventScroll: true });');
  const js=["(() => {",field("bridge.js"),"window.fieldWarehouse=fieldBridge();if(!window.fieldWarehouse)return;",
    issues,field("stock.js"),"(() => {",intake,"})();",machines(), "})();"].join("\n")
    .replaceAll("window.parent.DS_PORTAL_BRIDGE","window.fieldWarehouse")
    .replaceAll("ds-dafu-","ds-dafu-field09-").replace(/<\/script/gi,"<\\/script");
  assert(!/saveDispatch\(|倉庫實發|登錄實發|BETA-M01|serviceWorker|fetch\(/.test(js));
  new Function(js);
  return html.replace("</body>",()=>"<script>"+js+"</script></body>").replace(/[ \t]+$/gm,"");
}
const out=path.join(root,"ds-app-dafu-field-beta/warehouse.html");
if(process.argv.includes("--check"))assert.equal(read("ds-app-dafu-field-beta/warehouse.html")===render(),true);
else fs.writeFileSync(out,render());
