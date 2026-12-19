// Inputs come from the two read-only, DS-authorized test projections. No inferred
// matches, stock updates, local storage or network submission of trial links.
function createMachineParts({$,element,matches,size,plan,renderPlan,read,save,formatTime}) {
  const links=new Map(); // machine -> fabrication -> tracking codes (empty = whole fabrication)
  const fab=$("parts-fab"), search=$("parts-search"), state=$("parts-state");
  const demandFilter=$("demand-filter"), demandInput=$("demand-input"), demandFeedback=$("demand-feedback");
  let trial=new Map();
  let machine, drawings, rows=[], page=0, generation=0, shared="";
  function appendix(id,title,items,describe) {
    const box=$(id);
    box.hidden=!items.length;
    box.querySelector("summary").textContent=title;
    box.querySelector("div").replaceChildren(...items.map(row=>element("p",describe(row))));
  }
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

  function setTrial(entries) {
    trial=entries;
    demandInput.value="";
    const count=[...entries.values()].reduce((sum,group)=>sum+group.size,0);
    $("demand-badge").textContent=count?" · 本頁試算 "+count+" 筆":"";
    $("demand-clear").hidden=!count;
    demandFeedback.textContent=count?"已套用 "+count+" 筆。選機番核對相同製番、料號、追番與單位的用量。":"已清除本頁用量。";
  }
  demandInput.oninput=()=>{demandFeedback.textContent="";};
  $("demand-clear").onclick=()=>setTrial(new Map());
  $("demand-apply").onclick=async()=>{
    const epoch=generation, button=$("demand-apply");
    button.disabled=demandInput.disabled=$("demand-clear").disabled=true;
    demandFeedback.textContent="正在核對設備與料件…";
    try {
      const data=await read(false);
      if (epoch===generation) setTrial(equipmentTrial(demandInput.value,plan(),data.items,data.equipment));
    } catch(e) {
      demandFeedback.textContent=e.message;
    } finally {
      if (epoch!==generation) demandFeedback.textContent="畫面已切換，本次未套用。";
      demandInput.disabled=$("demand-clear").disabled=false;
      button.disabled=!plan() || $("refresh-machines").disabled;
    }
  };
  let dispatches, editing;
  const dialog=$("dispatch-dialog"), form=$("dispatch-form");
  const feedbackEl=$("dispatch-feedback"), savedEl=$("dispatch-message");
  const qtyInput=$("dispatch-quantity"), noteInput=$("dispatch-note");
  const submit=$("dispatch-save"), cancel=$("dispatch-cancel");
  const pcs=n=>n.toLocaleString("zh-TW")+" PCS";
  function issueKey(item,r) {
    return JSON.stringify([item.machine,item.model,r.fabrication,r.partNumber,r.tracking,r.unit]);
  }
  function editDispatch(item,row,status) {
    const {partNumber,tracking,fabrication,unit}=row;
    const {history,expected}=status;
    const last=history.at(-1);
    editing={epoch:generation,expected,last,key:issueKey(item,row),id:equipmentKey(row),
      entry:{machine:item.machine,model:item.model,fabrication,partNumber,tracking,unit,revision:history.length}};
    form.reset();
    feedbackEl.textContent="";
    $("dispatch-target").textContent=item.machine+" · "+partNumber+(tracking?" · 追番 "+tracking:"");
    $("dispatch-before").textContent="單機組裝需求 "+pcs(expected)+" ｜ 倉庫實發 "+(last?pcs(last.quantity):"未登錄");
    submit.disabled=cancel.disabled=qtyInput.disabled=noteInput.disabled=false;
    dialog.showModal();
    qtyInput.focus();
  }
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault();};
  form.onsubmit=async e=>{
    e.preventDefault();
    if (!editing || submit.disabled) return;
    const {entry,key,expected,epoch,last,id}=editing;
    const raw=qtyInput.value.trim(), quantity=Number(raw), note=noteInput.value.trim();
    if (!/^(0|[1-9]\d{0,5})$/.test(raw)) {
      feedbackEl.textContent="請輸入 0 到 999999 之間的整數。";
      return qtyInput.focus();
    }
    if (quantity===last?.quantity) {
      feedbackEl.textContent="與目前的累計實發量相同，無需重複登錄。";
      return qtyInput.focus();
    }
    if ((!quantity || quantity>expected || quantity<last?.quantity) && !note) {
      feedbackEl.textContent="實發為 0、調低累計數或超過組裝需求，請填寫說明。";
      return noteInput.focus();
    }
    submit.disabled=cancel.disabled=qtyInput.disabled=noteInput.disabled=true;
    feedbackEl.textContent="正在儲存…";
    try {
      const history=await save({...entry,quantity,note});
      if (generation!==epoch) return;
      dispatches[key]=history;
      dialog.close();
      render(id);
      savedEl.textContent=machine+" · "+entry.partNumber+" 累計實發已儲存 "+pcs(quantity);
      if (!$("parts-rows").querySelector("details[open]")) savedEl.focus();
    } catch(error) {
      if (generation!==epoch) return;
      cancel.disabled=qtyInput.disabled=noteInput.disabled=false;
      submit.disabled=["DISPATCH_STALE","DISPATCH_BLOCKED","BACKEND","TIMEOUT","DISPATCH_DATA"].includes(error.code);
      feedbackEl.textContent=["BACKEND","TIMEOUT","DISPATCH_DATA"].includes(error.code)?
        "未能確認儲存結果。請取消後按「更新料件」，核對實發量再操作。":error.message;
    }
  };
  function dispatchPanel(detail,item,row,status) {
    const panel=element("div",undefined,"dispatch-panel");
    if (status.hold) {
      panel.append(element("span","待覆核 · 保留圖面數量，暫停登錄實發量。"));
    } else if (status.writable) {
      const btn=element("button",status.history.length?"更新實發量":"登錄實發量","secondary-btn");
      btn.type="button";
      btn.onclick=()=>editDispatch(item,row,status);
      panel.append(btn,element("small","累計登錄 · 僅限測試，不扣庫存"));
    } else {
      panel.append(element("small","僅可登錄原機番有圖面用量的料件。試配與試算期間暫停登錄。"));
    }
    detail.append(panel);
    if (!status.history.length) return;
    const log=element("div",undefined,"dispatch-history");
    log.append(element("strong","實發紀錄 · 累計數量"));
    for (const {at,by,note,quantity} of [...status.history].reverse()) {
      log.append(element("p",formatTime(at)+" · "+by+" · "+pcs(quantity)+(note?" · "+note:"")));
    }
    detail.append(log);
  }

  function render(reopen) {
    savedEl.textContent="";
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
    // Drawing totals are keyed independently of purchase order lines and text searches.
    const item=plan().find(r=>r.machine===machine);
    const statuses=new Map(), totals=new Map(), candidates=new Set();
    const complete=group.size===1 && group.get(shared)?.size===0;
    const sheet=complete?drawings:null;
    $("drawing-note").textContent=sheet?.note || (complete?"此副本暫無對應的機型圖紙。":"");
    const gaps=sheet?.missing||[], extra=sheet?.other||[];
    appendix("drawing-gaps","缺圖 "+gaps.length+" 項 · 查看尚未展開的組件",gaps,
      ([id,n,p])=>"圖號 "+id+" × "+n+" 組 · 母圖第 "+p+" 頁，子件未計");
    const found=matches(search,extra);
    appendix("drawing-other","另列圖面項目 "+found.length+"／"+extra.length+" 組 · 未含在料號小計",
      extra.length?found:[],([id,n,source,label])=>id+" × "+n+" · "+label+" · "+source);
    let overrides=0, held=0, heldPcs=0, recorded=0, issued=0, unrecorded=0;
    const counts={pending:0,provided:0,unused:0,excluded:0};
    for (const [key,lines] of equipmentGroups(selected)) {
      const status=equipmentStatus(item,lines,trial,drawings);
      if (status.source && !status.drawing) overrides++;
      const base=sheet?.entries.get(key);
      status.history=base && !override ? dispatches[issueKey(item,lines[0])]||[] : [];
      status.writable=!!(base && !override && status.drawing && !status.hold);
      status.actual=status.history.at(-1)?.quantity;
      if (base?.hold) { held++; heldPcs+=base.expected; }
      if (status.actual!==undefined) { recorded++; issued+=status.actual; }
      else if(status.writable) unrecorded++;
      statuses.set(key,status);
      counts[status.state]++;
      if (status.state!=="excluded") candidates.add(lines[0].partNumber);
      const unit=lines[0].unit;
      if (status.state==="provided") totals.set(unit,(totals.get(unit)||0n)+BigInt(status.expected));
    }
    $("demand-title").textContent=item.model+" 型 · 單機組裝需求量 · "+candidates.size+" 個候選料號";
    const subtotal=[...totals].map(([unit,n])=>n.toLocaleString("zh-TW")+" "+unit).join("、");
    $("demand-status").textContent=(gaps.length?"現有圖紙小計":"單機用量小計")+
      (subtotal?" "+subtotal:" 尚無數量")+" · 有用量 "+counts.provided+" 組"+
      (overrides?"（含本頁試算 "+overrides+" 組）":"")+" · 待核圖 "+counts.pending+
      " 組 · 圖面不適用 "+counts.unused+" 組 · 費用等排除 "+counts.excluded+" 組";
    const stats=$("dispatch-stats");
    stats.hidden=!sheet || !!override;
    stats.replaceChildren();
    if (!stats.hidden) {
      const metric=(title,value,more,cls)=>{
        const box=element("div",undefined,cls);
        box.append(element("span",title),element("strong",value),element("small",more));
        stats.append(box);
      };
      const baseTotal=[...sheet.entries.values()].reduce((n,r)=>n+r.expected,0);
      metric("圖面組裝需求",pcs(baseTotal),sheet.entries.size+" 組 · 含待覆核","bom-total");
      metric("待覆核",pcs(heldPcs),held+" 組 · 暫停登錄","hold-total");
      metric("倉庫實際發料量",recorded?pcs(issued):"未登錄","已登錄 "+recorded+" 組 · 尚可登錄 "+unrecorded+" 組","issued-total");
    }
    const filtered=matches(search,selected).filter(row=>{
      const status=statuses.get(equipmentKey(row));
      switch(demandFilter.value) {
        case "hold": return status.hold;
        case "recorded": return status.actual!==undefined;
        case "unrecorded": return status.writable && status.actual===undefined;
        default: return !demandFilter.value || status.state===demandFilter.value;
      }
    });
    const grouped=equipmentGroups(filtered);
    const pages=Math.max(1,Math.ceil(grouped.size/size));
    page=Math.min(page,pages-1);
    $("parts-pages").hidden=pages===1;
    $("parts-prev").disabled=!page;
    $("parts-next").disabled=page+1===pages;
    $("parts-page").textContent="第 "+(page+1)+"／"+pages+" 頁";
    $("parts-count").textContent=filtered.length?
      (search.value.trim()?"篩選後 ":"")+new Set(filtered.map(r=>r.partNumber)).size+
      " 個料號 · "+filtered.length+" 筆採購明細 · 展開料號查看明細與實發狀態":
      demandFilter.value==="provided"?"目前沒有符合的單機用量，可切換「全部採購明細」查看其他料件。":"沒有符合條件的料件。";
    const quantity=n=>n.toLocaleString("zh-TW",{maximumFractionDigits:10});
    for (const lines of [...grouped.values()].slice(page*size,(page+1)*size)) {
      const first=lines[0], units=first.unit||"單位未填";
      const names=new Set(lines.map(r=>r.item));
      const total=lines.reduce((sum,r)=>sum+r.quantity,0);
      const detail=element("details"), summary=element("summary");
      const info=element("span");
      info.append(element("strong",first.partNumber),
        element("small",names.size===1?first.item:names.size+" 種品名規格"),
        element("small",first.fabrication+" · 追番 "+(first.tracking||"未填")));
      const status=statuses.get(equipmentKey(first));
      const caption={pending:"待核圖",excluded:"不計設備用量",unused:"圖面不適用",
        provided:quantity(status.expected||0)+" "+units+"／台"};
      const demand=element("span",caption[status.state],"part-demand "+status.state);
      demand.append(element("small",status.source?(status.drawing?"":"試算 ")+status.scope+" · "+status.source:"設備單機用量"));
      const amount=element("span",quantity(total)+" "+units,"parts-qty");
      amount.append(element("small",lines.length+" 筆採購量合計"));
      demand.prepend(element("small",status.source && !status.drawing?"組裝試算":"組裝需求"));
      demand.classList.toggle("on-hold",!!status.hold);
      const value=status.hold?"待覆核":status.actual!==undefined?pcs(status.actual):
        status.writable?"未登錄":"—";
      const actual=element("span",value,"part-dispatch"+(status.hold?" on-hold":""));
      actual.prepend(element("small","倉庫實發"));
      summary.append(info,demand,actual,amount);
      detail.append(summary);
      if (status.state==="provided" || status.history.length) dispatchPanel(detail,item,first,status);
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
      if (equipmentKey(first)===reopen) {
        detail.open=true;
        summary.focus({preventScroll:true});
      }
    }
  }
  fab.onchange=()=>{
    if (!fab.value) return;
    feedback.textContent="";
    if (fab.value===shared) links.delete(machine);
    else links.set(machine,new Map([[fab.value,new Set()]]));
    demandFilter.value=search.value="";
    page=0;
    render();
  };
  $("parts-clear").onclick=()=>{
    feedback.textContent="";
    links.delete(machine);
    fab.disabled=false;
    fab.value=shared;
    fab.options[0].text="選擇製番";
    demandFilter.value=search.value="";
    page=0;
    render();
    fab.focus();
  };
  demandFilter.onchange=search.oninput=()=>{page=0;render();};
  for (const [id,step] of [["parts-prev",-1],["parts-next",1]]) {
    $(id).onclick=()=>{
      page+=step;
      render();
      $("parts-count").scrollIntoView({block:"start"});
    };
  }
  function leave() {
    generation++;
    if (dialog.open) dialog.close();
    form.reset();
    editing=dispatches=null;
    savedEl.textContent=$("dispatch-target").textContent=$("dispatch-before").textContent="";
    $("dispatch-stats").replaceChildren();
    rows=[];
    drawings=null;
    $("drawing-note").textContent="";
    for(const id of ["drawing-other","drawing-gaps"]){
      $(id).open=false;
      appendix(id,"",[]);
    }
    shared="";
    machine=null;
    $("parts-rows").replaceChildren();
    $("parts-results").hidden=$("parts-picker").hidden=true;
    fab.replaceChildren();
    $("demand-status").textContent=$("demand-title").textContent=$("parts-count").textContent="";
    state.textContent=demandFilter.value=search.value="";
  }
  async function open(key,force=false) {
    leave();
    machine=key;
    page=0;
    const epoch=generation;
    const refresh=$("parts-refresh");
    const item=plan().find(r=>r.machine===key);
    refresh.hidden=!item || item.model==="流用";
    if (refresh.hidden) {
      state.textContent=item?"流用機台 · 無設備需求。單品部件另行處理。":"未找到機台，請更新清單。";
      return;
    }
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
      drawings=drawingFor(item,data.equipment,shared,equipmentGroups(rows));
      dispatches=data.dispatches;
      if (drawings && (!dispatches || typeof dispatches!=="object" || Array.isArray(dispatches))) {
        throw Error("無法核對實發紀錄。");
      }
      const current=links.get(key);
      if (drawings && !current) demandFilter.value="provided";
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
