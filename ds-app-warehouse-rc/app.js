"use strict";
const shared=window.DS_PORTAL_CONFIG;
const CFG=Object.freeze({...shared,AUTH_TOKEN_KEY:"ds-integration-091-session",
  REMEMBER_ACCOUNT_KEY:"ds-integration-091-name",REMEMBER_ENABLED_KEY:"ds-integration-091-remember"});
if(!CFG) throw new Error("DS_PORTAL_CONFIG 未載入");

const state={
  authUser:null,
  profile:null,
  priorities:[],
  rtSchedule:null,
  homeLoaded:false,
  homeOwner:"",
  homeStatus:"正在讀取生產需求…",
  rtMaster:[],
  rtMap:new Map(),
  filter:"ALL",
  selectedRt:null
};
const $=id=>document.getElementById(id);
function showLoading(title,text){
  $("authFailureDialog").classList.add("hidden");
  $("loadingTitle").textContent=title||"正在處理";
  $("loadingText").textContent=text||"請稍候…";
  $("loadingOverlay").classList.remove("hidden");
}
function hideLoading(){ if(!authTask)$("loadingOverlay").classList.add("hidden"); }
function toast(message,error=false){
  const el=$("toast");
  el.textContent=message;
  el.className="toast"+(error?" error":"");
  el.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t=setTimeout(()=>el.classList.add("hidden"),3600);
}
function escapeHtml(v){
  return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
// RC-only session keys. An existing DS session can be explicitly referenced,
// never copied to the test key or removed by signing out of this shell.
const reuseFlag="ds-integration-091-use-ds";
let boundToken="";
function storedToken(key){
  return sessionStorage.getItem(key)||localStorage.getItem(key)||"";
}
function getToken(){
  return storedToken(sessionStorage.getItem(reuseFlag) ? shared.AUTH_TOKEN_KEY : CFG.AUTH_TOKEN_KEY);
}
function updateReuse(){
  $("reuseDS").classList.toggle("hidden",!storedToken(shared.AUTH_TOKEN_KEY));
}
function saveToken(token,remember){
  sessionStorage.removeItem(reuseFlag);
  localStorage.removeItem(CFG.AUTH_TOKEN_KEY);
  sessionStorage.removeItem(CFG.AUTH_TOKEN_KEY);
  (remember?localStorage:sessionStorage).setItem(CFG.AUTH_TOKEN_KEY,token);
}
function clearToken(){
  warehouse.clear();
  forgetVerifiedSession();
  resetHomeData();
  $("priorityList").replaceChildren();
  if(!sessionStorage.getItem(reuseFlag)){
    const old=boundToken||getToken();
    for(const area of [localStorage,sessionStorage]){
      if(area.getItem(CFG.AUTH_TOKEN_KEY)===old)area.removeItem(CFG.AUTH_TOKEN_KEY);
    }
  }
  boundToken="";
  sessionStorage.removeItem(reuseFlag);
}
function saveRememberedAccount(account,remember){
  const normalized=String(account||"").trim();
  if(remember){
    localStorage.setItem(CFG.REMEMBER_ACCOUNT_KEY,normalized);
    localStorage.setItem(CFG.REMEMBER_ENABLED_KEY,"1");
  }else{
    localStorage.removeItem(CFG.REMEMBER_ACCOUNT_KEY);
    localStorage.removeItem(CFG.REMEMBER_ENABLED_KEY);
  }
}
function hydrateRememberedLogin(){
  const remember=localStorage.getItem(CFG.REMEMBER_ENABLED_KEY)==="1";
  const account=remember?String(localStorage.getItem(CFG.REMEMBER_ACCOUNT_KEY)||""):"";
  if($("rememberLogin")) $("rememberLogin").checked=remember;
  if(account&&$("loginAccount")&&!$("loginAccount").value) $("loginAccount").value=account;
}
function isExplicitAuthInvalidMessage(message){
  const text=String(message||"").toLowerCase();
  return /登入狀態無效|登入簽章無效|登入資訊損壞|登入已逾時|帳號不存在或已停用/.test(text)||text.includes("登入狀態已失效")||text.includes("session invalid")||text.includes("session expired")||text.includes("帳號已停用")||text.includes("此帳號已停用");
}
function moduleUrl(url){
  if(!url||url.includes("PASTE_")) return "";
  try{
    const u=new URL(url,location.href);
    u.searchParams.set("ds_shell","1");
    return u.href;
  }catch(_){return url}
}
function setActiveNav(key){
  document.querySelectorAll(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.nav===key));
}
function syncBottomNavHeight(){
  const nav=document.querySelector(".bottom-nav");
  if(!nav) return;
  const h=Math.max(1,Math.ceil(nav.getBoundingClientRect().height));
  document.documentElement.style.setProperty("--ds-nav-real-h",`${h}px`);
}
function syncShellViewport(){
  // iOS standalone PWA 在 iframe module 切換時，layout viewport 與 visual viewport
  // 偶爾不同步；直接以目前可視高度作為 App Shell 的實際高度。
  const vv=window.visualViewport;
  const h=Math.max(1,Math.round(vv?.height||window.innerHeight||document.documentElement.clientHeight||1));
  document.documentElement.style.setProperty("--ds-shell-vh",`${h}px`);
  syncBottomNavHeight();
}
function installBottomNavHeightObserver(){
  syncShellViewport();
  if(typeof ResizeObserver!=="undefined"){
    const nav=document.querySelector(".bottom-nav");
    if(nav){
      const ro=new ResizeObserver(()=>syncBottomNavHeight());
      ro.observe(nav);
      window.__dsBottomNavRO=ro;
    }
  }
  addEventListener("resize",syncShellViewport,{passive:true});
  addEventListener("orientationchange",()=>setTimeout(syncShellViewport,80),{passive:true});
  if(window.visualViewport){
    window.visualViewport.addEventListener("resize",syncShellViewport,{passive:true});
  }
}
function ensureModuleFrame(key,url,title){
  const host=$("moduleFrameHost");
  let frame=host.querySelector(`[data-module-key="${key}"]`);
  if(!frame){
    frame=document.createElement("iframe");
    frame.className="module-frame hidden";
    frame.dataset.moduleKey=key;
    frame.title=title||key;

    frame.setAttribute("referrerpolicy","strict-origin-when-cross-origin");
    if(key==="dafu") frame.setAttribute("allow","web-share 'self'; camera 'self'");
    frame.src=moduleUrl(url);
    host.appendChild(frame);
  }
  return frame;
}
function openModule(key,url,title,navKey){
  if(!url||url.includes("PASTE_")){
    toast(`${title}網址尚未設定`,true);
    return;
  }
  const frame=ensureModuleFrame(key,url,title);
  $("homeModule").classList.add("hidden");
  $("moreModule").classList.add("hidden");
  $("moduleModule").classList.remove("hidden");
  $("moduleFrameHost").querySelectorAll(".module-frame").forEach(f=>f.classList.toggle("hidden",f!==frame));
  syncShellViewport();
  $("appShell").classList.add("module-mode");
  $("appShell").classList.toggle("warehouse-mode",key==="dafu");
  document.body.classList.add("ds-module-active");
  // iOS PWA 在切換 iframe 時偶爾會延後重算 safe-area；下一個 frame 再校正一次。
  requestAnimationFrame(syncShellViewport);
  setActiveNav(navKey||key);

}
function leaveModuleMode(){
  $("moduleModule").classList.add("hidden");
  $("appShell").classList.remove("module-mode","warehouse-mode");
  document.body.classList.remove("ds-module-active");
  requestAnimationFrame(syncShellViewport);
}
function permission(key){return key!=="production_priority_edit_enabled" && state.profile?.permissions?.[key]===true}
function setNavPermission(id,enabled){
  const el=$(id);
  el.classList.toggle("locked",!enabled);
  el.dataset.enabled=enabled?"1":"0";
}
function syncShellPermissions(){
  setNavPermission("navHome",permission("home_enabled"));
  setNavPermission("navDaily",permission("daily_report_enabled"));
  // Dashboard 是 public exception，永遠可進。
  setNavPermission("navDashboard",true);
  $("navGrinding").classList.toggle("hidden",!permission("grinding_enabled"));
  $("addPriorityBtn").classList.toggle("hidden",!permission("production_priority_edit_enabled"));
  renderMore();
}
function showLogin(){
  leaveModuleMode();
  warehouse.clear();
  $("appShell").classList.add("hidden");
  $("loginView").classList.remove("hidden");
  $("retrySessionBtn").classList.toggle("hidden",!getToken());
  updateReuse();
}
function showApp(){
  $("loginView").classList.add("hidden");
  $("appShell").classList.remove("hidden");
}
function hydrateUser(){
  const user=state.profile?.user||state.authUser||{};
  $("userName").textContent=user.displayName||user.display_name||"使用者";
  $("userRole").textContent=user.role||"";
  $("userMenuName").textContent=`${user.displayName||user.display_name||"使用者"}${user.role?`｜${user.role}`:""}`;
}
async function loadHomeDataSafe(){
  if(!permission("home_enabled")) return;
  try{
    await loadHomeData();
  }catch(err){
    if(err.name==="AbortError")return;
    console.warn("DS Portal home data load failed",err);
    toast(`公佈欄資料暫時無法載入：${err.message||err}`,true);
  }
}
let authTask=null;
let authEpoch=0;
let authController=null;
let restoreViewPending=false;
// Only server-verified state in this document may resume without a blocking request.
// A reload still verifies the saved token. This does not authorize backend writes.
const SESSION_REFRESH_MS=60000;
let verifiedSession=null;
let sessionRefreshTask=null;
let sessionRefreshController=null;
let sessionExpiryTimer=null;
function forgetVerifiedSession(){
  sessionRefreshController?.abort();sessionRefreshController=null;sessionRefreshTask=null;
  clearTimeout(sessionExpiryTimer);sessionExpiryTimer=null;verifiedSession=null;
}
function sessionExpiry(value){
  // The deployed backend formats expiresAt in Asia/Taipei, without an offset.
  const text=String(value||"");
  if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text))return 0;
  return Date.parse(text.replace(" ","T")+"+08:00")||0;
}
function rememberVerifiedSession(result){
  clearTimeout(sessionExpiryTimer);
  const expiresAt=sessionExpiry(result.expiresAt);
  verifiedSession=expiresAt?{token:getToken(),account:result.user.account,expiresAt,attemptedAt:Date.now()}:null;
  scheduleSessionExpiry();
}
function scheduleSessionExpiry(){
  if(!verifiedSession)return;
  // A 30-day token exceeds the maximum browser timeout; check at most daily.
  sessionExpiryTimer=setTimeout(()=>{
    if(!verifiedSession)return;
    if(getToken()!==verifiedSession.token){resumeSession();return;}
    if(Date.now()>=verifiedSession.expiresAt){endSession("登入已到期，請重新登入。");return;}
    scheduleSessionExpiry();
  },Math.max(0,Math.min(verifiedSession.expiresAt-Date.now(),86400000)));
}
function endSession(message){
  cancelAuthentication();cancelHomeData();restoreViewPending=false;
  clearToken();state.authUser=null;state.profile=null;
  $("moduleFrameHost").replaceChildren();
  $("userMenu").classList.add("hidden");
  authStatus(message);hydrateRememberedLogin();showLogin();
}
function refreshSessionInBackground(){
  if(sessionRefreshTask)return sessionRefreshTask;
  const session=verifiedSession;
  if(!session||document.hidden||Date.now()-session.attemptedAt<SESSION_REFRESH_MS)return;
  session.attemptedAt=Date.now();
  const epoch=authEpoch,controller=new AbortController();sessionRefreshController=controller;
  const current=()=>verifiedSession===session&&epoch===authEpoch&&getToken()===session.token;
  const pending=Promise.resolve().then(async()=>{
    if(!current())return;
    try{
      const result=await authTransport.post("workstation_bootstrap",{session_token:session.token},{signal:controller.signal});
      if(!current())return;
      if(!result.user||!result.permissions)throw new Error("登入服務回應不完整");
      if(result.user.account!==session.account){endSession("登入帳號已變更，請重新登入。");return;}
      if(sessionExpiry(result.expiresAt)<=Date.now()){endSession("登入已到期，請重新登入。");return;}
      applyAuthentication(result,true);markAuthApplied(result);
    }catch(err){
      if(!current())return;
      if(isExplicitAuthInvalidMessage(err.message))endSession("登入已失效，請重新登入。");
      // A transport failure must not discard a previously verified, unexpired session.
      // attemptedAt limits retries during rapid foreground events on a weak network.
    }
  }).finally(()=>{
    if(sessionRefreshTask===pending){sessionRefreshTask=null;sessionRefreshController=null;}
  });
  sessionRefreshTask=pending;return pending;
}
function resumeSession(){
  if(authTask)return authTask;
  const token=getToken(),session=verifiedSession;
  if(state.authUser&&token!==boundToken)return endSession("登入帳號已變更，請重新登入。");
  if(!token){if(state.authUser||state.profile)endSession("請重新登入。");return;}
  if(session?.token===token&&state.profile&&state.authUser?.account===session.account){
    if(Date.now()>=session.expiresAt){endSession("登入已到期，請重新登入。");return;}
    if(navigator.onLine)return refreshSessionInBackground();
    return;
  }
  if(navigator.onLine)return tryRestore(false);
}
function bindSessionLifecycle(){
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)resumeSession();});
  window.addEventListener("pageshow",event=>{if(event.persisted)resumeSession();});
  window.addEventListener("storage",event=>{
    if(event.key===null||event.key===CFG.AUTH_TOKEN_KEY||event.key===shared.AUTH_TOKEN_KEY){
      updateReuse();
      if(state.authUser&&getToken()!==boundToken) endSession("登入帳號已變更，請重新登入。");
    }
  });
}
const authRecords=[];
function renderAuthDiagnostics(){
  $("authDiagnosticText").textContent=JSON.stringify({build:"AUTH-K10",attempts:authRecords},null,2);
  $("authDiagnostics").classList.toggle("hidden",authRecords.length===0);
}
function authStatus(message){
  $("authStatus").textContent=message||"";$("authStatus").classList.toggle("hidden",!message);
}
function showAuthFailure(error,message){
  const explanation=message||error.message||"登入服務暫時無法使用，請重試。";
  authStatus(explanation);
  $("authFailureText").textContent=explanation;
  const last=authRecords.at(-1);
  $("authFailureCode").textContent=last?.errorCode?`連線代碼：${last.errorCode} · ${last.requestId.slice(0,8)}`:"";
  $("authFailureDialog").classList.remove("hidden");
  $("closeAuthFailureBtn").focus({preventScroll:true});
}
function markAuthApplied(result){
  const record=authRecords.find(r=>r.requestId===result.authDiagnostic?.requestId);
  if(record){record.appliedMs=Date.now()-Date.parse(record.startedAt);renderAuthDiagnostics();}
}
const authBridge=window.DsAuthBridge?.create({url:CFG.AUTH_API_URL});
const authTransport=window.DsAuthTransport.create({url:CFG.AUTH_API_URL,clientVersion:CFG.AUTH_CLIENT_VERSION,bridge:authBridge,
  onDiagnostic:record=>{authRecords.push(record);if(authRecords.length>5)authRecords.shift();renderAuthDiagnostics();}});
