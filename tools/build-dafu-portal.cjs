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
  if (identity.version !== "0.8.5" || !api.readCopy || !api.saveDispatch) {
    denied.textContent = "倉儲版本已更新，請重新整理測試工作台。";
    return;
  }
  denied.hidden = true;
  window.DS_PORTAL_CONTEXT = {embedded:true};
  const bridge = Object.freeze({
    ...api,
    async readDafuWarehouse(account, action, payload) {
      if (api.getSessionContext()?.profile.user.account !== account) throw Error("請重新驗證身分");
      // Keep the original fixture barcode confined to the test incident form.
      if (action === "barcode") {
        const part = payload.barcode === "DSP900001" ? sample.catalog.items[0] : null;
        return {part,references:part?(sample.parts[payload.machine] || []).filter(p=>p.partNumber===part.partNumber):[]};
      }
      throw Error("查詢未開放");
    }
  });
  window.warehouse080 = bridge;
  const back = document.getElementById("return-to-portal");
  back.addEventListener("click", api.back);
  document.getElementById("warehouse-backend").textContent = "後端 " + identity.version;
  document.getElementById("warehouse-compatibility").textContent = "✓ 一致";
  const note = document.getElementById("warehouse-preview-note");
  note.textContent = "圖面唯讀 · 實發登錄不扣庫存";
}

