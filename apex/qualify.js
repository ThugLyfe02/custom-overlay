"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto");
const {ApexMatrix}=require("./matrix"),{verifyProof}=require("./proof"),{jobs}=require("./fixtures"),{describe,run}=require("./capabilities"),{ScientificVault}=require("../intelligence/scientific-vault"),{scopeKey}=require("../intelligence/scope"),{scope}=require("../intelligence/fixtures");
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"apex-qualify-"));
 try{const vault=new ScientificVault(d),keys=generateKeyPairSync("ed25519"),m=new ApexMatrix({vault,authorize:()=>scope,privateKey:keys.privateKey,clock:()=>100,maxComputations:32});
  const tasks=jobs(),first=await m.batch(scope,tasks);assert.ok(first.every(r=>r.status==="SHADOW_RESULT"));
  for(let i=0;i<first.length;i++){const r=first[i],j=tasks[i];assert.deepEqual(r.result,run(j.capability,j.input));assert.equal(verifyProof(r.proof,{publicKey:keys.publicKey,now:100,capability:j.capability,scopeDigest:scopeKey(scope),input:j.input,result:r.result,dependencies:m.dependencies(j.capability)}).verified,true);assert.deepEqual(vault.get(r.receipt).data.result,r.result)}
  const second=await m.batch(scope,tasks);assert.ok(second.every(r=>r.reused));m.advance("market-fixture",2);
  const third=await m.batch(scope,tasks);assert.equal(third.filter(x=>!x.reused).length,1);assert.equal(third.find(x=>!x.reused).job,"stress");
  const metrics=m.metrics();assert.equal(metrics.computed,10);assert.equal(metrics.reused,17);assert.equal(metrics.invalidated,1);
  return {format:1,mode:"synthetic-apex-qualification",productionAuthority:false,capabilities:describe(),jobs:first.map((r,i)=>({job:r.job,input:tasks[i].input,result:r.result,proof:r.proof,receipt:r.receipt,resources:r.resources})),publicKey:keys.publicKey.export({type:"spki",format:"pem"}),scope,metrics,dependentRecomputation:third.filter(x=>!x.reused).map(x=>x.job),notes:"Independent replay of fixed trusted code; ephemeral signer, not independently administered production authority."};
 }finally{fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("APEX: "+r.capabilities.length+" capabilities; "+r.jobs.length+" signed/replayed outputs; "+r.metrics.computed+" computations, "+r.metrics.reused+" cache reuses; changed dependency recomputed "+r.dependentRecomputation.join(","));console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
