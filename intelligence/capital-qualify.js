"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto"),{performance}=require("node:perf_hooks");
const {qualify:qualifyTwin}=require("./cognitive-twin"),{measure}=require("./capital-economics");
const {CapitalRegistry}=require("./capital-registry"),{Tribunal,signReview}=require("./tribunal"),C=require("./capital-science"),S=require("./synapse"),N=require("./neshama"),{digest}=require("./scope");
function qualify(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),"mav-capital-"));let registry;
 try{
  const rows=N.fixtures(20261207,1024),start=performance.now(),consolidation=C.consolidate([S.example(),S.example()],rows),qualificationMs=performance.now()-start;
  assert.equal(consolidation.mismatches,0);assert.equal(consolidation.baselineDispatches-consolidation.candidateDispatches,4096);
  const asset=digest({plan:consolidation.planDigest,corpus:consolidation.corpusDigest}),report=digest(consolidation);
  const negativeAsset=digest("negative-dividend"),negativeReport=digest("negative-dividend-report");
  const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")],tribunal=new Tribunal({reviewers:keys.map((k,i)=>({id:"reviewer-"+i,publicKey:k.publicKey}))});
  registry=new CapitalRegistry(directory,{tribunal});
  registry.register({asset,at:1,author:"fixture-author",planDigest:consolidation.planDigest,dependencyEpoch:1,expiresAt:100});
  // Explicit synthetic work-unit model, NOT elapsed-time savings.
  const avoided=consolidation.baselineDispatches-consolidation.candidateDispatches,qualificationUnits=1024,netUnits=avoided-qualificationUnits;
  registry.qualify({asset,at:2,report,corpus:consolidation.corpusDigest,cases:consolidation.cases,mismatches:consolidation.mismatches,netUnits,eligible:true});
  registry.register({asset:negativeAsset,at:3,author:"fixture-author",planDigest:digest("negative-plan"),dependencyEpoch:1,expiresAt:100});
  registry.qualify({asset:negativeAsset,at:4,report:negativeReport,corpus:digest("negative-fixture"),cases:64,mismatches:0,netUnits:-32,eligible:false});
  const receipts=keys.map((k,i)=>signReview({format:1,asset,report,author:"fixture-author",reviewer:"reviewer-"+i,decision:"SHADOW_ONLY",issuedAt:5,expiresAt:80},k.privateKey));
  assert.equal(registry.review(asset,{receipts:receipts.slice(0,1),at:10}).status,"INSUFFICIENT_REVIEW");
  const review=registry.review(asset,{receipts,at:10});assert.equal(review.status,"SHADOW_APPROVED");
  const anchor=registry.report();registry.close();registry=null;
  registry=new CapitalRegistry(directory,{expectedAnchor:anchor,tribunal});assert.equal(registry.report().head,anchor.head);
  assert.equal(registry.posture(asset,{now:20,dependencyEpoch:1}),"SHADOW_APPROVED");assert.equal(registry.posture(asset,{now:21,dependencyEpoch:2}),"EXPIRED");assert.equal(registry.posture(asset,{now:22,dependencyEpoch:1}),"EXPIRED");
  const transfer=C.transfer(C.frozenScenarios()),decay=[0,10,50,100,200].map(now=>({now,...C.depreciation({observedAt:0,now,halfLifeMs:100,successes:1000,samples:1000})}));
  const allocation=C.allocate([{id:"qualified",critical:false,valueUnits:4096,costUnits:512,qualificationUnits:1024,valid:true},{id:"negative",critical:false,valueUnits:10,costUnits:20,qualificationUnits:5,valid:true},{id:"unreviewed",critical:true,valueUnits:9999,costUnits:1,qualificationUnits:1,valid:false}],{budget:2000});
  assert.deepEqual(allocation.accepted,["qualified"]);
  const economics=measure([S.example(),S.example()],rows,{qualificationMs,expectedReuses:1024});assert.equal(economics.mismatches,0);
  const twin=qualifyTwin();assert.equal(twin.unsafeDeterministicRoutes,0);assert.ok(Object.values(twin.regimes).every(x=>x.mismatches===0));
  return {format:1,mode:"synthetic-capital",productionPromotion:false,consolidation,qualificationMs,workUnitModel:{avoided,qualificationUnits,netUnits,notes:"Assigned local work-unit model, not measured monetary or latency benefit."},transfer,decay,allocation,review,twin,economics,registry:registry.report(),recoveryVerified:true,notes:"Synthetic local records and ephemeral review keys. No live authorization, financial value, or external execution."};
 }finally{registry?.close();fs.rmSync(directory,{recursive:true,force:true})}
}
if(require.main===module){const r=qualify();console.error("CAPITAL: "+r.consolidation.cases+" equivalent compositions; "+r.workUnitModel.avoided+" local dispatches avoided; "+r.review.reviewers.length+" signed reviewers; durable replay and terminal invalidation verified; transfer false accepts "+r.transfer.baseline.falseAccepts+" -> "+r.transfer.transfer.falseAccepts+"; twin "+r.twin.count+" scenarios, "+r.twin.unsafeDeterministicRoutes+" unsafe deterministic routes; measured net ms "+r.economics.observedNetMs.toFixed(3)+"; performance review "+r.economics.eligibleForPerformanceReview);console.log(JSON.stringify(r,null,2))}
module.exports={qualify};
