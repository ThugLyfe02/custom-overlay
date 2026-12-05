"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto");
const {ApexMatrix}=require("./matrix"),{verifyProof}=require("./proof"),{jobs}=require("./fixtures"),{describe,run}=require("./capabilities"),{ScientificVault}=require("../intelligence/scientific-vault"),{scopeKey}=require("../intelligence/scope"),{scope}=require("../intelligence/fixtures");
const {qualify:qualifyTwin}=require("./staging-twin"),{compress,radar,informationGain}=require("./science"),{ReleaseAuthority}=require("./release"),{Tribunal,signReview}=require("../intelligence/tribunal"),{qualifyIsolation}=require("./load-qualify");
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"apex-qualify-"));
 try{const vault=new ScientificVault(d),keys=generateKeyPairSync("ed25519"),m=new ApexMatrix({vault,authorize:()=>scope,privateKey:keys.privateKey,clock:()=>100,maxComputations:32});
  const tasks=jobs(),first=await m.batch(scope,tasks);assert.ok(first.every(r=>r.status==="SHADOW_RESULT"));
  for(let i=0;i<first.length;i++){const r=first[i],j=tasks[i];assert.deepEqual(r.result,run(j.capability,j.input));assert.equal(verifyProof(r.proof,{publicKey:keys.publicKey,now:100,capability:j.capability,scopeDigest:scopeKey(scope),input:j.input,result:r.result,dependencies:m.dependencies(j.capability)}).verified,true);assert.deepEqual(vault.get(r.receipt).data.result,r.result)}
  const second=await m.batch(scope,tasks);assert.ok(second.every(r=>r.reused));m.advance("market-fixture",2);
  const third=await m.batch(scope,tasks);assert.equal(third.filter(x=>!x.reused).length,1);assert.equal(third.find(x=>!x.reused).job,"stress");
  const metrics=m.metrics();assert.equal(metrics.computed,10);assert.equal(metrics.reused,17);assert.equal(metrics.invalidated,1);
  const twin=qualifyTwin(),reviewKeys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")],tribunal=new Tribunal({reviewers:reviewKeys.map((k,i)=>({id:"reviewer-"+i,publicKey:k.publicKey}))}),release=new ReleaseAuthority(tribunal);
  const proposal=release.propose({catalog:describe(),qualification:{checks:twin.checks+first.length,failures:0,unsafeRoutes:0,regressions:0},author:"fixture-author",at:1});
  const receipts=reviewKeys.map((k,i)=>signReview({format:1,asset:proposal.asset,report:proposal.report,author:"fixture-author",reviewer:"reviewer-"+i,decision:"SHADOW_ONLY",issuedAt:2,expiresAt:1000},k.privateKey));
  const guarded=new ApexMatrix({vault,authorize:()=>scope,privateKey:keys.privateKey,clock:()=>100,maxComputations:16,releaseAuthority:release});
  assert.equal((await guarded.execute(scope,tasks[0])).reason,"RELEASE_DENIED");
  // The initial denied attempt advanced the release clock; review/activation use that same time.
  release.review(proposal.asset,{receipts,at:100});release.activate(proposal.asset,100);
  const approved=await guarded.execute(scope,tasks[0]);assert.equal(approved.status,"SHADOW_RESULT");
  assert.equal(verifyProof(approved.proof,{publicKey:keys.publicKey,now:100,capability:tasks[0].capability,scopeDigest:scopeKey(scope),input:tasks[0].input,result:approved.result,dependencies:guarded.dependencies(tasks[0].capability),releaseAsset:proposal.asset}).verified,true);
  release.revoke(proposal.asset,100);assert.equal((await guarded.execute(scope,tasks[0])).reason,"RELEASE_DENIED");
  const loadMatrix=new ApexMatrix({vault,authorize:()=>scope,privateKey:keys.privateKey,clock:()=>100,maxComputations:16});
  const isolation=await qualifyIsolation(loadMatrix);
  const knowledge=compress([{id:"a",scope:"fixture",claim:"complete",value:true,source:"one",revision:1,revoked:false},{id:"b",scope:"fixture",claim:"complete",value:true,source:"two",revision:1,revoked:false},{id:"c",scope:"fixture",claim:"complete",value:false,source:"three",revision:1,revoked:false}]);
  const regression=radar({cases:100,falseAccepts:10,missedTrue:5,mismatches:0},{cases:100,falseAccepts:2,missedTrue:6,mismatches:0});assert.equal(regression.status,"HOLD");
  const gain=informationGain({priorPositive:50,priorNegative:50,partitions:[{positive:40,negative:10},{positive:10,negative:40}],costUnits:4});
  return {format:1,mode:"synthetic-apex-qualification",productionAuthority:false,capabilities:describe(),jobs:first.map((r,i)=>({job:r.job,input:tasks[i].input,result:r.result,proof:r.proof,receipt:r.receipt,resources:r.resources})),twin,isolation,science:{knowledge,regression,gain},release:{proposal,receipts,reviewPublicKeys:reviewKeys.map((k,i)=>({id:"reviewer-"+i,pem:k.publicKey.export({type:"spki",format:"pem"})})),history:release.status(100).history,revocationVerified:true,guardedProof:approved.proof,productionPromotion:false},publicKey:keys.publicKey.export({type:"spki",format:"pem"}),scope,metrics,dependentRecomputation:third.filter(x=>!x.reused).map(x=>x.job),notes:"Independent replay of fixed trusted code; ephemeral signer, not independently administered production authority."};
 }finally{fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("APEX: "+r.capabilities.length+" capabilities; "+r.jobs.length+" signed/replayed outputs; "+r.metrics.computed+" computations, "+r.metrics.reused+" cache reuses; changed dependency recomputed "+r.dependentRecomputation.join(",")+"; "+r.twin.checks+" avatar checks; concurrent kernel commits "+r.isolation.committed+"; signed release gate and revocation verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
