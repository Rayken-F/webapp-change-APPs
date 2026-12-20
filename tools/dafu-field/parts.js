  let visibleParts;
  const partSearch=byId("field-part-search"), partFilter=byId("field-part-filter");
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
    const ready=rows.filter(r=>!r[5]), held=rows.filter(r=>r[5]);
    const sum=list=>list.reduce((n,r)=>n+r[3],0).toLocaleString("zh-TW");
    const labels={hold:"待覆核",unmapped:"待核圖",unknown:"待盤點",sufficient:"充足",short:"短缺"};
    const terms=code(partSearch.value).split(/\s+/).filter(Boolean);
    const filtered=data.parts.filter(p=>{
      const haystack=code([p.partNumber,p.category,p.item,p.spec,p.tracking,p.fabrication].join(" "));
      return (partFilter.value==="all" || (partFilter.value==="drawing"?p.expected:p.status===partFilter.value)) &&
        terms.every(w=>haystack.includes(w));
    });
    const info=byId("field-part-stats");
    info.replaceChildren();
    for(const [label,value,cls] of [
      ["圖面需求",sum(rows)+" PCS",""],[data.deducted?"已扣庫":"出貨將扣",sum(ready)+" PCS","ok"],
      ["待覆核 · 不扣庫",held.length+" 項 / "+sum(held)+" PCS","hold"]]){
      const box=element("div");
      box.append(element("span",label),element("b",value,cls));info.append(box);
    }
    details.replaceChildren(element("summary","圖面依據與缺圖 "+missing.length+" 項"),element("p",note));
    for(const [id,q,page] of missing)details.append(element("div",id+" × "+q+"（p."+page+"）"));
    if(other.length)details.append(element("p","另列 "+other.length+" 項，未扣庫。"));
    const statusText=data.deducted?"已扣庫，數量核對以再組一台計算。":"設備出貨轉 Ready 時扣庫。";
    hints.textContent=statusText+"同料號、同單位共用庫存。顯示 "+filtered.length+" 筆。";
    if(!filtered.length){emptyRow(body,4,"無符合的料件");return;}
    const fragment=document.createDocumentFragment();
    for(const p of filtered){
      const tr=element("tr");
      const detail=element("details"),summary=element("summary"),info=element("span");
      info.append(element("strong",p.partNumber),element("small",p.item),
        element("small",(p.fabrication||"—")+" · 追番 "+(p.tracking||"未填")));
      summary.append(info);
      detail.append(summary,element("small","類別 · "+(p.category||"未填")));
      if(p.source)detail.append(element("small","圖紙 · "+p.source));
      tr.insertCell().append(detail);
      for(const [label,value] of [["需求量",p.expected??"—"],["剩餘庫存",p.available??"未盤點"]]){
        const cell=tr.insertCell();
        cell.dataset.label=label;
        cell.textContent=value;
      }
      const status=tr.insertCell();
      status.dataset.label="數量核對";
      status.append(element("span",labels[p.status],"parts-state "+p.status));
      fragment.append(tr);
    }
    body.replaceChildren(fragment);
  }
  partSearch.oninput=partFilter.onchange=()=>{if(visibleParts)renderParts(visibleParts);};
