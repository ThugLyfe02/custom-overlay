"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {setup,scope}=require("./mission-fixture"),{verifyProof}=require("./proof"),{scopeKey}=require("../intelligence/scope"),{compile}=require("./mission");
const {informationGain}=require("./science"),{allocateBatch}=require("../intelligence/capital-allocator");
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"convergence-"));let x;
 try{
  x=setup(d,{durable:true});const hold=await x.runtime.execute(scope,x.mission("first")),clean=await x.runtime.execute(scope,x.mission("second",{clean:true,version:2}));
  assert.equal(hold.status,"HOLD");assert.equal(clean.status,"REVIEW_READY");
  const before=x.matrix.metrics(),repeat=await x.runtime.execute(scope,x.mission("third",{clean:true,version:2}));assert.equal(repeat.status,"REVIEW_READY");
  assert.equal(x.matrix.metrics().computed,before.computed);
  const anchor=x.recorder.anchor(),trace=x.recorder.lookup(clean.mission),dossier=x.vault.get(clean.dossier);
  assert.equal(trace.steps.length,6);assert.equal(dossier.data.status,"REVIEW_READY");
  const evidence=[hold,clean,repeat].map(m=>({dossier:m,plan:x.vault.get(m.plan),steps:m.receipts.map(r=>({node:r.node,receipt:x.vault.get(r.receipt)}))}));
  const {proof,dossier:ignored,...signedData}=clean;assert.equal(verifyProof(proof,{publicKey:x.pair.proof.publicKey,now:100,capability:"mission.convergence",scopeDigest:scopeKey(scope),input:compile(x.mission("second",{clean:true,version:2})),result:signedData,dependencies:proof.payload.dependencies,releaseAsset:x.proposal.asset}).verified,true);
  const controlBefore=x.control.report(),controlAnchor=x.control.anchor();const releaseAnchor=x.release.anchor(),keys=x.pair,releaseAsset=x.proposal.asset,releaseReceipts=x.receipts;const flightLog=fs.readFileSync(path.join(d,"flight.wal"),"utf8").trim().split("\n").map(JSON.parse),releaseLog=fs.readFileSync(path.join(d,"release.wal"),"utf8").trim().split("\n").map(JSON.parse);x.close();x=null;
  x=setup(d,{anchor,keys,durable:true,releaseAnchor,controlAnchor});assert.equal(x.recorder.lookup(clean.mission).dossier,clean.dossier);assert.equal(x.release.current("finance.stress",100),releaseAsset);
  assert.deepEqual(x.control.report(),controlBefore);assert.equal(x.runtime.recall(scope,"second").status,"CURRENT_DOSSIER");assert.equal(x.runtime.recall(scope,"first").status,"ABSTAIN");assert.throws(()=>x.gateway.read(scope,x.mission("stale",{version:1}).snapshots.risk,100),/rollback/);
  const postRestart=await x.runtime.execute(scope,x.mission("recovered-compute",{clean:true,version:2}));assert.equal(postRestart.status,"REVIEW_READY");assert.equal(x.matrix.metrics().computed,0);assert.equal(x.matrix.metrics().recovered,6);assert.equal(x.control.spent(),controlBefore.spent);
  const restartEvidence={dossier:postRestart,plan:x.vault.get(postRestart.plan),steps:postRestart.receipts.map(r=>({node:r.node,receipt:x.vault.get(r.receipt)}))};
  const restartControl=x.control.report();
  const restartFlightAnchor=x.recorder.anchor(),restartFlightLog=fs.readFileSync(path.join(d,"flight.wal"),"utf8").trim().split("\n").map(JSON.parse),controlLog=fs.readFileSync(path.join(d,"control.wal"),"utf8").trim().split("\n").map(JSON.parse);
  x.release.revoke(releaseAsset,100);assert.equal(x.runtime.recall(scope,"second").status,"ABSTAIN");const revoked=await x.runtime.execute(scope,x.mission("after-revoke",{clean:true,version:3}));assert.equal(revoked.status,"ABSTAIN");assert.equal(revoked.proof,null);assert.equal(x.matrix.metrics().computed,0);assert.equal(x.control.spent(),controlBefore.spent);
  const experiments=[{id:"resolve-conflict",cost:3,parts:[{positive:50,negative:0},{positive:0,negative:50}]},{id:"repeat-known",cost:1,parts:[{positive:25,negative:25},{positive:25,negative:25}]}].map(v=>({id:v.id,units:v.cost,benefitMicros:Math.floor(informationGain({priorPositive:50,priorNegative:50,partitions:v.parts,costUnits:v.cost}).gainBits*1000),eligible:true}));
  const allocation=allocateBatch(experiments,3);assert.deepEqual(allocation.selected,["resolve-conflict"]);
  return {mode:"synthetic-convergence-qualification",productionAuthority:false,scope,controlBefore,restartControl,controlAfter:x.control.report(),controlRecovered:true,restartEvidence,restartFlightAnchor,restartFlightLog,controlLog,restartReuse:{results:x.matrix.metrics().recovered,newComputations:0,dossier:postRestart.dossier},recall:{currentAfterRestart:true,olderSnapshotDenied:true,revokedReleaseDenied:true},missions:[hold,clean,repeat],evidence,anchor,releaseAnchor,flightLog,releaseLog,publicKeys:{proof:keys.proof.publicKey.export({type:"spki",format:"pem"}),provider:keys.provider.publicKey.export({type:"spki",format:"pem"}),reviewers:keys.reviewers.map((k,i)=>({id:"reviewer-"+i,pem:k.publicKey.export({type:"spki",format:"pem"})}))},releaseReceipts,releaseRecovered:true,revoked,flightRecovered:true,repeatComputations:0,allocation,notes:"Actual bounded synthetic pod graph with signed fixture input, not live commercial recommendations. Research allocation uses constructed counts, not observed economic value."};
 }finally{x?.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("CONVERGENCE: "+r.missions.map(x=>x.status).join(", ")+"; "+r.anchor.sequence+" durable flight events; zero repeated computations; recovery verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
