"use strict";
// RC only. All source photos stay in this frame. The parent knows the pinned DS endpoint.
window.createRCPreviews=function({bridge,account,byId,element,action,resize,render,show}) {
  const cloud=bridge.previewReady, jpeg="data:image/jpeg;base64,";
  const call=(op,data)=>bridge.drivePreviews(account,op,data);
  const identity=({machine,id,at})=>({machine,id,at});
  const key=r=>JSON.stringify(identity(r));
  const filename=(r,n)=>r.id+"_"+String(n).padStart(2,"0")+".jpg";
  const valid=n=>Number.isInteger(n) && n>0 && n<=999999;
  const matches=(r,data)=>key(r)===key(data);
  // This instance belongs to one signed-in Dafu iframe. Never persist photo bytes.
  const index=new Map(), cache=new Map(), pending=new Map(), queue=[];
  const MAX_IMAGES=18, IMAGE_MS=300000, INDEX_MS=60000, MAX_READS=2;
  const slot=(r,n)=>key(r)+"/"+n;
  const role=bridge.getSessionContext()?.profile.user.role;
  function signedIn() {
    const ctx=bridge.getSessionContext();
    return ctx?.token && ctx.profile.user.account===account && ctx.profile.user.role===role &&
      ctx.profile.permissions.dafu_warehouse_enabled;
  }
  let allowed=new Set(), checked=0, revision=0, reading=0, loading=false, issue="", saving=false, deferred;
  const recent=new Map();
  function list(r) { return index.get(key(r)) || []; }
  function next(r) { return (list(r).at(-1)||0)+1; }
  function prune() {
    const now=Date.now();
    for (const [id,p] of cache) {
      if (now<p.at || now-p.at>=IMAGE_MS || !index.get(p.ticket)?.includes(p.n)) cache.delete(id);
    }
  }
  function keep(r,n,url) {
    const id=slot(r,n);
    cache.delete(id);
    cache.set(id,{ticket:key(r),n,url,at:Date.now()});
    // Without Drive the local copies are the only previews in this tab.
    if (cloud && cache.size>MAX_IMAGES) cache.delete(cache.keys().next().value);
  }
  function remember(r,n,url) {
    const nums=new Set(list(r));
    nums.add(n);
    index.set(key(r),[...nums].sort((a,b)=>a-b));
    keep(r,n,url);
  }
  function discard() {
    revision++; checked=0; loading=false;
    recent.clear(); index.clear(); cache.clear();
    for (const job of queue.splice(0)) job.cancel();
    pending.clear();
  }
  window.addEventListener("pagehide",()=>{
    if (!cloud) return;
    discard();
    if (byId("issue-cloud-photos").open) byId("issue-cloud-photos").close();
    render();
  });
  // A tab change may replace every card, but does not invalidate the signed-in read.
  async function refresh(records,force=false,visible=true) {
    if (!cloud) return;
    if (!signedIn()) { discard(); return; }
    const keys=new Set(records.map(key));
    if (allowed.size!==keys.size || [...keys].some(id=>!allowed.has(id))) {
      allowed=keys;
      checked=0;
      for (const id of index.keys()) if (!keys.has(id)) index.delete(id);
      prune();
    }
    if (!keys.size) { discard(); return; }
    if (!visible || loading) return;
    if (saving) { deferred={records,force}; return; }
    const age=Date.now()-checked;
    if (!force && checked && age>=0 && age<INDEX_MS) return;
    const version=revision;
    loading=true; issue="";
    try {
      const data=await call("index");
      if (version!==revision) return;
      if (!signedIn()) { discard(); render(); return; }
      if (!Array.isArray(data.photos)) throw Error("無法確認預覽圖清單。");
      const updated=new Map();
      for (const row of data.photos) {
        const id=key(row);
        if (!allowed.has(id)) continue;
        if (!Array.isArray(row.numbers) || !row.numbers.every((n,i)=>valid(n) && (!i || row.numbers[i-1]<n)))
          throw Error("預覽圖序號不符，請更新異常單。");
        updated.set(id,row.numbers);
      }
      index.clear();
      for (const [id,nums] of updated) index.set(id,nums);
      checked=Date.now();
      prune();
      // Finish just the cards the user saw before navigating away during the index call.
      for (const r of recent.values()) {
        const nums=list(r).slice(0,3);
        if (nums.length) void images(r,nums).catch(()=>{});
      }
    } catch (err) {
      if (version===revision) { discard(); issue=err.message; render(); }
    } finally {
      if (version===revision) { recent.clear(); loading=false; render(); }
    }
  }

  function pump() {
    while (reading<MAX_READS && queue.length) {
      const job=queue.shift();
      if (!job.wanted()) { job.cancel(); continue; }
      reading++;
      job.run().finally(()=>{ reading--; pump(); });
    }
  }
  function fetchMissing(r,nums,wanted,priority) {
    const version=revision, ids=nums.map(n=>slot(r,n));
    const current=()=>version===revision && signedIn() && nums.every(n=>list(r).includes(n));
    let resolve,reject;
    const promise=new Promise((ok,fail)=>{ resolve=ok; reject=fail; });
    const changed=()=>Error("預覽圖已更新，請重新開啟。");
    function release() {
      for (const id of ids) if (pending.get(id)===job) pending.delete(id);
    }
    const job={
      promise, wanted,
      cancel() { release(); reject(changed()); },
      async run() {
        try {
          if (!current()) throw changed();
          const data=await call("preview",{...identity(r),numbers:nums});
          if (!current() || !matches(r,data) || !Array.isArray(data.images) ||
            data.images.length!==nums.length || !data.images.every((p,i)=>p.number===nums[i] &&
              typeof p.image==="string" && p.image.length<=320000 && /^\/9j\/[a-z0-9+/]+=*$/i.test(p.image)))
            throw changed();
          for (const p of data.images) keep(r,p.number,jpeg+p.image);
          resolve();
        } catch (err) { reject(err); }
        finally { release(); }
      }
    };
    for (const id of ids) pending.set(id,job);
    if (priority) queue.unshift(job); else queue.push(job);
    pump();
    return promise;
  }
  async function images(r,numbers,wanted=()=>true,priority=false) {
    if (!signedIn()) { discard(); throw Error("請重新登入。"); }
    if (cloud) prune();
    const ids=numbers.map(n=>slot(r,n)), waits=new Set(), missing=[];
    for (const [i,id] of ids.entries()) {
      if (cache.has(id)) continue;
      const job=pending.get(id);
      if (job) {
        if (!job.wanted() || priority) job.wanted=wanted;
        waits.add(job.promise);
      } else missing.push(numbers[i]);
    }
    // Fast scrolling or rapid next/previous clicks must not build an unbounded backlog.
    for (let i=queue.length-1;i>=0;i--) if (!queue[i].wanted()) queue.splice(i,1)[0].cancel();
    if (missing.length) {
      if (!cloud) throw Error("請重新匯入這批照片。");
      waits.add(fetchMissing(r,missing,wanted,priority));
    }
    if (waits.size) await Promise.all(waits);
    return ids.map(id=>{
      const p=cache.get(id);
      if (!p || !signedIn()) throw Error("預覽圖已更新，請重新開啟。");
      cache.delete(id); cache.set(id,p);
      return p.url;
    });
  }
  // Keep only nearby thumbnails mounted. A detached card cannot paint a late reply.
  const lazy=new IntersectionObserver(entries=>{
    for (const e of entries) if (e.target.isConnected) e.target.onVisibility(e.isIntersecting);
  },{rootMargin:"260px 0px"});
  function controls(r,row,add) {
    const nums=list(r);
    const input=element("input");
    input.type="file"; input.accept=".jpg,image/jpeg"; input.multiple=true; input.hidden=true;
    input.onchange=()=>{ const chosen=Array.from(input.files); input.value=""; if(chosen.length) void prepare(r,chosen); };
    const choose=action("匯入舊照",()=>input.click(),"secondary-btn rc-import");
    // Wait for existing cloud numbers before proposing the first filename.
    if (loading) add.disabled=choose.disabled=true;
    row.append(choose,input);
    const info=loading?"讀取預覽圖清單中，可切換頁面。":issue || (cloud?"":"僅本頁預覽 · 雲端尚未連線");
    if (info) row.append(element("span",info,"field-hint"));
    if (!nums.length) {
      if (loading) {
        row.onVisibility=visible=>{
          if (!visible || !loading) return;
          recent.set(key(r),r);
          if (recent.size>MAX_READS) recent.delete(recent.keys().next().value);
        };
        lazy.observe(row);
      }
      return;
    }
    const block=element("div",undefined,"rc-history");
    const title="異常照片 · "+nums.length+" 張";
    const heading=element("strong",title);
    const strip=element("div",undefined,"rc-shots");
    block.append(heading,strip);
    row.append(block);
    const view=i=>show(r,nums,i,async (position,wanted)=>(await images(r,[nums[position]],wanted,true))[0]);
    let generation=0;
    block.onVisibility=async visible=>{
      const version=++generation;
      const wanted=()=>version===generation && block.isConnected;
      strip.replaceChildren();
      if (!visible) { heading.textContent=title; return; }
      heading.textContent="讀取照片中，可切換頁面。";
      try {
        const urls=await images(r,nums.slice(0,3),wanted);
        if (!wanted()) return;
        heading.textContent=title;
        urls.forEach((src,i)=>{
          const button=action("",()=>view(i),"rc-thumb"), img=element("img");
          img.src=src; img.alt=filename(r,nums[i]);
          button.append(img);
          if(i===2 && nums.length>3) button.append(element("span","+"+(nums.length-3)));
          strip.append(button);
        });
      } catch (err) {
        if (!wanted()) return;
        heading.textContent=err.message;
        strip.replaceChildren(action("重試預覽",()=>void block.onVisibility(true)));
      }
    };
    lazy.observe(block);
  }
  // Only a batch ID and its minimum survive a refresh in this tab. Never store JPEGs.
  // Include the ordered content, account and exact ledger incarnation in the key.
  async function reserve(r,files,minimum,state,current,onIdentified) {
    const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
    const hash=data=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(data)).then(hex);
    const parts=[account,role,key(r)];
    for (const src of files) {
      if (!current()) return;
      parts.push(await hash(src));
    }
    const storage="ds-rc-hold:"+await hash(JSON.stringify(parts));
    if (!current()) return;
    if (!signedIn()) throw Error("請重新登入後再試。");
    if (state.storage!==storage) {
      let saved;
      try { saved=JSON.parse(sessionStorage.getItem(storage)); } catch {}
      // A user-entered floor protects unindexed OneDrive originals. A higher
      // automatic default after a partial save must still resume the same batch.
      if (!saved || (state.manualFloor && minimum>saved.minimum) || !/^\d{13}-[a-f0-9]{32}$/.test(saved.batch) || !valid(saved.minimum) ||
          Date.now()-Number(saved.batch.slice(0,13))>=86400000) {
        saved={batch:Date.now()+"-"+hex(crypto.getRandomValues(new Uint8Array(16))),minimum};
      }
      Object.assign(state,{storage,batch:saved.batch,minimum:saved.minimum,check:saved.check===true});
      state.remember=()=>{
        try { sessionStorage.setItem(storage,JSON.stringify({batch:state.batch,minimum:state.minimum,check:state.check})); } catch {}
      };
      state.finish=()=>{
        try {
          if (JSON.parse(sessionStorage.getItem(storage))?.batch===state.batch)
            sessionStorage.removeItem(storage);
        } catch {}
      };
      state.remember();
    }
    onIdentified();
    const data=await call("reserve",{...identity(r),batch:state.batch,minimum:state.minimum,count:files.length});
    if (!signedIn() || !matches(r,data) || data.batch!==state.batch || data.count!==files.length ||
        !valid(data.first) || data.first<state.minimum || !valid(data.first+data.count-1))
      throw Error("未能核對預留編號。");
    return data.first;
  }
  async function save(r,rows,progress) {
    if (saving) throw Error("正在儲存上一批預覽圖。");
    if (loading) throw Error("正在核對照片編號，請稍後重試。");
    saving=true;
    try {
      for (const [i,row] of rows.entries()) {
        const {number,url}=row;
        progress((cloud?"儲存預覽圖":"整理本頁預覽")+" "+(i+1)+" / "+rows.length+"…");
        const name=filename(r,number);
        if (cloud) {
          if (!row.confirmed) {
            try {
              const data=await call("save",{...identity(r),name,number,batch:row.batch,image:url.slice(jpeg.length)});
              if (!matches(r,data) || data.number!==number || data.name!==name)
                throw Error("沒有收到正確的預覽圖回覆。");
              row.confirmed=true;
            } catch(err) {
              throw Error(name+" 尚未確認，已確認 "+i+" / "+rows.length+" 張。"+err.message);
            }
          }
        } else if (list(r).includes(number) && cache.get(slot(r,number))?.url!==url) {
          throw Error(name+" 已有不同的預覽圖，未覆蓋。");
        }
        remember(r,number,url);
      }
    } finally {
      saving=false;
      if (deferred) {
        const {records,force}=deferred;
        deferred=null;
        void refresh(records,force);
      }
      render();
    }
  }

  const dialog=byId("rc-import-dialog"),confirm=byId("rc-import-save"),close=byId("rc-import-close");
  const strip=byId("rc-import-strip"),info=byId("rc-import-info");
  function lock(value) { close.disabled=confirm.disabled=value; }
  close.onclick=()=>dialog.close();
  dialog.oncancel=e=>{ if(close.disabled) e.preventDefault(); };
  dialog.onclose=()=>{ strip.replaceChildren(); confirm.onclick=null; };
  async function prepare(r,files) {
    if (dialog.open) return;
    lock(true);
    byId("rc-import-title").textContent=r.id+" · 匯入舊照";
    info.textContent="正在依檔名核對單號與編號…";
    confirm.textContent=cloud?"儲存預覽圖":"加入本頁預覽";
    dialog.showModal();
    const rows=[];
    try {
      if (files.length>12) throw Error("一次最多選 12 張 JPG。");
      const names=new Set();
      const selected=files.map(file=>{
        const m=/^(WH-\d{6})_(\d{2,6})\.jpg$/i.exec(file.name);
        const number=Number(m?.[2]);
        if (!m || !valid(number) || m[1].toUpperCase()!==r.id || filename(r,number).toLowerCase()!==file.name.toLowerCase())
          throw Error("有照片的單號或檔名不符，本批未匯入。請選 "+filename(r,1)+" 等同單號 JPG。");
        if (names.has(number)) throw Error("本批有重複編號，請重新選擇。");
        names.add(number);
        return {number,file};
      }).sort((a,b)=>a.number-b.number);
      for (const {number,file} of selected) {
        const url=await resize(file,true);
        rows.push({number,url});
        const figure=element("figure"),image=element("img");
        image.src=url; image.alt=filename(r,number);
        figure.append(image,element("figcaption",String(number).padStart(2,"0")));
        strip.append(figure);
      }
    } catch(error) {
      strip.replaceChildren(); info.textContent=error.message;
      close.disabled=false; return;
    }
    info.textContent="已配對 "+rows.length+" 張。"+(cloud?
      "只將縮小的 JPG 存到私人 Google Drive，原圖留在 OneDrive。":
      "雲端尚未連線，預覽限本分頁，重新整理後會清除。");
    lock(false);
    confirm.onclick=async()=>{
      if(confirm.disabled) return;
      lock(true);
      try {
        await save(r,rows,text=>info.textContent=text);
        dialog.close();
      } catch(err) {
        info.textContent=err.message+" 選取的照片仍在此視窗。";
        confirm.textContent="重試儲存"; lock(false);
      }
    };
  }
  return {refresh,controls,next,reserve,save,cloud,resetCards:()=>lazy.disconnect()};
};
