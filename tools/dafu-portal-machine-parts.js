// Inputs come from the two read-only, DS-authorized test projections. No inferred
// matches, stock updates, local storage or network submission of trial links.
function createMachineParts({$,element,matches,size,plan,renderPlan,read}) {
  const links=new Map(); // machine -> fabrication -> tracking codes (empty = whole fabrication)
  const fab=$("parts-fab"), search=$("parts-search"), state=$("parts-state");
  let machine, rows=[], page=0, generation=0, shared="";
  // Pin the agreed shared preview to this test plan only. SHA-256 over
  // JSON.stringify([sorted machine IDs, chosen fabrication]) avoids publishing
  // the IDs in Pages. DS authorization remains mandatory for both projections.
  async function sharedForCopy(machines,choices) {
    if (!crypto.subtle) return "";
    const names=machines.map(item=>item.machine).sort();
    const expected="3ced5ec624f16c41e85d31c3252be28e215dedada5703047d7a1613232151477";
    const results=await Promise.all([...choices.keys()].map(async code=>{
      const input=new TextEncoder().encode(JSON.stringify([names,code]));
      const digest=await crypto.subtle.digest("SHA-256",input);
      const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
      return hex===expected?code:"";
    }));
    return results.find(Boolean)||"";
  }
  function label(key) {
    return Array.from(links.get(key)||[],([code,tracks])=>
      code+(tracks.size?"（追番 "+[...tracks].join("、")+"）":"")).join("、");
  }
  function parse(text,items) {
    const known=new Set(plan().map(p=>p.machine)), available=new Map(), result=new Map();
    for (const row of items) {
      if (!row.fabrication) continue;
      if (!available.has(row.fabrication)) available.set(row.fabrication,new Set());
      available.get(row.fabrication).add(row.tracking);
    }
    text.split(/\r\n?|\n/).forEach((line,index)=>{
      if (!line.trim()) return;
      const columns=line.split("\t").map(s=>s.trim());
      const [key,code,track=""]=columns;
      if (!index && key==="機番" && ["製番","製番代號"].includes(code)) return;
      function reject(msg){ throw Error("第 "+(index+1)+" 行"+msg+"，本次未套用。"); }
      if (columns.length<2 || columns.length>3) reject("請複製兩欄或三欄");
      if (!known.has(key)) reject("查無此機番");
      if (!code && !track) return;
      if (!available.has(code)) reject("查無此製番");
      if (track && !available.get(code).has(track)) reject("追番與製番不符，請保留開頭的 0");
      if (!result.has(key)) result.set(key,new Map());
      const group=result.get(key);
      if (group.has(code) && Boolean(group.get(code).size)!==Boolean(track))
        reject("同一組機番與製番不能同時指定全部及部分追番");
      if (!group.has(code)) group.set(code,new Set());
      if (track) group.get(code).add(track);
    });
    if (!result.size) throw Error("請至少填妥一組機番與製番。");
    return result;
  }
  const input=$("link-input"), feedback=$("link-feedback");
  input.oninput=()=>{feedback.textContent="";};
  $("link-apply").onclick=async()=>{
    const epoch=generation;
    const button=$("link-apply");
    button.disabled=input.disabled=true;
    feedback.textContent="正在核對測試副本…";
    try {
      const data=await read(false);
      if (epoch!==generation) return;
      const parsed=parse(input.value,data.items);
      for (const [key,group] of parsed) links.set(key,group);
      input.value="";
      renderPlan();
      feedback.textContent="已試配 "+parsed.size+" 台。點選機番查看料件。";
    } catch (e) {
      feedback.textContent=e.message;
    } finally {
      if (epoch!==generation) feedback.textContent="畫面已切換，本次未套用。";
      input.disabled=false;
      button.disabled=!plan() || $("refresh-machines").disabled;
    }
  };

  function render() {
    const override=links.get(machine);
    const group=override || (shared?new Map([[shared,new Set()]]):null);
    const selected=rows.filter(row=>{
      const tracks=group?.get(row.fabrication);
      return tracks && (!tracks.size || tracks.has(row.tracking));
    });
    $("parts-clear").hidden=!override;
    $("parts-clear").textContent=shared?"恢復共用":"清除試配";
    $("parts-results").hidden=!selected.length;
    $("parts-rows").replaceChildren();
    if (!group) {
      state.textContent="製番待確認。選擇製番即可試看採購明細，重新整理或登出後清除。";
      return;
    }
    state.textContent=override?"本頁試配 · "+label(machine)+" · 重新整理或登出後清除":
      "共用料件 · 例外機台可改選製番試配。";
    // Never show a partial list if a refreshed copy dropped one of the keys.
    for (const [code,tracks] of group) {
      const present=new Set(selected.filter(r=>r.fabrication===code).map(r=>r.tracking));
      if (present.size && [...tracks].every(t=>present.has(t))) continue;
      $("parts-results").hidden=true;
      state.textContent+="。此副本缺少對應製番或追番，請重新確認對照。";
      return;
    }
    // Count only matching purchase lines, once each. Preserve all spec variants
    // and keep blank units separate from known units, even for the same part.
    const filtered=matches(search,selected);
    const grouped=new Map();
    for (const row of filtered) {
      const key=JSON.stringify([row.partNumber,row.unit]);
      if (!grouped.has(key)) grouped.set(key,[]);
      grouped.get(key).push(row);
    }
    const pages=Math.max(1,Math.ceil(grouped.size/size));
    page=Math.min(page,pages-1);
    $("parts-pages").hidden=pages===1;
    $("parts-prev").disabled=!page;
    $("parts-next").disabled=page+1===pages;
    $("parts-page").textContent="第 "+(page+1)+"／"+pages+" 頁";
    $("parts-count").textContent=filtered.length?
      (search.value.trim()?"篩選後 ":"")+new Set(filtered.map(r=>r.partNumber)).size+
      " 個料號 · "+filtered.length+" 筆採購明細 · 展開料號核對規格與單號":
      "沒有符合關鍵字的料件。";
    const quantity=n=>n.toLocaleString("zh-TW",{maximumFractionDigits:10});
    for (const lines of [...grouped.values()].slice(page*size,(page+1)*size)) {
      const first=lines[0], units=first.unit||"單位未填";
      const names=new Set(lines.map(r=>r.item));
      const total=lines.reduce((sum,r)=>sum+r.quantity,0);
      const detail=element("details"), summary=element("summary");
      const info=element("span");
      info.append(element("strong",first.partNumber),
        element("small",names.size===1?first.item:names.size+" 種品名規格"));
      const amount=element("span",quantity(total)+" "+units,"parts-qty");
      amount.append(element("small",lines.length+" 筆採購量合計"));
      summary.append(info,amount);
      detail.append(summary);
      for (const r of lines) {
        const line=element("div",undefined,"parts-line");
        const description=element("span",r.item);
        description.append(element("small",[r.category,r.type,r.spec].filter(Boolean).join(" · ")));
        line.append(description,
          element("span",r.fabrication+" · 追番 "+(r.tracking||"未填")),
          element("span",r.purchase+" · 項次 "+r.line),
          element("strong",quantity(r.quantity)+" "+units));
        detail.append(line);
      }
      $("parts-rows").append(detail);
    }
  }
  fab.onchange=()=>{
    if (!fab.value) return;
    feedback.textContent="";
    if (fab.value===shared) links.delete(machine);
    else links.set(machine,new Map([[fab.value,new Set()]]));
    search.value="";
    page=0;
    render();
  };
  $("parts-clear").onclick=()=>{
    feedback.textContent="";
    links.delete(machine);
    fab.disabled=false;
    fab.value=shared;
    fab.options[0].text="選擇製番";
    search.value="";
    render();
    fab.focus();
  };
  search.oninput=()=>{page=0;render();};
  for (const [id,step] of [["parts-prev",-1],["parts-next",1]]) {
    $(id).onclick=()=>{
      page+=step;
      render();
      $("parts-count").scrollIntoView({block:"start"});
    };
  }
  function leave() {
    generation++;
    rows=[];
    shared="";
    machine=null;
    $("parts-rows").replaceChildren();
    $("parts-results").hidden=$("parts-picker").hidden=true;
    fab.replaceChildren();
    state.textContent=search.value="";
  }
  async function open(key,force=false) {
    leave();
    machine=key;
    page=0;
    const epoch=generation;
    const refresh=$("parts-refresh");
    refresh.disabled=true;
    state.textContent="正在讀取製番與料件…";
    try {
      const data=await read(force);
      if (epoch!==generation) return;
      rows=data.items;
      const choices=new Map();
      for (const {fabrication} of rows) {
        if (fabrication) choices.set(fabrication,(choices.get(fabrication)||0)+1);
      }
      if (!choices.size) throw Error("料件副本沒有製番。");
      const common=await sharedForCopy(plan(),choices);
      if (epoch!==generation) return;
      shared=common;
      const current=links.get(key);
      const single=current?.size===1 && !current.values().next().value.size;
      fab.disabled=!!current && !single;
      fab.append(new Option(fab.disabled?"已套用對照表":"選擇製番",""));
      fab.options[0].disabled=true;
      for (const [code,count] of [...choices].sort(([a],[b])=>a.localeCompare(b))) {
        fab.append(new Option(code+" · "+count+" 筆"+(code===shared?"（共用）":""),code));
      }
      if (single && choices.has(current.keys().next().value)) fab.value=current.keys().next().value;
      else if (!current && shared) fab.value=shared;
      $("parts-picker").hidden=false;
      render();
    } catch (e) {
      if (epoch===generation) state.textContent=e.message+" 請按「更新料件」重試。";
    } finally {
      if (epoch===generation) refresh.disabled=false;
    }
  }
  $("parts-refresh").onclick=()=>open(machine,true);
  return {open,leave,label};
}
