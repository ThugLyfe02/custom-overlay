"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),{generateKeyPairSync}=require("node:crypto");
const {ApexMatrix}=require("./matrix"),{ControlJournal}=require("./control-journal"),{ScientificVault}=require("../intelligence/scientific-vault"),{scope}=require("../intelligence/fixtures"),{jobs}=require("./fixtures"),{verifyProof}=require("./proof"),{scopeKey}=require("../intelligence/scope");
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-single-flight-")),keys=generateKeyPairSync("ed25519");let control;
 try{
  control=new ControlJournal(d);const vault=new ScientificVault(d),m=new ApexMatrix({vault,control,authorize:()=>scope,privateKey:keys.privateKey,clock:()=>100,maxComputations:10});
  const fixture=jobs().find(j=>j.id==="layout"),elapsed=[];let requests=0;
  for(let i=0;i<10;i++){
   const input={...fixture.input,width:390+i},start=performance.now();
   const results=await Promise.all(Array.from({length:3},(_,j)=>m.execute(scope,{id:"burst-"+i+"-"+j,capability:fixture.capability,input})));
   elapsed.push(performance.now()-start);requests+=results.length;
   assert.ok(results.every(r=>r.status==="SHADOW_RESULT"));assert.equal(results.filter(r=>!r.reused).length,1);
   for(const r of results){assert.deepEqual(r.result,results[0].result);assert.equal(verifyProof(r.proof,{publicKey:keys.publicKey,now:100,capability:fixture.capability,scopeDigest:scopeKey(scope),input,result:r.result,dependencies:m.dependencies(fixture.capability)}).verified,true);assert.equal(vault.get(r.receipt).data.job,r.job)}
  }
  const metrics=m.metrics();assert.equal(metrics.computed,10);assert.equal(metrics.coalesced,20);assert.equal(metrics.usedComputations,10);assert.equal(metrics.remainingComputations,0);
  return {mode:"synthetic-apex-single-flight",requests,bursts:10,metrics,elapsedMs:elapsed,avoidedColdDispatches:requests-metrics.computed,productionAuthority:false,notes:"Actual three-way concurrent identical requests across ten distinct inputs; comparison is the uncoalesced cold dispatch count, not a measured baseline latency or monetary saving."};
 }finally{control?.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("SINGLE FLIGHT: "+r.requests+" signed results; "+r.metrics.computed+" cold pods; "+r.metrics.coalesced+" coalesced requests; durable budget exhausted exactly");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
