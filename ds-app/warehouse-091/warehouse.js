// Installed once for an eligible DS profile. No account, token or row is put in markup.
export function install(host){
  const grid=document.getElementById("moreGrid");
  grid.insertAdjacentHTML("beforebegin",`
    <style>
      #fieldBox[hidden],#fieldBox [hidden],#fieldBox:not([hidden]) + #moreGrid.no-other-tools{display:none!important}
      #appShell.module-mode.warehouse-mode .bottom-nav{display:none!important}
      #appShell.module-mode.warehouse-mode .main-view{bottom:0!important}
      #appShell.module-mode.warehouse-mode{max-height:100dvh!important}
      #appShell.module-mode.warehouse-mode #moduleFrameHost [data-module-key="dafu"]{
        height:100%!important;
        background:radial-gradient(ellipse at 16% 10%,#352655,transparent 62%),#18162e;
      }
      /* A shorter desktop window can trip the virtual keyboard guard. */
      @media(hover:hover) and (pointer:fine){
        html.ds-keyboard-open #appShell.warehouse-mode .ds-module-context-bar,
        html.ds-keyboard-open #appShell:not(.module-mode):has(#moreModule:not(.hidden) #fieldBox) .bottom-nav{
          visibility:visible!important;opacity:1!important;pointer-events:auto!important;transform:none!important
        }
      }
      #fieldBox{margin:12px 0 20px}
#openField{width:100%;display:flex;align-items:center;gap:18px;background:linear-gradient(115deg,#50398cde,#31286ccb 60%,#293972db);border:1px solid #b8a8ff5c;box-shadow:inset 0 1px 0 #ede9ff22;transition:border-color .18s}
#openField svg{width:46px;flex:none;color:#d4c1ff}
#openField strong{font-size:20px;line-height:1.4;color:#fff}
#openField span span{color:#d4dafa;font-size:14px}
#openField .field-arrow{font-size:32px;color:white;margin-left:auto}
#openField:enabled:is(:hover,:focus-visible){border-color:#c9baff;cursor:pointer}
#openField:disabled{opacity:.8}
#fieldBox .field-info{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;justify-content:space-between;padding:6px 3px;color:#a3ecd8;min-height:46px;font-size:14px}
#fieldTiming{font-size:13px;line-height:1.7;color:var(--muted);margin:4px 3px}
@media(max-width:530px){#openField{gap:11px;padding:14px}
  #openField svg{width:34px}
  #openField strong{font-size:18px}
}
    </style>
    <section id="fieldBox" hidden aria-label="鼎世倉儲管理">
          <button class="tool-card" type="button" id="openField" disabled>
            <svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"><path d="M5 40V16L24 6l19 10v24H5zM14 40V21h20v19M14 27h20m-20 7h20"/></svg>
            <span><strong>鼎世倉儲管理</strong><span>RC 測試帳 · 入料、盤點與出貨會同步至現場 BETA</span></span>
            <span class="field-arrow" aria-hidden="true">›</span>
          </button>
          <div class="field-info">
            <span id="fieldStatus" role="status"></span>
            <button id="retryField" type="button" class="text-btn" hidden>重試連線</button>
          </div>
          <div id="fieldTiming" aria-live="polite"></div>
        </section>

  `);
  const box=document.getElementById("fieldBox");
  return createWarehouse({...host,status(message,mode){
    box.hidden=!message||mode==="unavailable";
  }});
}

