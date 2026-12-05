"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {setup,scope}=require("./mission-fixture"),{FlightRecorder}=require("./flight-recorder");
const {informationGain}=require("./science"),{allocateBatch}=require("../intelligence/capital-allocator");
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"convergence-"));let x;
 try{
  x=setup(d);const hold=await x.runtime.execute(scope,x.mission("first")),clean=await x.runtime.execute(scope,x.mission("second",{clean:true,version:2}));
  assert.equal(hold.status,"HOLD");assert.equal(clean.status,"REVIEW_READY");
  const before=x.matrix.metrics(),repeat=await x.runtime.execute(scope,x.mission("third",{clean:true,version:2}));assert.equal(repeat.status,"REVIEW_READY");
  assert.equal(x.matrix.metrics().computed,before.computed);
  const anchor=x.recorder.anchor(),trace=x.recorder.lookup(clean.mission),dossier=x.vault.get(clean.dossier);
  assert.equal(trace.steps.length,6);assert.equal(dossier.data.status,"REVIEW_READY");
  const evidence=[hold,clean,repeat].map(m=>({dossier:m,steps:m.receipts.map(r=>({node:r.node,receipt:x.vault.get(r.receipt)}))}));
  x.recorder.close();x=null;const reopened=new FlightRecorder(d,{anchor});try{assert.equal(reopened.lookup(clean.mission).dossier,clean.dossier)}finally{reopened.close()}
  const experiments=[{id:"resolve-conflict",cost:3,parts:[{positive:50,negative:0},{positive:0,negative:50}]},{id:"repeat-known",cost:1,parts:[{positive:25,negative:25},{positive:25,negative:25}]}].map(v=>({id:v.id,units:v.cost,benefitMicros:Math.floor(informationGain({priorPositive:50,priorNegative:50,partitions:v.parts,costUnits:v.cost}).gainBits*1000),eligible:true}));
  const allocation=allocateBatch(experiments,3);assert.deepEqual(allocation.selected,["resolve-conflict"]);
  return {mode:"synthetic-convergence-qualification",productionAuthority:false,missions:[hold,clean,repeat],evidence,anchor,flightRecovered:true,repeatComputations:0,allocation,notes:"Actual bounded synthetic pod graph with signed fixture input, not live commercial recommendations. Research allocation uses constructed counts, not observed economic value."};
 }finally{x?.recorder.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("CONVERGENCE: "+r.missions.map(x=>x.status).join(", ")+"; "+r.anchor.sequence+" durable flight events; zero repeated computations; recovery verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
