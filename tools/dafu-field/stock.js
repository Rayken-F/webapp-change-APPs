window.createDafuInventory=function({byId:$,element:el,emptyRow,request}){
  const api=window.fieldWarehouse,account=api.getSessionContext().profile.user.account;
  const body=$("inventory-rows"),status=$("inventory-status"),search=$("inventory-search"),filter=$("stock-filter");
  const dialog=$("count-dialog"),draft=new Map(),views=["stock-view","stock-history","stock-purchase"];
  const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei",dateStyle:"short",timeStyle:"short"});
  const fmt=n=>n==null?"—":n.toLocaleString("zh-TW");
  const stamp=at=>at?date.format(new Date(at)):"未盤點";
  const size=30;
  let data,page=0,mode=views[0],busy=false,work,reviewLines;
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
    $("count-bar").hidden=!draft.size || mode!==views[0];
    $("count-review").textContent="核對盤點（"+draft.size+"）";
  }
  function render(){
    if(!data)return;
    summary();
    syncBar();
    const inventory=mode===views[0],history=mode===views[1];
    filter.hidden=!inventory;
    const terms=search.value.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const columns=inventory?["料件編號／品名規格","單位","剩餘庫存","未出貨需求","短缺量","上次盤點","實盤數量"]:
      history?["料件編號","原結餘","實盤數","差異","盤點時間","登錄人","備註"]:
        ["料件編號／品名規格","大類／類型","製番／追番","採購單號／項次","採購量"];
    $("stock-head").replaceChildren(...columns.map(label=>el("th",label)));
    $("stock-help").textContent=inventory?
      "待盤點表示尚無結餘。未出貨需求僅計入有確定用量的設備料。實盤填總數，空白略過，0 表示沒有庫存。":
      history?"盤點以台灣時間顯示。":"採購量僅供核對，收貨後才透過入料 KEY IN 入帳。";
    const list=inventory?data.rows:history?data.events.filter(e=>e.direction==="count").flatMap(e=>
      e.lines.map(([key,value,original])=>({...e,key,partNumber:key.split("|")[0],value,original}))):data.purchases;
    const matches=list.filter(r=>{
      if(inventory){
        if(filter.value==="short" && !r.gap)return false;
        if(filter.value==="unknown" && r.available!==null)return false;
        if(["due","late"].includes(filter.value)&&r.countedAt && Date.now()-Date.parse(r.countedAt)<
          (filter.value==="due"?7:14)*86400000)return false;
      }
      const text=[r.partNumber,r.item,r.type,r.spec,r.category,r.tracking,r.fabrication,r.purchase,r.note,
        ...(r.orders||[]).map(p=>[p.purchase,p.fabrication,p.tracking].join(" "))].join(" ").toUpperCase();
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
        cell(r.original===null?"首次":fmt(r.value-r.original));cell(stamp(r.at));cell(r.by);cell(r.note||"—");
        continue;
      }
      cell(r.partNumber,r.item);
      if(inventory){
        cell(r.unit);
        cell(r.available===null?"待盤點":fmt(r.available),r.available===null && r.net?"異動 "+fmt(r.net):"",
          r.available===null?"hold":r.gap?"short":"ok");
        cell(r.need?fmt(r.need):"—");cell(fmt(r.gap),"",r.gap?"short":"");cell(stamp(r.countedAt));
        const input=el("input");
        input.type="text";input.inputMode="numeric";input.maxLength=9;input.autocomplete="off";
        input.setAttribute("aria-label",r.partNumber+" 實盤數量");
        input.value=draft.get(r.key)?.text||"";input.placeholder="未填";
        input.oninput=()=>{
          work=null;
          if(input.value==="")draft.delete(r.key);
          else draft.set(r.key,{row:r,text:input.value});
          syncBar();
        };
        const c=cell("");c.replaceChildren(input);
        if(draft.has(r.key)&&draft.get(r.key).row.revision!==r.revision)c.append(el("small","已異動，請重新輸入","short"));
      }else{
        cell(r.category,r.type+" · "+r.spec);cell(r.fabrication,r.tracking?"追番 "+r.tracking:"");
        cell(r.purchase,"項次 "+r.line);cell(fmt(r.quantity),r.unit);
      }
    }
  }
  async function load(force){
    if(busy)return;
    busy=true;$("inventory-refresh").disabled=true;
    status.textContent="正在讀取共用庫存…";
    try{ data=await request("inventory",{force},new AbortController());render(); }
    catch(error){status.textContent=error.message+"。請按「更新清冊」。";}
    finally{busy=false;$("inventory-refresh").disabled=false;}
  }
  for(const view of views)$(view).onclick=()=>{
    mode=view;page=0;
    for(const id of views)$(id).setAttribute("aria-pressed",String(id===view));
    render();
  };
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
      if(row.revision!==data.rows.find(x=>x.key===key)?.revision)error=row.partNumber+" 結餘已異動，請再盤點並重新輸入。";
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
      status.textContent="盤點已儲存。"+status.textContent;
    }catch(error){$("count-message").textContent=error.message+" 請先更新清冊，核對盤點紀錄。";}
    finally{back.disabled=note.disabled=sending=false;}
  };
  return {open:()=>load(false)};
};
