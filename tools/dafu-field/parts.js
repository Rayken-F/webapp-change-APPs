  const resumeTabs=byId("tab-parts").parentElement;
  if(window.ResizeObserver){
    const head=byId("parts-rows").closest("table").tHead;
    const sizes=new ResizeObserver(()=>{
      if(resumeTabs.offsetHeight)resumeTabs.parentElement.style.setProperty("--resume-tabs-height",resumeTabs.offsetHeight+"px");
      if(head.offsetHeight)head.parentElement.style.setProperty("--columns-height",head.offsetHeight+"px");
    });
    sizes.observe(resumeTabs);
    sizes.observe(head);
  }
  function alignResumePanel(event){
    if(event.type==="keydown"&&!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
    if(!event.target.closest('[role="tab"]')||resumeTabs.getBoundingClientRect().top>parseFloat(getComputedStyle(resumeTabs).top)+1)return;
    const active=resumeTabs.querySelector('[aria-selected="true"]');
    byId(active.getAttribute("aria-controls")).scrollIntoView({block:"start"});
  }
  resumeTabs.addEventListener("click",alignResumePanel);
  resumeTabs.addEventListener("keydown",alignResumePanel);

  let visibleParts;
  const rowParts=new WeakMap();
  const partSearch=byId("field-part-search"), partFilter=byId("field-part-filter");
  const equipmentDelivered=row=>shipmentStatus(row,"equipment")==="Delivery";
  function renderParts(data) {
    visibleParts=data;
    const body=byId("parts-rows");
    const hints=byId("parts-status");
    const details=byId("field-drawing");
    byId("field-parts-tools").hidden=!data.table;
    details.hidden=!data.table;
    if(!data.table){
      hints.textContent=data.reuse?"流用機台只有單品，無設備需求。":"此機型尚未建檔。";
      emptyRow(body,4,"無設備料件");
      return;
    }
    const {rows,missing,note,other}=data.table;
    const delivered=equipmentDelivered(selected.machine);
    // A completed machine no longer has live shortage or stock-check states.
    for(const option of partFilter.options){
      option.hidden=option.disabled=delivered && !["drawing","all"].includes(option.value);
    }
    if(partFilter.selectedOptions[0]?.disabled)partFilter.value="drawing";
    const ready=rows.filter(r=>!r[5]), held=rows.filter(r=>r[5]);
    const reviewCount=data.parts.filter(p=>p.status==="hold").length;
    const sum=list=>list.reduce((n,r)=>n+r[3],0).toLocaleString("zh-TW");
    const pending=data.failed?"待更新":"更新中";
    const labels={delivery:"Delivery",reference:"不扣庫",hold:"待覆核",unmapped:"待核圖",unknown:"待盤點",sufficient:"充足",short:"短缺",pending};
    const terms=code(partSearch.value).split(/\s+/).filter(Boolean);
    const filtered=data.parts.filter(({part,status})=>
      (partFilter.value==="all" || (partFilter.value==="drawing" && part.expected) ||
        (partFilter.value==="skip" && part.flag==="hold") || status===partFilter.value) &&
        terms.every(w=>part.search.includes(w)));
    const info=byId("field-part-stats");
    info.replaceChildren();
    for(const [label,value,cls] of [
      ["圖面需求",sum(rows)+" PCS",""],[delivered||data.deducted?"已扣庫":data.updating?"可扣用量":"出貨將扣",sum(ready)+" PCS","ok"],
      ["不扣庫"+(reviewCount?" · 含 "+reviewCount+" 項待覆核":""),held.length+" 項 / "+sum(held)+" PCS","hold"]]){
      const box=element("div");
      box.append(element("span",label),element("b",value,cls));info.append(box);
    }
    const drawingNote=note?.replace(/小計含 \d+ 個待核料號，請先核對規格及印字。/,
      "小計含 "+held.length+" 項不扣庫料件，其中 "+reviewCount+" 項待覆核。");
    details.replaceChildren(element("summary","圖面依據與缺圖 "+missing.length+" 項"),element("p",drawingNote));
    for(const [id,q,page] of missing)details.append(element("div",id+" × "+q+"（p."+page+"）"));
    if(other.length)details.append(element("p","另列 "+other.length+" 項，未扣庫。"));
    const statusText=delivered?"設備已提貨。需求量保留原值，剩餘庫存顯示最新帳面結餘。":
      data.deducted?"已扣庫，數量核對以再組一台計算。":"設備出貨轉 Ready 時扣庫。";
    hints.textContent=data.failed || (data.updating?"圖面需求已載入，庫存更新中。":statusText+"同料號、同單位共用庫存。")+"顯示 "+filtered.length+" 筆。";
    if(!filtered.length){emptyRow(body,4,data.updating?"庫存"+pending:"無符合的料件");return;}
    // Update only stock cells when the balances arrive. Keep expanded drawings
    // and keyboard focus in place even if the user searched during the read.
    const sameRows=filtered.length===body.rows.length &&
      filtered.every(({part},i)=>rowParts.get(body.rows[i])===part);
    const fragment=sameRows?null:document.createDocumentFragment();
    for(const [i,{part,available,status}] of filtered.entries()){
      const tr=sameRows?body.rows[i]:partRow(part);
      tr.cells[2].textContent=data.updating?pending:available?.toLocaleString("zh-TW")??"未盤點";
      const check=delivered?"delivery":status;
      tr.cells[3].replaceChildren(element("span",labels[check],"parts-state "+check));
      fragment?.append(tr);
    }
    if(fragment)body.replaceChildren(fragment);
  }
  function partRow(p){
    const tr=element("tr");
    rowParts.set(tr,p);
    const detail=element("details"),summary=element("summary"),info=element("span");
    info.append(element("strong",p.partNumber),element("small",p.item),
      element("small",(p.fabrication||"—")+" · 追番 "+(p.tracking||"未填")));
    summary.append(info);
    detail.append(summary,element("small","類別 · "+(p.category||"未填")));
    if(p.source)detail.append(element("small","圖紙 · "+p.source));
    tr.insertCell().append(detail);
    for(const label of ["需求量","剩餘庫存","數量核對"])tr.insertCell().dataset.label=label;
    tr.cells[1].textContent=p.expected??"—";
    return tr;
  }
  partSearch.oninput=partFilter.onchange=()=>{if(visibleParts)renderParts(visibleParts);};

  async function loadParts(detail,refresh=false){
    if(detail.partsRequest&&!refresh)return;
    detail.partsRequest?.abort();
    const controller=detail.partsRequest=new AbortController();
    const active=()=>selected===detail && detail.partsRequest===controller;
    const hints=byId("parts-status");
    hints.textContent=detail.partsLoaded?"正在更新庫存…":"正在讀取設備 Parts 清單…";
    try{
      const {machine,model}=detail.machine;
      const preview=data=>{if(active() && data.table)renderParts(data);};
      // Keep the drawing preview fast, but never reuse a cached plan balance
      // when revisiting a delivered machine after another device changed stock.
      const data=await request("parts",{machine,model,preview,force:equipmentDelivered(detail.machine)},controller);
      if(!active())return;
      // A parts-only refresh can observe a pickup before the machine list does.
      if(data.current && equipmentDelivered(data.current) && !equipmentDelivered(detail.machine)){
        detail.machine=data.current;
        renderOrders(detail.machine.orders);
        renderShipmentForm(detail);
      }
      renderParts(data);
      detail.partsLoaded=true;
    }catch(error){
      if(!active())return;
      const problem=controller.signal.aborted?"讀取逾時":error.message;
      const failed=problem+"。請按「更新履歷」重試。";
      if(visibleParts?.updating)renderParts({...visibleParts,failed});
      else{
        // A failed catalog refresh must not leave a previous balance visible.
        visibleParts=null;
        byId("field-parts-tools").hidden=byId("field-drawing").hidden=true;
        byId("parts-rows").replaceChildren();
        hints.textContent=failed;
      }
    }finally{
      if(detail.partsRequest===controller)detail.partsRequest=null;
    }
  }
