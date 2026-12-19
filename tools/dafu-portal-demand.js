// Pure equipment rules. Trial quantities never change a purchase, stock balance or dispatch.
function equipmentKey(row) {
  return JSON.stringify([row.fabrication,row.partNumber,row.tracking,row.unit]);
}
function equipmentCandidate(row) {
  return !["費用與配給","加工與運務"].includes(row.category);
}
function equipmentGroups(rows) {
  const groups=new Map();
  for (const row of rows) {
    const key=equipmentKey(row);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return groups;
}
// Each line is a drawing total for one key, not an increment per purchase order.
// Missing values are unknown. A documented exception replaces the model value.
function equipmentTrial(text,plan,items) {
  const groups=equipmentGroups(items), result=new Map();
  const models=new Set(plan.map(r=>r.model));
  const machines=new Map(plan.map(r=>[r.machine,r.model]));
  text.split(/\r\n?|\n/).forEach((line,index)=>{
    if (!line.trim()) return;
    const cols=line.split("\t").map(s=>s.trim());
    const [scope,code,number,tracking,unit,value,source]=cols;
    if (!index && scope==="機型或機番" && code==="製番") return;
    function reject(message){ throw Error("第 "+(index+1)+" 行"+message+"。整批未套用。"); }
    if (cols.length!==7) reject("請複製 A 到 G 共七欄");
    if (!value && !source) return;
    if (!scope || models.has(scope)===machines.has(scope)) reject("機型或機番不明確");
    if ((machines.get(scope)||scope)==="流用") reject("流用機台沒有設備需求");
    const key=equipmentKey({fabrication:code,partNumber:number,tracking,unit});
    const lines=groups.get(key);
    if (!code || !number || !unit || !lines)
      reject("請核對製番、料號、追番與單位，保留開頭的 0");
    if (!lines.every(equipmentCandidate)) reject("含費用、配給或加工運務");
    const expected=value==="不適用"?0:Number(value);
    if (value!=="不適用" && (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(expected)))
      reject("單機用量請填正整數或「不適用」");
    if (!source || source.length>120) reject("請填圖號或依據（120 字內）");
    if (!result.has(scope)) result.set(scope,new Map());
    const entries=result.get(scope);
    if (entries.has(key)) reject("重複指定同一料件，請先合計圖面用量");
    entries.set(key,{expected,source,scope});
  });
  if (!result.size) throw Error("沒有填妥的圖面用量，原試算未變更。");
  return result;
}
function equipmentStatus(item,lines,trial) {
  if (item.model==="流用") return {state:"reuse"};
  if (!lines.every(equipmentCandidate)) return {state:"excluded"};
  const key=equipmentKey(lines[0]);
  const entry=trial.get(item.machine)?.get(key)||trial.get(item.model)?.get(key);
  if (!entry) return {state:"pending"};
  return {...entry,state:entry.expected?"provided":"unused"};
}
