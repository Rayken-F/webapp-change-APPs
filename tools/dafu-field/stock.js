window.createDafuInventory=function({byId:$,element:el,emptyRow,request}){
  const api=window.fieldWarehouse,account=api.getSessionContext().profile.user.account;
  const body=$("inventory-rows"),status=$("inventory-status"),search=$("inventory-search"),filter=$("stock-filter");
  const dialog=$("count-dialog"),draft=new Map(),views=["stock-view","stock-count","stock-history"];
  const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei",dateStyle:"short",timeStyle:"short"});
  const fmt=n=>n==null?"—":n.toLocaleString("zh-TW");
  const stamp=at=>at?date.format(new Date(at)):"未盤點";
  const size=30;
  let historyEpoch=0,historyBusy=false;
  let data,page=0,mode=views[0],busy=false,work,reviewLines;
  async function snapshotProject(items){
    // The 0.9.0 copy omitted source column L. In this exact copy only, all
    // 947 L values were verified equal to the spec of purchase row 906.
    // Keep the name in the authorized response, not the public page.
    if(items.length!==947 || !crypto.subtle || items.some(p=>p.projectName||p.project))return "";
    const verifiedCopy="/6KVfi1kYvxMEizlnWJrl8WEkMURoFWOg/XvyuQYNCA=";
    const fields=items.map(p=>[p.purchase,p.line,p.partNumber,p.fabrication,p.tracking,p.spec]);
    const bytes=new TextEncoder().encode(JSON.stringify(fields));
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    return btoa(String.fromCharCode(...new Uint8Array(hash)))===verifiedCopy ? items[905].spec : "";
  }
  function references(row,terms){
    // Show the matching job/track pair first and collapse duplicates.
    const score=p=>terms.filter(t=>[p.fabrication,p.tracking].join(" ").toUpperCase().includes(t)).length;
    const orders=terms.length?[...row.orders].sort((a,b)=>score(b)-score(a)):row.orders;
    const unique=new Map();
    for(const p of orders){
      const pair=JSON.stringify([p.fabrication,p.tracking]);
      if(!unique.has(pair))unique.set(pair,p);
    }
    return [...unique.values()];
  }
  const summary=() => {
    const {rows,pending}=data;
    const shortage=rows.filter(r=>r.gap>0), unknown=rows.filter(r=>r.available===null);
    const stats=$("stock-stats");
    stats.replaceChildren();
    for(const [k,v,cls] of [["未出貨設備",pending+" 台",""],["短缺",shortage.length+" 個料號","short"],
      ["待盤點",unknown.length+" 個料號","hold"]]){
      const box=el("div");
      box.append(el("span",k),el("b",v,cls));stats.append(box);
    }
  };
  function syncBar(){
    $("count-bar").hidden=!draft.size || mode!=="stock-count";
    $("count-review").textContent="核對盤點（"+draft.size+"）";
  }
  function render(){
    if(!data)return;
    summary();
    syncBar();
    const overview=mode==="stock-view",counting=mode==="stock-count",history=mode==="stock-history";
    const inventory=overview||counting;
    filter.hidden=!inventory;
    $("history-count").hidden=!history;
    $("older-counts").hidden=!history || !data.before;
    $("older-counts").disabled=historyBusy;
    body.closest("table").dataset.view=mode;
    const terms=search.value.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const columns=overview?["料件編號／品名規格","大類／類型與規格分組","製番／追番","專案名稱","剩餘庫存","未出貨需求","短缺量","上次盤點"]:
      counting?["料件編號／品名規格","製番／追番","單位","剩餘庫存","上次盤點","實盤數量","差異"]:
      ["料件編號","原結餘","實盤數","差異","盤點時間","登錄人","備註"];
    $("stock-head").replaceChildren(...columns.map(label=>el("th",label)));
    $("stock-help").textContent=overview?
      "未出貨需求僅計入已確認用量的設備料。請到「庫存盤點」填寫實盤數量。":
      counting?"填寫現場實際總量，空白略過，0 表示沒有庫存。確認後可在「盤點紀錄」查詢。":
      "首次盤點依已入庫的採購量建立，後續以實盤總量校正。時間以台灣時區顯示。";
    const list=inventory?data.rows:data.events.filter(e=>e.direction==="count").flatMap(e=>
      e.lines.map(([key,value,original])=>({...data.byKey.get(key),...e,key,partNumber:key.split("|")[0],value,original})));
    const matches=list.filter(r=>{
      if(inventory){
        if(filter.value==="short" && !r.gap)return false;
        if(filter.value==="unknown" && r.available!==null)return false;
        if(["due","late"].includes(filter.value)&&r.countedAt && Date.now()-Date.parse(r.countedAt)<
          (filter.value==="due"?7:14)*86400000)return false;
      }
      const text=[r.partNumber,r.item,r.type,r.spec,r.category,r.tracking,r.fabrication,r.note,r.by,r.projectName||r.project||data.project,
        ...(r.orders||[]).map(p=>[p.item,p.fabrication,p.tracking,p.projectName||p.project].join(" "))].join(" ").toUpperCase();
      return terms.every(t=>text.includes(t));
    });
    if(inventory)matches.sort((a,b)=>Number(b.gap>0)-Number(a.gap>0)||a.partNumber.localeCompare(b.partNumber));
    const pages=Math.max(1,Math.ceil(matches.length/size));
    page=Math.min(page,pages-1);
    $("inventory-pagination").hidden=pages===1;
    $("inventory-page").textContent=(page+1)+" / "+pages;
    $("inventory-prev").disabled=page===0;
    $("inventory-next").disabled=page===pages-1;
    status.textContent="共 "+list.length+" 筆 · 符合 "+matches.length+" 筆"+(inventory?" · 同料號、同單位共用":"");
    if(history && data.before)status.textContent+=" · 搜尋範圍為已載入紀錄，還有較早盤點";
    if(history && historyBusy)status.textContent="正在讀取盤點紀錄…";
    body.replaceChildren();
    if(!matches.length)emptyRow(body,columns.length,history?"沒有符合的盤點紀錄":"找不到符合的料件");
    for(const r of matches.slice(page*size,(page+1)*size)){
      const row=body.insertRow();
      function cell(value,sub,cls){
        const c=row.insertCell();
        c.dataset.label=columns[c.cellIndex];
        if(cls)c.className=cls;
        c.append(el("strong",value));
        if(sub)c.append(el("small",sub));
        return c;
      }
      if(history){
        cell(r.partNumber,r.key.split("|")[1]);cell(fmt(r.original));cell(fmt(r.value));
        cell(r.opening?"期初":r.original===null?"首次":fmt(r.value-r.original));
        cell(r.opening?r.at:stamp(r.at));cell(r.by);cell(r.note||"—");
      }else{
        cell(r.partNumber,r.item);
        if(overview)cell(r.category,[r.type,r.spec].filter(Boolean).join(" · "));
        const [first,...others]=references(r,terms);
        const tracking=p=>"追番 "+(p.tracking||"—");
        const job=cell(first.fabrication||"—",tracking(first));
        if(others.length){
          const more=el("details");
          more.append(el("summary","另 "+others.length+" 組"));
          for(const p of others)more.append(el("small",(p.fabrication||"—")+" · "+tracking(p)));
          job.append(more);
        }
        if(overview){
          const names=new Set(r.orders.map(p=>p.projectName||p.project||data.project||"未提供"));
          cell([...names].join("、"));
        }else cell(r.unit);
        const note=r.available===null && r.net?"異動 "+fmt(r.net):"";
        cell(r.available===null?"待盤點":fmt(r.available),[note,overview?r.unit:""].filter(Boolean).join(" "),
          r.available===null?"hold":r.gap?"short":"ok");
        if(overview){
          cell(r.need?fmt(r.need):"—");cell(fmt(r.gap),"",r.gap?"short":"");
        }
        const [day,time]=r.countedAt?.length===10?[r.countedAt,"期初"]:stamp(r.countedAt).split(" ");
        cell(day,time);
        if(overview)continue;
        const input=el("input");
        input.type="text";input.inputMode="numeric";input.maxLength=9;input.autocomplete="off";
        input.setAttribute("aria-label",r.partNumber+" "+r.unit+" 實盤數量");
        input.value=draft.get(r.key)?.text||"";input.placeholder="未填";
        const c=cell("");c.replaceChildren(input);
        const difference=cell("");
        function showDifference(){
          const stale=draft.has(r.key)&&draft.get(r.key).row.revision!==r.revision;
          difference.textContent=stale?"已異動，請重新輸入":!/^\d{1,9}$/.test(input.value)?"—":
            r.available===null?"首次":fmt(Number(input.value)-r.available);
          difference.classList.toggle("short",stale);
        }
        showDifference();
        input.oninput=()=>{
          work=null;
          if(input.value==="")draft.delete(r.key);
          else draft.set(r.key,{row:r,text:input.value});
          showDifference();syncBar();
        };
      }
    }
  }
  async function fetchHistory(older=false){
    if(!data || (older && (historyBusy || !data.before)))return;
    const epoch=++historyEpoch,target=data;
    historyBusy=true;
    render();
    try {
      const block=await request("counts",{before:older?data.before:null},new AbortController());
      if(epoch!==historyEpoch || target!==data)return;
      if(!Array.isArray(block.events))throw Error("盤點紀錄不完整");
      target.events=older?target.events.concat(block.events):block.events;
      target.before=block.nextBefore;
      historyBusy=false;render();
    }catch(error){
      if(epoch!==historyEpoch || target!==data)return;
      historyBusy=false;render();
      if(mode==="stock-history")status.textContent=error.message+"。請按「更新清冊」重試。";
    }
  }
  $("older-counts").onclick=()=>fetchHistory(true);
  async function load(force){
    if(busy)return;
    busy=true;$("inventory-refresh").disabled=true;
    status.textContent="正在讀取共用庫存…";
    try{
      const {purchases,...result}=await request("inventory",{force},new AbortController());
      const project=await snapshotProject(purchases);
      ++historyEpoch;historyBusy=false;
      data={...result,project,byKey:new Map(result.rows.map(r=>[r.key,r]))};
      render();
      if(mode==="stock-history")void fetchHistory();
    }
    catch(error){status.textContent=error.message+"。請按「更新清冊」。";}
    finally{busy=false;$("inventory-refresh").disabled=false;}
  }
  const tabs=$("stock-view").parentElement;
  const panel=tabs.nextElementSibling;
  if(window.ResizeObserver){
    const head=body.closest("table").tHead;
    const sizes=new ResizeObserver(()=>{
      if(tabs.offsetHeight)tabs.parentElement.style.setProperty("--stock-tabs-height",tabs.offsetHeight+"px");
      if(head.offsetHeight)head.parentElement.style.setProperty("--columns-height",head.offsetHeight+"px");
    });
    sizes.observe(tabs);
    sizes.observe(head);
  }
  for(const view of views)$(view).onclick=()=>{
    const pinned=tabs.getBoundingClientRect().top<=parseFloat(getComputedStyle(tabs).top)+1;
    mode=view;page=0;
    for(const id of views)$(id).setAttribute("aria-pressed",String(id===view));
    render();
    if(mode==="stock-history")void fetchHistory();
    if(pinned)panel.scrollIntoView({block:"start"});
  };
  $("history-count").onclick=()=>$("stock-count").click();
  search.oninput=filter.onchange=()=>{page=0;render();};
  $("inventory-prev").onclick=()=>{page--;render();};
  $("inventory-next").onclick=()=>{page++;render();};
  $("inventory-refresh").onclick=()=>load(true);
  $("count-clear").onclick=()=>{
    if(!confirm("放棄目前試填的 "+draft.size+" 個料號？"))return;
    draft.clear();work=null;$("count-note").value="";render();
  };
  $("count-note").oninput=()=>{work=null;};
  $("count-review").onclick=()=>{
    const lines=[],list=$("count-list");list.replaceChildren();
    let error=draft.size>100?"一次最多盤點 100 個料號。":"";
    for(const [key,{row,text}] of draft){
      if(!/^\d{1,9}$/.test(text))error=row.partNumber+" 請填 0 或正整數。";
      if(row.revision!==data.byKey.get(key)?.revision)error=row.partNumber+" 結餘已異動，請再盤點並重新輸入。";
      lines.push({key,quantity:Number(text),revision:row.revision});
      list.append(el("li",row.partNumber+"　"+(row.available??"待盤點")+" → "+text+" "+row.unit));
    }
    reviewLines=lines;
    $("count-message").textContent=error;
    $("count-send").disabled=!!error;
    dialog.showModal();
  };
  $("count-back").onclick=()=>dialog.close();
  let sending=false;
  dialog.oncancel=e=>{if(sending)e.preventDefault();};
  $("count-send").onclick=async()=>{
    if(sending)return;
    const submit=$("count-send"),back=$("count-back"),note=$("count-note");
    work??={action:"count",id:crypto.randomUUID(),lines:reviewLines,note:note.value.trim()};
    submit.disabled=back.disabled=note.disabled=sending=true;
    $("count-message").textContent="正在核對共用庫存…";
    try{
      const result=await api.move(account,work);
      if(result.state!=="synced"){
        $("count-message").textContent=result.message+" 請返回後按「更新清冊」。";
        return;
      }
      draft.clear();work=null;note.value="";dialog.close();syncBar();
      await load(false);
      status.textContent="盤點已儲存，可到「盤點紀錄」查看。"+status.textContent;
    }catch(error){$("count-message").textContent=error.message+" 請先更新清冊，核對盤點紀錄。";}
    finally{back.disabled=note.disabled=sending=false;}
  };
  return {open:()=>load(false)};
};
