function createWarehouse(host) {
  "use strict";
  const VERSION = "0.9.1"; // Backend contract. Machine and parts queries are joined in memory.
  // Only the reviewed test deployment may receive the DS session. Never take a URL from storage or the address bar.
  const DEPLOYMENT = "AKfycbzdZFbOqZWQoS7k-ZIz0WMaeOyoAdMf6TI2OTT2SP83VsqdU2kT8OON3irqi5R-x342";
  const ZG_DEPLOYMENT = "AKfycbzCz2cJRRF1_HEYT2CLh3Bisss_k31rIWluZXIYaDlPqA2pU1pk2wx9dkJFe2fFLpirCQ";
  const cfg = window.DS_PORTAL_CONFIG;
  const PHOTO_DEPLOYMENT = "";
  const PHOTO_SERVICE = "rc-photo-1";
  const PREVIEW_DEPLOYMENT = "AKfycbwwc79it4Pf1nibXtq5rfQPpGYxNxeH_WYRulrMzWwTJqpDFhKrwKl6bydQBj7RBiKUuQ";
  const PREVIEW_SERVICE = "rc-preview-1";
  const $ = id => document.getElementById(id);
  const messages = {
    ZG_SETUP:"正光共用庫尚未啟用，請由管理員執行首次設定。",
    ZG_PRIVATE:"無法確認正光資料表為擁有者私人檔案，已暫停存取。",
    ZG_DATA:"共用資料格式異常，請聯絡管理員核對歷程。",
    ZG_INPUT:"請核對必填欄位及資料格式，每批最多 5,000 筆。",
    ZG_STALE:"這筆明細已被其他人修改或移除。請關閉視窗並更新共用清單。",
    ZG_DUP:"品號重複，整批未儲存。請更新共用清單再核對。",
    ZG_FORBIDDEN:"只有倉管主管可以管理共用明細。",
    ZG_UNCERTAIN:"尚未確認寫入結果。請先更新共用清單核對，再決定是否重送。",
    ZG_SERVICE:"無法連線到正光共用庫，請檢查網路及首次授權。",
    DENIED:"帳號未啟用或未開放倉管權限。請確認權限表的 Y 欄。",
    ROLE:"請在權限表 Z 欄選擇 OPERATOR 或 MANAGER。",
    SESSION:"登入狀態已失效，請重新使用 DS 帳號登入。",
    AUTH_SERVICE:"DS 登入服務暫時無法驗證，請稍後再試。",
    MASTER:"無法確認倉儲權限表，請聯絡管理員。",
    REVIEW_DENIED:"只有倉儲 MANAGER 可以審核。請重新確認權限。",
    CHANGED:"登入帳號或倉管等級已變動，請重新登入。",
    STALE:"此單已處理或不存在，請更新異常單清單。",
    PHOTO_STALE:"照片狀態已變更，請關閉預覽後按「更新」。",
    PHOTO_AUTH:"RC 的 OneDrive 尚未授權或需重新連線。請洽管理員。",
    PHOTO_CONFLICT:"雲端已有同名檔案或資料夾位置已變更，已停止以免覆蓋。",
    PHOTO_DATA:"雲端照片與登記內容不符，已停止。請洽管理員。",
    PHOTO_TICKET:"找不到相符的機番和異常單，請更新清單。",
    PHOTO_MISSING:"OneDrive 上找不到這張照片，請洽管理員。",
    PHOTO_RESERVED:"這批編號已預留給其他照片，請核對批次。",
    PHOTO_EXPIRED:"預留已逾期或裝置時間不符，請核對 OneDrive 後重新選取。",
    PHOTO_LIMIT:"本單可用的照片編號不足，請聯絡管理員。",
    PHOTO_INPUT:"照片無法讀取，請改選其他照片。",
    PHOTO_SERVICE:"照片服務暫時無法使用，請稍後重試。",
    PREVIEW_NETWORK:"連線中斷，未收到預覽服務回覆（P01）。",
    PREVIEW_TIMEOUT:"等待預覽服務回覆逾時（P02）。",
    PREVIEW_HTTP:"預覽服務未正常回應（P03）。",
    PREVIEW_FORMAT:"預覽服務回覆格式不符（P04）。",
    PREVIEW_SERVICE:"預覽後端未完成處理（P05）。",
    PREVIEW_VERIFY:"無法核對儲存結果（P06）。",
    PREVIEW_OFFLINE:"RC 預覽服務尚未完成設定。",
    PREVIEW_CONFLICT:"這個編號已有不同的預覽圖，未覆蓋。請先核對 OneDrive 檔名。",
    PREVIEW_MISSING:"未找到這張預覽圖，請更新異常單。",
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
  async function query(s, action, args={}, photo=false) {
    valid(s);
    const controller = new AbortController();
    requests.add(controller);
    const timeout = setTimeout(()=>controller.abort(),photo?90000:45000);
    try {
      const drive=photo===PREVIEW_SERVICE;
      const endpoint = photo ? "https://script.google.com/macros/s/"+(drive?PREVIEW_DEPLOYMENT:PHOTO_DEPLOYMENT)+"/exec" : url;
      const response = await fetch(endpoint, {
        method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},
        body:JSON.stringify({...args,action,version:VERSION,session_token:s.token}),
        credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:controller.signal
      });
      if (!response.ok) throw failure(drive?"PREVIEW_HTTP":photo?"PHOTO_SERVICE":"BACKEND");
      const data = await response.json().catch(err=>{
        if (drive) throw failure("PREVIEW_FORMAT");
        throw err;
      });
      if (drive && data?.service!==PREVIEW_SERVICE) throw failure("PREVIEW_FORMAT");
      if (photo && data?.service!==(drive?PREVIEW_SERVICE:PHOTO_SERVICE)) throw failure("PHOTO_SERVICE");
      if (data?.version !== VERSION) throw failure("INVALID");
      if (drive && data.ok!==true) {
        const codes={PHOTO_SERVICE:"PREVIEW_SERVICE",PHOTO_AUTH:"PREVIEW_OFFLINE",PHOTO_CONFLICT:"PREVIEW_CONFLICT",PHOTO_MISSING:"PREVIEW_MISSING"};
        throw failure(Object.hasOwn(codes,data.code)?codes[data.code]:data.code);
      }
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
      if (photo===PREVIEW_SERVICE) {
        if (controller.signal.aborted) throw failure("PREVIEW_TIMEOUT");
        if (!Object.hasOwn(messages,err?.code)) throw failure("PREVIEW_NETWORK");
      }
      if (photo && (controller.signal.aborted || !err?.code)) throw failure("PHOTO_SERVICE");
      throw Object.assign(failure(controller.signal.aborted ? "TIMEOUT" : err?.code),{badRow:err?.badRow});
    } finally {
      clearTimeout(timeout);
      requests.delete(controller);
    }
  }
  function fresh(s) {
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
  const MODULE="./warehouse.html?v=091-zg-shared1&ds_shell=1";
  const requests=new Set();
  let session,frame,blocked=false;
  const button=$("openField"), retry=$("retryField");
  function current(s) {
    const user=host.identity();
    return !!(s && user && session===s && user.token===s.token && user.account===s.account &&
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
    retry.hidden=mode==="loading"||mode==="unavailable";
  }
  function showTimings(t) {
    const seconds=ms=>ms<100?"不到 0.1 秒":(ms/1000).toFixed(1)+" 秒";
    const write=t.lastWrite;
    $("fieldTiming").textContent=[
      "倉管權限與清單 "+seconds(t.menu-t.start),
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
  function syncIdentity(){
    if(session && !current(session)) logout(messages.CHANGED);
    if(!host.identity()) status("此帳號未開放倉儲，請聯絡管理員。","unavailable");
  }
  function ready(s){
    const role=s.role==="MANAGER"?"主管 · MANAGER":"倉管 · OPERATOR";
    status(role+"　前端 "+VERSION+" · 後端 "+VERSION,"ready");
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
    status(transient(error)?"連線暫時中斷，請重新確認權限。":failure(error.code).message,"error");
  }
  async function load(s) {
    let data;
    try { data=await query(s,"plan",{bundle:!navigator.connection?.saveData}); }
    catch(error) {
      if (!error.code?.startsWith("COPY_")) throw error;
      data=await query(s,"access");
    }
    valid(s);
    const {user}=data;
    if(data.bundle){
      const {fields,rows,equipment,distinct}=data.bundle;
      if(!Array.isArray(fields)||!Array.isArray(rows)||!equipment)throw failure("COPY_DATA");
      const items=rows.map(row=>Object.fromEntries(fields.map((key,i)=>[key,row[i]])));
      s.cache.set("catalog",{value:{items,equipment,distinct,user},at:s.checkedAt});
    }
    if (data.machines) {
      s.latestPlan=unpackPlan(data,null);
      s.cache.set("plan",{value:s.latestPlan,at:s.checkedAt});
    }
    Object.assign(s,{role:user.role,displayName:user.displayName||user.account});
    s.timing.menu=performance.now();
    showTimings(s.timing);
  }
  function revalidate(s,force=false) {
    if(s.checking) return s.checking;
    if(!force && s.role && fresh(s)) { ready(s);return Promise.resolve(); }
    status("正在確認倉管權限與機台清單…","loading");
    if(!s.role) s.timing.start=performance.now();
    s.checking=(s.role?query(s,"access"):load(s)).then(()=>{
      valid(s);
      ready(s);
    }).catch(error=>{failed(s,error);throw error;}).finally(()=>{s.checking=null;});
    return s.checking;
  }
  function check(force=false) {
    syncIdentity();
    const user=host.identity();
    if(!user || (blocked && !force)) return;
    blocked=false;
    session??={...user,cache:new Map(),timing:{}};
    void revalidate(session,force).catch(()=>{});
  }
  function view(name) {
    if(name==="more") check();
  }
  button.onclick=async()=>{
    const s=session;
    if(!current(s)||!s.role) return check(true);
    try { await revalidate(s); } catch { return; }
    if(!current(s)||$("moreModule").classList.contains("hidden")) return;
    s.timing.enter??=performance.now();
    const previous=frame;
    host.enter();
    frame=document.querySelector('#moduleFrameHost [data-module-key="dafu"]');
    if (frame===previous) return;
    // The warehouse supplies the return button while the DS dock is hidden.
    // Return to More if the frame or its project script could not load.
    frame.addEventListener("load",event=>{
      if(event.target!==frame || session!==s)return;
      try { if(frame.contentWindow.fieldWarehouse)return; } catch {}
      const back=visible();
      clear();
      blocked=true;
      if(back)host.back();
      status("倉儲介面載入失敗，請確認連線後重試。","error");
    },{once:true});
  };
  retry.onclick=()=>check(true);
  function resume(){
    if(!session||document.hidden||!navigator.onLine) return;
    if(visible()||!$("moreModule").classList.contains("hidden")) check();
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
      async zgShared(account,action,args={}) {
        if (!active() || account!==s.account) throw failure("SESSION");
        if (!["lookup","list","add","edit","remove","import"].includes(action) ||
            (action!=="lookup" && s.role!=="MANAGER")) throw failure("ZG_FORBIDDEN");
        const service="zg-rc-1", writing=action!=="lookup" && action!=="list";
        const controller=new AbortController();
        requests.add(controller);
        const timer=setTimeout(()=>controller.abort(),60000);
        const unavailable=()=>failure(writing?"ZG_UNCERTAIN":"ZG_SERVICE");
        try {
          const res=await fetch("https://script.google.com/macros/s/"+ZG_DEPLOYMENT+"/exec",{
            method:"POST",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",
            headers:{"Content-Type":"text/plain;charset=utf-8"},signal:controller.signal,
            body:JSON.stringify({...args,service,scope:"zhengguang",action,account,role:s.role,version:VERSION,session_token:s.token})
          });
          if (!res.ok) throw unavailable();
          const data=await res.json();
          if (!active()) throw failure("SESSION");
          if (data?.version!==VERSION || data.service!==service) throw unavailable();
          if (data.ok!==true) {
            if (data.code==="ZG_SERVICE" || !Object.hasOwn(messages,data.code)) throw unavailable();
            const error=failure(data.code);
            if (data.code==="ZG_DUP" && data.part) error.message="「"+data.part+"」"+error.message;
            throw error;
          }
          if (data.action!==action || !data.user) throw unavailable();
          requireIdentity(s,data.user);
          if (action==="lookup") {
            if (data.row!==null && data.row?.part!==args.part) throw unavailable();
          } else if (!Array.isArray(data.rows)) throw unavailable();
          return data;
        } catch (error) {
          if (active() && invalidSession(error)) failed(s,error);
          throw Object.hasOwn(messages,error.code)?error:unavailable();
        } finally {
          clearTimeout(timer);
          requests.delete(controller);
        }
      },
      photoReady:!!PHOTO_DEPLOYMENT,
      previewReady:!!PREVIEW_DEPLOYMENT,
      async drivePreviews(account,op,args={}) {
        if (!active() || s.account!==account) throw failure("SESSION");
        if (!PREVIEW_DEPLOYMENT || !["index","preview","save","reserve"].includes(op)) throw failure("PREVIEW_OFFLINE");
        const request=(action,body)=>{
          if (!active() || s.account!==account) throw failure("SESSION");
          return query(s,action,{...body,service:PREVIEW_SERVICE,project:"dafu-f18p9-s1",account,role:s.role},PREVIEW_SERVICE);
        };
        const uncertain=err=>["PREVIEW_NETWORK","PREVIEW_TIMEOUT","PREVIEW_HTTP","PREVIEW_FORMAT","PREVIEW_SERVICE","BUSY"].includes(err.code);
        // A failed response can follow a successful Drive write. Check the exact slot before any resend.
        async function confirmed() {
          const {id,machine,at,number,name,image}=args;
          let data;
          try { data=await request("preview",{id,machine,at,numbers:[number]}); }
          catch (err) {
            if (err.code==="PREVIEW_MISSING") return null;
            throw err;
          }
          if (data.id!==id || data.machine!==machine || data.at!==at || !Array.isArray(data.images) ||
              data.images.length!==1 || data.images[0]?.number!==number || typeof data.images[0].image!=="string")
            throw failure("PREVIEW_VERIFY");
          if (data.images[0].image!==image) throw failure("PREVIEW_CONFLICT");
          return {id,machine,at,number,name};
        }
        try {
          if (op!=="save") return await request(op,args);
          for (let attempt=0;attempt<2;attempt++) {
            try { return await request(op,args); }
            catch (err) {
              if (!uncertain(err)) throw err;
              const result=await confirmed();
              if (result) return result;
              if (attempt) throw err;
              // Only an authenticated missing-slot response permits a single automatic resend.
              await new Promise(resolve=>setTimeout(resolve,700));
            }
          }
        } catch (error) {
          if (active() && invalidSession(error)) failed(s,error);
          throw error;
        }
      },
      async issuePhotos(account,op,args={}) {
        if(!active() || s.account!==account) throw failure("SESSION");
        if(!PHOTO_DEPLOYMENT || !["index","preflight","upload","preview"].includes(op)) throw failure("PHOTO_AUTH");
        try {
          return await query(s,op,{...args,service:PHOTO_SERVICE,project:"dafu-f18p9-s1",account,role:s.role},true);
        } catch (err) {
          if (active() && invalidSession(err)) failed(s,err);
          throw err;
        }
      },
      async saveDafuIssue(account,fields,requestId=crypto.randomUUID()) {
        try { return (await action(account,"report",{fields,requestId})).record; }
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
