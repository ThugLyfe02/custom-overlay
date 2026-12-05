"use strict";
const assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),{Supervisor}=require("./supervisor"),{Phoenix}=require("./phoenix");
const percentile=xs=>{const a=[...xs].sort((x,y)=>x-y);if(!a.length)return null;const at=p=>Number(a[Math.ceil(a.length*p)-1].toFixed(3));return {n:a.length,p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99),maxMs:at(1)}};
const event=v=>({type:"observe",service:"MAPS",sourceVersion:v,observedAt:v,status:"available",evidence:"synthetic:matched-"+v});
async function qualify(){
 const old=await new Supervisor({deadlineMs:150}).start(),phoenix=await new Phoenix({deadlineMs:150}).start();
 const results={baseline:{warm:[],fault:[],hang:[]},phoenix:{warm:[],fault:[],hang:[],activation:[],drain:[]}};let version=0;
 try{
  for(let i=0;i<10;i++){await old.observe(event(++version));await phoenix.observe(event(version));await phoenix.drain()}
  for(let i=0;i<100;i++){const e=event(++version);const a=await old.observe(e),b=await phoenix.observe(e);assert.equal(a.status,"COMMITTED");assert.equal(b.status,"COMMITTED");results.baseline.warm.push(a.totalMs);results.phoenix.warm.push(b.decisionMs);await phoenix.drain()}
  const types=["hang","throw","exit","malformed","diverge"];
  for(let i=0;i<30;i++){
   const fault=types[i%5],faults=["none","none","none"];faults[i%3]=fault;const e=event(++version);
   // Alternate evaluation order to reduce systematic order effects.
   let a,b,elapsed;const runNew=async()=>{const t=performance.now();b=await phoenix.observe(e,{faults});await phoenix.drain();elapsed=performance.now()-t};
   if(i%2){await runNew();a=await old.observe(e,{faults})}else{a=await old.observe(e,{faults});await runNew()}
   assert.equal(a.status,"COMMITTED");assert.equal(b.status,"COMMITTED");const failure=phoenix.audit().find(x=>x.type==="cell-fault"&&x.attempt===b.attempt);assert.ok(failure&&failure.spare!==null);assert.equal(phoenix.health().readySpares,2);assert.equal(phoenix.health().ownedCells,5);
   results.baseline.fault.push(a.totalMs);results.phoenix.fault.push(b.decisionMs);results.phoenix.drain.push(elapsed);results.phoenix.activation.push(failure.activationMs);
   if(fault==="hang"){results.baseline.hang.push(a.totalMs);results.phoenix.hang.push(b.decisionMs)}
  }
  assert.deepEqual(old.verify(),phoenix.verify());assert.equal(phoenix.verify().sequence,140);
  return {mode:"synthetic-local-matched",productionAuthority:false,deadlineMs:150,sequence:version,baseline:Object.fromEntries(Object.entries(results.baseline).map(([k,v])=>[k,percentile(v)])),phoenix:Object.fromEntries(Object.entries(results.phoenix).map(([k,v])=>[k,percentile(v)])),comparison:"Baseline returned result includes repair; Phoenix returns after verified quorum. Drain includes fault detection and full replenishment. Both commit identical observations. Spare activation starts after fault detection; not whole recovery."}
 }finally{await old.close();await phoenix.close()}
}
if(require.main===module)qualify().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