function createWarehouse(host) {
  "use strict";
  const VERSION = "0.9.1"; // Backend contract. Machine and parts queries are joined in memory.
  // Only the reviewed test deployment may receive the DS session. Never take a URL from storage or the address bar.
  const DEPLOYMENT = "AKfycbzdZFbOqZWQoS7k-ZIz0WMaeOyoAdMf6TI2OTT2SP83VsqdU2kT8OON3irqi5R-x342";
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
  function failure(code) {
    if (!Object.hasOwn(messages,code)) code = "BACKEND";
    return Object.assign(new Error(messages[code]), {code});
  }
  const url = "https://script.google.com/macros/s/"+DEPLOYMENT+"/exec";
  const CHECK_MS=60000, COPY_MS=300000;
  function transient(err) {
    return ["AUTH_SERVICE","BACKEND","TIMEOUT","BUSY","MASTER"].includes(err.code);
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
  function fresh(s) {
    if(!s.checkedAt)return false;
    const age=Date.now()-s.checkedAt;
    return age>=0 && age<CHECK_MS;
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
  const MODULE="./warehouse-091/warehouse.html?v=091-projects05-ds1&ds_shell=1";
  const requests=new Set();
  let session,frame,blocked=false;
  const button=$("openField"), retry=$("retryField");
  function current(s) {
    const user=host.identity();
    return !!(s && user && session===s && user.token===s.token && user.account===s.account && user.role===s.role &&
      (!user.expires || user.expires>Date.now()));
  }
  function valid(s) {
    if (!current(s)) throw failure("SESSION");
  }
  function visible() {
    return !!frame && !frame.classList.contains("hidden") && !$("moduleModule").classList.contains("hidden");
  }
  function status(message,mode){
    host.status?.(message,mode);
    $("fieldStatus").textContent=message;
    button.disabled=mode!=="ready";
    button.hidden=mode==="denied"||mode==="unavailable";
    retry.hidden=mode!=="error";
  }
  function showTimings(t) {
    const seconds=ms=>ms<100?"不到 0.1 秒":(ms/1000).toFixed(1)+" 秒";
    const write=t.lastWrite;
    $("fieldTiming").textContent=[
      t.machineAt?"機台清單 "+seconds(t.machineAt-t.enter):"",
      t.catalogAt?"設備 Parts "+seconds(t.catalogAt-t.catalogClick):"",
      write?write.kind+" · 雲端確認 "+seconds(write.ms):""
    ].filter(Boolean).join("　");
  }
  function clear() {
    blocked=false;
    session=null;
    for (const controller of requests) controller.abort();
    requests.clear();
    frame?.remove();
    frame=null;
    $("fieldTiming").textContent="";
    status("","loading");
  }
  function logout(message) {
    const back=visible();
    clear();
    blocked=true;
    status(message,"denied");
    if (back) host.back();
  }
  function ready(s){
    const role=s.role==="MANAGER"?"主管 · MANAGER":"倉管 · OPERATOR";
    status(role+(s.checkedAt?"　前端 "+VERSION+" · 後端 "+VERSION:""),"ready");
  }
  function syncIdentity(){
    const user=host.identity();
    const leave=visible()&&!current(session);
    if(!current(session))clear();
    if(user){
      blocked=false;
      session??={...user,cache:new Map(),timing:{},checkedAt:0};
      ready(session);
    }
    if(leave)host.back();
  }
  function failed(s,error) {
    if (s!==session) return;
    if (error.code==="SESSION" && host.expired) return host.expired();
    if (error.code==="DENIED"||error.code==="ROLE") {
      logout(error.message);
      host.status?.(error.message,"unavailable");
      return;
    }
    if (invalidSession(error)) return logout(error.message);
    // A temporary outage keeps the active module, draft and local queue intact.
    s.checkedAt=0;
    status(error.code==="MASTER"?messages.MASTER:transient(error)?"倉儲暫時無法連線，請稍後重試。":failure(error.code).message,"error");
  }
  function cacheBundle(s,data){
    if(!data.bundle||s.cache.has("catalog"))return;
    const {fields,rows,equipment,distinct}=data.bundle;
    if(!Array.isArray(fields)||!Array.isArray(rows)||!equipment)throw failure("COPY_DATA");
    const items=rows.map(row=>Object.fromEntries(fields.map((key,i)=>[key,row[i]])));
    s.cache.set("catalog",{value:{items,equipment,distinct,user:data.user},at:s.checkedAt});
  }
  function revalidate(s){
    if(s.checking)return s.checking;
    if(fresh(s))return Promise.resolve();
    status("正在更新倉儲連線…","loading");
    s.checking=query(s,"access").then(()=>{
      valid(s);
      ready(s);
    }).catch(error=>{failed(s,error);throw error;}).finally(()=>{s.checking=null;});
    return s.checking;
  }
  function view(name){
    if(name==="more"&&!blocked)syncIdentity();
  }
  button.onclick=async()=>{
    const s=session;
    if(!current(s))return;
    // Fresh frames start with an authenticated plan read. An older, retained
    // frame must pass revalidation before showing its cached data again.
    if(frame && !fresh(s)){
      try { await revalidate(s); } catch { return; }
    }
    if(!current(s)||$("moreModule").classList.contains("hidden"))return;
    s.timing.enter??=performance.now();
    const previous=frame;
    host.enter();
    frame=document.querySelector('#moduleFrameHost [data-module-key="dafu"]');
    if(frame===previous)return;
    // Without the dock, a failed iframe would also remove the only way back.
    frame.addEventListener("load",event=>{
      if(event.target!==frame || session!==s)return;
      try{if(frame.contentWindow.fieldWarehouse)return;}catch{}
      const back=visible();
      clear();
      if(back){host.back();host.onFrameError();}
    },{once:true});
  };
  retry.onclick=()=>{
    if(current(session))void revalidate(session).catch(()=>{});
  };
  function resume(){
    if(current(session)&&visible()&&!document.hidden&&navigator.onLine&&!fresh(session)&&!session.cache.get("plan")?.pending)
      void revalidate(session).catch(()=>{});
  }
  document.addEventListener("visibilitychange",resume);
  window.addEventListener("pageshow",resume);
  window.addEventListener("online",resume);
  window.getDafuFieldBridge = source => {
    if (!frame || source!==frame.contentWindow || !session ||
        source.location.href!==new URL(MODULE,location.href).href) return null;
    const s=session;
    const active=()=>current(s) && source===frame?.contentWindow;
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
        const bundle=op==="plan"&&!previous&&!navigator.connection?.saveData;
        const result=await query(s,op,{...body,account:s.account,role:s.role,since:stock?previous?.sequence:undefined,bundle:bundle||undefined});
        if (!active()) throw failure("SESSION");
        if(stock){
          const view=unpackPlan(result,previous);
          if(bundle)cacheBundle(s,result);
          if(op!=="plan"){
            s.timing.lastWrite={kind:op==="receive"?"入料 "+body.rows.length+" 筆":({count:"盤點",bomReview:"用量覆核",bomSupplement:"提貨補扣"})[body.work.action]||"出貨／提貨",ms:performance.now()-started};
            showTimings(s.timing);
          }
          return {...view,ack:result.ack,results:result.results};
        }
        return result;
      } catch(error) {
        if (active() && invalidSession(error)) failed(s,error);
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
          if (!active() || document.hidden || !visible()) return;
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
      back() { if (active()) host.back(); }
    });
  };
  return Object.freeze({clear,syncIdentity,view});
}
