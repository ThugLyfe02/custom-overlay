"use strict";
const assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),{Supervisor}=require("./supervisor");
function stats(xs){const sorted=xs.slice().sort((a,b)=>a-b);const p=n=>Number(sorted[Math.max(0,Math.ceil(sorted.length*n)-1)].toFixed(3));return {n:sorted.length,p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99),maxMs:p(1)}}
async function qualify(){
 const s=await new Supervisor({deadlineMs:150,startupMs:5000,capacity:32}).start();
 const started=performance.now(),warm=[],recovered=[],repair=[],noQuorum=[],decisions=[];
 const make=()=>{const v=s.snapshot().services.MAPS.sourceVersion+1;return {type:"observe",service:"MAPS",sourceVersion:v,observedAt:v,status:v%3?"available":"degraded",evidence:"synthetic:qualification-"+v}};
 try{
 for(let i=0;i<10;i++){const r=await s.observe(make());assert.equal(r.status,"COMMITTED")}
 for(let i=0;i<100;i++){const r=await s.observe(make());assert.equal(r.status,"COMMITTED");warm.push(r.totalMs)}
 const faults=["throw","exit","malformed","diverge","hang"];
 for(let i=0;i<25;i++){const f=["none","none","none"];f[i%3]=faults[i%faults.length];const r=await s.observe(make(),{faults:f});assert.equal(r.status,"COMMITTED");assert.equal(r.replacements.length,1);assert.equal(r.replacements[0].status,"replaced");recovered.push(r.totalMs);repair.push(r.repairMs);decisions.push({fault:f,decisionMs:r.decisionMs,repairMs:r.repairMs,totalMs:r.totalMs,votes:r.votes,replacements:r.replacements})}
 for(let i=0;i<5;i++){const before=s.snapshot(),r=await s.observe(make(),{faults:["malformed","diverge","none"]});assert.equal(r.status,"NO_QUORUM");assert.deepEqual(s.snapshot(),before);noQuorum.push(r.totalMs);assert.equal((await s.observe(make())).status,"COMMITTED")}
 assert.deepEqual(s.verify(),s.snapshot());
 const evidence=s.evidence();
 return {mode:"synthetic-local-worker-threads",node:process.version,deadlineMs:150,warm:stats(warm),singleFaultEndToEnd:stats(recovered),workerReplacement:stats(repair),noQuorumEndToEnd:stats(noQuorum),elapsedMs:performance.now()-started,verifiedSequence:evidence.sequence,checkpointSequence:evidence.checkpoint.sequence,retainedRecords:evidence.records.length,head:evidence.head,observations:decisions,productionAuthority:false,notes:"Wall-clock measurements on this runner; includes all votes or deadline and replacement; not production latency or an SLO guarantee."}
 }finally{await s.close()}
}
if(require.main===module)qualify().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e);process.exitCode=1});module.exports={qualify};
