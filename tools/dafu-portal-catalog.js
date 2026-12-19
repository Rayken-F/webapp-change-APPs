// Only the DS test shell uses this read-only projection. Never persist the copy in browser storage.
(() => {
  const bridge=window.warehouse080, {profile}=bridge.getSessionContext();
  const {account,displayName,role}=profile.user;
  const $=id=>document.getElementById(id);
  const element=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if (text!==undefined) node.textContent=text;
    if (cls) node.className=cls;
    return node;
  };
  const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",
    day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const issueWorkbench=window.createDafuIssueWorkbench({
    byId:$,element,access:{active:account,user:profile.user,bridge},formatTime:at=>clock.format(new Date(at)),
    machines:()=>["BETA-M01","BETA-M02","BETA-M03"].map(machine=>({machine})),
    request:(action,payload)=>bridge.readDafuWarehouse(account,action,payload)
  });
  issueWorkbench.updateMachines();
  $("warehouse-user").textContent=(displayName||account)+" ｜ "+role;
  $("warehouse-user").hidden=false;
  $("dafu-module").hidden=false;

  const matches=(input,rows,extra=()=>"")=>{
    const words=input.value.trim().toUpperCase().split(/\s+/).filter(Boolean);
    return rows.filter(row=>{
      const line=(Object.values(row).join("\n")+"\n"+extra(row)).toUpperCase();
      return words.every(word=>line.includes(word));
    });
  };
  function empty(body,count,message){
    const row=element("tr"),cell=element("td",message,"empty");
    cell.colSpan=count;
    row.append(cell);
    body.replaceChildren(row);
  }
  let plan, catalog, page=0, lastTrigger, scrollYBefore;
  const size=25;
  const module=$("dafu-module");
  const machineParts=createMachineParts({
    $,element,matches,size,plan:()=>plan,renderPlan,
    read:force=>bridge.readCopy(account,"catalog",force),
    save:entry=>bridge.saveDispatch(account,entry),
    formatTime:at=>clock.format(new Date(at))
  });
  function scrollCopy(y){
    const inner=getComputedStyle(module).overflowY==="auto";
    module.scrollTop=inner?y:0;
    window.scrollTo(0,inner?0:y);
  }
  $("copy-top").onclick=()=>scrollCopy(0);
  function showPlan(){
    machineParts.leave();
    if (!$("machine-resume").hidden) renderPlan();
    $("machine-resume").hidden=true;
    $("machine-list").hidden=false;
  }
  function openMachine(item,trigger){
    scrollYBefore=window.scrollY+module.scrollTop;
    lastTrigger=trigger;
    $("resume-machine").textContent=item.machine;
    $("resume-model").textContent=item.model;
    $("resume-start").textContent=item.startDate;
    $("resume-delivery").textContent=item.deliveryDate;
    $("machine-list").hidden=true;
    $("machine-resume").hidden=false;
    machineParts.open(item.machine);
    scrollCopy(0);
    $("resume-machine").focus({preventScroll:true});
    if (matchMedia("(max-width:680px)").matches) $("machine-resume").scrollIntoView({block:"start"});
  }
  $("back-to-machines").onclick=()=>{
    showPlan();
    (lastTrigger?.isConnected?lastTrigger:$("machine-search")).focus({preventScroll:true});
    scrollCopy(scrollYBefore);
  };
  let scope="";
  function renderPlan(){
    if (!plan) return;
    const equipment=plan.filter(item=>item.model!=="流用");
    const filters=[["","全部",plan],["equipment","設備",equipment]];
    for (const model of [...new Set(equipment.map(item=>item.model))].sort()) {
      filters.push(["model:"+model,model+" 型",equipment.filter(item=>item.model===model)]);
    }
    if (equipment.length<plan.length) filters.push(["reuse","流用",plan.filter(item=>item.model==="流用")]);
    if (!filters.some(([id])=>id===scope)) scope="";
    $("equipment-filter").replaceChildren(...filters.map(([id,label,rows])=>{
      const button=element("button",label+" "+rows.length+" 台","secondary-btn");
      button.type="button";
      button.setAttribute("aria-pressed",String(scope===id));
      button.onclick=()=>{scope=id; renderPlan(); $("equipment-filter").querySelector('[aria-pressed="true"]').focus({preventScroll:true});};
      return button;
    }));
    const active=filters.find(([id])=>scope===id)[2];
    const list=matches($("machine-search"),active,item=>machineParts.label(item.machine));
    const body=$("machine-rows");
    $("machine-list-status").textContent="顯示 "+list.length+"／"+plan.length+" 台";
    if (!list.length) return empty(body,4,"沒有符合的機台。");
    body.replaceChildren(...list.map(item=>{
      const row=element("tr");
      const button=element("button",item.machine,"machine-link");
      button.type="button";
      button.onclick=()=>openMachine(item,button);
      if (lastTrigger?.textContent===item.machine) lastTrigger=button;
      const cell=row.insertCell(),label=machineParts.label(item.machine);
      cell.append(button);
      if (label) cell.append(element("small","試配 "+label,"link-badge"));
      row.append(element("td",item.model,item.model==="流用"?"machine-model-reused":""),
        element("td",item.startDate),element("td",item.deliveryDate));
      return row;
    }));
  }
  function renderCatalog(){
    if (!catalog) return;
    const {items,distinct}=catalog, category=$("inventory-category").value;
    const list=matches($("inventory-search"),category?items.filter(r=>r.category===category):items);
    const body=$("inventory-rows");
    const pages=Math.max(1,Math.ceil(list.length/size));
    page=Math.min(page,pages-1);
    $("inventory-status").textContent="共 "+items.length+" 筆採購明細 · "+distinct+" 個料號 · 符合 "+list.length+" 筆";
    $("inventory-page").textContent="第 "+(page+1)+"／"+pages+" 頁";
    $("inventory-pagination").hidden=pages===1;
    $("inventory-prev").disabled=page===0;
    $("inventory-next").disabled=page+1===pages;
    if (!list.length) return empty(body,5,"查無符合的料件，請調整關鍵字或部品大類。");
    body.replaceChildren(...list.slice(page*size,(page+1)*size).map(part=>{
      const row=element("tr");
      function field(label,main,sub){
        const td=row.insertCell();
        td.dataset.label=label;
        td.append(element("span",main));
        if (sub) td.append(element("small",sub));
      }
      field("料件",part.partNumber,part.item);
      field("分類",part.category,part.type+" · "+part.spec);
      field("製番／追番",part.fabrication,"追番 "+(part.tracking||"未填"));
      field("採購單",part.purchase,"項次 "+part.line);
      field("採購量",part.quantity.toLocaleString("zh-TW"),part.unit||"單位未填");
      return row;
    }));
  }
  async function load(isPlan,force=false){
    const refresh=$(isPlan?"refresh-machines":"inventory-refresh");
    if (refresh.disabled) return;
    const mark=bridge.viewTimer?.(isPlan?"plan":"catalog");
    const view=$(isPlan?"machine-list":"inventory-view");
    const status=$(isPlan?"machine-list-status":"inventory-status");
    const body=$(isPlan?"machine-rows":"inventory-rows");
    refresh.disabled=true;
    if (isPlan) { showPlan(); $("link-apply").disabled=$("demand-apply").disabled=true; }
    if (force || !(isPlan?plan:catalog)) status.textContent="正在讀取測試副本…";
    try {
      const data=await bridge.readCopy(account,isPlan?"plan":"catalog",force);
      // Report after the first visible frame with results, not on network completion.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if (view.getClientRects().length && body.rows.length && !refresh.disabled) mark?.();
      }));
      if (isPlan) {
        if (plan===data.machines && !force) return;
        lastTrigger=null;
        plan=data.machines;
        renderPlan();
      } else {
        if (catalog===data && !force) return;
        const select=$("inventory-category"),before=select.value;
        const categories=new Set(data.items.map(r=>r.category));
        select.replaceChildren(new Option("全部大類",""),...Array.from(categories,name=>new Option(name,name)));
        if(categories.has(before)) select.value=before;
        catalog=data;
        renderCatalog();
      }
    } catch(error) {
      if (isPlan) { plan=null; lastTrigger=null; $("equipment-filter").replaceChildren(); }
      else { catalog=null; $("inventory-pagination").hidden=true; }
      status.textContent=error.message+" 請按「"+refresh.textContent+"」重試。";
      empty(body,isPlan?4:5,"未載入測試副本。");
    } finally {
      refresh.disabled=false;
      if (isPlan) $("link-apply").disabled=!plan || $("link-input").disabled;
      if (isPlan) $("demand-apply").disabled=!plan || $("demand-input").disabled;
    }
  }
  $("machine-search").oninput=renderPlan;
  $("refresh-machines").onclick=()=>load(true,true);
  $("inventory-refresh").onclick=()=>load(false,true);
  $("inventory-search").oninput=$("inventory-category").onchange=()=>{page=0;renderCatalog();};
  for(const [id,step] of [["inventory-prev",-1],["inventory-next",1]]){
    $(id).onclick=()=>{page+=step;renderCatalog();scrollCopy(0);};
  }
  const menu=$("warehouse-menu"),sidebar=$("warehouse-sidebar");
  const views={machines:"machine-browser",inventory:"inventory-view",issues:"issue-view"};
  menu.onclick=()=>{
    sidebar.showModal();
    menu.setAttribute("aria-expanded","true");
    sidebar.querySelector('[aria-pressed="true"]').focus();
  };
  $("warehouse-sidebar-close").onclick=()=>sidebar.close();
  sidebar.onclose=()=>menu.setAttribute("aria-expanded","false");
  sidebar.onclick=e=>{
    if(e.target!==sidebar)return;
    const r=sidebar.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) sidebar.close();
  };
  for(const name of Object.keys(views)){
    $("show-"+name).onclick=()=>{
      sidebar.close();
      machineParts.leave();
      for(const [k,id] of Object.entries(views)){
        $(id).hidden=name!==k;
        $("show-"+k).setAttribute("aria-pressed",String(name===k));
      }
      scrollCopy(0);
      if (name==="issues") issueWorkbench.open();
      else void load(name==="machines");
    };
  }
  void load(true);
})();
