"use strict";
const assert=require("node:assert/strict");
const {test}=require("node:test");
const vm=require("node:vm"), fs=require("node:fs");
const rules={};
vm.runInNewContext(fs.readFileSync(require.resolve("../tools/dafu-portal-demand.js"),"utf8"),rules);
const machine={machine:"M1",model:"X"}, peer={machine:"M2",model:"X"}, other={machine:"M3",model:"Y"};
const reuse={machine:"M4",model:"流用"};
const plan=[machine,peer,other,reuse];
const first={fabrication:"F",partNumber:"A",tracking:"001",unit:"PCS",category:"機構",quantity:312};
const next={...first,tracking:"002"};
const copy=[first,{...first,quantity:12},next,{...first,unit:"SET"},{...first,fabrication:"G"},
  {...first,partNumber:"B",category:"費用與配給"},{...first,partNumber:"C",category:"加工與運務"}];
const load=t=>rules.equipmentTrial(t,plan,copy);
const entry="X\tF\tA\t001\tPCS\t3\t圖 A";
test("Only the exact drawing key supplies a quantity. Orders, units and tracking codes are independent",()=>{
  const trial=load("機型或機番\t製番\t料件編號\t追番\t單位\t單機用量\t圖號或依據\r\n"+entry);
  const groups=[...rules.equipmentGroups(copy).values()];
  assert.equal(groups.length,6);
  assert.equal(groups[0].length,2);
  const status=(item,group)=>rules.equipmentStatus(item,group,trial);
  assert.equal(status(machine,groups[0]).expected,3);
  assert.equal(status(peer,[first]).expected,3);
  for(const row of copy.slice(2,5)) assert.equal(status(machine,[row]).state,"pending");
  assert.equal(status(other,[first]).expected,undefined);
  for(const row of copy.slice(5)) assert.equal(status(machine,[row]).state,"excluded");
  assert.equal(status(reuse,[first]).state,"reuse");
});
test("A documented machine exception takes precedence, leaving other machines unchanged",()=>{
  const trial=load(entry+"\nM1\tF\tA\t001\tPCS\t不適用\t圖 B\nX\tF\tA\t002\tPCS\t\t");
  assert.equal(rules.equipmentStatus(machine,[first],trial).state,"unused");
  assert.equal(rules.equipmentStatus(peer,[first],trial).expected,3);
  assert.equal(rules.equipmentStatus(machine,[next],trial).state,"pending");
});
test("Reject malformed, duplicate, ambiguous, unreferenced and excluded quantities",()=>{
  for (const value of ["0","-1","1.5","999999999999999999","=2",""]) assert.throws(()=>load(entry.replace("3",value)));
  for (const invalid of [entry,entry.replace("001","1"),entry.replace("PCS",""),entry.replace("圖 A",""),
    entry.replace("A","B"),entry.replace("A","C"),entry.replace("X","Z"),entry.replace("X","M4"),
    entry.replace("X","流用"),"X\tF\tA"]) assert.throws(()=>load(entry+"\n"+invalid),/第 2 行/);
  assert.throws(()=>rules.equipmentTrial(entry,[...plan,{machine:"X",model:"T"}],copy));
});
test("Scoped drawing totals survive a trial reset. Missing assemblies never fall back by similarity",()=>{
  const table={rows:[["A","001","PCS",6,"p.1"]],missing:[],other:[]};
  const data={fabrication:"F",version:"0.8.5",models:{X:table,Y:{use:"X"}}};
  const read=(it,code="F")=>rules.drawingFor(it,data,code,rules.equipmentGroups(copy));
  const get=(it,t=new Map(),row=first)=>rules.equipmentStatus(it,[row],t,read(it));
  assert.equal(get(machine).expected,6);
  assert.equal(get(other).expected,6);
  assert.equal(get(machine,load(entry)).expected,3);
  assert.equal(get(machine,load(entry.replace("3","不適用"))).state,"unused");
  assert.equal(get(machine).expected,6);
  assert.equal(get(machine,new Map(),next).state,"pending");
  assert.equal(read(reuse),null);
  assert.equal(read(machine,"G"),null);
  assert.equal(read({...other,model:"Z"}),null);
  table.rows.push([...table.rows[0]]);
  assert.equal(read(machine),null);
});
test("A held drawing cannot be overwritten by a trial or relaxed by a malformed flag",()=>{
  const table={rows:[["A","001","PCS",6,"p.1","hold"]],missing:[],other:[]};
  const data={fabrication:"F",version:"0.8.5",models:{X:table}};
  const read=()=>rules.drawingFor(machine,data,"F",rules.equipmentGroups(copy));
  const row=rules.equipmentStatus(machine,[first],load(entry.replace("X","M1")),read());
  assert.equal(row.expected,6);assert.equal(row.hold,true);assert.ok(row.drawing);
  data.models.Y={use:"X"};
  for (const scope of ["X","Y","M1","M3"])
    assert.throws(()=>rules.equipmentTrial(entry.replace("X",scope),plan,copy,data),/待覆核/);
  assert.equal(rules.equipmentTrial(entry.replace("001","002"),plan,copy,data).size,1);
  table.rows[0][5]="release";
  assert.equal(read(),null);
});
