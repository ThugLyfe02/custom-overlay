"use strict";
const assert=require("node:assert/strict"),{verifyPackage}=require("../apex/mission-verify"),{verifySeal}=require("../apex/recovery-seal"),{qualify:disclosureQualify}=require("../apex/disclosure-model"),{verifyDraft}=require("../observatory/hud-model");
const {canonicalDigest}=require("../apex/proof");
const count=n=>Number.isSafeInteger(n)&&n>=0;
function recoveryEvidence(r){
 assert.equal(r.mode,"synthetic-coordinated-recovery");assert.equal(r.productionAuthority,false);assert.equal(r.signal,"SIGKILL");
 const policy={publicKey:r.publicKey,stream:"fixture-installation",now:100,maxAgeMs:0};
 const before=verifySeal(r.before,policy),floors=Object.fromEntries(Object.entries(before.anchors).map(([k,v])=>[k,v.sequence]));
 const after=verifySeal(r.after,{...policy,minSequences:floors});
 assert.equal(before.interrupted.length,0);assert.equal(after.interrupted.length,1);
 assert.equal(r.interrupted,after.interrupted.length);assert.equal(after.anchors.control.sequence,before.anchors.control.sequence+1);assert.equal(after.anchors.flight.sequence,before.anchors.flight.sequence+1);
 assert.notEqual(after.anchors.control.head,before.anchors.control.head);assert.notEqual(after.anchors.flight.head,before.anchors.flight.head);assert.deepEqual(after.anchors.release,before.anchors.release);
 assert.ok(count(r.spentBefore));assert.equal(r.spentAfter,r.spentBefore+1);
 for(const k of ["oldSealDenied","recoveryGateVerified","duplicateDenied","settledRecallVerified"])assert.equal(r[k],true);
 return {interrupted:after.interrupted.length,chargedBefore:r.spentBefore,chargedAfter:r.spentAfter,signedSeals:2};
}
function computeEvidence(r){
 assert.equal(r.mode,"synthetic-apex-single-flight");assert.equal(r.productionAuthority,false);assert.equal(r.metrics.productionAuthority,false);
 for(const v of [r.requests,r.bursts,r.metrics.computed,r.metrics.coalesced,r.metrics.remainingComputations,r.metrics.usedComputations])assert.ok(count(v));
 assert.equal(r.requests,r.bursts*3);assert.equal(r.metrics.computed,r.bursts);assert.equal(r.metrics.coalesced,r.bursts*2);assert.equal(r.metrics.usedComputations,r.metrics.computed);assert.equal(r.metrics.remainingComputations,0);assert.equal(r.avoidedColdDispatches,r.metrics.coalesced);
 assert.ok(Array.isArray(r.elapsedMs)&&r.elapsedMs.length===r.bursts&&r.elapsedMs.every(x=>Number.isFinite(x)&&x>=0));
 return {requests:r.requests,cold:r.metrics.computed,coalesced:r.metrics.coalesced};
}
function inspect({convergence,recovery,disclosure,singleFlight,canonical},{missionPins=null}={}){
 const mission=verifyPackage(convergence,{pins:missionPins}),crash=recoveryEvidence(recovery),compute=computeEvidence(singleFlight),expected=disclosureQualify();
 assert.equal(canonicalDigest(disclosure),canonicalDigest(expected),"disclosure model replay mismatch");
 assert.equal(expected.reference.counterexamples.length,0);assert.ok(expected.mutants.every(x=>x.killed));
 assert.ok(canonical?.qualification&&typeof canonical.qualification.performance?.eligibleForPerformanceReview==="boolean");
 const fusion=require("./fusion-review").replayFusion(canonical);
 const q=canonical.qualification;assert.ok(count(q.cases)&&count(q.mismatches)&&Number.isFinite(q.observedNetMs));assert.equal(canonical.productionPromotion,false);
 const claims=[
 {id:"mission-evidence",title:"Mission evidence integrity",status:"REPLAY_VERIFIED",metric:(mission.dossiers+mission.recoveredDossiers)+" dossiers / "+(mission.receipts+mission.recoveredReceipts)+" pod receipts",boundary:"Exact synthetic inputs, signatures and outputs independently recomputed; fixture trust keys."},
 {id:"publication",title:"Coordinated publication",status:"REPLAY_VERIFIED",metric:mission.publications+" publication markers",boundary:"Local journal replay, not distributed ACID."},
 {id:"disclosure",title:"Disclosure policy model",status:"REPLAY_VERIFIED",metric:expected.reference.checks+" transitions / "+expected.mutants.filter(x=>x.killed).length+" mutants rejected",boundary:"Finite abstract state model, not production identity verification."},
 {id:"recovery",title:"Interrupted execution recovery",status:"SIGNED_REPORT_CHECKED",metric:crash.signedSeals+" seals / "+crash.interrupted+" interrupted mission",boundary:"Recovery seal signatures and anchor changes checked; process death observed by original fixture, not rerun by verifier."},
 {id:"compute",title:"Concurrent workload reuse",status:"REPORT_RECONCILED",metric:compute.requests+" requests / "+compute.cold+" cold pods",boundary:"Counts reconciled; original execution not rerun; no baseline timing or financial claim."},
 {id:"optimization",title:"Measured optimization gate",status:fusion.eligible?"REVIEW_ELIGIBLE":"HOLD",metric:q.observedNetMs.toFixed(3)+" ms observed net",boundary:"All "+fusion.cases+" held-out outputs and economics formula replayed; timing samples reported, not independently reproduced. No production promotion."}
 ];
 const blocked=["Production identity and authorization integration","Independently administered production key custody","Distributed persistence and recovery","Representative operational datasets and workload validation","Formal security accreditation or authorization"];
 return {format:1,mode:"synthetic-assurance-review",claims,blocked,productionAuthority:false,accreditation:false};
}
async function inspectCapsule(data,options){
 const report=inspect(data,options),draft=await verifyDraft(data.hudDraft);
 assert.equal(data.browser.mode,"synthetic-local-real-chrome");assert.equal(data.browser.productionAuthority,false);assert.ok(Array.isArray(data.browser.checks)&&data.browser.checks.includes("exact exported Blob and local worker import replay"));
 report.claims.push({id:"hud",title:"Portable scenario evidence",status:"REPLAY_VERIFIED",metric:draft.branches+" browser-exported branch(es)",boundary:"Exact numerical replay of exported draft; browser report records original interactions."});
 return report;
}
module.exports={inspect,inspectCapsule,recoveryEvidence,computeEvidence};
