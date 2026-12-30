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
  const index=new Map(), cache=new Map();
  let revision=0, loading=false, issue="", saving=false, deferred;
  function list(r) { return index.get(key(r)) || []; }
  function next(r) { return (list(r).at(-1)||0)+1; }
  function remember(r,n,url) {
    const nums=new Set(list(r));
    nums.add(n);
    index.set(key(r),[...nums].sort((a,b)=>a-b));
    cache.set(key(r)+"/"+n,url);
  }
  async function refresh(records) {
    if (!cloud) return;
    if (saving) { deferred=records; return; }
    const version=++revision;
    loading=true; issue=""; index.clear(); cache.clear();
    render();
    try {
      const data=await call("index");
      if (version!==revision) return;
      if (!Array.isArray(data.photos)) throw Error("無法確認預覽圖清單。");
      for (const row of data.photos) {
        if (!records.some(r=>matches(r,row))) continue;
        if (!Array.isArray(row.numbers) || !row.numbers.every((n,i)=>valid(n) && (!i || row.numbers[i-1]<n)))
          throw Error("預覽圖序號不符，請更新異常單。");
        index.set(key(row),row.numbers);
      }
    } catch (err) {
      if (version===revision) { index.clear(); issue=err.message; }
    } finally {
      if (version===revision) { loading=false; render(); }
    }
  }
  async function images(r,numbers) {
    const missing=numbers.filter(n=>!cache.has(key(r)+"/"+n));
    if (missing.length) {
      if (!cloud) throw Error("請重新匯入這批照片。");
      const version=revision;
      const data=await call("preview",{...identity(r),numbers:missing});
      if (version!==revision || !matches(r,data) || !Array.isArray(data.images) ||
        data.images.length!==missing.length || !data.images.every((p,i)=>p.number===missing[i] &&
          typeof p.image==="string" && p.image.length<=320000 && /^\/9j\/[a-z0-9+/]+=*$/i.test(p.image)))
        throw Error("預覽圖已更新，請重新開啟。");
      for (const p of data.images) cache.set(key(r)+"/"+p.number,jpeg+p.image);
    }
    return numbers.map(n=>cache.get(key(r)+"/"+n));
  }
  // Only pull thumbnails for visible cards. A failed Drive call must not hide the ticket.
  const lazy=new IntersectionObserver(entries=>{
    for (const e of entries) if (e.isIntersecting && e.target.isConnected) {
      lazy.unobserve(e.target);
      e.target.loadPhotos();
    }
  });
  function controls(r,row,add) {
    const nums=list(r);
    const input=element("input");
    input.type="file"; input.accept=".jpg,image/jpeg"; input.multiple=true; input.hidden=true;
    input.onchange=()=>{ const chosen=Array.from(input.files); input.value=""; if(chosen.length) void prepare(r,chosen); };
    const choose=action("匯入舊照",()=>input.click(),"secondary-btn rc-import");
    // Wait for existing cloud numbers before proposing the first filename.
    if (loading) add.disabled=choose.disabled=true;
    row.append(choose,input);
    const info=loading?"讀取預覽圖…":issue || (cloud?"":"僅本頁預覽 · 雲端尚未連線");
    if (info) row.append(element("span",info,"field-hint"));
    if (!nums.length) return;
    const block=element("div",undefined,"rc-history");
    const heading=element("strong","異常照片 · "+nums.length+" 張");
    const strip=element("div",undefined,"rc-shots");
    block.append(heading,strip);
    row.append(block);
    const view=i=>show(r,nums,i,async position=>(await images(r,[nums[position]]))[0]);
    block.loadPhotos=async()=>{
      heading.textContent="讀取照片中…";
      try {
        const urls=await images(r,nums.slice(0,3));
        if (!block.isConnected) return;
        heading.textContent="異常照片 · "+nums.length+" 張";
        urls.forEach((src,i)=>{
          const button=action("",()=>view(i),"rc-thumb"), img=element("img");
          img.src=src; img.alt=filename(r,nums[i]);
          button.append(img);
          if(i===2 && nums.length>3) button.append(element("span","+"+(nums.length-3)));
          strip.append(button);
        });
      } catch (err) {
        heading.textContent=err.message;
        strip.replaceChildren(action("重試預覽",()=>{strip.replaceChildren(); void block.loadPhotos();}));
      }
    };
    lazy.observe(block);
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
              const data=await call("save",{...identity(r),name,number,image:url.slice(jpeg.length)});
              if (!matches(r,data) || data.number!==number || data.name!==name)
                throw Error("沒有收到正確的預覽圖回覆。");
              row.confirmed=true;
            } catch(err) {
              throw Error(name+" 尚未確認，已確認 "+i+" / "+rows.length+" 張。"+err.message);
            }
          }
        } else if (list(r).includes(number) && cache.get(key(r)+"/"+number)!==url) {
          throw Error(name+" 已有不同的預覽圖，未覆蓋。");
        }
        remember(r,number,url);
      }
    } finally {
      saving=false;
      if (deferred) {
        const records=deferred;
        deferred=null;
        void refresh(records);
      } else render();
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
  return {refresh,controls,next,save,cloud,resetCards:()=>lazy.disconnect()};
};