function cancelAuthentication(){
  authEpoch++;authController?.abort();authController=null;authTask=null;
  $("loginBtn").disabled=false;$("retrySessionBtn").disabled=false;
  $("cancelAuthBtn").classList.add("hidden");hideLoading();
  $("authFailureDialog").classList.add("hidden");
}
function authControl(epoch,signal){
  return {signal,onSlow:()=>{if(epoch===authEpoch)$("loadingText").textContent="登入服務仍在回應中；不必重新輸入，最長等待 45 秒。";}};
}

function runAuthentication(work){
  if(authTask) return authTask;
  forgetVerifiedSession();

  cancelHomeData();authStatus("");
  const epoch=++authEpoch;
  const controller=new AbortController();authController=controller;
  $("loginBtn").disabled=true;
  $("retrySessionBtn").disabled=true;
  $("cancelAuthBtn").classList.remove("hidden");
  const pending=Promise.resolve().then(()=>{if(epoch===authEpoch)return work(epoch,controller.signal);}).catch(error=>{
    if(epoch===authEpoch&&error.code!=="AUTH_CANCELLED")showAuthFailure(error);
    throw error;
  }).finally(()=>{
    if(authTask!==pending)return;
    authTask=null;authController=null;
    $("loginBtn").disabled=false;$("retrySessionBtn").disabled=false;$("cancelAuthBtn").classList.add("hidden");
    if(epoch===authEpoch)hideLoading();
  });
  authTask=pending;
  return authTask;
}
function applyAuthentication(result,preserveView){
  const owner=String(result.user?.account||"");
  if(state.homeOwner!==owner||!result.permissions?.home_enabled){cancelHomeData();resetHomeData();}
  state.homeOwner=owner;
  state.authUser=result.user||null;
  state.profile={user:result.user||null,permissions:result.permissions||{}};
  rememberVerifiedSession(result);
  boundToken=getToken();
  warehouse.syncIdentity();
  hydrateUser();syncShellPermissions();showApp();hideLoading();
  const activeRevoked=!permission("home_enabled")&&!$("homeModule").classList.contains("hidden");
  if(preserveView&&!activeRevoked){
    $("moduleFrameHost").querySelectorAll(".module-frame").forEach(frame=>{
      try{const win=frame.contentWindow;win.dispatchEvent(new win.CustomEvent("ds-iqc-session-restored"));}catch(_){ }
    });
    window.dispatchEvent(new CustomEvent("ds-session-restored"));
    return;
  }

  switchView(permission("home_enabled")?"home":"more");
  loadHomeDataSafe();
}
function login(account,password,remember){
  return runAuthentication(async(epoch,signal)=>{
    const normalized=String(account||"").trim();
    saveRememberedAccount(normalized,remember);
    showLoading("正在登入","正在驗證帳號、密碼與最新權限…");
    const result=await authTransport.post("workstation_login",{user_id:normalized,password:String(password||"")},authControl(epoch,signal));
    if(epoch!==authEpoch)return;
    if(!result.sessionToken||!result.user||!result.permissions)throw new Error("登入服務回應不完整，請重試。");
    // Credentials login starts a fresh module context; old forms must not leak to another account.
    $("moduleFrameHost").replaceChildren();
    restoreViewPending=false;
    $("loginPassword").value="";
    saveToken(result.sessionToken,remember);
    applyAuthentication(result,false);
    markAuthApplied(result);
    toast(`登入成功，${result.user.displayName||""}`);
  });
}
function tryRestore(preserveView=false){
  return runAuthentication(async(epoch,signal)=>{
    hydrateRememberedLogin();
    const token=getToken();
    if(!token){showLogin();return;}
    const previousUser=state.authUser;
    restoreViewPending=restoreViewPending||(preserveView&&!!state.profile);
    state.profile=null;
    warehouse.clear();
    showLoading("驗證登入狀態","正在確認登入有效性與最新權限…");
    try{
      const result=await authTransport.post("workstation_bootstrap",{session_token:token},authControl(epoch,signal));
      if(epoch!==authEpoch||getToken()!==token)return;
      if(!result.user||!result.permissions)throw new Error("登入服務回應不完整，請重試。");
      const sameUser=previousUser?.account===result.user.account;
      if(previousUser&&!sameUser)$("moduleFrameHost").replaceChildren();
      applyAuthentication(result,preserveView&&restoreViewPending&&sameUser);
      restoreViewPending=false;markAuthApplied(result);
    }catch(err){
      if(epoch!==authEpoch||getToken()!==token)return;
      if(isExplicitAuthInvalidMessage(err.message)){
        restoreViewPending=false;
        clearToken();state.authUser=null;$("moduleFrameHost").replaceChildren();
        authStatus("登入已失效，請重新登入。");
      }else{
        authStatus((err.message||"無法確認登入")+"；已保留登入資訊，請按「重試登入驗證」。");
      }
      showLogin();
      if(err.code!=="AUTH_CANCELLED")showAuthFailure(err,$("authStatus").textContent);
    }
  });
}

