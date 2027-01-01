// Project navigation owns presentation, trials and 正光 requisitions. The existing
// warehouse module retains all authenticated reads, writes and offline queues.
function createWarehouseProjects(host,identity,back,sharedRequest,getSession) {
  "use strict";
  const shadow = host.attachShadow({mode:"open"});
  const template=document.getElementById("projects-template").content.cloneNode(true);
  shadow.append(template);
  const $ = id => shadow.getElementById(id);
  const el = (tag, name, text) => {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (text != null) node.textContent = text;
    return node;
  };
  const symbols = {
    menu:"M4 8h16M4 15h10", close:"M6 6l12 12M18 6L6 18",
    projectFolder:"M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18",
    layers:"M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5",
    panel:"M4 3.5h16q1.5 0 1.5 1.5v14q0 1.5-1.5 1.5H4q-1.5 0-1.5-1.5V5q0-1.5 1.5-1.5zM9 4v16M16 9l-3 3 3 3",
    down:"M6 9l6 6 6-6",
    user:"M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0zm-11 12a7 5 0 0 1 14 0",
    lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
    manage:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    intake:"M3 8V4h4M17 4h4v4m0 8v4h-4m-10 0H3v-4M7 8v8m3-8v8m4-8v8m3-8v8",
    clock:"M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0zm-9-5v5l3 2",
    done:"M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0zM8 12l3 3 5-6",
    machines:"M3 20h18M5 20V5h14v15M8 8h8v6H8zM9 17h1m4 0h1",
    stock:"M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 5l9 5",
    shipping:"M2 16V5h12v11H8m-4 0H2m12-7h4l4 4v3h-2m-4 0h-2M8 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    counts:"M9 5H5v16h14V5h-4m-6-2h6v4H9zM8 14l3 3 5-6",
    issues:"M12 3L2 20h20zM12 9v4m0 3v.2",
    search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5l6 6",
    check:"M5 12l5 5L19 7",
    refresh:"M20 4v6h-6m6 0a8 8 0 1 0 0 5",
    edit:"M4 20l1-5L17 3l4 4-12 12zM15 5l4 4",
    plus:"M5 12h14M12 5v14",
    folder:"M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3zM9 13h6m-3-3v6"
  };
  function icon(key) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const art = !Object.hasOwn(symbols, key);
    svg.setAttribute("viewBox", art ? "0 0 300 180" : "0 0 24 24");
    svg.setAttribute("class", art ? "illustration" : "icon");
    svg.setAttribute("aria-hidden","true");
    const path = document.createElementNS(ns, art ? "use" : "path");
    path.setAttribute(art ? "href" : "d", art ? "#" + key : symbols[key]);
    svg.append(path);
    return svg;
  }
  function button(text, action, cls, symbol) {
    const b = el("button", cls, text);
    b.type = "button";
    if (symbol) b.prepend(icon(symbol));
    b.onclick = action;
    return b;
  }

  const views = {
    intake: {title:"請購明細", fields:["請購單號","專案代號","品號","品名","請購數量","採購數量","未交數量","廠商名稱"], filter:7, hint:"搜尋專案代號、請購單號、品號、品名或廠商"},
    machines: {title:"機台清單", fields:["機番","機型","生產起始日期","交機日期","設備狀態","單品狀態"], badges:[4,5], filter:4, hint:"搜尋機番、機型、P 單或 B 單"},
    stock: {title:"庫存總覽", fields:["料件編號","品名規格","大類","製番／追番","剩餘庫存","單位"], filter:2, hint:"搜尋料號、品名、製番或追番"},
    shipping: {title:"出貨與提貨", fields:["機番","出貨類別","P 單號","B 單號","目前狀態"], badges:[4], filter:4, hint:"搜尋機番、P 單或 B 單"},
    counts: {title:"盤點資訊", fields:["料件編號","品名規格","上次盤點","剩餘庫存","單位"], filter:2, hint:"搜尋料號、品名或日期"},
    issues: {title:"異常單", fields:["單號","機番","提報日期","類型","異常說明","審核狀態"], badges:[5], filter:5, hint:"搜尋單號、機番或說明"}
  };
  const blank = () => ({machines:[],stock:[],shipping:[],counts:[],issues:[]});
  const makeProject = (client, name) => ({client, name, tab:"machines", queries:{}, data:blank()});
  const original = makeProject("大福","F18P9 S1");
  const pending = makeProject("正光","");
  const projects = [original, pending];
  let current = original, clientFilter = "";
  const pendingLabel = "待建檔";
  function shippingData(rows) {
    const shipping = [];
    const machines = rows.map(m => {
      const row = [m.machine,m.model,m.startDate,m.deliveryDate];
      const orderIds = [];
      for (const kind of ["equipment","parts"]) {
        const lane = m.shipping?.[kind];
        const status = kind==="equipment" && m.model==="流用" ? "None" : lane?.status || "Processing";
        row.push(status);
        const keys = ["pallet","box"].map(k=>[...new Set((lane?.orders||[]).map(o=>o[k]).filter(Boolean))].join("、"));
        orderIds.push(...keys);
        if (status !== "None" && (status!=="Processing" || keys.some(Boolean)))
          shipping.push([m.machine,kind==="equipment"?"設備":"單品",...keys,status]);
      }
      row.extra = [...orderIds,...(m.orders||[]).flatMap(o=>[o.pallet,o.box])].join(" ");
      return row;
    });
    return {machines,shipping};
  }
  function renderCards() {
    const clients = [...new Set(projects.map(p=>p.client))];
    $("clients").hidden = projects.length<3;
    $("clients").replaceChildren(new Option("所有客戶",""),...clients.map(c=>new Option(c,c)));
    $("clients").value = clientFilter;
    $("cards").replaceChildren();
    for (const p of projects) {
      if (clientFilter && p.client!==clientFilter) continue;
      const live = p===original, selected = p===current;
      const btn = button("",()=>selectProject(p,true),"project "+(live ? "existing" : "trial"));
      btn.disabled=!live && !booksReady;
      btn.setAttribute("aria-pressed",selected);
      const info = el("span","cardInfo");
      const head = el("span","client",p.client);
      const tag = live ? "測試帳" : p===pending ? "共用 KEY IN" : p.name ? "試填中" : pendingLabel;
      head.append(el("span","tag "+(live || p.name ? "active" : ""),tag));
      const name = el("strong","projectName",p.name || (p===pending?"正光請購":"專案名稱待建檔"));
      name.title = name.textContent;
      const items = el("span","meta");
      if (!live && !p.name) items.append(el("span","","機台清冊待建檔"),el("span","","庫存清冊待建檔"));
      else {
        for (const [key,unit] of [["machines","台機台"],["stock","項庫存"]]) {
          const n = live && key==="stock" ? p.stockCount : p.data[key].length;
          const text = live && !lastPlan ? "尚未載入" : !live && !n ? (key==="machines"?"機台":"庫存")+"待建檔" : n+" "+unit;
          const item = el("span","",text);
          item.prepend(icon(key));
          items.append(item);
        }
      }
      info.append(head,name,items);
      const pick = el("span","pick");
      if (selected) pick.append(icon("check"));
      btn.append(info,icon(live?"warehouse":"cases"),pick);
      $("cards").append(btn);
    }
  }
  const content=$("content"),tools=$("tools"),popup=$("popup"),body=$("body");
  const compact=matchMedia("(max-width: 1020px)");
  const sections=[
    ["machines","機台清單"],["intake","入料 KEY IN"],["stock","庫存管理與盤點"],
    ["shipping","出貨與提貨"],["issues","異常處理台"],["manage","專案管理"]
  ];
  const rail=$("rail");
  $("menu").prepend(icon("menu"));
  $("collapse").append(icon("panel"));
  $("switch").prepend(icon("layers"));
  $("switch").append(icon("down"));
  $("avatar").append(icon("user"));
  $("dismiss").append(icon("close"));
  const panel=$("sideList"), menu=$("menu"), root=shadow.querySelector(".projects");
  // Shadow stylesheets don't block paint. Keep the unstyled SVGs and slots
  // hidden until the sheet has loaded, with a way back on failure.
  const startup=document.getElementById("warehouse-loading");
  const sheet=shadow.querySelector("link");
  const fallback=el("section");
  fallback.hidden=true;
  fallback.setAttribute("role","alert");
  fallback.append(el("p","","倉儲樣式載入失敗，請確認連線後重試。"),
    button("重試",()=>{
      fallback.hidden=true;
      startup.hidden=false;
      sheet.href=sheet.href;
    }),button("回工作台",back));
  shadow.append(fallback);
  sheet.onerror=()=>{startup.hidden=true;root.hidden=true;fallback.hidden=false;};
  sheet.onload=()=>{startup.hidden=true;root.hidden=false;fallback.hidden=true;};
  let drag=null;
  function drawer(open) {
    const wasOpen=root.classList.contains("drawer");
    drag=null;
    root.classList.remove("pulling");
    root.style.removeProperty("--reveal");
    root.classList.toggle("drawer",open);
    document.documentElement.classList.toggle("rc-drawer",open);
    menu.setAttribute("aria-expanded",open);
    rail.inert=compact.matches&&!open;
    $("shell").inert=open;
    if (open) $("dismiss").focus({preventScroll:true});
    else if(wasOpen && compact.matches) menu.focus({preventScroll:true});
  }
  function layout() {
    drawer(false);
    root.classList.remove("slim","railMotion");
    $("collapse").setAttribute("aria-expanded","true");
    $("collapse").title="收合側欄";
    $("collapse").setAttribute("aria-label","收合側欄");
  }
  compact.addEventListener("change",()=>{layout();renderRail();});
  layout();
  menu.onclick=()=>drawer(true);
  $("dismiss").onclick=$("shade").onclick=()=>drawer(false);
  panel.addEventListener("click",event=>{
    if(compact.matches && !event.target.closest("button"))drawer(false);
  });
  // Keep vertical scroll native. Claim a horizontal gesture only after direction is clear.
  document.addEventListener("pointerdown",e=>{
    if(drag) {drawer(drag.open);return;}
    if(!compact.matches||!e.isPrimary||e.button!==0||popup.open||document.querySelector("dialog[open]")||e.composedPath()[0].closest("input,textarea,select,[contenteditable]"))return;
    const open=root.classList.contains("drawer");
    if(!open && e.clientX>48)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,open,moving:false,width:panel.offsetWidth};
  });
  document.addEventListener("pointermove",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    const d=drag.open?-dx:dx;
    if(!drag.moving){
      if(Math.max(Math.abs(dx),Math.abs(dy))<9)return;
      if(d<Math.abs(dy)*1.25){drag=null;return;}
      document.documentElement.setPointerCapture(e.pointerId);
      root.classList.add("pulling");
      drag.moving=true;
    }
    const progress=Math.max(0,Math.min(1,d/drag.width));
    root.style.setProperty("--reveal",String(drag.open?1-progress:progress));
  });
  document.addEventListener("pointerup",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {open,moving,x,t,width}=drag;
    drag=null;
    if (!moving)return;
    const d=open?x-e.clientX:e.clientX-x;
    const change=d>width*.29 || (d>35 && d/Math.max(1,e.timeStamp-t)>.38);
    drawer(change?!open:open);
  });
  document.addEventListener("pointercancel",e=>{
    if(drag && drag.id===e.pointerId)drawer(drag.open);
  });
  window.addEventListener("blur",()=>{if(drag)drawer(drag.open);});
  $("collapse").onclick=()=>{
    root.classList.add("railMotion");
    const slim=root.classList.toggle("slim");
    const word=slim?"展開側欄":"收合側欄";
    $("collapse").setAttribute("aria-expanded",!slim);
    $("collapse").title=word;
    $("collapse").setAttribute("aria-label",word);
  };
  const selector=$("selector"),switchButton=$("switch");
  let closingFold;
  function picker(open){
    if (open === !selector.inert) return;
    if(open){
      pickerY=window.scrollY;
      clientFilter="";
      renderCards();
    } else if(selector.contains(shadow.activeElement)) {
      switchButton.focus({preventScroll:true});
    }
    // Stop interaction immediately on close, but let CSS finish the fold.
    selector.inert=!open;
    switchButton.setAttribute("aria-expanded",open);
    // Don't let scroll anchoring subtract the shrinking panel from the
    // restored list position. Leave anchoring alone outside the transition.
    if (!open) {
      const fold=selector.getAnimations().find(a=>a.transitionProperty==="grid-template-rows");
      if (fold) {
        closingFold=fold;
        root.style.overflowAnchor="none";
        // finished may run before layout and scroll anchoring for the last
        // frame. Keep the guard through that paint, even after a long task.
        // Never scroll again here: the user may have moved in the meantime.
        const restore=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          if (closingFold!==fold) return;
          root.style.overflowAnchor="";
          closingFold=null;
        }));
        fold.finished.then(restore,restore);
      }
    }
    window.scrollTo(0,open?0:pickerY);
  }
  switchButton.onclick=()=>picker(selector.inert);
  $("hidePicker").onclick=()=>picker(false);
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||popup.open||document.querySelector("dialog[open]"))return;
    if(root.classList.contains("drawer")) $("dismiss").click();
    else if(!selector.inert){ picker(false);switchButton.focus({preventScroll:true}); }
  });
  $("clients").onchange=e=>{clientFilter=e.target.value;renderCards();};
  // Only this object represents the authenticated ledger. Trial IDs, names
  // and SKUs are never used to choose or address a backend.
  const live = document.getElementById("live-project");
  const liveViews = {machines:"machines", stock:"inventory", intake:"intake", issues:"issues"};
  const user = identity.profile.user;
  const manager = user.role==="MANAGER";
  const label = user.displayName || user.account;
  $("warehouse-user").replaceChildren(document.createTextNode(label),el("small","",user.role));
  $("drawer-user").textContent=label+" · "+user.role;
  $("ledger-version").textContent="前端 0.9.1 · 後端 "+identity.version+" ✓";
  $("return-to-portal").onclick = back;
  $("add").hidden = !manager;
  $("manage-label").hidden = !manager;
  $("manage-divider").hidden = !manager;
  $("rail").setAttribute("aria-label","倉儲側欄 · "+label+" · "+user.role);
  let operations, lastPlan, filter="", resume=false, pickerY=0, ledgerY=0, loading=false;
  const inLedger = () => current===original && Object.hasOwn(liveViews,current.tab);
  const isShipping = () => current===original && current.tab==="shipping";
  const mode = $("mode");
  const originalTab = () => original.lastView || "machines";
  function listStatus(busy,message="") {
    loading=busy;
    const status=$("shipping-status");
    status.textContent=busy?"正在更新出貨與提貨清單…":message;
    status.hidden=!isShipping() || !status.textContent;
    const refresh=$("refresh-shipping");
    if (refresh) refresh.disabled=busy;
  }

  function selectProject(p,keepPage=false) {
    drawer(false);
    picker(false);
    if (p===current && current.tab!=="manage" && keepPage) return;
    if (inLedger()) ledgerY=window.scrollY;
    if (p===original) {
      // Returning to a live form must not reset its selections or drafts.
      p.tab=originalTab();
    } else if (keepPage && current.tab!=="manage") {
      p.tab=current.tab;
    }
    if (p.tab==="manage") p.tab="machines";
    current=p;
    render();
    window.scrollTo(0,inLedger()?ledgerY:0);
  }

  function navigate(key) {
    if (key==="manage" && !manager) return;
    drawer(false);
    picker(false);
    if (inLedger()) ledgerY=window.scrollY;
    current.tab=key;
    if (inLedger()) {
      live.hidden=false;
      $("viewer").hidden=true;
      content.replaceChildren();
      operations.changeView(liveViews[key]);
      return;
    }
    render();
    window.scrollTo(0,0);
    if (isShipping()) {
      // Shipping is rendered here, so the ledger never calls viewChanged for it.
      original.lastView=key;
      operations.refresh(false);
    }
  }
  function pill(text,cls){
    return el("span",cls,text);
  }
  function renderRail(){
    const p=current;
    $("menu").querySelector("slot").hidden=p!==original;
    $("dock").replaceChildren();
    $("jumpList").replaceChildren();
    if(compact.matches) for (const project of projects){
      const entry=button("",()=>{
        selectProject(project,true);
      },"jumpTo","projectFolder");
      entry.disabled=project!==original && !booksReady;
      entry.append(el("strong","",project.client),pill(project.name||(project===pending?"正光請購":"待建檔"),""));
      entry.setAttribute("aria-pressed",project===p);
      if(project===p)entry.append(icon("check"));
      $("jumpList").append(entry);
    }
    const title=p.client==="正光" && p.tab==="intake" && !p.local?"共用請購":p.name||"待建檔";
    $("current").replaceChildren(pill(p.client,"customer"),pill("/","slash"),pill(title,"name"));
    $("switch").title="切換專案 · "+p.client+" / "+title;
    $("sidebarArt").replaceChildren(icon(p===original?"warehouse":"cases"));
    $("nav").replaceChildren();
    $("settings").replaceChildren();
    for (const [key,title] of sections){
      if (key==="manage" && !manager) continue;
      const active=key===p.tab||(key==="stock"&&p.tab==="counts");
      const quick=compact.matches && (key==="intake"||key==="manage");
      const btn=button("",()=>{
        if(compact.matches && active) drawer(false);
        else navigate(key);
      },quick?"quick":"railBtn",key);
      btn.id="show-"+(key==="stock"?"inventory":key);
      btn.title=title;
      btn.setAttribute("aria-label",title);
      btn.append(pill(title,"railText"));
      if(active)btn.setAttribute("aria-current","page");
      if(key==="issues" && p===original){
        const slot=el("slot");
        slot.name="nav-count";
        btn.append(slot);
      }
      if(key==="manage"&&!quick)btn.append(icon("lock"));
      $(quick?"dock":key==="manage"?"settings":"nav").append(btn);
    }
  }
  const stats=[["","全部機台","machines"],["Processing","設備生產中","clock"],["Ready","設備待提貨","stock"],["Delivery","設備已提貨","done"]];
  function updateOverview() {
    $("live-overview").hidden=!inLedger() || current.tab!=="machines" || resume;
  }
  function updateStats(){
    const metrics=el("div","metrics");
    for(const [key,title,symbol] of stats){
      const n=original.data.machines.filter(r=>!key||r[4]===key).length;
      const btn=button("",()=>operations.filterMachines(key),"metric "+(key||"all"));
      btn.setAttribute("aria-pressed",filter===key);
      const thumb=pill("","thumb");
      thumb.append(icon(symbol));
      const div=el("div","value");
      const amount=el("strong","",n);
      amount.append(el("small","","台"));
      div.append(pill(title,"metricName"),amount);
      btn.append(thumb,div);
      metrics.append(btn);
    }
    $("live-stats").replaceChildren(metrics);
  }
  function render(){
    const p=current;
    renderRail();
    live.hidden=!inLedger();
    $("viewer").hidden=inLedger();
    updateOverview();
    const zg=p.client==="正光" && p.tab==="intake";
    mode.textContent=p===original?"RC 測試帳":zg?(p.local?"本機試填":"RC 共用庫"):"僅試填";
    mode.toggleAttribute("data-trial",p!==original);
    $("project-note").textContent=p===original?
      "大福與現場 BETA 共用測試庫存及紀錄 · 前端 0.9.1 · 後端 "+identity.version:
      zg ? (p.local?"僅保存在這個瀏覽器和登入帳號，其他裝置無法查詢。":"正光 RC 共用資料庫 V1.0 · 查詢與建檔不會異動庫存。") :
      p.client==="正光" ? "只有入料 KEY IN 的共用明細可跨裝置查詢。其他試填內容重新整理後清除。" :
      "僅供試填，不會寫入大福帳本。重新整理後清除。";
    if (inLedger()) {
      content.replaceChildren();
      return;
    }
    $("title").textContent=sections.find(([k])=>k===p.tab||k==="stock"&&p.tab==="counts")[1];
    tools.replaceChildren();
    $("summary").replaceChildren();
    $("shipping-status").hidden=!isShipping() || !$("shipping-status").textContent;
    if (p.tab==="manage") {
      tools.append(button("新增專案",()=>edit(null),"primary","plus"));
      return manage();
    }
    if (isShipping()) {
      const refresh=button("更新清單",()=>operations.refresh(true),"action","refresh");
      refresh.id="refresh-shipping";
      refresh.disabled=loading;
      tools.append(refresh);
      $("summary").append(el("p","note","點機番查看履歷或登錄出貨。主管可從「機台清單 → 提貨完成」確認交付。"));
      return showTable();
    }
    if (p.tab==="intake" && p.client==="正光") return purchaseIntake(p);
    tools.append(button(p.name?"編輯試填":"試填預覽",()=>edit(p),"primary","edit"));
    if(p.tab==="stock"||p.tab==="counts"){
      const tabs=el("div","subnav");
      for(const key of ["stock","counts"]){
        const b=button(views[key].title,()=>navigate(key),"sub");
        b.setAttribute("aria-pressed",key===p.tab);
        tabs.append(b);
      }
      $("summary").append(tabs);
    }
    if (p.tab==="intake") return intake();
    if (!p.data[p.tab].length) return emptyDraft();
    showTable();
  }
  function manage(){
    const box=el("div","management");
    box.append(el("p","note","移除試填專案不影響正光共用明細。其他試填資料只保留在本分頁。"));
    for(const p of projects){
      const row=el("div","projectRow");
      const left=el("div","projectAbout");
      left.append(el("strong","",p.client+"  /  "+(p.name||"專案名稱待建檔")),
        el("small","",p===original?"RC 測試帳 · 已連線":!p.name?"機台與庫存清冊待建檔":"試填中"));
      const right=el("div","actions");
      if (p!==original){
        if(p.name)right.append(button("清除試填",()=>discard(p),"quiet"));
        right.append(button(p.name?"編輯":"試填預覽",()=>edit(p)));
      }
      right.append(button("進入",()=>selectProject(p)));
      row.append(left,right);
      box.append(row);
    }
    content.replaceChildren(box);
  }
  // Only 正光 purchase rows survive a reload. Do not persist the project object,
  // the live ledger, session credentials, stock, or the original workbook.
  let booksReady=false,booksDB=null;
  const bookError="無法讀取本機請購明細。請確認瀏覽器允許網站儲存資料，再重新整理。";
  const account=user.account;
  pending.bookId="primary";
  function openBooks(){
    return new Promise((resolve,reject)=>{
      if (!account) return reject();
      const request=indexedDB.open("ds-warehouse-rc-zhengguang",1);
      request.onupgradeneeded=()=>{
        const store=request.result.createObjectStore("purchases",{keyPath:["account","id"]});
        store.createIndex("account","account");
        store.createIndex("projectName",["account","nameKey"],{unique:true});
      };
      request.onblocked=request.onerror=()=>reject();
      request.onsuccess=()=>{
        const db=request.result;
        if (booksReady) {db.close();return;}
        db.onversionchange=()=>db.close();
        const read=db.transaction("purchases").objectStore("purchases").index("account").getAll(account);
        read.onerror=()=>reject();
        read.onsuccess=()=>resolve({db,books:read.result});
      };
    });
  }
  async function restoreBooks(){
    $("add").disabled=true;
    try {
      const {db,books}=await openBooks();
      for (const book of books) {
        const p=book.id==="primary"?pending:makeProject("正光",book.name);
        Object.assign(p,{name:book.name,bookId:book.id,revision:book.revision,requisitions:book.rows});
        if (p!==pending) projects.push(p);
      }
      booksDB=db;
    } catch {
      // A storage failure must not block the original authenticated warehouse.
      $("picker-hint").textContent=bookError;
    }
    booksReady=true;
    $("add").disabled=false;
    if (!selector.inert) renderCards();
    if (compact.matches) renderRail();
    if (current.tab==="manage") render();
  }
  // Old trial books may already have duplicate barcodes. Keep them readable
  // and allow corrections, but never increase a duplicate count on disk.
  function addsDuplicate(previous,rows) {
    const counts=new Map(),saved=new Map();
    for (const {part} of previous) saved.set(part,(saved.get(part)||0)+1);
    for (const {part} of rows) {
      const count=(counts.get(part)||0)+1;
      if (count>1 && count>(saved.get(part)||0)) return true;
      counts.set(part,count);
    }
    return false;
  }
  // Compare the saved revision and commit in the same read/write transaction.
  // A stale tab must not undo a newer edit, import or deletion.
  function writeBook(p,name,rows){
    return new Promise((resolve,reject)=>{
      const id=p.bookId || crypto.randomUUID();
      const revision=rows.length?crypto.randomUUID():undefined;
      const tx=booksDB.transaction("purchases","readwrite");
      const store=tx.objectStore("purchases");
      const read=store.get([account,id]);
      let failure;
      read.onsuccess=()=>{
        if (read.result?.revision!==p.revision) failure="conflict";
        else if (addsDuplicate(read.result?.rows||[],rows)) failure="duplicate";
        if (failure) {
          tx.abort();
          return;
        }
        if (rows.length) store.put({account,id,revision,name,nameKey:name.toUpperCase(),rows});
        else store.delete([account,id]);
      };
      tx.onabort=()=>reject(failure || (tx.error?.name==="ConstraintError"?"conflict":"storage"));
      tx.oncomplete=()=>resolve({bookId:id,revision,name,requisitions:rows});
    });
  }
  async function saveBook(p,name,rows,error){
    if (body.inert) return false;
    if (!booksDB) {error.textContent=bookError;return false;}
    body.inert=true;
    $("close").disabled=true;
    popup.oncancel=event=>event.preventDefault();
    try {
      Object.assign(p,await writeBook(p,name,rows));
      delete p.queries.intake;
      return true;
    } catch (e) {
      error.className="error";
      error.textContent=e==="conflict"?"其他分頁已變更此專案，未覆蓋資料。請重新整理再試。":
        e==="duplicate"?"品號重複，未儲存變更。請核對本專案的請購明細。":
        "本機儲存失敗，未套用變更。請確認瀏覽器儲存空間與網站權限。";
      return false;
    } finally {
      body.inert=false;
      $("close").disabled=false;
      popup.oncancel=null;
    }
  }
  restoreBooks();

  // One controlled catalog across all 正光 project codes. Never cache it in the local trial database.
  const shared={client:"正光",name:"正光共用庫",shared:true,scan:!manager,queries:{},tab:"intake"};
  const partUpper=value=>value.replace(/[a-z]/g,c=>c.toUpperCase());
  const partKey=value=>partUpper(value.trim());
  function uppercasePart(input) {
    const next=partUpper(input.value);
    if (input.value===next) return;
    const {selectionStart,selectionEnd}=input;
    input.value=next;
    input.setSelectionRange(selectionStart,selectionEnd);
  }
  // One signed-in frame only. A pending read can outlive a tab, never a refresh or write.
  function recent(entry){
    const age=Date.now()-entry?.at;
    return age>=0 && age<30000;
  }
  const reads=new Map();
  let catalog,listing,lastScan;
  function connected(){
    const u=getSession()?.profile.user;
    return navigator.onLine && u?.account===account && u.role===user.role;
  }
  function invalidate(){
    catalog=listing=lastScan=null;
    reads.clear();
  }
  window.addEventListener("offline",invalidate);
  function remember(rows){
    const index=new Map();
    for (const row of rows) {
      const key=partKey(row.part);
      // Never resolve an ambiguous legacy pair by choosing an arbitrary record.
      index.set(key,index.has(key)?null:row);
    }
    catalog={index,at:Date.now()};
    shared.requisitions=rows;
  }
  function loadList(){
    if (listing) return listing;
    invalidate();
    const pending=sharedRequest(account,"list").then(reply=>{
      if (listing===pending && connected()) remember(reply.rows);
    }).finally(()=>{if (listing===pending) listing=null;});
    listing=pending;
    return pending;
  }
  function lookupPart(code){
    if (reads.has(code)) return reads.get(code);
    if (catalog?.index.has(code)) catalog=null;
    const pending=sharedRequest(account,"lookup",{part:code}).then(({row})=>{
      if (reads.get(code)!==pending || !connected()) throw Error("連線已變更，請重新查詢。");
      if (row) catalog=null;
      return row;
    }).finally(()=>{if (reads.get(code)===pending) reads.delete(code);});
    reads.set(code,pending);
    return pending;
  }
  function readTime(entry){
    return new Date(entry.at).toLocaleTimeString("zh-TW",{hour12:false});
  }
  async function saveShared(action,rows,record,error,omitted=0) {
    if (!manager || body.inert) return false;
    body.inert=true;
    $("close").disabled=true;
    popup.oncancel=e=>e.preventDefault();
    error.className="note";
    error.textContent="正在核對並儲存共用明細…";
    invalidate();
    try {
      const args=record?{before:record.part,id:record.id,revision:record.revision,rows}:{rows};
      const reply=await sharedRequest(account,action,args);
      remember(reply.rows);
      delete shared.queries.intake;
      shared.notice=action==="import"?"已新增 "+reply.added+" 筆，略過 "+(omitted+reply.skipped)+" 筆相同明細。":
        action==="remove"?"已從共用清單移除，歷程已保留。":"已儲存至正光共用庫。";
      return true;
    } catch(e) {
      error.className="error";
      error.textContent=e.message;
      return false;
    } finally {
      body.inert=false;
      $("close").disabled=false;
      popup.oncancel=null;
    }
  }

  // Quantities here are independent of stock.
  const purchaseFields = [
    ["project","專案代號","例如 ZG-001",true],
    ["request","請購單號","請輸入請購單號",true],
    ["requested","請購日期","date"],
    ["part","品號","掃描條碼或輸入品號",true],
    ["product","品名","請輸入品名"],
    ["spec","規格","型號或規格"],
    ["requiredQty","請購數量","qty"],
    ["orderedQty","採購數量","qty"],
    ["openQty","未交數量","qty"],
    ["needed","需求日","date"],
    ["expected","預交日","date"],
    ["purchased","採購","flag"],
    ["closed","結案碼","flag"],
    ["confirmed","確認碼","flag"],
    ["vendor","廠商名稱","請輸入廠商名稱"]
  ];
  function purchaseDate(value) {
    const parts = /^(\d{1,4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value)
      || /^(\d{3,4})(\d{2})(\d{2})$/.exec(value);
    if (!parts) return "";
    const year=Number(parts[1])+(parts[1].length===4?0:1911), month=Number(parts[2]), day=Number(parts[3]);
    const check=new Date(Date.UTC(year,month-1,day));
    if (year<1912 || year>2910 || check.getUTCFullYear()!==year || check.getUTCMonth()!==month-1 || check.getUTCDate()!==day) return "";
    return [year-1911,String(month).padStart(2,"0"),String(day).padStart(2,"0")].join("/");
  }
  // Manual entry and Excel import share the same field checks and stored formats.
  function purchaseValue([key,title,kind,required],raw) {
    let value=raw.trim();
    if (!value) {
      if (required) throw new RangeError("請填寫"+title+"。");
      return "";
    }
    if (key==="part") value=partKey(value);
    if (kind==="date") {
      value=purchaseDate(value);
      if (!value) throw new RangeError(title+"無效，請填寫有效日期，例如 115/08/07。");
    } else if (kind==="qty") {
      if (/^\d{1,3}(,\d{3})+(\.\d{1,3})?$/.test(value)) value=value.replaceAll(",","");
      if (!/^\d{1,16}(?:\.\d{1,3})?$/.test(value)) throw new RangeError(title+"請填非負數，整數最多 16 位，小數最多 3 位。");
      const [whole,fraction=""]=value.split(".");
      value=whole+"."+fraction.padEnd(3,"0");
    } else if (kind==="flag") {
      value=value.toUpperCase();
      if (value!=="Y" && value!=="N") throw new RangeError(title+"請填 Y、N 或留白。");
    } else {
      value=value.replace(/[\r\n]+/g," ");
      if (value.length>(key==="spec"||key==="product"?200:80)) throw new RangeError(title+"超過欄位長度。");
    }
    return value;
  }
  function nameTaken(p,code) {
    return !p.name && projects.some(other=>other!==p && other.client===p.client && other.name.toUpperCase()===code.toUpperCase());
  }
  function importPurchases(p,localRows) {
    const origin=current;
    showDialog(localRows?"移轉至正光共用庫":p.shared?"正光共用庫 · 匯入 Excel":"正光 · 匯入 Excel");
    const box=el("div","excelImport"),scroll=el("div","excelScroll");
    const note=el("p","note",p.shared?
      (localRows?"確認後才會複製「"+origin.name+"」至共用庫，原本的本機明細會保留。":"匯入至正光共用庫，請保留品號前導零。")+
      "品號跨專案代號唯一。相同明細略過，同品號內容不同時整批暫停。":
      "同一專案內品號不可重複，請保留前導零。完全相同的列會略過，同品號內容不同時整批暫停。明細只存於本機，不會變更庫存。");
    const file=el("input"),pick=el("label","excelPick");
    file.type="file";
    file.accept=".xlsx,.xls";
    file.setAttribute("aria-label","選擇 Excel 檔案");
    const filename=el("span","filename","支援 .xlsx、.xls，檔案上限 8 MB，每張表最多 5,000 筆");
    pick.append(icon("folder"),el("strong","","選擇 Excel 檔案"),filename,file);
    const sheet=el("select"),sheetLabel=el("label","excelSheet","工作表");
    sheet.setAttribute("aria-label","選擇工作表");
    sheetLabel.append(sheet);
    sheetLabel.hidden=true;
    const template=el("a","","下載空白範本");
    template.href="./zg-purchase-template.xlsx";
    template.download="正光請購明細.xlsx";
    const help=el("div","excelHelp");
    help.append(el("span","","必填欄位為專案代號、請購單號、品號。欄位順序可調整。"),template);
    const result=el("div","excelResult"),status=el("p","note");
    status.setAttribute("role","status");
    const actions=el("div","formActions");
    const apply=button(localRows?"確認移轉":"確認匯入",commit,"primary");
    apply.disabled=true;
    actions.append(button("取消",()=>popup.close()),apply);
    scroll.append(note);
    if (!localRows) scroll.append(pick,help,sheetLabel);
    scroll.append(status,result);
    box.append(scroll,actions);
    body.append(box);

    let worker,timer,ready=[],omitted=0;
    const active=()=>popup.open && box.isConnected && current===origin && current.tab==="intake";
    function stop() {
      clearTimeout(timer);
      worker?.terminate();
      worker=null;
    }
    popup.addEventListener("close",()=>{
      stop();
      ready=[];
      box.remove();
    },{once:true});
    function fail(message) {
      stop();
      ready=[];
      apply.disabled=true;
      result.replaceChildren();
      status.className="error";
      status.textContent=message;
    }
    file.onchange=()=>{
      const chosen=file.files[0];
      if (!chosen) return;
      file.value="";
      filename.textContent=chosen.name;
      sheetLabel.hidden=true;
      sheet.replaceChildren();
      sheet.onchange=()=>load(chosen,Number(sheet.value));
      load(chosen,0);
    };
    function load(chosen,index) {
      stop();
      ready=[];
      apply.disabled=true;
      result.replaceChildren();
      status.className="note";
      status.textContent="正在讀取並核對欄位…";
      if (!/\.xlsx?$/i.test(chosen.name)) return fail("請選擇 .xlsx 或 .xls 活頁簿。");
      if (chosen.size>8*1024*1024) return fail("檔案超過 8 MB，請分成較小的活頁簿。");
      try {
        const task=new Worker("./zg-excel-worker.js?v=091-zg-excel1");
        worker=task;
        timer=setTimeout(()=>fail("讀取逾時，請縮小檔案後再試。"),30000);
        task.onerror=()=>{if (worker===task && active()) fail("無法啟動 Excel 讀取工具，請重新選擇檔案。");};
        task.onmessage=({data})=>{
          if (worker!==task || !active()) return;
          if (data.error) return fail(data.error);
          if (data.names) {
            sheet.replaceChildren(...data.names.map((name,i)=>new Option(name,String(i))));
            sheet.value=String(index);
            sheetLabel.hidden=data.names.length<2;
            return;
          }
          stop();
          preview(data);
        };
        task.postMessage({file:chosen,index,fields:purchaseFields});
      } catch {fail("無法啟動 Excel 讀取工具，請確認瀏覽器支援並重試。");}
    }
    if (localRows) {
      if (localRows.length>5000) return fail("單次移轉上限 5,000 筆，請改用 Excel 分批匯入。");
      preview({columns:purchaseFields.map(([,title])=>title),formulas:0,
        rows:localRows.map((record,i)=>({line:i+1,errors:[],values:{...record}}))});
    }
    function preview({header,columns,rows,formulas}) {
      const seen=new Map(),issues=[],duplicates=[];
      for (const values of p.requisitions) {
        const existing=seen.get(partKey(values.part));
        if (existing) existing.multiple=true;
        else seen.set(partKey(values.part),{values});
      }
      for (const row of rows) {
        const {values,errors,line}=row;
        for (const field of purchaseFields) {
          const key=field[0];
          try { values[key]=purchaseValue(field,values[key]); }
          catch (err) {errors.push(err.message);}
        }
        if (errors.length) {
          issues.push("第 "+line+" 列 · "+errors.join(" "));
          continue;
        }
        const prior=seen.get(values.part);
        if (prior) {
          if (!prior.multiple && purchaseFields.every(([key])=>key==="part" || prior.values[key]===values[key])) {
            duplicates.push(line);
            continue;
          }
          const source=prior.line?"與第 "+prior.line+" 列重複":
            prior.multiple?"在本機已有多筆明細":"與"+(p.shared?"共用庫":"本機")+"請購單「"+prior.values.request+"」重複";
          issues.push("第 "+line+" 列 · 品號「"+values.part+"」"+source+"，請核對明細。");
          continue;
        }
        seen.set(values.part,row);
        ready.push(row);
      }
      omitted=duplicates.length;
      const missing=purchaseFields.filter((_,i)=>!columns[i]).map(([,title])=>title);
      const info=el("details","excelMapping"),mapping=el("dl");
      info.append(el("summary","",(localRows?"本機明細":"第 "+header+" 列表頭")+" · 已對應 "+(15-missing.length)+" / 15 欄"));
      purchaseFields.forEach(([,title],i)=>mapping.append(el("dt","",title),el("dd","",columns[i]||"留白")));
      info.append(mapping);
      result.append(info);
      if (missing.length) result.append(el("p","excelWarn","未對應的欄位將留白："+missing.join("、")+"。"));
      if (formulas) result.append(el("p","excelWarn","有 "+formulas+" 格公式，只讀取檔案內已儲存的結果，不重算公式。"));
      if (duplicates.length) result.append(el("p","excelWarn","略過 "+duplicates.length+" 筆全欄相同的明細（第 "+duplicates.slice(0,10).join("、")+(duplicates.length>10?"…":"")+" 列）。"));
      if (issues.length) {
        status.className="error";
        status.textContent="有 "+issues.length+" 列錯誤，整批尚未匯入。"+(localRows?"請先修正本機資料。":"請修正 Excel 後重新選檔。");
        const list=el("ul","excelIssues");
        for (const message of issues.slice(0,50)) list.append(el("li","",message));
        if (issues.length>50) list.append(el("li","","僅顯示前 50 列錯誤。"));
        result.append(list);
        ready=[];
        return;
      }
      if (!ready.length) {
        status.textContent=duplicates.length?"沒有新明細。原有清單已保留。":"找不到可匯入的明細，請確認表頭下方有資料。";
        return;
      }
      if (nameTaken(p,ready[0].values.project)) return fail("正光已有同名專案，請切換至該專案再匯入。");
      const projectsCount=new Set(ready.map(r=>r.values.project)).size;
      status.textContent="待匯入 "+ready.length+" 筆 · 保留原有 "+p.requisitions.length+" 筆";
      status.className="excelCount";
      if (!p.name || projectsCount>1) result.append(el("p","note","共 "+projectsCount+" 個專案代號，將加入「正光 / "+(p.name||ready[0].values.project)+"」。"));
      const sample=el("div","excelRows"),pager=el("div","pager");
      result.append(el("h3","","明細預覽"),sample,pager);
      let page=0;
      const limit=8;
      function draw() {
        sample.replaceChildren();
        for (const {values,line} of ready.slice(page*limit,(page+1)*limit)) {
          const item=el("details"),head=el("summary");
          head.append(el("small","","第 "+line+" 列"),el("strong","",values.part),el("span","",values.product||values.request));
          const details=el("dl");
          purchaseFields.forEach(([key,title])=>details.append(el("dt","",title),el("dd","",values[key]||"—")));
          item.append(head,details);
          sample.append(item);
        }
        prev.disabled=page===0;
        next.disabled=(page+1)*limit>=ready.length;
        count.textContent=(page+1)+" / "+Math.ceil(ready.length/limit);
      }
      const change=delta=>{page+=delta;draw();sample.scrollIntoView({block:"nearest"});};
      const prev=button("上一頁",()=>change(-1)),next=button("下一頁",()=>change(1)),count=el("span");
      pager.hidden=ready.length<=limit;
      pager.append(prev,count,next);
      draw();
      apply.disabled=false;
    }
    async function commit() {
      if (!active() || !ready.length || apply.disabled) return;
      apply.disabled=true;
      const rows=ready.map(row=>row.values);
      if (!await (p.shared?saveShared("import",rows,null,status,omitted):
        saveBook(p,p.name||rows[0].project,rows.concat(p.requisitions),status))) {
        apply.disabled=false;
        return;
      }
      popup.close();
      render();
      $("titleRow").scrollIntoView({block:"nearest"});
    }
  }
  // Keep frames on this device. Load the local decoder only after a user opens the scanner.
  let decoderReady;
  function decoder() {
    if (!decoderReady) decoderReady=new Promise((resolve,reject)=>{
      const script=el("script");
      script.src="./vendor/zxing-0.21.3.min.js";
      script.onload=()=>resolve(window.ZXing);
      script.onerror=()=>{decoderReady=null;reject(Error("decoder"));};
      document.head.append(script);
    });
    return decoderReady;
  }
  async function openScanner(onCode) {
    showDialog("掃描品號條碼");
    const video=el("video","zgVideo"),hint=el("p","note","請允許使用相機。影像只在本機辨識。");
    video.playsInline=true;
    video.muted=true;
    hint.setAttribute("role","status");
    body.append(video,hint);
    let stream,timer,stopped=false;
    const active=()=>!stopped && popup.open && video.isConnected && !document.hidden;
    function stop() {
      stopped=true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track=>track.stop());
      video.srcObject=null;
      document.removeEventListener("visibilitychange",hide);
      window.removeEventListener("pagehide",hide);
    }
    function hide() {
      if (video.isConnected && popup.open) popup.close();
      stop();
    }
    popup.addEventListener("close",stop,{once:true});
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("pagehide",hide);
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1280}}});
      if (!active()) return stop();
      video.srcObject=stream;
      const [lib]=await Promise.all([decoder(),video.play()]);
      if (!active()) return stop();
      const reader=new lib.BrowserMultiFormatReader();
      hint.textContent="將一個條碼對準畫面中央，保持清晰。辨識後會自動查詢。";
      const until=Date.now()+45000;
      function read() {
        if (!active()) return stop();
        let value;
        try {value=reader.decode(video).getText().trim();} catch {}
        if (value) {
          hide();
          onCode(value);
        } else if (Date.now()<until) timer=setTimeout(read,225);
        else {
          stop();
          video.hidden=true;
          hint.textContent="尚未辨識到條碼，相機已關閉。請關閉視窗後重新掃描或輸入品號。";
        }
      }
      read();
    } catch {
      stop();
      video.hidden=true;
      hint.textContent="無法開啟掃碼功能。請確認相機權限，或改用掃描槍、手動輸入品號。";
    }
  }
  // D is the barcode. Match the entire text, including leading zeroes.
  // Restrict the read-only view to A, B, D, E, F, G, O even for repeated parts.
  function scanPurchases(records,cloud) {
    const fields=["project","request","part","product","spec","requiredQty","vendor"]
      .map(key=>purchaseFields.find(field=>field[0]===key));
    const panel=el("section","purchaseScan"), form=el("form","scanBar");
    const label=el("label","","掃描品號條碼"),wrap=el("div","scanInput"),input=el("input");
    input.id=label.htmlFor="zg-scan";
    input.placeholder="掃描或輸入完整品號";
    input.autocomplete="off";
    input.autocapitalize="characters";
    input.setAttribute("autocorrect","off");
    input.spellcheck=false;
    input.enterKeyHint="search";
    const search=el("button","primary","查詢");
    search.type="submit";
    wrap.append(icon("intake"),input);
    form.append(label,wrap,search);
    const hint=el("p","note","掃描槍請使用鍵盤模式，結尾設定 Enter 或 Tab。查詢不會入庫或扣庫。");
    const status=el("p","scanStatus"),results=el("div","scanResults");
    status.setAttribute("role","status");
    panel.append(form,hint,status,results);
    if (cloud) {
      const camera=button("相機掃碼",()=>{reset();input.value="";openScanner(code=>{input.value=code;lookup(false);});},"action","intake");
      camera.id="zg-camera";
      panel.insertBefore(camera,hint);
    }
    content.replaceChildren(panel);
    let ticket=0,fromList=false;
    const reset=()=>{
      ticket++;
      fromList=false;
      search.textContent="查詢";
      results.replaceChildren();
      status.textContent=cloud || records.length?"":"尚無請購明細，請先到「請購明細」建檔或匯入 Excel。";
      status.className="scanStatus";
    };
    async function lookup(focus=true,force=false){
      reset();
      const serial=ticket,code=partKey(input.value);
      input.value=code;
      if (focus) {input.focus({preventScroll:true});input.select();}
      if (!code || (!cloud && !records.length)) return;
      if (!cloud) return display(records.filter(record=>partKey(record.part)===code));
      const currentScan=()=>panel.isConnected && serial===ticket;
      const requireConnection=()=>{
        if (!connected()) throw Error("無法確認連線或登入狀態，請重新連線後再查詢。");
      };
      try {
        requireConnection();
        if (!force && manager) {
          if (listing) {
            status.textContent="正在核對正光共用清單…";
            await listing;
            if (!currentScan()) return;
            requireConnection();
          }
          if (recent(catalog) && catalog.index.has(code)) {
            const match=catalog.index.get(code);
            if (!match) throw Error("有多筆品號僅大小寫不同，請主管核對。");
            display([match]);
            status.textContent+=" · "+readTime(catalog)+" 共用清單";
            fromList=true;
            search.textContent="重新查詢";
            return;
          }
        }
        if (recent(lastScan) && lastScan.row.part===code) {
          display([lastScan.row]);
          status.textContent="上次結果（"+readTime(lastScan)+"）· 正在核對最新資料…";
        } else status.textContent="正在查詢正光共用庫…";
        const row=await lookupPart(code);
        if (!currentScan()) return;
        lastScan=row?{row,at:Date.now()}:null;
        display(row?[row]:[]);
      } catch(e) {
        if (!currentScan()) return;
        lastScan=null;
        results.replaceChildren();
        status.classList.add("miss");
        status.textContent=e.message;
      }
    }
    function display(matches) {
      results.replaceChildren();
      if (!matches.length) {
        status.classList.add("miss");
        status.textContent="查無此品號，請確認條碼與目前的正光專案。";
        return;
      }
      status.textContent=matches.length===1?"找到 1 筆請購明細":
        "同品號共 "+matches.length+" 筆，請核對專案代號及請購單號。";
      const size=10;
      let offset=0;
      function draw(){
        results.replaceChildren();
        for (const row of matches.slice(offset,offset+size)) {
          const card=el("dl","scanRecord");
          for (const [key,title] of fields){
            const field=el("div","scan-"+key);
            field.append(el("dt","",title),el("dd","",row[key]||"—"));
            card.append(field);
          }
          results.append(card);
        }
        if (matches.length>size) {
          const pager=el("div","pager");
          const move=n=>{offset+=n;draw();form.scrollIntoView({block:"center"});input.focus({preventScroll:true});input.select();};
          const prev=button("上一頁",()=>move(-size)),next=button("下一頁",()=>move(size));
          prev.disabled=!offset;
          next.disabled=offset+size>=matches.length;
          pager.append(prev,el("span","",offset/size+1+" / "+Math.ceil(matches.length/size)),next);
          results.append(pager);
        }
      }
      draw();
    }
    form.onsubmit=e=>{e.preventDefault();lookup(true,fromList);};
    input.oninput=e=>{if (!e.isComposing) uppercasePart(input);reset();};
    input.oncompositionend=()=>uppercasePart(input);
    input.onkeydown=e=>{
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key==="Escape") {input.value="";reset();}
      if (e.key==="Enter" || (e.key==="Tab" && input.value.trim() && !status.textContent)) {
        e.preventDefault();
        lookup();
      }
    };
    reset();
    if (!cloud || !compact.matches) input.focus({preventScroll:true});
  }
  function purchaseIntake(origin) {
    const p=origin.local?origin:shared;
    const bar=el("div","zgSource");
    const source=el("div","zgChoice");
    for (const [local,title] of [[false,"正光共用庫"],[true,"本機試填"]]) {
      const control=button(title,()=>{
        if (local===!!origin.local) return;
        origin.local=local;
        render();
      });
      control.id=local?"zg-local":"zg-shared";
      control.setAttribute("aria-pressed",local===!!origin.local);
      source.append(control);
    }
    bar.append(source);
    $("summary").append(bar);
    if (p.shared && !manager) return scanPurchases([],true);
    if (!p.shared && !booksDB) {
      content.replaceChildren(el("p","empty",booksReady?bookError:"正在讀取本機請購明細…"));
      return;
    }
    const tabs=el("div","subnav purchaseTabs");
    for (const [scan,title] of [[false,"請購明細"],[true,"掃碼查詢"]]) {
      const tab=button(title,()=>{if (p.scan!==scan) {p.scan=scan;render();}},"sub",scan?"intake":null);
      tab.setAttribute("aria-pressed",!!p.scan===scan);
      tabs.append(tab);
    }
    $("summary").append(tabs);
    if (p.scan) return scanPurchases(p.requisitions||[],p.shared);
    if (p.shared) {
      const refresh=button("更新清單",()=>{invalidate();render();},"action","refresh");
      refresh.id="zg-refresh";
      bar.append(refresh);
      if (!recent(catalog) || !connected()) {
        const status=el("p","empty","正在讀取正光共用明細…");
        status.setAttribute("role","status");
        content.replaceChildren(status);
        refresh.disabled=true;
        loadList().then(()=>{
          if (!status.isConnected) return;
          if (!catalog) throw Error("連線已變更，請更新清單。");
          render();
        }).catch(error=>{
          if (!status.isConnected) return;
          status.textContent=error.message;
          refresh.disabled=false;
        });
        return;
      }
      if (origin.requisitions?.length) {
        const migrate=button("移轉本機 "+origin.requisitions.length+" 筆",()=>importPurchases(p,origin.requisitions));
        migrate.title="移轉本機專案「"+origin.name+"」的請購明細";
        migrate.id="zg-migrate";
        bar.append(migrate);
      }
      const info=el("p","note zgNotice",(p.notice||"點選明細可編輯，品號跨專案代號唯一。")+"　"+readTime(catalog)+" 讀取 · 按「更新清單」取得最新資料。");
      info.setAttribute("role","status");
      $("summary").append(info);
      p.notice="";
    }
    const records=p.requisitions??=[];
    tools.append(button("匯入 Excel",()=>importPurchases(p),"action importExcel","folder"));
    tools.append(button(p.shared||records.length?"新增明細":"試填預覽",()=>editPurchase(p),"primary",p.shared||records.length?"plus":"edit"));
    if (!records.length) {
      const empty=el("div","empty");
      empty.append(icon("intake"),el("h3","","請購明細待建檔"),
        el("p","","填寫請購單與料件資料，可在同一張請購單下新增多個品號。"),
        button("新增請購明細",()=>editPurchase(p),"outline","plus"));
      content.replaceChildren(empty);
    } else {
      if (!p.shared) $("summary").append(el("p","note","已存於本機。點選明細可修改，或選「掃碼查詢」依品號查詢。請購數量不會變更庫存。"));
      const rows=p.shared && catalog.table || records.map(record=>{
        const row=[record.request,record.project,record.part,record.product,record.requiredQty,record.orderedQty,record.openQty,record.vendor];
        row.searchText=(row.join(" ")+" "+Object.values(record).join(" ")).toUpperCase();
        row.record=record;
        return row;
      });
      if (p.shared) catalog.table=rows;
      showTable(rows,p);
    }
    // Preserve the barcode preview for an existing trial parts list.
    if (!p.shared && p.data.stock.length) intake(true);
  }
  function editPurchase(p,record) {
    showDialog(p.shared?"正光共用庫 · "+(record?"編輯":"新增")+"明細":p.client+(record?" · 編輯請購明細":" · 試填預覽"));
    const form=el("form","purchaseForm"),grid=el("div","purchaseGrid");
    form.autocomplete="off";
    form.noValidate=true;
    const note=el("p","note",p.shared?"＊ 為必填。品號即條碼，正光共用庫內不可重複。儲存後其他裝置即可查詢。":(!p.name?"首次以專案代號作為專案名稱。":"")+"＊ 為必填。品號即條碼，同一專案內不可重複。明細只儲存在本機瀏覽器，重新整理後保留。");
    const error=el("p","error");
    error.setAttribute("role","alert");
    const fields={};
    for (const [key,title,kind,required] of purchaseFields) {
      const label=el("label","",title);
      label.dataset.field=key;
      if (required) label.append(el("span","requiredMark","＊"));
      const input=el(kind==="flag"?"select":"input");
      input.name=key;
      input.required=!!required;
      if (kind==="flag") {
        input.append(new Option("未填",""),new Option("Y","Y"),new Option("N","N"));
      } else {
        input.placeholder=kind==="date"?"115/08/07":kind==="qty"?"0.000":kind;
        if (kind!=="qty" && kind!=="date") input.maxLength=key==="spec"||key==="product"?200:80;
        if (kind==="qty") input.inputMode="decimal";
        if (kind==="date") input.inputMode="numeric";
      }
      input.value=record?.[key]??(key==="project"?p.requisitions[0]?.project??"":"");
      if (key==="part") {
        input.autocapitalize="characters";
        input.setAttribute("autocorrect","off");
        input.oncompositionend=()=>uppercasePart(input);
      }
      input.oninput=e=>{
        if (key==="part" && !e.isComposing) uppercasePart(input);
        if (input.getAttribute("aria-invalid")==="true") {
          input.removeAttribute("aria-invalid");
          error.textContent="";
        }
      };
      fields[key]=input;
      label.append(input);
      grid.append(label);
    }
    function duplicatePart(part) {
      const code=partKey(part);
      const other=p.requisitions.find(row=>row!==record && partKey(row.part)===code);
      if (!other) return false;
      fail(fields.part,"品號「"+part+"」與請購單「"+other.request+"」重複。請更換品號或編輯原明細。");
      fields.part.select();
      return true;
    }
    fields.part.onkeydown=e=>{
      if (e.key==="Enter" && !e.isComposing) {
        e.preventDefault();
        if (!duplicatePart(fields.part.value.trim())) fields.product.focus();
      }
    };
    const actions=el("div","formActions");
    const apply=el("button","primary","儲存明細");
    apply.type="submit";
    actions.append(button("取消",()=>popup.close()));
    if (record) {
      const remove=button("移除這筆",async()=>{
        if (!window.confirm(p.shared?"確定從正光共用庫移除「"+record.part+"」？其他裝置將無法查詢，歷程仍會保留。":"確定移除這筆請購明細？")) return;
        if (!await (p.shared?saveShared("remove",undefined,record,error):saveBook(p,p.name,p.requisitions.filter(row=>row!==record),error))) return;
        popup.close();
        render();
      },"quiet");
      actions.prepend(remove);
    } else {
      actions.append(button("套用並續填",()=>save(true)));
    }
    actions.append(apply);
    form.append(note,grid,error,actions);
    body.append(form);
    form.onsubmit=event=>{event.preventDefault();save(false);};
    function fail(input,message) {
      error.textContent=message;
      input.setAttribute("aria-invalid","true");
      input.focus();
    }
    async function save(again) {
      const values={};
      for (const input of Object.values(fields)) input.removeAttribute("aria-invalid");
      for (const field of purchaseFields) {
        const key=field[0];
        try { values[key]=purchaseValue(field,fields[key].value); }
        catch (e) {return fail(fields[key],e.message);}
      }
      // Editing another field must not silently rename an older mixed-case barcode.
      if (record && fields.part.value===record.part) values.part=record.part;
      if (nameTaken(p,values.project)) return fail(fields.project,"正光已有同名專案，請切換專案或修改代號。");
      if (duplicatePart(values.part)) return;
      const records=record?p.requisitions.map(row=>row===record?values:row):[values,...p.requisitions];
      if (!await (p.shared?saveShared(record?"edit":"add",[values],record,error):saveBook(p,p.name||values.project,records,error))) return;
      render();
      if (!again) {
        popup.close();
        $("titleRow").scrollIntoView({block:"nearest"});
        return;
      }
      error.className="error";
      error.textContent="";
      note.textContent=(p.shared?"共用庫":"本機")+"已儲存 "+p.requisitions.length+" 筆明細。已保留請購單資料，可繼續掃描下一個品號。";
      for (const [key,input] of Object.entries(fields))
        input.value=["project","request","requested"].includes(key)?values[key]:"";
      grid.scrollTop=0;
      fields.part.focus();
    }
    fields[record?"part":"project"].focus();
  }

  function intake(append=false){
    const p=current;
    if(!p.data.stock.length){
      const empty=el("div","empty");
      empty.append(icon("stock"),el("h3","","料件清冊待建檔"),el("p","","先試填料號與品名，就能預覽入料畫面。"),
        button("試填料件",()=>edit(p,"stock"),"outline","plus"));
      content.replaceChildren(empty);
      return;
    }
    const draft=p.intake??={barcode:"",item:"0",quantity:"1",machine:"",note:""};
    const panel=el("div","intakePanel");
    const form=el("form","entry");
    form.autocomplete="off";
    function field(label,key,hint,options){
      const wrap=el("label","",label);
      const input=el(options?"select":"input");
      if(options)options.forEach((s,i)=>input.append(new Option(s,String(i))));
      else {input.placeholder=hint; input.maxLength=80;}
      input.value=draft[key];
      input.oninput=()=>{draft[key]=input.value;};
      wrap.append(input);
      form.append(wrap);
      return input;
    }
    const barcode=field("掃描條碼","barcode","掃描或輸入任一範例條碼");
    barcode.required=true;
    field("部品名稱與料號","item","",p.data.stock.map(r=>[r[0],r[1]].filter(Boolean).join(" · ")));
    field("機番（選填）","machine","請輸入機番");
    const qty=field("數量","quantity","請輸入數量");
    qty.type="number";qty.min="1";qty.step="1";qty.required=true;
    field("備註（選填）","note","輸入備註");
    const result=el("button","primary","預覽入料");
    result.type="submit";form.append(result);
    const note=el("p","note","本頁只預覽入料內容，不會送出或改變庫存。");
    panel.append(note,form);
    if (append) content.append(panel);
    else content.replaceChildren(panel);
    form.onsubmit=e=>{
      e.preventDefault();
      if(!barcode.value.trim())return barcode.focus();
      const r=p.data.stock[Number(draft.item)];
      showDialog("入料預覽");
      const dl=el("dl");
      for(const [key,value] of [["專案",p.client+" / "+p.name],["條碼",draft.barcode],["料號",r[0]],["數量",qty.value+" "+r[5]],["機番",draft.machine],["備註",draft.note]])dl.append(el("dt","",key),el("dd","",value||"—"));
      body.append(note.cloneNode(true),dl);
    };
  }
  function emptyDraft() {
    const p = current;
    const empty = el("div","empty");
    empty.append(icon("folder"),el("h3","",views[p.tab].title+"待建檔"));
    const tips = {
      machines:"可先試填機番、機型，預覽機台清單。",
      stock:"可先試填料號、品名、庫存量與單位。",
      shipping:"尚未提供出貨與提貨清冊。",
      counts:"尚未提供盤點日期與盤點紀錄。",
      issues:"尚未提供異常單清冊。"
    };
    empty.append(el("p","",tips[p.tab]+" 這裡只顯示「"+p.client+"」的資料。"));
    if (["stock","machines"].includes(p.tab))
      empty.append(button("試填"+(p.tab==="stock"?"料件":"機台"),()=>edit(p,p.tab),"outline","plus"));
    content.replaceChildren(empty);
  }
  const pageSize = 30;
  function showTable(rows=current.data[current.tab],p=current) {
    const key = p.tab, v = views[key];
    const q = p.queries[key] ??= {text:"",filter:"",page:0};
    const controls = el("div","controls");
    const search = el("label","search");
    const input = el("input");
    input.type = "search";
    input.placeholder = v.hint;
    input.setAttribute("aria-label",v.hint);
    input.value = q.text;
    search.append(icon("search"),input);
    const filter = el("select");
    filter.setAttribute("aria-label",v.fields[v.filter]);
    filter.append(new Option(isShipping()?"全部狀態":"全部"+v.fields[v.filter],""));
    for (const criterion of new Set([...(isShipping()?["Ready","Delivery"]:[]),...rows.map(r=>r[v.filter]).filter(Boolean)]))
      filter.append(new Option(criterion,criterion));
    filter.value = q.filter;
    if (filter.selectedIndex===-1) { filter.selectedIndex=0; q.filter=""; }
    filter.hidden = filter.length===1 || key==="machines";
    const count = el("span","hint");
    count.setAttribute("role","status");
    controls.append(search,filter,count);
    const results = el("div","results");
    content.replaceChildren(controls,results);
    input.oninput = () => {q.text=input.value; q.page=0; update();};
    filter.onchange = () => {q.filter=filter.value; q.page=0; update();};
    const tone = new Map([["Processing","amber"],["Ready","green"],["Delivery","blue"],["待審核","amber"],["已核准","green"],["已退回","red"]]);
    function update() {
      const terms = q.text.trim().toUpperCase().split(/\s+/);
      const matches = !q.filter && !terms[0] ? rows : rows.filter(r=>{
        if (q.filter && q.filter!==r[v.filter]) return false;
        const str = r.searchText ?? (r.join(" ")+" "+(r.extra||"")).toUpperCase();
        return terms.every(t=>str.includes(t));
      });
      count.textContent = "顯示 "+matches.length+" / "+rows.length+" 筆";
      if (!rows.length && isShipping()) {
        results.replaceChildren(el("div","empty",lastPlan?"目前沒有出貨或提貨項目。":"尚未載入清單"));
        return;
      }
      if (!matches.length) {
        const empty = el("div","empty","沒有符合條件的資料");
        empty.append(button("清除篩選",()=>{q.filter=q.text=""; render();}));
        results.replaceChildren(empty);
        return;
      }
      const pages = Math.ceil(matches.length/pageSize);
      q.page = Math.min(q.page,pages-1);
      const start = q.page*pageSize;
      const table = el("table",key);
      const head = table.createTHead().insertRow();
      for (const field of ["項次",...v.fields,""]) head.append(el("th","",field));
      const tbody = table.createTBody();
      matches.slice(start,start+pageSize).forEach((r,i)=>{
        const tr = tbody.insertRow();
        tr.insertCell().textContent = start+i+1;
        const open = () => {
          if (p===original && key==="shipping") {
            if (!isShipping()) return;
            navigate("machines");
            operations.openMachine(r[0]);
            return;
          }
          if (key==="intake") return editPurchase(p,r.record);
          showDialog(String(r[0]));
          body.append(el("p","hint",p.client+" / "+p.name+" · "+v.title));
          const dl = el("dl");
          v.fields.forEach((f,j)=>dl.append(el("dt","",f),el("dd","",r[j]||"—")));
          if (r.extra?.trim()) dl.append(el("dt","","P 單／B 單"),el("dd","",r.extra.trim()));
          body.append(dl);
        };
        v.fields.forEach((f,j)=>{
          const cell = tr.insertCell();
          cell.dataset.title = f;
          const value = r[j] || "—";
          if (!j) cell.append(button(value,open,"rowLink"));
          else if (v.badges?.includes(j) && value!=="—") cell.append(el("span","status "+(tone.get(value)||""),value));
          else cell.textContent = value;
        });
        tr.insertCell().textContent = "›";
        tr.onclick = event=>{if (!event.target.closest("button")) open();};
      });
      results.replaceChildren(table);
      if (pages>1) {
        const pager = el("div","pager");
        const change = delta => {q.page+=delta; update(); $("viewer").scrollIntoView();};
        const prev = button("上一頁",()=>change(-1));
        const next = button("下一頁",()=>change(1));
        prev.disabled = q.page===0;
        next.disabled = q.page+1===pages;
        pager.append(prev,el("span","",q.page+1+" / "+pages),next);
        results.append(pager);
      }
    }
    update();
  }
  function showDialog(title) {
    $("dialogTitle").textContent = title;
    body.replaceChildren();
    popup.showModal();
    popup.scrollTop=0;
  }
  $("close").onclick = () => popup.close();
  $("add").onclick = () => edit(null);
  function discard(p) {
    if (p===original || !manager) return;
    showDialog(p===pending?"清除試填":"移除試填專案");
    const error=el("p","error");
    error.setAttribute("role","alert");
    body.append(el("p","","確定清除「"+p.client+" / "+p.name+"」的試填資料？"+
      (p.revision?"本機的 "+p.requisitions.length+" 筆請購明細也會刪除。":"")+"這個動作無法復原。"),error);
    const actions = el("div","formActions");
    actions.append(button("保留",()=>popup.close()),button("確認清除",async()=>{
      if (p.revision && !await saveBook(p,p.name,[],error)) return;
      if (p===pending) Object.assign(p,makeProject(p.client,""),{requisitions:[],draft:null,intake:null,scan:false});
      else projects.splice(projects.indexOf(p),1);
      popup.close();
      selectProject(p===pending ? p : original);
    },"danger"));
    body.append(actions);
  }
  function edit(p, focusKey) {
    if (p===original || (!p && !manager)) return;
    showDialog(!p ? "新增試填專案" : p.client+" · 試填預覽");
    const form = el("form");
    form.autocomplete = "off";
    const note = el("p","note","機台與料件只在此分頁預覽，重新整理後清除。正光共用明細請至入料 KEY IN 管理。");
    const names = el("div","names");
    function field(parent,title,value,placeholder,required=false) {
      const label = el("label","",title);
      const input = el("input");
      input.placeholder=placeholder;
      input.value=value||"";
      input.required=required;
      input.maxLength=80;
      label.append(input);
      parent.append(label);
      return input;
    }
    const client = field(names,"客戶",p?.client || clientFilter,"輸入或選擇客戶",true);
    client.readOnly = !!p;
    const list = el("datalist");
    list.id="suggestions";
    for (const c of new Set(projects.map(x=>x.client))) list.append(new Option(c,c));
    if (!p) client.setAttribute("list",list.id);
    const name = field(names,"專案名稱",p?.name,"請輸入專案名稱",true);
    form.append(note,names,list);
    const groups = {};
    function section(key,title,fields) {
      const head = el("div","sectionTop");
      const lines = el("div","lines");
      function addLine(values=[],focus=false) {
        const line = el("div","line "+key);
        const inputs = fields.map(([title,placeholder],i)=>field(line,title,values[i],placeholder));
        if (key==="stock") inputs[2].inputMode="decimal";
        const remove = button("✕",()=>line.remove(),"quiet");
        remove.setAttribute("aria-label","移除"+title);
        line.append(remove);
        lines.append(line);
        if (focus) inputs[0].focus();
      }
      head.append(el("h3","",title+"清冊"),button("新增"+title,()=>addLine([],true),"quiet","plus"));
      form.append(head,lines);
      const saved = p?.draft?.[key] || [];
      if (saved.length) saved.forEach(r=>addLine(r));
      else addLine();
      groups[key]=lines;
    }
    section("machines","機台",[["機番","選填"],["機型","選填"]]);
    section("stock","料件",[["料號","選填"],["品名規格","選填"],["庫存量","未盤點"],["單位","PCS"]]);
    const error = el("p","error");
    error.setAttribute("role","alert");
    const actions = el("div","formActions");
    const submit = el("button","primary","套用預覽");
    submit.type="submit";
    actions.append(button("取消",()=>popup.close()),submit);
    form.append(error,actions);
    body.append(form);
    form.onsubmit = async event=>{
      event.preventDefault();
      const fail = (input,text)=>{error.textContent=text; input.focus();};
      const clientName = client.value.trim(), projectName = name.value.trim();
      const norm = s=>s.trim().toUpperCase();
      if (!clientName) return fail(client,"請填寫客戶。");
      if (!projectName) return fail(name,"請填寫專案名稱。");
      const sameClient = projects.filter(x=>norm(x.client)===norm(clientName));
      if (sameClient.some(x=>x!==p && norm(x.name)===norm(projectName)))
        return fail(name,"這個客戶已有同名專案，請使用不同名稱。");
      const draft = {machines:[],stock:[]};
      for (const [key,lines] of Object.entries(groups)) {
        const seen = new Set();
        for (const line of lines.children) {
          const inputs = [...line.querySelectorAll("input")];
          const values = inputs.map(x=>x.value.trim());
          if (!values.some(Boolean)) continue;
          if (!values[0]) return fail(inputs[0],key==="stock"?"請填寫料號。":"請填寫機番。");
          if (key==="stock") {
            values[3] = norm(values[3] || "PCS");
            if (values[2] && (!/^\d+(?:\.\d+)?$/.test(values[2]) || Number(values[2])>Number.MAX_SAFE_INTEGER))
              return fail(inputs[2],"庫存量請填入非負數，未盤點可留空。");
          }
          const id = JSON.stringify([norm(values[0]),values[3]]);
          if (seen.has(id)) return fail(inputs[0],key==="stock"?"同一專案的料號與單位重複。":"同一專案的機番重複。");
          seen.add(id);
          draft[key].push(values);
        }
      }
      // Filling the first project for the prelisted customer reuses its placeholder.
      const target = p || sameClient.find(x=>x===pending && !x.name) || makeProject(sameClient[0]?.client || clientName,projectName);
      const data = blank();
      data.machines = draft.machines.map(([id,model])=>[id,model,"","","",""]);
      data.stock = draft.stock.map(([id,item,q,unit])=>[id,item,"","",q===""?"待盤點":q,unit]);
      const preferred = focusKey || target.tab;
      if (target.revision && projectName!==target.name &&
          !await saveBook(target,projectName,target.requisitions,error)) return;
      Object.assign(target,{name:projectName,draft,data,queries:{},intake:null,tab:data[preferred]?.length ? preferred :
        data.machines.length ? "machines" : data.stock.length ? "stock" : "machines"});
      if (!projects.includes(target)) projects.push(target);
      popup.close();
      selectProject(target);

    };
    (focusKey ? groups[focusKey].querySelector("input") : p ? name : client).focus();
  }
  return Object.freeze({
    header:$("mast"),
    focusMenu:()=>$(compact.matches?"menu":"collapse").focus({preventScroll:true}),
    showingLedger:inLedger,
    listStatus,
    connect(actions) {
      operations=actions;
      render();
    },
    viewChanged(view,hasResume) {
      const key=view==="inventory"?"stock":view;
      original.lastView=key;
      resume=hasResume;
      if (current!==original) return;
      if (original.tab!==key || !$("viewer").hidden) {
        original.tab=key;
        render();
      } else {
        renderRail();
        updateOverview();
      }
    },
    planChanged(plan,status) {
      // A late response may update the live cache, never the active trial.
      const changed=lastPlan!==plan;
      if (changed) {
        lastPlan=plan;
        Object.assign(original.data,shippingData(plan.machines));
        original.stockCount=Object.keys(plan.balances).length;
        if (!selector.inert) renderCards();
        if (isShipping()) showTable();
      }
      if (changed || filter!==status) {
        filter=status;
        updateStats();
      }
    },
    readyList(){
      original.queries.shipping={text:"",filter:"Ready",page:0};
      navigate("shipping");
    }
  });
}
