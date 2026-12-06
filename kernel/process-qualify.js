"use strict";
const assert=require("node:assert/strict"),{Phoenix}=require("./phoenix"),{RegressionCatalog}=require("./antibody"),{performance}=require("node:perf_hooks");
const event=v=>({type:"observe",service:"MAPS",sourceVersion:v,observedAt:v,status:"available",evidence:"synthetic:process-"+v});
async function qualify(){
 const p=await new Phoenix({backend:"process",deadlineMs:200}).start(),catalog=new RegressionCatalog(),trials=[];
 try{
  for(const fault of ["hang","throw","exit","malformed","diverge"]){
   const plan=[fault,"none","none"],start=performance.now(),receipt=await p.observe(event(p.snapshot().sequence+1),{faults:plan});assert.equal(receipt.status,"COMMITTED");await p.drain();assert.equal(p.health().readySpares,2);assert.equal(p.health().ownedCells,5);const fingerprint=catalog.capture({backend:"process",faults:plan,receipt,audit:p.audit()});trials.push({fault,decisionMs:receipt.decisionMs,fullDrainMs:performance.now()-start,fingerprint})
  }
  const faults=["malformed","diverge","none"],receipt=await p.observe(event(p.snapshot().sequence+1),{faults});assert.equal(receipt.status,"NO_QUORUM");await p.drain();catalog.capture({backend:"process",faults,receipt,audit:p.audit()});
  const descriptors=catalog.export(),before=p.snapshot().sequence;let replays=0;
  for(const x of descriptors){const r=await p.observe(event(p.snapshot().sequence+1),{faults:x.faults});assert.equal(r.status,x.expected);await p.drain();catalog.capture({backend:"process",faults:x.faults,receipt:r,audit:p.audit()});replays++}
  assert.equal(p.snapshot().sequence,before+5);assert.deepEqual(p.verify(),p.snapshot());assert.equal(catalog.export().length,6);assert.ok(catalog.export().every(x=>x.occurrences===2));
  return {mode:"synthetic-os-process",productionAuthority:false,trials,replayedRegressionCases:replays,catalog:catalog.export(),verifiedSequence:p.verify().sequence,resourceBudget:p.health(),notes:"Known trusted Node subprocesses; separate address spaces and minimal environment, not a capability sandbox."}
 }finally{await p.close()}
}
if(require.main===module)qualify().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
