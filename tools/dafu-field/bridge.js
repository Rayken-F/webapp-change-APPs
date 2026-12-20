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
  function byMachine(plan,catalog,machine) {
    const current=plan.machines.find(m=>m.machine===machine);
    const {equipment,items}=catalog;
    const table=tableFor(current.model,equipment);
    if(!table)return {parts:[],reuse:current.model==="流用"};
    const seen=new Set(),parts=[];
    const lookup=new Map(items.filter(r=>candidate(r)&&r.fabrication===equipment.fabrication)
      .map(r=>[JSON.stringify([r.partNumber,r.tracking,r.unit]),r]));
    for(const [num,tracking,unit,expected,source,flag] of table.rows) {
      const id=JSON.stringify([num,tracking,unit]);
      const match=lookup.get(id);
      if(!match) throw Error("圖面與料件清冊不一致，請更新清單");
      seen.add(id);
      const balance=plan.balances[key(match)];
      const available=balance?.known?balance.value:null;
      const status=flag==="hold"?"hold":available===null?"unknown":available>=expected?"sufficient":"short";
      parts.push({...match,expected,source,status,available});
    }
    for(const [id,match] of lookup) {
      if(seen.has(id))continue;
      const balance=plan.balances[key(match)];
      parts.push({...match,available:balance?.known?balance.value:null,status:"unmapped"});
    }
    return {parts,table,deducted:current.shipping.equipment?.deducted};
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
    const [state,copy]=await Promise.all([plan(),catalog()]);
    if(action==="parts")return byMachine(state,copy,payload.machine);
    if(action==="inventory")return inventory(state,copy);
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
