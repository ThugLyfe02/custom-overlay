"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{ScientificVault}=require("./scientific-vault"),{CapitalRegistry}=require("./capital-registry"),{CapitalRuntime}=require("./capital-runtime-v2"),N=require("./neshama"),S=require("./synapse"),F=require("./fixtures"),{digest}=require("./scope");
function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"capital-v2-"));let registry;
 try{
  const vault=new ScientificVault(d);registry=new CapitalRegistry(d);
  const rt=new CapitalRuntime({registry,vault,evidence:{assess:()=>({status:"SUPPORTED",epoch:1})},authorize:()=>F.scope,clock:()=>20});
  const training=N.fixtures(171,128),keys=new Set(training.map(digest)),holdout=N.fixtures(272,1024).filter(x=>!keys.has(digest(x)));assert.equal(holdout.length,1024);
  const p=rt.propose(F.scope,{subject:"deal",plan:S.example(),training,holdout});
  const before=rt.execute(F.scope,{asset:p.asset,subject:"deal",traceId:"before",raw:F.input});assert.equal(before.status,"ABSTAIN");
  const metrics=rt.metrics(),anchor=registry.report();registry.close();registry=new CapitalRegistry(d,{expectedAnchor:anchor});
  const recovered=new ScientificVault(d).get(p.report),corpus=vault.get(recovered.data.corpus);assert.deepEqual(corpus.data.holdout,holdout);assert.equal(registry.lookup(p.asset).experiment.report,p.report);
  return {mode:"synthetic-capital-v2",productionPromotion:false,asset:p.asset,report:p.report,qualification:p.qualification,eligible:p.eligible,registry:registry.report(),vaultRecovered:true,unsignedExecutionBlocked:true,scientificEvidence:{experiment:recovered,corpus},metrics};
 }finally{registry?.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module){const r=qualify();console.error("CAPITAL V2: "+r.qualification.cases+" fusion cases; "+r.qualification.mismatches+" mismatches; observed net ms "+r.qualification.observedNetMs.toFixed(3)+"; measured gate "+r.eligible+"; complete corpus replay and unsigned execution denial verified");console.log(JSON.stringify(r,null,2))}
module.exports={qualify};