function switchView(view){
  leaveModuleMode();
  $("homeModule").classList.toggle("hidden",view!=="home");
  $("moreModule").classList.toggle("hidden",view!=="more");
  setActiveNav(view);
  warehouse.view(view);
  if(view==="home"){
    $("pageEyebrow").textContent="OPERATIONS HOME";
    $("pageTitle").textContent="公佈欄";
  }else{
    $("pageEyebrow").textContent="TOOLS";
    $("pageTitle").textContent="更多功能";
  }
  scrollTo({top:0,behavior:"smooth"});
}
function handleNav(view){
  if(view==="more"||view==="home"&&permission("home_enabled"))switchView(view);
  else toast("測試版開放公佈欄查詢與鼎世倉儲管理，其他功能請使用正式工作台。");
}
function renderMore(){
  for(const id of ["navDaily","navDashboard","navGrinding"]){
    $(id).disabled=true;
    $(id).classList.add("locked");
    $(id).title="正式工作台功能";
  }
  const tools=[["iqc_correction_enabled","IQC 異常處理"],["iqc_image_enabled","IQC 圖像辨識"],["stamp_shipping_enabled","OQC 庫存掃描／裝框"]].filter(([key])=>permission(key));
  $("moreGrid").innerHTML=tools.map(([,label])=>'<button type="button" disabled class="tool-card"><strong>'+label+'</strong><span>請從正式工作台開啟</span></button>').join("");
}
let homeTask=null;
function resetHomeData(){
  window.__DS_RT_SCHEDULE_BOARD?.reset();
  state.priorities=[];state.rtMaster=[];state.rtMap=new Map();state.selectedRt=null;
  state.rtSchedule=null;
  const noteModal=$("rtNoteModal");if(noteModal){noteModal.classList.add("hidden");noteModal.setAttribute("aria-hidden","true");["rtNoteTitle","rtNoteContext","rtNoteText"].forEach(id=>$(id).textContent="");}
  if($("rtScheduleStatus"))$("rtScheduleStatus").textContent="";
  state.homeLoaded=false;state.homeOwner="";state.homeStatus="正在讀取生產需求…";
}
function renderHomeLoadState(){
  $("homeLoadStatus").textContent=state.homeLoaded?state.homeStatus:"";
  if(state.homeLoaded)return false;
  $("priorityList").innerHTML=`<div class="empty-state" role="status">${escapeHtml(state.homeStatus)}</div>`;
  return true;
}
function cancelHomeData(){
  if(homeTask){homeTask.controller.abort();homeTask=null;}
}
function loadHomeData(){
  if(!permission("home_enabled")) return;
  const requestedToken=getToken();
  if(homeTask?.token===requestedToken)return homeTask.promise;
  cancelHomeData();
  const task={token:requestedToken,controller:new AbortController()};homeTask=task;
  state.homeStatus=state.homeLoaded?"正在更新生產需求…":"正在讀取生產需求…";
  renderPriorities();
  task.promise=(async()=>{
    const result=await authTransport.post("workstation_home_data",{session_token:requestedToken,include_rt_master:!state.rtMaster.length},{signal:task.controller.signal,
      onSlow:()=>{if(homeTask===task){state.homeStatus="生產需求仍在讀取，請稍候…";renderPriorities();}}});
    if(task.controller.signal.aborted||getToken()!==requestedToken||!state.profile)return;
    state.priorities=Array.isArray(result.priorities)?result.priorities:[];
    state.rtSchedule=result.rtSchedule||null;
    state.homeLoaded=true;state.homeStatus="";
    if(!state.rtMaster.length&&Array.isArray(result.rtMaster)){
      state.rtMaster=result.rtMaster;
      state.rtMap=new Map(state.rtMaster.map(item=>[String(item.rtNo),item]));
    }
    renderPriorities();
  })().catch(error=>{
    if(homeTask===task&&!task.controller.signal.aborted){
      state.homeStatus="生產需求讀取失敗，請按「重新整理」重試。";renderPriorities();
    }
    if(task.controller.signal.aborted)return;
    throw error;
  }).finally(()=>{if(homeTask===task)homeTask=null;});
  return task.promise;
}
function renderPriorities(){
  if(renderHomeLoadState())return;
  const list=state.priorities.filter(item=>state.filter==="ALL"||item.status===state.filter);
  if(!list.length){
    $("priorityList").innerHTML='<div class="empty-state">目前沒有符合條件的生產需求。</div>';
    return;
  }
  const canEdit=permission("production_priority_edit_enabled");
  $("priorityList").innerHTML=list.map(item=>`
    <article class="priority-card" data-priority-id="${escapeHtml(item.priorityId)}" data-status="${escapeHtml(item.status)}">
      ${canEdit?`<button class="edit-priority" data-edit-id="${escapeHtml(item.priorityId)}" type="button">✎</button>`:""}
      <div class="priority-line1">
        <span>${escapeHtml(item.rtNo)}</span><span class="priority-divider">|</span>
        <span>${escapeHtml(item.capacity||"規格待確認")}</span><span class="priority-divider">|</span>
        <span>需求量：${escapeHtml(item.demandQty)}${escapeHtml(item.unit)}</span>
      </div>
      <div class="priority-desc" title="${escapeHtml(item.description||"")}">${escapeHtml(item.description||"RT敘述待確認")}</div>
      <div class="priority-line3">
        <span>${escapeHtml(item.demandSource)}</span><span class="priority-divider">|</span>
        <span>廠區：${escapeHtml(item.plantCode)}</span><span class="priority-divider">|</span>
        <span class="status-badge">${escapeHtml(item.status)}</span>
      </div>
    </article>`).join("");
  $("priorityList").querySelectorAll("[data-edit-id]").forEach(btn=>btn.addEventListener("click",()=>openPriorityModal(btn.dataset.editId)));
}
function bind(){
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    // Dismiss the login keyboard before replacing its short viewport with home.
    const focused=document.activeElement;
    if(focused&&$("loginForm").contains(focused))focused.blur();
    try{await login($("loginAccount").value,$("loginPassword").value,$("rememberLogin").checked)}catch(_){/* The active authentication task presents its error. */}
  });
  $("closeAuthFailureBtn").addEventListener("click",()=>{$("authFailureDialog").classList.add("hidden");$("loginBtn").focus({preventScroll:true});});
  $("cancelAuthBtn").addEventListener("click",()=>{cancelAuthentication();authStatus("已取消等待。可重新登入；原登入資訊有效時，也可按「重試登入驗證」。");showLogin();});
  $("copyAuthDiagnosticBtn").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("authDiagnosticText").textContent);toast("連線紀錄已複製");}catch(_){toast("無法複製，可展開連線資訊截圖。",true);}});
  $("retrySessionBtn").addEventListener("click",()=>tryRestore(true));
  $("togglePassword").addEventListener("click",()=>{$("loginPassword").type=$("loginPassword").type==="password"?"text":"password"});
  document.querySelectorAll("[data-nav]").forEach(btn=>{
    btn.addEventListener("click",()=>handleNav(btn.dataset.nav));
  });
  $("userButton").addEventListener("click",()=>$("userMenu").classList.toggle("hidden"));
  $("logoutBtn").addEventListener("click",()=>endSession(""));
  $("reuseDS").onclick=()=>{
    if(authTask||!storedToken(shared.AUTH_TOKEN_KEY))return;
    sessionStorage.setItem(reuseFlag,"1");
    $("loginPassword").value="";
    void tryRestore();
  };
  $("refreshPriorityBtn").onclick=()=>loadHomeDataSafe();
  $("statusFilters").querySelectorAll("[data-status]").forEach(btn=>btn.addEventListener("click",()=>{
    state.filter=btn.dataset.status;
    $("statusFilters").querySelectorAll("[data-status]").forEach(x=>x.classList.toggle("active",x===btn));
    renderPriorities();
  }));
  document.addEventListener("click",e=>{
    if(!$("userMenu").contains(e.target)&&!$("userButton").contains(e.target))$("userMenu").classList.add("hidden");
  });
}
function warehouseIdentity(){
  const user=state.authUser, permissions=state.profile?.permissions;
  if(!user?.account || !permissions || !boundToken || boundToken!==getToken())return null;
  if(Object.hasOwn(permissions,"dafu_warehouse_enabled") && permissions.dafu_warehouse_enabled!==true)return null;
  return {account:String(user.account).trim().toUpperCase(),token:boundToken,expires:verifiedSession?.expiresAt||0};
}
window.DS_PORTAL_BRIDGE=Object.freeze({getProfile:()=>state.profile});
const warehouse=createWarehouse({
  identity:warehouseIdentity,
  enter:()=>openModule("dafu","./warehouse.html?v=091-zg-shared1","鼎世倉儲管理","more"),
  back:()=>switchView("more"),
  expired:()=>endSession("登入已失效，請重新登入。")
});
async function init(){
  if(window.top!==window.self)return;
  bind();hydrateRememberedLogin();
  await installBottomNavHeightObserver();
  bindSessionLifecycle();
  tryRestore();
}
init();
