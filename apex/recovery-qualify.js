"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{spawnSync}=require("node:child_process"),{generateKeyPairSync}=require("node:crypto");
const {setup,scope}=require("./mission-fixture"),{sealRecovery,verifySeal,matchRecovery}=require("./recovery-seal");
const components=x=>({control:x.control,flight:x.recorder,release:x.release,matrix:x.matrix});
function anchors(x){return {anchor:x.recorder.anchor(),controlAnchor:x.control.anchor(),releaseAnchor:x.release.anchor()}}
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-recovery-"));let x;
 try{
  x=setup(d,{durable:true});const result=await x.runtime.execute(scope,x.mission("settled",{clean:true}));assert.equal(result.status,"REVIEW_READY");
  const signer=generateKeyPairSync("ed25519"),policy={stream:"fixture-installation",publicKey:signer.publicKey,now:100,maxAgeMs:0};
  const before=sealRecovery(components(x),{stream:policy.stream,issuedAt:100,privateKey:signer.privateKey}),p=verifySeal(before,policy);
  assert.equal(matchRecovery(components(x),p).matched,true);const old=anchors(x),keys=x.pair,spent=x.control.spent();
  x.close();x=null;
  const child=spawnSync(process.execPath,[path.join(__dirname,"recovery-crash-fixture.js"),d],{input:JSON.stringify({anchors:old,keys:[keys.proof,keys.provider,...keys.reviewers].map(k=>k.privateKey.export({type:"pkcs8",format:"pem"}))}),encoding:"utf8",timeout:10000,maxBuffer:65536});
  assert.equal(child.error,undefined);assert.equal(child.signal,"SIGKILL");const crashed=JSON.parse(child.stdout);
  // Lock cleanup is narrowly scoped to our reaped child fixture in an
  // operator-owned temporary directory. Never steal real runtime locks.
  for(const name of ["flight.lock","release.lock","control.lock"])assert.ok(fs.existsSync(path.join(d,name)));
  for(const name of ["flight.lock","release.lock","control.lock"])fs.unlinkSync(path.join(d,name));
  const floors=Object.fromEntries(Object.entries(p.anchors).map(([k,v])=>[k,v.sequence]));
  x=setup(d,{anchor:crashed.anchor,releaseAnchor:crashed.releaseAnchor,controlAnchor:crashed.controlAnchor,keys,durable:true,recoveryTrust:{stream:policy.stream,publicKey:policy.publicKey,maxAgeMs:0,minSequences:floors}});
  assert.throws(()=>matchRecovery(components(x),p),/coordinated recovery mismatch/);
  assert.equal(x.control.spent(),spent+1);assert.equal(x.recorder.interrupted().length,1);assert.equal(x.recorder.lookup(crashed.mission).status,"RUNNING");
  const beforeRetry=x.control.anchor();assert.equal((await x.runtime.execute(scope,x.mission("interrupted",{clean:true}))).reason,"RECOVERY_NOT_ADMITTED");assert.equal(x.runtime.recall(scope,"settled").status,"ABSTAIN");
  assert.throws(()=>x.runtime.admitRecovery(before),/coordinated recovery mismatch/);assert.equal(x.runtime.metrics().recoveryAdmitted,false);
  assert.throws(()=>sealRecovery(components(x),{stream:policy.stream,issuedAt:100,privateKey:signer.privateKey}),/explicit reconciliation/);
  const after=sealRecovery(components(x),{stream:policy.stream,issuedAt:100,privateKey:signer.privateKey,acknowledgeInterrupted:true}),verified=verifySeal(after,{...policy,minSequences:Object.fromEntries(Object.entries(p.anchors).map(([k,v])=>[k,v.sequence]))});
  assert.equal(matchRecovery(components(x),verified).interrupted,1);
  assert.equal(x.runtime.admitRecovery(after).status,"RECOVERY_ADMITTED");
  assert.equal((await x.runtime.execute(scope,x.mission("interrupted",{clean:true}))).reason,"DUPLICATE_OR_INTERRUPTED_MISSION");assert.deepEqual(x.control.anchor(),beforeRetry);
  assert.equal(x.runtime.recall(scope,"settled").status,"CURRENT_DOSSIER");
  return {mode:"synthetic-coordinated-recovery",signal:child.signal,settledDossier:result.dossier,before,after,publicKey:signer.publicKey.export({type:"spki",format:"pem"}),interrupted:verified.interrupted.length,spentBefore:spent,spentAfter:x.control.spent(),oldSealDenied:true,recoveryGateVerified:true,duplicateDenied:true,settledRecallVerified:true,productionAuthority:false,notes:"Actual fixture process termination between admission and completion; exact externally received tips and explicit fixture lock cleanup. No atomic cross-journal transaction, power-loss proof or automatic recovery authority."};
 }finally{x?.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("RECOVERY: "+r.signal+"; "+r.interrupted+" interrupted mission retained; "+r.spentBefore+" -> "+r.spentAfter+" charged computations; mixed checkpoint and duplicate denied; settled recall verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
