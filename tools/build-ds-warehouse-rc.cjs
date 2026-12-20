"use strict";
// Generate only the integration RC. Keep DS authentication, session renewal,
// layout and the warehouse data contract in sync with their shipped sources.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.join(__dirname,".."), dest=path.join(root,"ds-app-warehouse-rc");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const ds=f=>read("ds-app/"+f), field=f=>read("ds-app-dafu-field-beta/"+f);
const rc=f=>read("tools/ds-warehouse-rc/"+f);
function segment(s,a,b){
  const i=s.indexOf(a),j=s.indexOf(b,i+1);
  assert(i>=0&&j>i,a+" ... "+b);
  return s.slice(i,j);
}
function change(s,from,to){
  assert(s.includes(from),from);
  return s.replace(from,()=>to);
}
function output(name,value){
  const file=path.join(dest,name);
  if(process.argv.includes("--check")) assert(fs.readFileSync(file,"utf8")===value,name+" needs rebuilding");
  else fs.writeFileSync(file,value);
}
function shell(){
  // Preserve the original DS auth transport and lifecycle. Only home reads
  // are enabled here. No production edit controls, sync calls or service worker.
  const app=ds("app.js");
  let out=segment(app,'"use strict";',"const oqcPreparation=")
    + segment(app,"function showLoading(","function getToken(")
    + rc("session.js")
    + segment(app,"function saveRememberedAccount(","async function portalPublicPost(")
    + segment(app,"function moduleUrl(","function prewarmModule(")
    + segment(app,"function openModule(","async function loadProfile(")
    + segment(app,"async function loadHomeDataSafe(","function renderMore(")
    + rc("menu.js")
    + segment(app,"let homeTask=null;","function filteredRtMatches(")
    + segment(app,"function bind(){",'  $("addPriorityBtn").addEventListener(')
    + rc("start.js");
  out=change(out,'const CFG = window.DS_PORTAL_CONFIG;',`const shared=window.DS_PORTAL_CONFIG;
const CFG=Object.freeze({...shared,AUTH_TOKEN_KEY:"ds-integration-091-session",
  REMEMBER_ACCOUNT_KEY:"ds-integration-091-name",REMEMBER_ENABLED_KEY:"ds-integration-091-remember"});`);
  out=change(out,'function permission(key){return !!state.profile?.permissions?.[key]}',
    'function permission(key){return key!=="production_priority_edit_enabled" && state.profile?.permissions?.[key]===true}');
  out=change(out,'  if(routeAfterAuth())return;', '');
  out=change(out,segment(out,"  // Remove frames whose permission","  if(preserveView&&!activeRevoked)"),
    '  const activeRevoked=!permission("home_enabled")&&!$("homeModule").classList.contains("hidden");\n');
  out=change(out,'  oqcPreparation?.clear();','');
  out=change(out,'    frame.setAttribute("allow","clipboard-read; clipboard-write; camera; notifications");','');
  out=change(out,'  if(key==="oqc") window.__DS_SHELL_UX__?.repatch();','');
  out=change(out,'function showLogin(){','function showLogin(){\n  leaveModuleMode();');
  out=change(out,'    return refreshSessionInBackground();','    if(navigator.onLine)return refreshSessionInBackground();\n    return;');
  out=change(out,'  return tryRestore(true);','  if(navigator.onLine)return tryRestore(false);');
  out=change(out,'  rememberVerifiedSession(result);','  rememberVerifiedSession(result);\n  warehouse.syncIdentity();');
  out=change(out,'  setActiveNav(view);','  setActiveNav(view);\n  warehouse.view(view);');
  out=change(out,'  $("appShell").classList.add("hidden");','  warehouse.clear();\n  $("appShell").classList.add("hidden");');
  out=change(out,'  state.profile=null;\n    showLoading', '  state.profile=null;\n    warehouse.clear();\n    showLoading');
  out=change(out,'    if((event.key===CFG.AUTH_TOKEN_KEY||event.key===null)&&verifiedSession&&getToken()!==verifiedSession.token)resumeSession();',
    '    if(event.key===null||event.key===CFG.AUTH_TOKEN_KEY||event.key===shared.AUTH_TOKEN_KEY){\n      updateReuse();\n      if(state.authUser&&getToken()!==boundToken) endSession("登入帳號已變更，請重新登入。");\n    }');
  out=change(out,'  warehouse.syncIdentity();','  boundToken=getToken();\n  warehouse.syncIdentity();');
  out=change(out,'  if(!token){if(state.authUser', '  if(state.authUser&&token!==boundToken)return endSession("登入帳號已變更，請重新登入。");\n  if(!token){if(state.authUser');
  out=change(out,'  $("retrySessionBtn").classList.toggle("hidden",!getToken());','  $("retrySessionBtn").classList.toggle("hidden",!getToken());\n  updateReuse();');
  out=change(out,'    saveToken(result.sessionToken,remember);','    $("loginPassword").value="";\n    saveToken(result.sessionToken,remember);');
  out=change(out,segment(out,'function handleNav(view){','function renderMore(){'),rc("nav.js"));
  out=out.replace(/\s*btn\.addEventListener\("(pointerdown|touchstart)",\(\)=>prewarmForNav[^\n]+/g,"");
  return out;
}
function client(){
  const p=field("portal.js");
  const block=(a,b)=>segment(p,a,b);
  let s='function createWarehouse(host) {\n  "use strict";\n'+block("  const VERSION","  function status(")
    +block("  function failure(","  if (top !==")
    +block("  const url =","  const ds =")
    +block("  const CHECK_MS=","  let session,")
    +block("  function transient(","  function mask(")
    +block("  function requireIdentity(","  // Start this separately")
    +block("  function fresh(","  function intakeOpen(")
    +block("  function unpackPlan(","  async function authenticate(")
    +rc("module.js")
    +block("  window.getDafuFieldBridge =", '  $("signin").addEventListener')
    +'  return Object.freeze({clear,syncIdentity,view});\n}\n';
  s=change(s,'const active=()=>session===s && source===frame?.contentWindow;', 'const active=()=>current(s) && source===frame?.contentWindow;');
  s=change(s,'if (!active() || document.hidden || $("module").hidden) return;', 'if (!active() || document.hidden || !visible()) return;');
  s=change(s,'back() { if (active()) { showPortal(); saveTab(); resume(); } }','back() { if (active()) host.back(); }');
  s=change(s,'if (active() && invalidSession(error)) logout(error.message);','if (active() && invalidSession(error)) failed(s,error);');
  return s;
}
function page(){
  const original=ds("index.html");
  let s=original.slice(0,original.indexOf('  <div id="priorityModal"'))
    +segment(original,'  <div id="userMenu"','  <link rel="stylesheet" href="rt-schedule-board.css')
    +original.slice(original.indexOf('  <link rel="stylesheet" href="rt-schedule-board.css'));
  s=s.replace(/  <link rel="manifest"[^\n]+\n/,'').replace(/  <script src="oqc-bootstrap[^\n]+\n/,'')
    .replace(/(href|src)="(?:\.\/)?(icons\/|app\.css|shell-ux|rt-schedule-|config\.js|auth-)/g,'$1="../ds-app/$2');
  s=change(s, '  <title>鼎世工作台</title>',rc("head.html"));
  s=change(s,'</head>','  <link rel="stylesheet" href="./rc.css?v=091">\n</head>');
  s=change(s,'<script src="app.js?v=20261004-rt-schedule-p2"></script>',`<script src="./warehouse.js?v=091"></script>
  <script src="./app.js?v=091"></script>`);
  s=change(s,'日報、Grinding WIP、戰情與現場需求，統一從這裡進入。','大福倉儲整合測試 · 0.9.1');
  s=change(s,'DING SHIH SYSTEM','DING SHIH　/　測試版');
  s=change(s,'工作台 AUTH-K10 / LAYOUT-K8 / OQC-K9 · 20260921','使用 DS 帳號。入料與盤點共用現場 BETA 測試帳。');
  s=change(s,'<button id="retrySessionBtn"', '<button type="button" class="secondary-btn hidden" id="reuseDS">沿用這台裝置的 DS 登入</button>\n      <button id="retrySessionBtn"');
  s=change(s,'<div class="mini-mark">DS</div>','<div class="mini-mark">DS</div><span class="rc-badge">測試版</span>');
  s=change(s,'<div id="moreGrid" class="tool-grid"></div>', rc("card.html"));
  s=change(s,'<span class="section-kicker">TOOLS</span>\n            <h3>更多功能</h3>',
    '<span class="section-kicker">WAREHOUSE</span>\n            <h3>現場作業</h3>');
  s=change(s,segment(s,'        <details style="margin-top:20px">','      </section>\n    </main>'),"");
  s=change(s,segment(s,'        <section class="progress-strip"','        <section class="priority-section">'),"");
  s=change(s,'依廠區與優先順序查看 RT 需求；長按小卡可查看備註。','公佈欄僅供查詢。請從下方「更多」進入大福倉儲。');
  return s;
}
fs.mkdirSync(dest,{recursive:true});
output("app.js",shell());output("warehouse.js",client());output("index.html",page());
const modulePage=field("warehouse.html").replaceAll("ds-dafu-field09-","ds-dafu-integration091-")
  .replace("獨立測試帳 · 設備 Ready 扣庫，取消回補","DS 測試版 · 共用現場 BETA 測試帳");
assert(modulePage.includes("ds-dafu-integration091-receipts:"));
output("warehouse.html",modulePage);
