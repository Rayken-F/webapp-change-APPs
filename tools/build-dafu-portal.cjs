"use strict";
// Stage a DS-only shell. Do not include the public demo identity, OneDrive clients or local intake queue.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {sampleData} = require("./build-dafu-beta.cjs");
const read = file => fs.readFileSync(path.resolve(__dirname,"..",file),"utf8");
const base = "DS-DAFU-WAREHOUSE/";
const target = path.resolve(__dirname,"../ds-app-dafu-beta/warehouse.html");

function mount(sample) {
  const denied = document.getElementById("authorization-message");
  denied.hidden = false;
  if (parent === window) return;
  try {
    if (parent.location.origin !== location.origin || !parent.getDafu080Bridge) return;
  } catch { return; }
  const api = parent.getDafu080Bridge(window);
  if (!api) return;
  const identity = api.getSessionContext();
  if (!identity?.profile?.permissions?.dafu_warehouse_enabled) return;
  denied.hidden = true;
  window.DS_PORTAL_CONTEXT = {embedded:true};
  const bridge = Object.freeze({
    ...api,
    async readDafuWarehouse(account, action, payload) {
      if (api.getSessionContext()?.profile.user.account !== account) throw Error("請重新驗證身分");
      if (action === "list") return {...sample.list,canCompletePickup:false,dispatchAvailable:false};
      if (action === "inventory") return {items:sample.inventory};
      if (action === "parts") {
        const parts = (sample.parts[payload.machine] || []).map(part => {
          const available = sample.initialStock[part.partNumber] || 0;
          return {...part,available,status:available >= part.expected ? "sufficient":"short"};
        });
        return {parts,ledgerAvailable:true,planAvailable:!!parts.length,shippingEnabled:false};
      }
      if (action === "log") return sample.log[payload.machine] ||
        {events:[],ledgerAvailable:true,hasPickup:false,nextBefore:null};
      if (action === "barcode") {
        const part = payload.barcode === "DSP900001" ? sample.catalog.items[0] : null;
        return {part,references:part?(sample.parts[payload.machine] || []).filter(p=>p.partNumber===part.partNumber):[]};
      }
      throw Error("測試工作台僅開放範例查詢及測試異常單");
    }
  });
  window.warehouse080 = bridge;
  const back = document.getElementById("return-to-portal");
  back.addEventListener("click", api.back);
  document.getElementById("warehouse-backend").textContent = "後端 " + identity.version;
  document.getElementById("warehouse-compatibility").textContent = "✓ 一致";
  const note = document.getElementById("warehouse-preview-note");
  note.textContent = "測試機台與庫存 · 異常單由測試帳號共用，請勿填入正式資料";
}

