// SheetJS CE 0.20.3, unmodified xlsx.full.min.js from @e965/xlsx@0.20.3.
// Apache-2.0, see vendor/SheetJS-LICENSE.txt. No uploads or remote dependencies.
"use strict";
importScripts("./vendor/xlsx-0.20.3.min.js");

const aliases={
  project:["專案編號","專案代碼"],request:["請購單編號","請購單據號碼","請購單號碼"],
  requested:["請購日"],part:["料號","料件編號","品項編號"],product:["品項名稱","料件名稱"],
  spec:["品項規格"],requiredQty:["請購量"],orderedQty:["採購量"],openQty:["未交量","未交貨數量"],
  needed:["需求日期"],expected:["預交日期","預計交貨日","預計交貨日期"],
  purchased:["採購碼","是否採購","已採購","採購否","採購註記","採購標記"],
  closed:["是否結案","結案"],confirmed:["是否確認","確認"],vendor:["廠商","供應商名稱","供應商","廠商全名"]
};
const normalize=value=>String(value??"").normalize("NFKC").replace(/[\s＊*]/g,"").replace(/\(Y\/N\)$/i,"");
function reject(message) { throw new Error(message,{cause:"validation"}); }

// Reject oversized containers before allocating a workbook. Also check actual
// populated cells, rather than walking Excel's sometimes enormous used range.
function checkContainer(bytes) {
  const view=new DataView(bytes);
  if (bytes.byteLength<22) reject("檔案內容不完整，請重新選擇 Excel 檔案。");
  if (view.getUint32(0)===0xd0cf11e0 && view.getUint32(4)===0xa1b11ae1) return; // XLS
  if (view.getUint32(0)!==0x504b0304) reject("檔案格式不符，請用 Excel 另存為 .xlsx 活頁簿。");
  let end=bytes.byteLength-22;
  while (end>=0 && view.getUint32(end)!==0x504b0506) end--;
  if (end<0) reject("活頁簿不完整，請重新匯出。");
  const count=view.getUint16(end+10,true);
  let pos=view.getUint32(end+16,true),size=0;
  for (let i=0;i<count;i++) {
    if (pos+46>end || view.getUint32(pos)!==0x504b0102) reject("無法讀取活頁簿的檔案目錄。");
    size+=view.getUint32(pos+24,true);
    if (size>48*1024*1024) reject("活頁簿解開後超過 48 MB，請分成較小的檔案。");
    pos+=46+view.getUint16(pos+28,true)+view.getUint16(pos+30,true)+view.getUint16(pos+32,true);
  }
}
function readCell(cell,kind,date1904) {
  if (!cell) return "";
  if (cell.t==="e") reject("儲存格有 Excel 錯誤");
  if (cell.f && (cell.v==null || cell.t==="z")) reject("公式沒有計算結果，請貼上值後再匯入");
  const value=cell.v;
  if (value==null || cell.t==="z") return "";
  if (kind==="date" && typeof value==="number" && value<1000000) {
    const date=XLSX.SSF.parse_date_code(value,{date1904});
    if (!date) reject("日期無效");
    return date.y+"/"+date.m+"/"+date.d;
  }
  if (kind==="flag" && typeof value==="boolean") return value?"Y":"N";
  if (typeof value==="number" && kind!=="qty" && kind!=="date") {
    if (Math.abs(value)>=1e15) reject("超過 Excel 的 15 位精度，請將原始編號改用文字格式");
    // Respect display masks such as 000000 and 0000-00000, never scientific notation.
    if (cell.w && /00/.test(cell.z||"") && !/[Ee][+-]\d+/.test(cell.w)) return cell.w.trim();
  }
  return String(value).trim();
}
function readRows(book,index,fields) {
  const sheet=book.Sheets[book.SheetNames[index]];
  if (!sheet) reject("無法讀取此工作表，請選擇其他工作表。");
  const date1904=!!book.Workbook?.WBProps?.date1904;
  const byRow=new Map();
  let total=0;
  for (const address of Object.keys(sheet)) {
    if (address[0]==="!") continue;
    const cell=sheet[address];
    if (!cell.f && (cell.v==null || String(cell.v).trim()==="")) continue;
    if (++total>200000) reject("工作表超過 20 萬個有值的儲存格，請分檔。");
    const {r,c}=XLSX.utils.decode_cell(address);
    if (!byRow.has(r)) byRow.set(r,new Map());
    byRow.get(r).set(c,cell);
  }
  const keys=new Map();
  for (const [key,title] of fields)
    for (const label of [title,...(aliases[key]||[])]) keys.set(normalize(label),key);
  const rowIds=[...byRow.keys()].sort((a,b)=>a-b);
  let header=-1,mapping=new Map(),repeated=[];
  for (const r of rowIds.slice(0,30)) {
    const found=new Map(),duplicates=[];
    for (const [c,cell] of byRow.get(r)) {
      const key=keys.get(normalize(cell.v));
      if (!key) continue;
      if (found.has(key)) duplicates.push(key);
      found.set(key,c);
    }
    if (found.size>mapping.size) {header=r;mapping=found;repeated=duplicates;}
    if (fields.every(([key,,,required])=>!required||found.has(key))) {
      header=r;mapping=found;repeated=duplicates;
      break;
    }
  }
  if (header<0) reject("找不到請購表頭。請在前 30 個有資料的列中放入專案代號、請購單號和品號。");
  const titles=fields.filter(([key])=>repeated.includes(key)).map(([,title])=>title);
  if (titles.length) reject("第 "+(header+1)+" 列有重複欄位「"+titles.join("、")+"」，請各保留一欄。");
  const missing=fields.filter(([key,,,required])=>required&&!mapping.has(key)).map(([,title])=>title);
  if (missing.length) reject("缺少必填欄位「"+missing.join("、")+"」，請確認表頭或切換工作表。");
  const columns=fields.map(([key])=>{
    const c=mapping.get(key);
    return c==null?"":XLSX.utils.encode_col(c)+" · "+String(byRow.get(header).get(c).v).trim();
  });
  const rows=[];
  let formulas=0;
  for (const r of rowIds) {
    if (r<=header) continue;
    const line=byRow.get(r),values={},errors=[];
    for (const [key,title,kind] of fields) {
      const cell=line.get(mapping.get(key));
      try {
        if (cell?.f) formulas++;
        values[key]=readCell(cell,kind,date1904);
        if (values[key].length>500) reject("內容過長");
      } catch (e) {
        if (e.cause!=="validation") throw e;
        errors.push(title+"："+e.message);
        values[key]="";
      }
    }
    if (!errors.length && !Object.values(values).some(Boolean)) continue;
    if (rows.length>=5000) reject("這張表超過 5,000 筆明細，請分批匯入。");
    rows.push({line:r+1,values,errors});
  }
  return {header:header+1,columns,rows,formulas};
}
self.onmessage=async({data:{file,fields,index}})=>{
  try {
    const data=await file.arrayBuffer();
    checkContainer(data);
    const names=XLSX.read(data,{bookSheets:true}).SheetNames;
    if (!names.length || !names[index]) reject("找不到可讀取的工作表。");
    postMessage({names});
    const book=XLSX.read(data,{sheets:index,cellHTML:false,cellNF:true,cellFormula:true,sheetStubs:true});
    postMessage(readRows(book,index,fields));
  } catch (e) {
    postMessage({error:e.cause==="validation"?e.message:"無法讀取 Excel。請確認檔案完整、未加密，或另存為 .xlsx 後重試。"});
  }
};
