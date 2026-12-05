"use strict";
const {performance}=require("node:perf_hooks"),{setTimeout:delay}=require("node:timers/promises"),assert=require("node:assert/strict");
const {Phoenix}=require("../kernel/phoenix"),{jobs}=require("./fixtures"),{scope}=require("../intelligence/fixtures");
const stats=a=>{const s=[...a].sort((x,y)=>x-y),p=n=>Number(s[Math.ceil(s.length*n)-1].toFixed(3));return {n:s.length,p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99),maxMs:p(1)}};
async function qualifyIsolation(matrix){
 const kernel=await new Phoenix({deadlineMs:500}).start();let seq=0,active=false,overlap=0;
 const phase=async loaded=>{const samples=[];for(let i=0;i<40;i++){const v=++seq,start=performance.now(),wasActive=active;const receipt=await kernel.observe({type:"observe",service:"MAPS",sourceVersion:v,observedAt:v,status:"available",evidence:"synthetic:apex-load-"+v});assert.equal(receipt.status,"COMMITTED");samples.push(performance.now()-start);if(loaded&&wasActive)overlap++;await kernel.drain();await delay(5)}return stats(samples)};
 try{
  const baseline=await phase(false);active=true;
  const work=matrix.batch(scope,jobs()).finally(()=>{active=false});
  const [loaded,results]=await Promise.all([phase(true),work]);
  assert.ok(results.every(x=>x.status==="SHADOW_RESULT"));assert.equal(kernel.verify().sequence,80);assert.ok(overlap>0);
  return {baseline,loaded,overlap,committed:80,productionAuthority:false,notes:"Matched local sequential observations with actual concurrent pod batch, small sample, no hard resource-isolation or latency SLA."};
 }finally{await kernel.drain();await kernel.close()}
}
module.exports={qualifyIsolation};