function section(source, start, end, value) {
  const a = source.indexOf(start), b = source.indexOf(end,a + start.length);
  assert(a >= 0 && b > a, start);
  return source.slice(0,a) + value + source.slice(b);
}
function render() {
  const css = ["ds-app/app.css",...["style","machines","issues","glass"].map(s=>base+s+".css"),
    "tools/dafu-beta-version.css"].map(read).join("\n");
  // Reuse the same sticky tab positioning as 0.7.5 UI 2.
  const builder = read("tools/build-dafu-beta.cjs");
  const tabs = builder.slice(builder.indexOf("  const issueTabs ="),builder.indexOf("  function applyDispatch("));
  assert(tabs.includes("alignIssuePanel"));
  let issues = read(base+"issues.js");
  // System notifications and paired cloud storage are outside the access test.
  issues = section(issues, "  function syncPermissionIcon()", "  function action(",
    "  function syncPermissionIcon() { return false; }\n  async function systemReminders() {}\n");
  issues = section(issues, '    navigator.permissions?.query(', '    void refresh();', '');
  // The DS session replaces 0.7.5 pairing and local folder detection.
  issues = section(issues, "  function updatePairControls()", "  function closeCloudPhotos()", "");
  issues = section(issues, "  async function openCloudPhotos(", "  function issueCard(", read("tools/dafu-portal-photos.js"));
  issues = section(issues, '    if (record.type === "部品NG") article.append(', '    if (record.reviewedAt)',
    '    if (record.type === "部品NG") article.append(portalPhotoControl(record));\n');
  issues = section(issues, '    renderSharedRows();', '    renderList("issue-review-list"',
    '    renderPortalScan(snapshot.scan);\n    renderList("issue-record-list", snapshot.items, "目前沒有異常單。");\n');
  issues = issues.replace("const { items, canReview, notices = [] }", "const { items, canReview, notices = [], scan }")
    .replace("snapshot = { items, canReview, notices };", "snapshot = { items, canReview, notices, scan };");
  issues = section(issues, '  async function refreshIssueList(', '  async function refreshFromButton',
    "  const refreshIssueList = refresh;\n");
  issues = section(issues, '      if (sharedActive) {\n        const error', '    } finally {\n      button.disabled = false;',
    '      message(statusId, "已更新 " + formatTime(new Date()).slice(-8), "success");\n');
  issues = section(issues, '  async function refreshIssueListAfterEdit(', '  async function review(',
    "  const refreshIssueListAfterEdit = refresh;\n");
  issues = section(issues, '  if (shared) {\n    updatePairControls();', '  preview.addEventListener("close"',
    '  byId("issue-photo-detection").hidden = true;\n');
  assert(issues.includes("snapshot = { items, canReview, notices, scan };") && !issues.includes("scanListPhotos("));
  const js = ["(() => {", "("+mount.toString()+")("+JSON.stringify(sampleData())+");",
    "if(!window.warehouse080) return;",tabs,issues,read(base+"inventory.js"),read(base+"machines.js"),"})();"]
    .join("\n").replaceAll("window.parent.DS_PORTAL_BRIDGE","window.warehouse080")
    .replaceAll("ds-dafu-","ds-dafu-080-").replace(/<\/script/gi,"<\\/script");
  assert(!/indexedDB|serviceWorker|\bfetch\(|createDafuPhotoIndex|location.search|beta-ui-only/.test(js));
  let html = read(base+"index.html").replace(/^\s*<(?:link|script)\b.*$/gm,"")
    .replace("<title>倉儲管理系統｜DS 工作台</title>",'<title>大福倉儲管理 · BETA 0.8.1</title>')
    .replace("</head>",'<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">\n<style>'+css+
      '\n#show-intake {display:none} .issue-result > .issue-cloud-open {justify-self:start} .issue-photo-count {overflow-wrap:anywhere;color:var(--muted)} .issue-cloud-open .issue-photo-count {color:inherit} #return-to-portal {font-size:.86rem;padding:7px 12px} #warehouse-user {overflow-wrap:anywhere} .warehouse-meta {flex-wrap:wrap;min-width:0} </style></head>')
    .replace("請從「DS 工作台 → 更多 → 大福倉儲管理」開啟。","請從「DS 工作台測試版 → 更多 → 大福倉儲管理」開啟。")
    .replace('<span class="warehouse-pill" id="warehouse-version" hidden></span>',
      '<span id="warehouse-version"><span>前端 0.8.1</span><span id="warehouse-backend"></span><span id="warehouse-compatibility" data-match="true"></span></span>')
    .replace('<h1>倉儲管理系統</h1>','<h1>大福倉儲 <span class="beta-tag">BETA</span></h1>')
    .replace('<p id="warehouse-preview-note" class="machine-note" hidden></p>',
      '<p id="warehouse-preview-note" class="machine-note"></p><button class="secondary-btn" id="return-to-portal" type="button">回工作台</button>');
  html = section(html, '          <div id="issue-cloud-test"', '          <div id="issue-list-sync"', "");
  html = section(html, '            <div class="issue-actions">\n              <button type="button" class="primary-btn" id="issue-list-allow"',
    '          <p id="issue-cloud-manual"', '          </div>\n');
  html = html.replace("「更新」會同步異常單並讀取最近的照片統計，不會啟動 GitHub Actions。","「更新」只讀取最新單據與掃描結果。新增或改名的照片會在下次手動掃描後顯示。");
  return html.replace("</body>",()=>"<script>"+js+"</script></body>");
}
if(require.main===module) {
  const out = render().replace(/[ \t]+$/gm,"");
  if(process.argv.includes("--check")) assert.equal(fs.readFileSync(target,"utf8"),out);
  else fs.writeFileSync(target,out);
}
module.exports = {render};
