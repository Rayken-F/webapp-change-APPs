function fieldBridge() {
  const $=id=>document.getElementById(id);
  const denied=$("authorization-message");
  denied.hidden=false;
  if(parent===window) return null;
  let api;
  try { if(parent.location.origin===location.origin) api=parent.getDafuFieldBridge?.(window); }
  catch {return null;}
  const identity=api?.getSessionContext();
  if(!identity?.profile.permissions?.dafu_warehouse_enabled || identity.version!=="0.9.0" || !api.move) return null;
  window.DS_PORTAL_CONTEXT={embedded:true};
  denied.hidden=true;
  $("warehouse-backend").textContent="後端 "+identity.version;
  $("return-to-portal").onclick=api.back;
  const toTop=$("field-to-top");
  function syncToTop(){
    const hide=window.scrollY<160;
    if(toTop.hidden!==hide)toTop.hidden=hide;
  }
  window.addEventListener("scroll",syncToTop,{passive:true});
  syncToTop();
  toTop.onclick=event=>{
    if(event.detail===0)$("warehouse-menu").focus({preventScroll:true});
    window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };

  const key=p=>p.partNumber+"|"+p.unit;
  const candidate=p=>p.unit && !["費用與配給","加工與運務"].includes(p.category);
  const partsMap=items=>{
    const parts=new Map();
    for(const p of items) if(candidate(p)&&!parts.has(key(p))) parts.set(key(p),p);
    return parts;
  };
  function tableFor(model,equipment){
    const table=equipment.models[model];
    return table?.use?equipment.models[table.use]:table;
  }
  // The DS-gated catalog is an immutable, server-verified copy. Use it as
  // the opening ledger, never as another receipt on refresh or on login.
  const openings=new WeakMap();
  async function openingFor(items){
    if(openings.has(items))return openings.get(items);
    const totals=new Map();
    for(const p of items){
      if(!candidate(p))continue;
      const id=key(p), n=(totals.get(id)??0)+p.quantity;
      if(!Number.isSafeInteger(p.quantity)||p.quantity<0||!Number.isSafeInteger(n))throw Error("期初數量格式有誤");
      totals.set(id,n);
    }
    // Never silently rebase stock on a future catalog or changed quantities.
    const bytes=new TextEncoder().encode(JSON.stringify([...totals]));
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    const digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
    if(digest!=="55e62492d09eaaea367f900d0f4a16389f7027de71e2139970c43b6ecf986d4a")
      throw Error("期初清冊與確認的版本不符，請先核對資料");
    const event={direction:"count",opening:true,at:"2026-12-20",by:"系統期初",note:"首次盤點 · 採購單入庫量",
      lines:[...totals].map(([id,n])=>[id,n,null])};
    openings.set(items,event);
    return event;
  }
  async function stockState(plan,copy,history=false){
    if(plan.events.some(e=>e.opening)||!copy.items.some(p=>p.quantity!=null))return plan;
    const opening=await openingFor(copy.items);
    // Before the first physical count V9 reports net movements, even when
    // known=false. After a count it reports the absolute balance. Preserve
    // revision numbers so a stale physical count cannot overwrite a movement.
    const balances={...plan.balances};
    for(const [id,n] of opening.lines){
      const b=balances[id];
      if(!b?.countedAt)balances[id]={...b,value:n+(b?.value??0),known:true,countedAt:opening.at};
    }
    return {...plan,balances,events:history?countHistory(plan,copy,opening):plan.events};
  }
  function countHistory(plan,copy,opening){
    // Only a first physical count needs its original balance rebased. V9
    // stores null for that original when only equipment has moved. Recover
    // those movements from the pinned model, excluding holds and pickup.
    const before=new Map(opening.lines.map(([id,n])=>[id,n]));
    const models=new Map(plan.machines.map(row=>[row.machine,row.model]));
    const history=[opening];
    for(const e of plan.events.slice().reverse()){
      if(e.direction==="count"){
        const lines=e.lines.map(([id,n,old])=>{
          const original=before.has(id)?before.get(id):old;
          before.delete(id);
          return [id,n,original];
        });
        history.push({...e,lines});
      }else if(e.direction==="inbound"){
        const id=key(e);
        if(before.has(id))before.set(id,before.get(id)+e.quantity);
      }else if(e.kind==="equipment"&&e.quantity&&["prepare","cancel"].includes(e.direction)){
        const rows=tableFor(models.get(e.machine),copy.equipment).rows;
        const sign=e.direction==="prepare"?-1:1;
        for(const [part,,unit,n,,flag] of rows){
          const id=part+"|"+unit;
          if(flag!=="hold"&&before.has(id))before.set(id,before.get(id)+sign*n);
        }
      }
    }
    return history.reverse();
  }
  // Only the drawing and catalog join is shared. A refreshed catalog supplies
  // new table objects, and a machine's shipment and balances never enter here.
  const templates=new WeakMap();
  function templateFor({equipment,items},table) {
    if(templates.has(table))return templates.get(table);
    const seen=new Set(),parts=[];
    const lookup=new Map(items.filter(r=>candidate(r)&&r.fabrication===equipment.fabrication)
      .map(r=>[JSON.stringify([r.partNumber,r.tracking,r.unit]),r]));
    for(const [num,tracking,unit,expected,source,flag] of table.rows) {
      const id=JSON.stringify([num,tracking,unit]);
      // The pinned drawings use one hold flag for several different reasons.
      // Only a specification cross-reference can be skipped. Keep the ledger flag.
      const reference=flag==="hold" && source?.endsWith("（規格對照待覆核）");
      const match=lookup.get(id);
      if(!match&&!reference) throw Error("圖面與料件清冊不一致，請更新清單");
      seen.add(id);
      const info=match??{partNumber:num,tracking,unit,fabrication:equipment.fabrication,item:"圖面用量"};
      parts.push({...info,expected,flag,reference,
        source:reference?source.replace("（規格對照待覆核）","（僅列需求，不扣庫）"):source});
    }
    for(const [id,match] of lookup) {
      if(seen.has(id))continue;
      parts.push({...match});
    }
    for(const p of parts)p.search=[p.partNumber,p.category,p.item,p.spec,p.tracking,p.fabrication].join(" ").toUpperCase();
    templates.set(table,parts);
    return parts;
  }
  function byMachine(plan,catalog,{machine,model}) {
    const current=plan?.machines.find(m=>m.machine===machine);
    if(plan&&!current)throw Error("找不到此機番，請更新機台清單");
    const type=current?.model??model;
    const table=tableFor(type,catalog.equipment);
    if(!table)return {parts:[],reuse:type==="流用"};
    const parts=templateFor(catalog,table).map(part=>{
      const balance=plan?.balances[key(part)];
      const available=balance?.known?balance.value:null;
      const status=part.expected==null?"unmapped":part.reference?"reference":part.flag==="hold"?"hold":!plan?"pending":
        available===null?"unknown":available>=part.expected?"sufficient":"short";
      return {part,available,status};
    });
    return {parts,table,current,deducted:current?.shipping.equipment?.deducted,updating:!plan};
  }
  function inventory(plan,catalog) {
    const remaining=new Map(),parts=partsMap(catalog.items);
    const pending=plan.machines.filter(m=>m.model!=="流用" && !m.shipping.equipment?.deducted);
    for(const m of pending) {
      for(const [part,,unit,q,,flag] of tableFor(m.model,catalog.equipment).rows){
        if(flag)continue;
        const id=part+"|"+unit;
        remaining.set(id,(remaining.get(id)||0)+q);
      }
    }
    const rows=[...parts].map(([id,p])=>{
      const balance=plan.balances[id];
      const available=balance?.known?balance.value:null;
      const need=remaining.get(id)||0;
      const gap=available===null?null:Math.max(0,need-available);
      return {...p,key:id,available,need,gap,net:balance?.value,revision:balance?.revision||0,
        countedAt:balance?.countedAt,orders:[]};
    });
    const index=new Map(rows.map(r=>[r.key,r]));
    for(const p of catalog.items)if(candidate(p))index.get(key(p)).orders.push(p);
    return {rows,purchases:catalog.items,pending:pending.length,events:plan.events};
  }
  async function readDafuWarehouse(account,action,payload={}) {
    const plan=()=>api.readCopy(account,"plan",!!payload.force);
    const catalog=()=>api.readCopy(account,"catalog",action==="catalog" && !!payload.force);
    if(action==="list")return plan();
    if(action==="catalog")return {items:[...partsMap((await catalog()).items).values()],canLink:false,canBind:true};
    if(action==="log"){
      const [state,issues]=await Promise.all([plan(),api.listDafuIssues(account,true)]);
      const events=state.events.filter(e=>e.machine===payload.machine);
      for(const r of issues.items.filter(r=>r.machine===payload.machine)){
        const common={direction:"issue",issueId:r.id,issueType:r.type};
        events.push({...common,issueAction:"提報異常",actor:r.reportedBy,at:r.at});
        if(r.reviewedAt)events.push({...common,issueAction:r.status==="approved"?"核准異常":"退回異常",actor:r.reviewedBy,at:r.reviewedAt});
      }
      return {events:events.sort((a,b)=>b.at.localeCompare(a.at)),ledgerAvailable:true};
    }
    if(action==="parts"){
      let waiting=true;
      const stateRead=plan().finally(()=>{waiting=false;});
      const copyRead=catalog().then(copy=>{
        if(waiting && payload.preview)payload.preview(byMachine(null,copy,payload));
        return copy;
      });
      const [state,copy]=await Promise.all([stateRead,copyRead]);
      return byMachine(await stockState(state,copy),copy,payload);
    }
    const [state,copy]=await Promise.all([plan(),catalog()]);
    if(action==="inventory")return inventory(await stockState(state,copy,true),copy);
    if(action==="barcode"){
      const id=state.barcodes[payload.barcode];
      const part=partsMap(copy.items).get(id);
      const refs=new Map(copy.items.filter(p=>key(p)===id).map(({fabrication,tracking})=>
        [JSON.stringify([fabrication,tracking]),{fabrication,tracking}]));
      return {part,references:[...refs.values()]};
    }
    throw Error("請重新整理測試工作台");
  }
  return Object.freeze({...api,readDafuWarehouse,saveDafuDispatch:api.move});
}
