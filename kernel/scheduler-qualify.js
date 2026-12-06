"use strict";
const assert=require("node:assert/strict"),{Phoenix}=require("./phoenix"),{ObservationScheduler}=require("./scheduler"),{SERVICES}=require("./model"),{performance}=require("node:perf_hooks");
const metrics=xs=>{const a=[...xs].sort((a,b)=>a-b),at=p=>Number(a[Math.ceil(a.length*p)-1].toFixed(3));return {n:a.length,p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99),maxMs:at(1)}};
async function qualify(){
 const p=await new Phoenix({deadlineMs:500}).start(),s=new ObservationScheduler(p,{maxQueued:64,criticalReserve:16,maxPerService:16});
 const critical=new Set(["ACCESS","DISCLOSURE","PERSISTENCE"]),byLane={critical:[],normal:[]},counts={};let offered=0,started=performance.now();
 try{
  for(let round=0;round<4;round++){
   const versions=Object.fromEntries(SERVICES.map(k=>[k,p.snapshot().services[k].sourceVersion]));
   const jobs=[];
   for(let i=0;i<200;i++){
    const service=SERVICES[i%SERVICES.length],v=++versions[service];
    jobs.push(s.submit({type:"observe",service,sourceVersion:v,observedAt:v,status:"available",evidence:"synthetic:saturation-"+round+"-"+i}));offered++;
   }
   const results=await Promise.all(jobs);
   for(const r of results){counts[r.status]=(counts[r.status]||0)+1;if(r.status==="COMMITTED")byLane[critical.has(r.service)?"critical":"normal"].push(r.queueWaitMs)}
   await s.drain();await p.drain();
  }
  const health=s.health();assert.equal(offered,800);assert.equal(counts.COMMITTED,256);assert.equal(counts.REJECTED_CAPACITY,544);assert.equal(Object.keys(counts).length,2);assert.equal(health.peakQueued,64);assert.equal(p.verify().sequence,256);assert.equal(health.inFlight,0);
  return {format:1,mode:"synthetic-local-scheduler",offered,counts,queueWait:{critical:metrics(byLane.critical),normal:metrics(byLane.normal)},elapsedMs:performance.now()-started,health,verifiedSequence:p.verify().sequence,productionAuthority:false,notes:"Four bursts of 200 offers, 64 queue slots per burst, real Phoenix thread backend. Intentional overload rejection; not production traffic."};
 }finally{await s.close();await p.close()}
}
if(require.main===module)qualify().then(r=>{console.error("METABOLISM: "+r.offered+" offers; "+r.counts.COMMITTED+" committed; "+r.counts.REJECTED_CAPACITY+" explicit capacity rejections; peak queue "+r.health.peakQueued);console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
