"use strict";
const assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),N=require("./neshama"),{Hypergraph}=require("./hypergraph"),{Phantom}=require("./phantom"),F=require("./fixtures"),{digest}=require("./scope"),{fixture:layoutFixture}=require("./layout");
const percentile=xs=>{const a=[...xs].sort((x,y)=>x-y);return {n:a.length,p50Ms:a[Math.ceil(a.length*.5)-1],p99Ms:a[Math.ceil(a.length*.99)-1]}};
async function qualify(){
 const training=N.fixtures(20261204,512),keys=new Set(training.map(digest)),holdout=N.fixtures(20261205,2048).filter(x=>!keys.has(digest(x)));
 const learner=new N.Evaluator({maxQueued:32,maxRecords:4096});
 for(let i=0;i<training.length;i++){const raw=training[i],t=performance.now(),execution=N.staged(raw),latencyMs=performance.now()-t;await learner.submit({traceId:"training-"+i,task:N.TASK,raw,execution,latencyMs})}
 await learner.close();const proposal=learner.proposal();assert.equal(proposal.status,"QUALIFY_CANDIDATE");
 const registry=new N.ShadowSkills(),reports=["fused-v1","omit-visibility","strict-freshness"].map(variant=>registry.register({training,holdout,variant}));assert.equal(reports.filter(x=>x.eligibleForHumanReview).length,1);
 const winner=reports[0];registry.approve(winner.skillVersion,{reviewer:"synthetic-reviewer",decision:"SHADOW_ONLY",reportDigest:winner.reportDigest});
 const evaluator=new N.Evaluator({maxQueued:32,maxRecords:4096}),baseline=[],candidate=[];
 for(let i=0;i<holdout.length;i++){
  const raw=holdout[i];let a,b,ta,tb;
  const old=()=>{const t=performance.now();a=N.staged(raw);ta=performance.now()-t},fused=()=>{const t=performance.now();b=registry.execute(winner.skillVersion,raw);tb=performance.now()-t};
  if(i%2){fused();old()}else{old();fused()}
  baseline.push(ta);candidate.push(tb);
  const grade=await evaluator.submit({traceId:"trace-"+i,task:N.TASK,raw,execution:b,latencyMs:tb});assert.equal(grade.record.correct,true);assert.deepEqual(a.result,b.result);
 }
 await evaluator.close();
 const g=F.populate(new Hypergraph()),before=g.query(F.scope,{seed:"deal",validAt:20,knownAt:20,maxDepth:3}),model=F.calibration();let now=0,actual=F.scope;
 const phantom=new Phantom({model,currentScope:()=>actual,graphEpoch:s=>g.epoch(s),clock:()=>now,maxComputations:256,maxEntries:8,ttlMs:20});
 let hits=0,misses=0;const direct=[],release=[],precompute=[];
 // Synthetic execution path checks, separate from calibration data.
 for(let i=0;i<100;i++){
  const raw={...F.input,asOf:F.input.asOf+i};const t=performance.now(),prepared=phantom.prepare(F.scope,{context:i%5===0?"map-opened":"deal-opened",raw}),prep=performance.now()-t;
  const a=performance.now(),r=phantom.trigger(F.scope,{intent:"readiness",raw}),rel=performance.now()-a;
  const b=performance.now(),cold=registry.execute(winner.skillVersion,raw).result,coldMs=performance.now()-b;
  if(r.status==="HIT"){assert.deepEqual(cold,r.result);direct.push(coldMs);release.push(rel);precompute.push(prep)}
  if(i%5===0){assert.equal(prepared.status,"ABSTAIN");assert.equal(r.status,"MISS");misses++}else{assert.equal(r.status,"HIT");assert.deepEqual(r.result,N.oracle(raw));hits++}now++;
 }
 phantom.prepare(F.scope,{context:"deal-opened",raw:F.input});g.revoke(F.scope,{kind:"node",id:"least-authority",knownAt:30});assert.equal(phantom.trigger(F.scope,{intent:"readiness",raw:F.input}).status,"MISS");
 const horizonGraph=F.populate(new Hypergraph()),sequenceModel=F.sequenceCalibration(),horizon=new Phantom({model:sequenceModel,currentScope:()=>F.scope,graphEpoch:s=>horizonGraph.epoch(s),clock:()=>0,maxComputations:6,maxEntries:3,ttlMs:20});
 const horizonReady=horizon.prepare(F.scope,{context:"deal-opened",raw:F.input});
 assert.deepEqual(horizonReady.prepared,["readiness","evidence-gaps","freshness"]);
 const horizonReceipts=horizonReady.prepared.map(intent=>({intent,status:horizon.trigger(F.scope,{intent,raw:F.input}).status}));
 assert.ok(horizonReceipts.every(x=>x.status==="HIT"));
 horizon.prepare(F.scope,{context:"deal-opened",raw:F.input});horizonGraph.revoke(F.scope,{kind:"node",id:"deal",knownAt:30});
 assert.ok(horizonReady.prepared.every(intent=>horizon.trigger(F.scope,{intent,raw:F.input}).status==="MISS"));
 const layout=layoutFixture();assert.equal(layout.eligibleForPreview,true);
 const after=g.query(F.scope,{seed:"deal",validAt:20,knownAt:20,maxDepth:3});assert.ok(after.edges.every(e=>!e.members.includes("least-authority")));
 return {mode:"synthetic-rsi",productionPromotion:false,neshama:{proposal,training:learner.summary(),reports,evaluation:evaluator.summary(),timing:{baseline:percentile(baseline),fused:percentile(candidate)},notes:"Dispatches are local deterministic stages, not LLM calls. No measured tokens or delight."},hypergraph:{before:{nodes:before.nodes.length,edges:before.edges.length},after:{nodes:after.nodes.length,edges:after.edges.length},relationships:before.edges.map(e=>({id:e.id,relation:e.relation,members:e.members,epistemicRole:e.epistemicRole})),concepts:before.nodes.map(n=>({id:n.id,domain:n.domain,concept:n.concept})),revocationVerified:true,epoch:g.epoch(F.scope)},layout,phantom:{calibration:model.report(),multiHorizon:{calibration:sequenceModel.report(),prepared:horizonReady.prepared,receipts:horizonReceipts,revocationVerified:true},execution:{hits,misses},timing:{direct:percentile(direct),release:percentile(release),precompute:percentile(precompute)},metrics:phantom.metrics(),notes:"Synthetic calibration and fixed pure tasks; not real user intent accuracy or zero latency."}};
}
if(require.main===module)qualify().then(r=>{console.error("RSI: "+r.neshama.evaluation.graded+" independently graded tasks; "+r.neshama.reports.filter(x=>x.eligibleForHumanReview).length+" review-eligible skill; "+r.phantom.execution.hits+" synthetic cache hits; "+r.phantom.execution.misses+" abstention misses; revocation verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
