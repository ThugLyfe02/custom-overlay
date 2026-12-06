"use strict";
const assert=require("node:assert/strict"),{createHash}=require("node:crypto"),{encode}=require("../intelligence/scientific-vault"),{digest}=require("../intelligence/scope"),{canonicalDigest}=require("../apex/proof"),{compileFused}=require("../intelligence/fusion"),{economics}=require("../intelligence/capital-economics"),N=require("../intelligence/neshama");
const vaultHash=x=>createHash("sha256").update(encode(x)).digest("hex");
function replayFusion(report){
 assert.equal(report.mode,"synthetic-capital-v2");assert.equal(report.productionPromotion,false);
 const {experiment,corpus}=report.scientificEvidence;
 for(const [obj,kind] of [[experiment,"experiment"],[corpus,"corpus"]]){assert.equal(obj.format,1);assert.equal(obj.mode,"synthetic-only");assert.equal(obj.kind,kind)}
 assert.equal(vaultHash(experiment),report.report);assert.equal(vaultHash(corpus),experiment.data.corpus);
 const q=report.qualification,stored=experiment.data.qualification;
 assert.equal(canonicalDigest(q),canonicalDigest(stored),"qualification evidence mismatch");
 assert.equal(q.productionPromotion,false);const f=compileFused(experiment.data.plan);
 assert.equal(f.version,q.version);assert.equal(f.referenceVersion,q.referenceVersion);assert.equal(digest({report:report.report,version:f.version}),report.asset);
 assert.ok(Array.isArray(corpus.data.training)&&corpus.data.training.length>=32&&corpus.data.training.length<=4096);
 assert.ok(Array.isArray(corpus.data.holdout)&&corpus.data.holdout.length>=512&&corpus.data.holdout.length<=4096);
 const train=new Set(corpus.data.training.map(x=>digest(N.input(x)))),holdout=corpus.data.holdout.map(N.input),counterexamples=[];let mismatches=0;
 for(const x of holdout){assert.ok(!train.has(digest(x)),"training holdout leakage");const a=f.reference(x),b=f.execute(x);if(digest(a.outputs)!==digest(b.outputs)){mismatches++;if(counterexamples.length<16)counterexamples.push({input:x,reference:a.outputs,candidate:b.outputs})}}
 assert.equal(q.cases,holdout.length);assert.equal(q.mismatches,mismatches);assert.equal(canonicalDigest(q.counterexamples),canonicalDigest(counterexamples));
 const p=q.performance,expected=economics({deltasMs:q.deltasMs,batchSize:p.batchSize,qualificationMs:p.qualificationMs,expectedReuses:p.expectedReuses,maintenanceMs:p.maintenanceMs,mismatches});
 assert.equal(p.samples*p.batchSize,q.cases);assert.equal(canonicalDigest(p),canonicalDigest(expected),"economics formula mismatch");
 assert.ok(Number.isFinite(q.baselineMs)&&q.baselineMs>=0&&Number.isFinite(q.candidateMs)&&q.candidateMs>=0);
 const delta=q.deltasMs.reduce((a,b)=>a+b,0),sum=q.baselineMs-q.candidateMs;
 assert.ok(Math.abs(delta-sum)<=1e-6*Math.max(1,Math.abs(sum)),"timing totals mismatch");
 assert.equal(q.observedNetMs,sum-p.qualificationMs);
 const eligible=mismatches===0&&Math.floor(p.conservativeNetMs*1000)>0&&p.eligibleForPerformanceReview;
 assert.equal(report.eligible,eligible,"economic eligibility mismatch");
 assert.equal(report.unsignedExecutionBlocked,true);assert.equal(report.vaultRecovered,true);
 return {cases:q.cases,mismatches,eligible,observedNetMs:q.observedNetMs,timingReplay:false,productionAuthority:false};
}
module.exports={replayFusion};
