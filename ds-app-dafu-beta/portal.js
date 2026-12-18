(() => {
  "use strict";
  const VERSION = "0.8.2";
  // Only the reviewed test deployment may receive the DS session. Never take a URL from storage or the address bar.
  const DEPLOYMENT = "AKfycbwkLXcw4u99A-F-yZlyR4bYQALvlwqyBr3ysI3UWBm0syetRnqBggfYg33bI_ekNEsU";
  const cfg = window.DS_PORTAL_CONFIG;
  const $ = id => document.getElementById(id);
  const messages = {
    DENIED:"帳號未啟用或未開放倉管權限。請確認權限表的 Y 欄。",
    ROLE:"請在權限表 Z 欄選擇 OPERATOR 或 MANAGER。",
    SESSION:"登入狀態已失效，請重新使用 DS 帳號登入。",
    AUTH_SERVICE:"DS 登入服務暫時無法驗證，請稍後再試。",
    MASTER:"無法確認倉儲權限表，請聯絡管理員。",
    REVIEW_DENIED:"只有倉儲 MANAGER 可以審核。請重新確認權限。",
    CHANGED:"登入帳號或倉管等級已變動，請重新登入。",
    STALE:"此單已處理或不存在，請更新異常單清單。",
    PHOTO_STALE:"照片狀態已變更，請關閉預覽後按「更新」。",
    COPY_UNAVAILABLE:"無法讀取倉儲測試副本，請確認後端的讀取權限。",
    COPY_HEADER:"測試副本的分頁或欄位已變更，請聯絡管理員。",
    COPY_DATA:"測試副本的筆數或資料格式不符，請聯絡管理員。",
    BUSY:"其他人正在處理資料，請稍後重試。",
    INPUT:"請確認機番、異常類型、條碼與說明。",
    LIMIT:"已達 60 筆測試單上限，請聯絡測試管理員。",
    LOGIN:"DS 登入未成功，請確認帳號密碼及連線。",
    INVALID:"測試服務版本或回應不符，請聯絡測試管理員。",
    BACKEND:"測試服務未就緒，請確認專案授權及網路連線。",
    TIMEOUT:"等待回應逾時。如已送出異常單，請先確認清單。"
  };
  function status(text="", error=false) {
    $("status").textContent = text;
    $("status").classList.toggle("error",error);
  }
  function failure(code) {
    if (!Object.hasOwn(messages,code)) code = "BACKEND";
    return Object.assign(new Error(messages[code]), {code});
  }
  if (top !== window || !cfg || !window.DsAuthTransport ||
      !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.AUTH_API_URL) ||
      !/^AKfy[\w-]{30,200}$/.test(DEPLOYMENT)) {
    $("signin").hidden = true;
    status("請由測試入口開啟。倉儲服務尚未完成設定時，登入功能將保持關閉。",true);
    return;
  }
  const url = "https://script.google.com/macros/s/"+DEPLOYMENT+"/exec";
  const ds = window.DsAuthTransport.create({url:cfg.AUTH_API_URL,clientVersion:cfg.AUTH_CLIENT_VERSION});
  let session, frame, waiting, generation=0;
  const requests = new Set();
  function stored() {
    try { return sessionStorage.getItem(cfg.AUTH_TOKEN_KEY) || localStorage.getItem(cfg.AUTH_TOKEN_KEY) || ""; }
    catch { return ""; }
  }
  function mask(show=false) {
    $("password").type = show ? "text" : "password";
    $("reveal").textContent = show ? "隱藏" : "顯示";
    $("reveal").setAttribute("aria-pressed", String(show));
  }
  function busy(active) {
    for (const id of ["submit","reuse","enter","recheck","password","account","reveal"]) $(id).disabled=active;
    $("cancel").hidden = !active;
  }
  function closeModule() {
    frame = null;
    $("module").replaceChildren();
    $("module").hidden = true;
    $("shell").hidden = false;
  }
  function logout(message="") {
    generation++;
    session = null;
    waiting?.abort();
    waiting = null;
    for (const controller of requests) controller.abort();
    requests.clear();
    closeModule();
    $("signin").reset();
    $("password").value="";
    mask();
    $("display-name").textContent = $("role").textContent = "";
    $("login").hidden = false;
    $("more").hidden = $("enter").hidden = true;
    $("reuse").hidden = !stored();
    busy(false);
    status(message,!!message);
  }
  async function query(s, action, args={}) {
    const controller = new AbortController();
    requests.add(controller);
    const timeout = setTimeout(()=>controller.abort(),45000);
    try {
      const response = await fetch(url, {
        method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},
        body:JSON.stringify({...args,action,version:VERSION,session_token:s.token}),
        credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:controller.signal
      });
      if (!response.ok) throw failure("BACKEND");
      const data = await response.json();
      if (data?.version !== VERSION) throw failure("INVALID");
      if (data.ok !== true) throw failure(data.code);
      const user=data.user;
      if (!user || typeof user.account !== "string" || !user.account.trim() ||
          !["OPERATOR","MANAGER"].includes(user.role) || data.canReview !== (user.role==="MANAGER"))
        throw failure("INVALID");
      if ((s.account && s.account !== user.account) || (s.role && s.role !== user.role) ||
          (s.reused && s.token !== stored())) throw failure("CHANGED");
      return data;
    } catch (err) {
      throw failure(controller.signal.aborted ? "TIMEOUT" : err?.code);
    } finally {
      clearTimeout(timeout);
      requests.delete(controller);
    }
  }
  function openModule() {
    $("shell").hidden=true;
    $("module").hidden=false;
    frame=document.createElement("iframe");
    frame.title="大福倉儲管理測試版";
    frame.src="./warehouse.html";
    $("module").replaceChildren(frame);
  }
  async function authenticate(mode) {
    if (waiting) return;
    const epoch=++generation;
    waiting=new AbortController();
    busy(true);
    let s=session;
    try {
      if (mode==="login") {
        status("正在驗證 DS 帳號…");
        const user_id=$("account").value.trim();
        const login=ds.post("workstation_login",{user_id,password:$("password").value},{signal:waiting.signal});
        $("password").value="";
        mask();
        const result=await login.catch(()=>{throw failure("LOGIN")});
        if (!result.sessionToken || !result.user?.account || !result.permissions) throw failure("LOGIN");
        s={token:result.sessionToken,account:String(result.user.account).trim().toUpperCase()};
      } else if (mode==="reuse") {
        $("password").value="";
        mask();
        s={token:stored(),reused:true};
      }
      if (epoch!==generation) return;
      if (!s?.token) throw failure("SESSION");
      status("正在確認倉儲權限…");
      const {user}=await query(s,"access");
      if (epoch!==generation) return;
      session={...s,account:user.account,role:user.role,displayName:user.displayName || user.account};
      $("login").hidden=true;
      $("more").hidden=$("enter").hidden=false;
      $("display-name").textContent=session.displayName;
      $("role").textContent=session.role==="MANAGER" ? "主管 · MANAGER" : "倉管 · OPERATOR";
      status(session.role==="MANAGER" ? "可查詢、提報與審核測試異常單。" : "可查詢與提報測試異常單。");
      if (mode==="enter") openModule();
    } catch(err) {
      if (epoch===generation) logout(failure(err.code).message);
    } finally {
      if (epoch===generation) { waiting=null; busy(false); }
    }
  }
  window.getDafu080Bridge = source => {
    if (!frame || source!==frame.contentWindow || !session ||
        source.location.href!==new URL("./warehouse.html",location.href).href) return null;
    const s=session;
    const active=()=>session===s && source===frame?.contentWindow;
    async function action(account,op,body) {
      if (!active() || account!==s.account) throw failure("SESSION");
      try {
        const result=await query(s,op,body);
        if (!active()) throw failure("SESSION");
        return result;
      } catch(error) {
        if (active() && !["INPUT","STALE","BUSY","LIMIT","PHOTO_STALE","COPY_UNAVAILABLE","COPY_HEADER","COPY_DATA"].includes(error.code)) logout(error.message);
        throw error;
      }
    }
    let listing;
    return Object.freeze({
      getSessionContext:()=>active() ? {token:true,version:VERSION,profile:{
        user:{account:s.account,displayName:s.displayName,role:s.role},permissions:{dafu_warehouse_enabled:true}
      }} : null,
      async readCopy(account,kind) {
        if (!["plan","catalog"].includes(kind)) throw failure("INVALID");
        const result=await action(account,kind);
        if (kind==="plan" ? !Array.isArray(result.machines) :
            !Array.isArray(result.items) || !Number.isInteger(result.distinct)) throw failure("INVALID");
        return result;
      },
      listDafuIssues(account) {
        if (account!==s.account || !active()) return Promise.reject(failure("SESSION"));
        if (listing) return listing;
        const task=action(account,"list").finally(()=>{if(listing===task)listing=null;});
        return listing=task;
      },
      previewDafuIssue(account,id,at) {
        return action(account,"preview",{id,at});
      },
      async saveDafuIssue(account,fields) {
        const data=await action(account,"report",{fields,requestId:crypto.randomUUID()});
        listing=null;
        return data.record;
      },
      async reviewDafuIssue(account,{id,status}) {
        if (s.role!=="MANAGER") throw failure("REVIEW_DENIED");
        try { return await action(account,"review",{id,status}); } finally {listing=null;}
      },
      back() { if (active()) { closeModule(); void authenticate("recheck"); } }
    });
  };
  $("signin").addEventListener("submit",event=>{event.preventDefault();void authenticate("login");});
  $("reveal").onclick=()=>mask($("password").type==="password");
  for (const id of ["reuse","enter","recheck"]) $(id).onclick=()=>void authenticate(id);
  $("exit").onclick=$("cancel").onclick=()=>logout();
  window.addEventListener("pagehide",()=>logout());
  window.addEventListener("storage",e=>{
    if (e.key!==cfg.AUTH_TOKEN_KEY && e.key!==null) return;
    if (session?.reused && stored()!==session.token) logout(messages.CHANGED);
    $("reuse").hidden=!stored();
  });
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden || !session || waiting) return;
    if (!frame) { void authenticate("recheck"); return; }
    const s=session;
    void query(s,"access").catch(error=>{if (session===s) logout(error.message);});
  });
  logout();
})();