function section(source, start, end, value) {
  const a = source.indexOf(start), b = source.indexOf(end,a + start.length);
  assert(a >= 0 && b > a, start);
  return source.slice(0,a) + value + source.slice(b);
}
function render() {
  const css = ["ds-app/app.css",...["style","machines","issues","glass"].map(s=>base+s+".css"),
    "tools/dafu-beta-version.css","tools/dafu-portal-catalog.css"].map(read).join("\n");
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
    '  const refreshIssueList = mode => refresh(mode === "refresh");\n');
  issues = issues.replace("function refresh() {", "function refresh(force=false) {")
    .replace("await bridge.listDafuIssues(account)", "await bridge.listDafuIssues(account,force)")
    .replace('    window.addEventListener("focus", refresh);\n', "");
  assert(issues.includes("bridge.listDafuIssues(account,force)") && issues.includes("function refresh(force=false)"));
  issues = section(issues, '      if (sharedActive) {\n        const error', '    } finally {\n      button.disabled = false;',
    '      message(statusId, "已更新 " + formatTime(new Date()).slice(-8), "success");\n');
  issues = section(issues, '  async function refreshIssueListAfterEdit(', '  async function review(',
    "  const refreshIssueListAfterEdit = () => refresh(true);\n");
  issues = section(issues, '  if (shared) {\n    updatePairControls();', '  preview.addEventListener("close"',
    '  byId("issue-photo-detection").hidden = true;\n');
  assert(issues.includes("snapshot = { items, canReview, notices, scan };") && !issues.includes("scanListPhotos("));
  const {parts,catalog}=sampleData();
  const js = ["(() => {", "("+mount.toString()+")("+JSON.stringify({parts,catalog:{items:[catalog.items[0]]}})+");",
    "if(!window.warehouse080) return;",tabs,issues,read("tools/dafu-portal-demand.js"),read("tools/dafu-portal-machine-parts.js"),
    read("tools/dafu-portal-catalog.js"),"})();"]
    .join("\n").replaceAll("window.parent.DS_PORTAL_BRIDGE","window.warehouse080")
    .replaceAll("ds-dafu-","ds-dafu-080-").replace(/<\/script/gi,"<\\/script");
  assert(!/indexedDB|serviceWorker|\bfetch\(|createDafuPhotoIndex|location.search|beta-ui-only/.test(js));
  let html = read(base+"index.html").replace(/^\s*<(?:link|script)\b.*$/gm,"")
    .replace("<title>倉儲管理系統｜DS 工作台</title>",'<title>大福倉儲管理 · Concept 版 0.8.5</title>')
    .replace("</head>",'<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">\n<style>'+css+
      '\n#show-intake {display:none} .issue-result > .issue-cloud-open {justify-self:start} .issue-photo-count {overflow-wrap:anywhere;color:var(--muted)} .issue-cloud-open .issue-photo-count {color:inherit} #return-to-portal {font-size:.86rem;padding:7px 12px} #warehouse-user {overflow-wrap:anywhere} .warehouse-meta {flex-wrap:wrap;min-width:0} </style></head>')
    .replace("請從「DS 工作台 → 更多 → 大福倉儲管理」開啟。","請從「DS 工作台測試版 → 更多 → 大福倉儲管理」開啟。")
    .replace('<span class="warehouse-pill" id="warehouse-version" hidden></span>',
      '<span id="warehouse-version"><span>前端 0.8.5</span><span id="warehouse-backend"></span><span id="warehouse-compatibility" data-match="true"></span></span>')
    .replace('<h1>倉儲管理系統</h1>','<h1>大福倉儲 <span class="beta-tag">Concept 版</span></h1>')
    .replace('<p id="warehouse-preview-note" class="machine-note" hidden></p>',
      '<p id="warehouse-preview-note" class="machine-note"></p><button class="secondary-btn" id="return-to-portal" type="button">回工作台</button>');
  html = html.replace('    <dialog class="warehouse-sidebar"','    <button class="secondary-btn" id="copy-top" type="button">回頂端 ↑</button><dialog class="warehouse-sidebar"');
  html = section(html, '          <div id="issue-cloud-test"', '          <div id="issue-list-sync"', "");
  html = section(html, '            <div class="issue-actions">\n              <button type="button" class="primary-btn" id="issue-list-allow"',
    '          <p id="issue-cloud-manual"', '          </div>\n');
  html = html.replace("「更新」會同步異常單並讀取最近的照片統計，不會啟動 GitHub Actions。","「更新」只讀取最新單據與掃描結果。新增或改名的照片會在下次手動掃描後顯示。");
  // Dispatch readings live only in Concept. Keep production stock forms out of this shell.
  // Exclude operational forms instead of deriving stock or dispatch states from procurement.
  html = section(html, '        <button type="button" class="secondary-btn" id="show-intake"', '        <button type="button" class="secondary-btn" id="show-issues"', '');
  html = section(html, '          <div class="machine-actions machine-list-actions">', '        </header>',
    '          <button type="button" class="secondary-btn" id="refresh-machines">更新清單</button>\n');
  html = section(html,'        <p id="pickup-status"','        <div class="card machine-list-card">',
    `        <div id="equipment-filter" role="group" aria-label="依設備機型篩選"></div>
        <details class="card link-import" id="demand-import">
          <summary>設備圖面用量 · 例外試算<span id="demand-badge"></span></summary>
          <label for="demand-input">從核對表複製 A 到 G 欄，依序為機型或機番、製番、料件編號、追番、單位、單機用量、圖號或依據。</label>
          <textarea id="demand-input" rows="3" maxlength="500000" autocomplete="off" spellcheck="false" placeholder="每行一筆，欄位用 Tab 分隔。追番空白也要保留該欄。"></textarea>
          <p class="machine-note">同一料件請先合計圖面用量。明確不用請填「不適用」，待核圖請留空。待覆核料件維持原圖面數量。指定機番優先於機型。每次套用會取代上次試算，僅限此頁，重新整理或登出即清除。</p>
          <button type="button" class="secondary-btn" id="demand-apply" disabled>套用圖面用量</button>
          <button type="button" class="text-btn" id="demand-clear" hidden>清除用量試算</button>
          <p role="status" id="demand-feedback" class="machine-note"></p>
        </details>
        <details class="card link-import" id="link-import">
          <summary>貼上機番與製番對照</summary>
          <label for="link-input">從 Excel 複製「機番、製番、追番」三欄。追番可留空，代表整個製番。</label>
          <textarea id="link-input" rows="3" maxlength="60000" autocomplete="off" spellcheck="false" placeholder="每行一組，欄位用 Tab 分隔"></textarea>
          <p class="machine-note">同一機番可分多行。只取代有填製番的機台，重新整理或登出後清除。資料不會上傳。</p>
          <button type="button" class="secondary-btn" id="link-apply" disabled>套用試配</button>
          <span role="status" id="link-feedback" class="machine-note"></span>
        </details>
`);
  html = section(html, '        <div class="pickup-actions"', '        <div class="card resume-summary">',
    `      </section>
      <section id="machine-resume" aria-labelledby="resume-machine" hidden>
        <button type="button" class="text-btn" id="back-to-machines">← 返回機台清單</button>
`);
  html = section(html,'          <div class="resume-orders"', '    <main class="workspace machine-workspace issue-workspace"',
    `          <div id="resume-issues" hidden></div>
        </div>
        <dialog id="dispatch-dialog" aria-labelledby="dispatch-title">
          <form id="dispatch-form">
            <h2 id="dispatch-title">登錄倉庫實發量</h2>
            <strong id="dispatch-target"></strong>
            <p id="dispatch-before"></p>
            <label>累計實發量（PCS）<input id="dispatch-quantity" type="text" inputmode="numeric" autocomplete="off" maxlength="6" required placeholder="輸入累計件數" aria-describedby="dispatch-tip"></label>
            <small id="dispatch-tip">請填這台機器截至目前已發的總數。分批發 3 件再發 2 件，這次填 5。僅存入 Concept 版，不扣庫存。</small>
            <label>說明<input id="dispatch-note" maxlength="120" autocomplete="off" placeholder="例如隨組件供應、分批發料"></label>
            <small>填 0、調低累計數或超過組裝需求時，請填寫說明。</small>
            <p role="status" id="dispatch-feedback"></p>
            <div><button type="button" class="secondary-btn" id="dispatch-cancel">取消</button>
              <button class="primary-btn" id="dispatch-save" type="submit">儲存實發量</button></div>
          </form>
        </dialog>
        <div class="card machine-parts" id="machine-parts">
          <div class="parts-heading">
            <h2>料件清單</h2>
            <button type="button" class="secondary-btn" id="parts-refresh">更新料件</button>
          </div>
          <p id="parts-state" class="machine-note" role="status"></p>
          <div id="parts-picker" hidden>
            <label for="parts-fab">製番</label>
            <select id="parts-fab"></select>
            <button type="button" class="text-btn" id="parts-clear">清除試配</button>
          </div>
          <div id="parts-results" hidden>
            <div class="demand-summary">
              <strong id="demand-title"></strong>
              <span id="demand-status"></span>
              <span id="drawing-note"></span>
              <details id="drawing-gaps" hidden><summary></summary><div></div></details>
              <div id="dispatch-stats" class="dispatch-stats" hidden></div>
              <small>組裝小計含待覆核與試算用量。倉庫實發依機番獨立登錄，未登錄不計為 0。按「更新料件」讀取最新紀錄。</small>
            </div>
            <div class="parts-search-row">
              <label>搜尋料號、品名、追番或採購單
                <input type="search" id="parts-search" autocomplete="off" placeholder="可用空格組合關鍵字">
              </label>
              <label>組裝與實發狀態
                <select id="demand-filter">
                  <option value="">全部採購明細</option>
                  <option value="pending">待核圖</option>
                  <option value="provided">有單機用量</option>
                  <option value="hold">待覆核</option>
                  <option value="unrecorded">實發未登錄</option>
                  <option value="recorded">實發已登錄</option>
                  <option value="unused">圖面不適用</option>
                  <option value="excluded">費用、配給與加工運務</option>
                </select>
              </label>
            </div>
            <details id="drawing-other" hidden><summary></summary><div></div></details>
            <p id="parts-count" class="machine-note" role="status"></p>
            <p id="dispatch-message" role="status" tabindex="-1"></p>
            <div id="parts-rows"></div>
            <div id="parts-pages" class="inventory-pagination">
              <button type="button" class="secondary-btn" id="parts-prev">上一頁</button>
              <span id="parts-page"></span>
              <button type="button" class="secondary-btn" id="parts-next">下一頁</button>
            </div>
          </div>
        </div>
      </section>
    </main>
`);
  html = html.replace('id="machine-project" hidden></p>','id="machine-project">生產計劃表 · 點選機番查看共用料件</p>')
    .replace('搜尋機番、P 單或 B 單','搜尋機番、機型、日期或試配製番').replace('輸入機番或提貨單號','點選機番查看料件清單')
    .replace('<th scope="col">設備狀態</th><th scope="col">單品狀態</th>','')
    .replace('送出後可在「異常單」查看進度。','僅使用 BETA-M01、BETA-M02 或 BETA-M03 提報測試單。條碼查詢沿用測試資料。')
    .replaceAll('庫存管理','料件資料庫').replace('更新清冊','更新料件資料');
  html = section(html,'        <div class="machine-search">\n          <label for="inventory-search">','            <tbody id="inventory-rows">',
    `        <div class="machine-search copy-search">
          <div><label for="inventory-search">搜尋料件或採購明細（可用空格組合）</label>
            <input id="inventory-search" type="search" autocomplete="off" placeholder="料號、品名、製番、追番或單號"></div>
          <div><label for="inventory-category">部品大類</label>
            <select id="inventory-category"><option value="">全部大類</option></select></div>
          <p class="machine-note">採購量僅供核對，庫存尚未接入。</p>
          <p class="machine-note" id="inventory-status" role="status"></p>
        </div>
        <div class="table-scroll" role="region" aria-label="料件採購明細">
          <table class="copy-rows">
            <thead><tr>
              <th scope="col">料件編號／品名規格</th><th scope="col">大類／類型與規格分組</th>
              <th scope="col">製番／追番</th><th scope="col">採購單號／項次</th><th scope="col">採購量</th>
            </tr></thead>
`);
  assert(html.includes("inventory-category") && !html.includes('id="ship-form"'));
  return html.replace("</body>",()=>"<script>"+js+"</script></body>");
}
if(require.main===module) {
  const out = render().replace(/[ \t]+$/gm,"");
  if(process.argv.includes("--check")) assert.equal(fs.readFileSync(target,"utf8"),out);
  else fs.writeFileSync(target,out);
}
module.exports = {render};
