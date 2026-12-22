(() => {
  "use strict";
  const VERSION = "0.9.1"; // Backend contract. Machine and parts queries are joined in memory.
  // Only the reviewed test deployment may receive the DS session. Never take a URL from storage or the address bar.
  const DEPLOYMENT = "AKfycbzdZFbOqZWQoS7k-ZIz0WMaeOyoAdMf6TI2OTT2SP83VsqdU2kT8OON3irqi5R-x342";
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
    CAPACITY:"測試帳空間或單筆容量不足，請縮小批次或聯絡管理員。",
    LEDGER:"庫存帳本資料未通過檢查，已暫停操作。請通知管理員。",
    MIGRATION:"測試帳本與前一版的異動不同，請通知管理員。",
    RECEIPT:"請核對機番、條碼、料號及數量。這批資料仍保留在本機。",
    BARCODE:"條碼已綁定其他料號。這批資料仍保留在本機。",
    JOURNAL:"庫存紀錄不連續，請聯絡管理員。",
    BOM_ROLE:"只有倉管主管可覆核或補扣。",
    BOM_STALE:"用量、出貨或盤點紀錄已變更，請更新履歷後重新核對。",
    BOM_INPUT:"請核對料號、單機用量與修改原因。",
    NO_BOM:"此機台沒有可扣庫的設備用量。",
    COUNT:"請核對料號與實盤整數，零件可填 0。",
    CONFLICT:"其他人已更新資料。請重新載入並核對數量或單號。",
    PICKUP_ROLE:"提貨完成須由倉管主管確認。",
    ORDER:"請核對 P／B 單，B 單不可重複。",
    PALLET:"P 單已使用，請核對單號。",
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
  const ds = window.DsAuthTransport.create({url:cfg.AUTH_API_URL,clientVersion:cfg.AUTH_CLIENT_VERSION,
    bridge:window.DsAuthBridge?.create({url:cfg.AUTH_API_URL})});
  const TAB_KEY="ds-dafu-field-tab-v1", MODULE="./warehouse.html?v=091-supplement1";
  const CHECK_MS=60000, COPY_MS=300000;
  let session, frame, waiting, expiryTimer, generation=0;
  const requests = new Set();
  function stored() {
    try { return sessionStorage.getItem(cfg.AUTH_TOKEN_KEY) || localStorage.getItem(cfg.AUTH_TOKEN_KEY) || ""; }
    catch { return ""; }
  }
  // Store only enough to reauthenticate after a reload. Never copy a workstation token.
  function saveTab() {
    try {
      const {account,role,reused,token,expires}=session;
      sessionStorage.setItem(TAB_KEY,JSON.stringify({account,role,expires,inModule:!$("module").hidden,
        ...(reused ? {reused:true} : {token})}));
      session.saved=true;
    } catch { /* Storage disabled: keep the active page usable. */ }
  }
  function savedTab() {
    try {
      const data=JSON.parse(sessionStorage.getItem(TAB_KEY));
      if (!data?.account || !data.role) return null;
      return {account:data.account,role:data.role,expires:data.expires,reused:data.reused===true,
        token:data.reused===true ? stored() : data.token,inModule:data.inModule===true};
    } catch { return null; }
  }
  function valid(s) {
    if (!s?.token || (s.expires && Date.now()>=s.expires)) throw failure("SESSION");
    if (s.reused && stored()!==s.token) throw failure("CHANGED");
  }
  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    if (!session?.expires) return;
    const remaining=session.expires-Date.now();
    if (remaining<=0) return logout(messages.SESSION);
    expiryTimer=setTimeout(scheduleExpiry,Math.min(remaining,86400000));
  }
  function transient(err) {
    return ["AUTH_SERVICE","BACKEND","TIMEOUT","BUSY","MASTER"].includes(err.code);
  }
  function mask(show=false) {
    $("password").type = show ? "text" : "password";
    $("reveal").textContent = show ? "隱藏" : "顯示";
    $("reveal").setAttribute("aria-pressed", String(show));
  }
  function busy(active) {
    for (const id of ["submit","reuse","restore","enter","recheck","password","account","reveal"]) $(id).disabled=active;
    $("cancel").hidden = !active;
  }
  function showPortal() {
    $("module").hidden = true;
    $("shell").hidden = false;
  }
  function logout(message="",keepTab=false) {
    generation++;
    clearTimeout(expiryTimer);
    if (!keepTab) {
      try { sessionStorage.removeItem(TAB_KEY); } catch {}
    }
    $("forget").hidden=$("restore").hidden=!keepTab;
    session = null;
    waiting?.abort();
    waiting = null;
    for (const controller of requests) controller.abort();
    requests.clear();
    frame=null;
    $("module").replaceChildren();
    showPortal();
    $("signin").reset();
    $("password").value="";
    mask();
    $("timing").textContent=$("display-name").textContent=$("role").textContent="";
    $("login").hidden = false;
    $("more").hidden = $("enter").hidden = true;
    $("reuse").hidden = !stored();
    busy(false);
    status(message,!!message);
  }
  function requireIdentity(s,user) {
    if ((s.account && s.account !== user.account) || (s.role && s.role !== user.role)) throw failure("CHANGED");
  }
  function invalidSession(error) {
    return ["DENIED","ROLE","SESSION","CHANGED","REVIEW_DENIED","INVALID"].includes(error.code);
  }
  async function query(s, action, args={}) {
    valid(s);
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
      if (data.ok !== true) throw Object.assign(failure(data.code),{badRow:data.badRow});
      const user=data.user;
      if (!user || typeof user.account !== "string" || !user.account.trim() ||
          !["OPERATOR","MANAGER"].includes(user.role) || data.canReview !== (user.role==="MANAGER"))
        throw failure("INVALID");
      valid(s);
      requireIdentity(s,user);
      s.checkedAt=Date.now();
      return data;
    } catch (err) {
      throw Object.assign(failure(controller.signal.aborted ? "TIMEOUT" : err?.code),{badRow:err?.badRow});
    } finally {
      clearTimeout(timeout);
      requests.delete(controller);
    }
  }
  // Start this separately authorized read alongside plan only after a successful
  // DS login. A reused token must first pass the warehouse's own identity check.
  function preloadCatalog(s,epoch) {
    if (document.hidden || navigator.connection?.saveData) return;
    const entry={};
    s.cache.set("catalog",entry);
    entry.pending=query(s,"catalog").then(data=>{
      if (generation!==epoch) throw failure("SESSION");
      requireIdentity(s,data.user);
      if (!Array.isArray(data.items) || !Number.isInteger(data.distinct)) throw failure("COPY_DATA");
      entry.at=Date.now();
      entry.value=data;
      entry.pending=null;
      return data;
    });
    // Failure of an optional read must not block the plan. Only an explicit
    // session failure closes this login, never a newer one.
    entry.pending.catch(error=>{
      if (s.cache.get("catalog")===entry) s.cache.delete("catalog");
      if (generation===epoch && invalidSession(error)) logout(error.message);
    });
  }
  function showTimings(t) {
    const seconds=ms=>(ms/1000).toFixed(1)+" 秒";
    const wait=ms=>ms<100 ? "不到 0.1 秒" : seconds(ms);
    const lines=[
      (t.direct ? "DS 登入 "+seconds(t.verified-t.start) : "沿用登入")+" · "+
        (t.plan ? "權限與機台清單 " : "倉管驗證 ")+seconds(t.menu-t.verified),
      "到工作台 "+seconds(t.menu-t.start)
    ];
    if (t.lastWrite) lines.push(t.lastWrite.kind+" · 雲端確認 "+wait(t.lastWrite.ms));
    if (t.machineAt) lines.push("進入倉儲到機台顯示 "+wait(t.machineAt-t.enter));
    if (t.catalogAt) {
      lines.push("點選料件到可查詢 "+wait(t.catalogAt-t.catalogClick));
      lines.push("從登入到料件可查詢 "+seconds(t.catalogAt-t.start)+"（含操作及停留）");
    }
    $("timing").replaceChildren();
    lines.forEach((line,index)=>{
      if (index) $("timing").append(document.createElement("br"));
      $("timing").append(line);
    });
  }
  function openModule(clicked=performance.now()) {
    session.timing.enter ??= clicked;
    $("shell").hidden=true;
    $("module").hidden=false;
    saveTab();
    if (frame) return;
    frame=document.createElement("iframe");
    frame.title="鼎世倉儲管理測試版";
    frame.src=MODULE;
    $("module").replaceChildren(frame);
  }
  function permissionMessage() {
    status(session.role==="MANAGER" ? "可確認提貨完成及審核異常單。" : "可入料、盤點及登錄出貨。提貨完成由主管確認。");
  }
  function fresh(s) {
    const age=Date.now()-s.checkedAt;
    return age>=0 && age<CHECK_MS;
  }
  function intakeOpen() {
    return !$("module").hidden && frame?.contentDocument?.getElementById("intake-view")?.hidden===false;
  }
  function revalidate(s,force=false) {
    if (s.checking) return s.checking;
    if (!force && fresh(s)) return Promise.resolve();
    s.checking=query(s,"access").then(()=>{
      if (session===s) permissionMessage();
    }).catch(err=>{
      if (session===s) {
        if (!transient(err)) logout(err.message);
        else {
          s.checkedAt=0;
          // A failed background check must not hide the local intake form.
          // Keep access stale and let each cloud request verify the operator.
          if (!intakeOpen()) {
            showPortal();
            status("連線暫時中斷，已保留畫面。請按「鼎世倉儲管理」重試。",true);
          }
        }
      }
      throw err;
    }).finally(()=>{s.checking=null;});
    return s.checking;
  }
  function resume() {
    if (document.hidden || !session || waiting) return;
    try { valid(session); } catch(err) { return logout(err.message); }
    if (!navigator.onLine && intakeOpen()) return; // The online event resumes checks.
    void revalidate(session).catch(()=>{});
  }
  function unpackPlan(data,previous) {
    if(!Array.isArray(data.machines) || !Array.isArray(data.stock) || !Number.isSafeInteger(data.sequence) ||
      (data.base!==null && data.base!==previous?.sequence))throw failure("INVALID");
    const balances=data.base===null?{}:{...previous.balances};
    for(const [part,unit,value,countedAt,revision] of data.stock){
      if(!part || !unit || !Number.isSafeInteger(value) || !Number.isSafeInteger(revision))throw failure("INVALID");
      balances[part+"|"+unit]={value,countedAt,revision,known:true};
    }
    if(Object.keys(balances).length!==412)throw failure("LEDGER");
    const {stock,bundle,results,ack,...plan}=data;
    return {...plan,balances};
  }
  async function authenticate(mode) {
    if (waiting) return;
    if (session) {
      const clicked=performance.now();
      try { valid(session); } catch(err) { return logout(err.message); }
      const s=session;
      if (mode==="enter" && fresh(s) && !s.checking) return openModule(clicked);
      $("enter").disabled=$("recheck").disabled=true;
      status("正在確認倉儲權限…");
      try {
        await revalidate(s,true);
        if (session===s && mode==="enter") openModule(clicked);
      } catch { /* revalidate reports the failure */ }
      finally { if (session===s) $("enter").disabled=$("recheck").disabled=false; }
      return;
    }
    const epoch=++generation;
    waiting=new AbortController();
    $("forget").hidden=$("restore").hidden=true;
    busy(true);
    const start=performance.now();
    let s;
    try {
      if (mode==="login") {
        status("正在驗證 DS 帳號…");
        const user_id=$("account").value.trim();
        const login=ds.post("workstation_login",{user_id,password:$("password").value},{signal:waiting.signal});
        $("password").value="";
        mask();
        const result=await login.catch(()=>{throw failure("LOGIN")});
        if (!result.sessionToken || !result.user?.account || !result.permissions) throw failure("LOGIN");
        const expires=/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(result.expiresAt)
          ? Date.parse(result.expiresAt.replace(" ","T")+"+08:00") : 0;
        s={token:result.sessionToken,account:String(result.user.account).trim().toUpperCase(),expires};
      } else if (mode==="restore") {
        s=savedTab();
      } else if (mode==="reuse") {
        $("password").value="";
        mask();
        s={token:stored(),reused:true};
      }
      if (epoch!==generation) return;
      valid(s);
      const verified=performance.now();
      status("正在確認倉儲權限並讀取機台清單…");
      // plan performs the same DS and Y/Z checks as access. A broken copy
      // must not prevent access to the other views or grant access on its own.
      let data;
      s.cache=new Map();
      const plan=query(s,"plan",{bundle:!navigator.connection?.saveData});
      try { data=await plan; }
      catch(err) {
        if (epoch!==generation || !err.code.startsWith("COPY_")) throw err;
        data=await query(s,"access");
      }
      if (epoch!==generation) return;
      const {user}=data;
      Object.assign(s,{account:user.account,role:user.role,displayName:user.displayName || user.account});
      if(data.bundle){
        const {fields,rows,equipment,distinct}=data.bundle;
        if(!Array.isArray(fields)||!Array.isArray(rows)||!equipment)throw failure("COPY_DATA");
        const items=rows.map(row=>Object.fromEntries(fields.map((key,i)=>[key,row[i]])));
        s.cache.set("catalog",{value:{items,equipment,distinct,user},at:s.checkedAt});
      }else preloadCatalog(s,epoch);
      if(data.machines)data=unpackPlan(data,null);
      s.timing={start,verified,direct:mode==="login",plan:Array.isArray(data.machines),menu:performance.now()};
      session=s;
      if (s.timing.plan) {
        s.latestPlan=data;
        s.cache.set("plan",{value:data,at:s.checkedAt});
      }
      scheduleExpiry();
      if (!session) return;
      $("login").hidden=true;
      $("more").hidden=$("enter").hidden=false;
      $("display-name").textContent=session.displayName;
      $("role").textContent=session.role==="MANAGER" ? "主管 · MANAGER" : "倉管 · OPERATOR";
      showTimings(s.timing);
      permissionMessage();
      if (s.inModule) openModule();
      else saveTab();
    } catch(err) {
      if (epoch===generation) logout(failure(err.code).message,mode==="restore" && transient(err));
    } finally {
      if (epoch===generation) { waiting=null; busy(false); }
    }
  }
  window.getDafuFieldBridge = source => {
    if (!frame || source!==frame.contentWindow || !session ||
        source.location.href!==new URL(MODULE,location.href).href) return null;
    const s=session;
    const active=()=>session===s && source===frame?.contentWindow;
    function rememberPlan(data) {
      // A slow read or a delayed retry may finish after a newer movement.
      if (!Number.isSafeInteger(data.sequence)) throw failure("INVALID");
      if (s.latestPlan && s.latestPlan.sequence>data.sequence) data=s.latestPlan;
      s.latestPlan=data;
      s.cache.set("plan",{value:data,at:Date.now()});
      return data;
    }
    async function action(account,op,body) {
      if (!active() || account!==s.account) throw failure("SESSION");
      try {
        // Each reply is relative to its own immutable starting snapshot. An
        // overlapping refresh may have advanced the session in the meantime.
        const previous=s.latestPlan, started=performance.now();
        const stock=["plan","move","receive"].includes(op);
        const result=await query(s,op,{...body,account:s.account,role:s.role,since:stock?previous?.sequence:undefined});
        if (!active()) throw failure("SESSION");
        if(stock){
          const view=unpackPlan(result,previous);
          if(op!=="plan"){
            s.timing.lastWrite={kind:op==="receive"?"入料 "+body.rows.length+" 筆":({count:"盤點",bomReview:"用量覆核",bomSupplement:"提貨補扣"})[body.work.action]||"出貨／提貨",ms:performance.now()-started};
            showTimings(s.timing);
          }
          return {...view,ack:result.ack,results:result.results};
        }
        return result;
      } catch(error) {
        if (active() && invalidSession(error)) logout(error.message);
        throw error;
      }
    }
    // Share pending reads. A write or logout detaches the old entry, so a
    // late response can never put pre-edit rows back into the active cache.
    async function read(account,kind,force) {
      if (!active() || account!==s.account) throw failure("SESSION");
      try { valid(s); } catch(err) { logout(err.message); throw err; }
      const current=s.cache.get(kind);
      if (current?.pending) return current.pending.then(value=>s.cache.get(kind)?.value||value);
      const age=Date.now()-current?.at;
      if (!force && age>=0 && age<(kind==="catalog"?COPY_MS:15000)) {
        if (!fresh(s) || s.checking) await revalidate(s);
        if (!active()) throw failure("SESSION");
        if (s.cache.get(kind)!==current) return read(account,kind,false);
        return current.value;
      }
      const entry={};
      s.cache.set(kind,entry);
      entry.pending=action(account,kind);
      try {
        const data=await entry.pending;
        if (!Array.isArray(kind==="plan"?data.machines:data.items) ||
            (kind==="catalog" && !Number.isInteger(data.distinct))) throw failure("INVALID");
        if (kind==="plan") return rememberPlan(data);
        entry.value=data;
        entry.at=Date.now();
        return data;
      } catch(err) {
        if (s.cache.get(kind)===entry) s.cache.delete(kind);
        throw err;
      } finally { entry.pending=null; }
    }
    return Object.freeze({
      // Use the portal's monotonic clock for both the click and the rendered
      // view. Never persist timings or include user data in the measurements.
      viewTimer(kind) {
        const t=s.timing, clicked=performance.now();
        const machine=kind==="plan";
        return ()=>{
          if (!active() || document.hidden || $("module").hidden) return;
          if (machine && !t.machineAt) t.machineAt=performance.now();
          else if (kind==="catalog" && !t.catalogAt) {
            t.catalogClick=clicked;
            t.catalogAt=performance.now();
          } else return;
          showTimings(t);
        };
      },
      getSessionContext:()=>active() ? {token:true,version:VERSION,profile:{
        user:{account:s.account,displayName:s.displayName,role:s.role},permissions:{dafu_warehouse_enabled:true}
      }} : null,
      async ledger(account,op,params) {
        if(!["log","counts","barcode","bomAudit"].includes(op))throw failure("REQUEST");
        return action(account,op,params);
      },
      async readCopy(account,kind,force=false) {
        if (!["plan","catalog"].includes(kind)) throw failure("INVALID");
        return read(account,kind,force);
      },
      async move(account,work) {
        try {
          const data=await action(account,"move",{work});
          if(data.ack?.id!==work.id || !Array.isArray(data.machines)) throw failure("BACKEND");
          const plan=rememberPlan(data);
          return work.action==="bomSupplement"?{...data.ack,plan}:data.ack;
        } catch(error) {
          s.cache.delete("plan");
          if(["CAPACITY","CONFLICT","PALLET","INPUT","ORDER","PICKUP_ROLE","COUNT","NO_BOM","BOM_STALE","BOM_ROLE","BOM_INPUT"].includes(error.code))
            return {id:work.id,state:"error",message:error.message};
          throw error;
        }
      },
      async saveDafuReceipts(account,rows) {
        try {
          const data=await action(account,"receive",{rows});
          rememberPlan(data);
          return {results:data.results};
        } catch(error) {
          s.cache.delete("plan");
          if(Number.isInteger(error.badRow) && error.badRow>=0 && error.badRow<rows.length)
            return {results:rows.map((row,i)=>({id:row.id,state:i===error.badRow?"error":"retry",
              message:i===error.badRow?error.message:"整批尚未入帳。請先核對異常列，再按「立即同步」送出其餘資料。"}))};
          if(["CAPACITY","RECEIPT","BARCODE","CONFLICT","INPUT","LEDGER"].includes(error.code)) return {results:rows.map(row=>({id:row.id,state:"retry",message:error.message}))};
          throw error;
        }
      },
      listDafuIssues(account,force=false) {
        return read(account,"list",force);
      },
      async saveDafuIssue(account,fields) {
        try { return (await action(account,"report",{fields,requestId:crypto.randomUUID()})).record; }
        finally { s.cache.delete("list"); }
      },
      async reviewDafuIssue(account,{id,status}) {
        if (s.role!=="MANAGER") throw failure("REVIEW_DENIED");
        try { return await action(account,"review",{id,status}); } finally { s.cache.delete("list"); }
      },
      back() { if (active()) { showPortal(); saveTab(); resume(); } }
    });
  };
  $("signin").addEventListener("submit",event=>{event.preventDefault();void authenticate("login");});
  $("reveal").onclick=()=>mask($("password").type==="password");
  for (const id of ["reuse","restore","enter","recheck"]) $(id).onclick=()=>void authenticate(id);
  $("exit").onclick=$("forget").onclick=$("cancel").onclick=()=>logout();
  window.addEventListener("pageshow",event=>{
    if (!event.persisted) return;
    // A newer history entry in this tab may have signed out or switched users.
    if (session?.saved) {
      const saved=savedTab();
      if (saved?.token!==session.token || saved.account!==session.account || saved.role!==session.role)
        return logout(messages.CHANGED,!!saved);
    }
    resume();
  });
  window.addEventListener("online",resume);
  window.addEventListener("storage",e=>{
    if (e.key!==cfg.AUTH_TOKEN_KEY && e.key!==null) return;
    if (session?.reused && stored()!==session.token) logout(messages.CHANGED);
    $("reuse").hidden=!stored();
  });
  document.addEventListener("visibilitychange",resume);
  if (savedTab()) void authenticate("restore");
  else logout();
})();
