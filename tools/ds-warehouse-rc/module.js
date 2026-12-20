  const MODULE="./warehouse.html?v=091-ds&ds_shell=1";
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
    host.enter();
    frame=document.querySelector('#moduleFrameHost [data-module-key="dafu"]');
  };
  retry.onclick=()=>check(true);
  function resume(){
    if(!session||document.hidden||!navigator.onLine) return;
    if(visible()||!$("moreModule").classList.contains("hidden")) check();
  }
  document.addEventListener("visibilitychange",resume);
  window.addEventListener("pageshow",resume);
  window.addEventListener("online",resume);
