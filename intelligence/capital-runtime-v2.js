"use strict";
const {CapitalRegistry}=require("./capital-registry"),{ScientificVault}=require("./scientific-vault"),{compileFused,qualifyFusion}=require("./fusion"),N=require("./neshama");
const {scope,scopeKey,id,integer,digest,strict}=require("./scope");
const {performance}=require("node:perf_hooks"),{allocateBatch}=require("./capital-allocator");
class CapitalRuntime{
 #registry;#vault;#evidence;#authorize;#clock;#last=0;#budget;#metrics={released:0,abstained:0,dispatches:0};
 constructor({registry,vault,evidence,authorize,clock=()=>Date.now(),budget=100}){
  if(!(registry instanceof CapitalRegistry)||!(vault instanceof ScientificVault)||!evidence||typeof evidence.assess!=="function"||typeof authorize!=="function"||typeof clock!=="function"||!integer(budget)||budget<1||budget>10000)throw Error("invalid capital runtime");
  this.#registry=registry;this.#vault=vault;this.#evidence=evidence;this.#authorize=authorize;this.#clock=clock;this.#budget=budget;const persisted=registry.budgetStatus();if(persisted.budget!==null&&persisted.budget!==budget)throw Error("budget policy changed");
 }
 #now(){const t=this.#clock();if(!integer(t)||t<this.#last)throw Error("clock regressed");this.#last=t;return t}
 #scope(raw,action){const s=scope(raw);let actual;try{actual=scope(this.#authorize(s.session,action))}catch{throw Error("scope denied")}if(scopeKey(s)!==scopeKey(actual))throw Error("scope denied");return s}
 propose(requested,{subject,plan,training,holdout,ttlMs=10000,expectedReuses=1024}){
  const s=this.#scope(requested,"propose"),now=this.#now();
  if(!id(subject)||!integer(ttlMs)||ttlMs<1||ttlMs>60000||!Array.isArray(training)||training.length<32||training.length>4096||!Array.isArray(holdout)||holdout.length<512||holdout.length>4096)throw Error("invalid proposal");
  const train=training.map(N.input),test=holdout.map(N.input),seen=new Set(train.map(digest));if(test.some(x=>seen.has(digest(x))))throw Error("corpus leakage");
  const proof=this.#evidence.assess(s,{subject,claim:"complete",asOf:now});if(proof.status!=="SUPPORTED")throw Error("evidence insufficient");
  const corpus=this.#vault.put("corpus",{training:train,holdout:test}),compiled=compileFused(plan),qualification=qualifyFusion(plan,test,{expectedReuses});
  const expiresAt=now+ttlMs;if(!integer(expiresAt))throw Error("expiry overflow");
  const binding={tenant:s.tenant,actor:s.actor,session:s.session,permissionEpoch:s.permissionEpoch,subject,dependencyEpoch:proof.epoch,qualifiedAt:now,expiresAt};
  const experiment={binding,plan:structuredClone(plan),corpus,qualification};
  const report=this.#vault.put("experiment",experiment),asset=digest({report,version:compiled.version});
  // Registry uses integer microseconds as the measured conservative net value
  // in this V2 path. No positive modeled work-unit substitution.
  const netUnits=Math.floor(qualification.performance.conservativeNetMs*1000);
  if(!Number.isSafeInteger(netUnits))throw Error("net value overflow");
  const eligible=qualification.mismatches===0&&netUnits>0&&qualification.performance.eligibleForPerformanceReview;
  this.#registry.register({asset,at:now,author:s.actor,planDigest:compiled.version,dependencyEpoch:proof.epoch,expiresAt});
  this.#registry.qualify({asset,at:now,report,corpus,cases:qualification.cases,mismatches:qualification.mismatches,netUnits:eligible?netUnits:Math.min(netUnits,0),eligible});
  return {asset,report,eligible,qualification,productionPromotion:false};
 }
 execute(requested,{asset,subject,traceId,raw}){
  const s=this.#scope(requested,"execute"),now=this.#now();
  if(!id(subject)||!id(traceId))throw Error("invalid execution");
  const deny=reason=>{this.#metrics.abstained++;return {status:"ABSTAIN",reason,productionAuthority:false}};
  const found=this.#registry.lookup(asset);if(!found||!found.experiment)return deny("UNQUALIFIED");
  const item=this.#vault.get(found.asset.report);if(item.kind!=="experiment")throw Error("wrong experiment kind");
  const ex=item.data,b=ex.binding;
  if(b.tenant!==s.tenant||b.actor!==s.actor||b.session!==s.session||b.permissionEpoch!==s.permissionEpoch||b.subject!==subject)return deny("SCOPE_CHANGED");
  if(b.dependencyEpoch!==found.asset.dependencyEpoch||b.expiresAt!==found.asset.expiresAt||b.actor!==found.asset.author||ex.qualification.cases!==found.experiment.cases||ex.qualification.mismatches!==found.experiment.mismatches||ex.corpus!==found.experiment.corpus||this.#vault.get(ex.corpus).kind!=="corpus"||digest({report:found.asset.report,version:ex.qualification.version})!==asset)throw Error("experiment binding mismatch");
  const proof=this.#evidence.assess(s,{subject,claim:"complete",asOf:now});
  const posture=this.#registry.posture(asset,{now,dependencyEpoch:proof.epoch});
  if(posture!=="SHADOW_APPROVED"||proof.status!=="SUPPORTED")return deny("CAPITAL_OR_EVIDENCE_INVALID");
  if(!ex.qualification.performance.eligibleForPerformanceReview||ex.qualification.mismatches!==0||found.experiment.netUnits<=0)return deny("NO_PROVEN_BENEFIT");
  const key=digest({asset,traceId});
  const compiled=compileFused(ex.plan);if(compiled.version!==found.asset.planDigest||compiled.version!==ex.qualification.version)throw Error("plan binding mismatch");
  const x=N.input(raw),units=compiled.referenceDispatches+1;
  // Reserve the maximum number of local dispatches before executing.
  const reservation=this.#registry.reserve({asset,at:now,trace:key,units,budget:this.#budget,dependencyEpoch:proof.epoch});
  if(reservation.status!=="RESERVED")return deny(reservation.status);
  const start=performance.now(),a=compiled.reference(x),result=compiled.execute(x),latencyMs=performance.now()-start,correct=digest(a.outputs)===digest(result.outputs);
  const receipt=this.#vault.put("receipt",{asset,traceId:key,at:now,correct,latencyMs,referenceDigest:digest(a.outputs),candidateDigest:digest(result.outputs)});
  // Scope and evidence must still be current before the durable result settlement.
  const finished=this.#now(),latest=this.#evidence.assess(this.#scope(requested,"execute"),{subject,claim:"complete",asOf:finished});
  if(this.#registry.posture(asset,{now:finished,dependencyEpoch:latest.epoch})!=="SHADOW_APPROVED"||latest.status!=="SUPPORTED")return deny("EVIDENCE_CHANGED_DURING_EXECUTION");
  this.#registry.settle({asset,at:finished,trace:key,receipt,correct});
  if(!correct)return deny("QUARANTINED");
  this.#metrics.released++;this.#metrics.dispatches+=result.dispatches+a.dispatches;
  return {status:"SHADOW_RESULT",outputs:result.outputs,productionAuthority:false};
 }
 executeBatch(requested,jobs){
  const s=this.#scope(requested,"execute"),now=this.#now();
  if(!Array.isArray(jobs)||jobs.length>32)throw Error("invalid batch");
  const byId=new Map(),offers=[];
  for(const job of jobs){
   if(!strict(job,["asset","subject","traceId","raw"])||!id(job.subject)||!id(job.traceId)||byId.has(job.traceId))throw Error("invalid batch job");
   N.input(job.raw);byId.set(job.traceId,job);
   const found=this.#registry.lookup(job.asset);
   let units=1,benefitMicros=0,eligible=false;
   if(found?.asset.status==="SHADOW_APPROVED"&&found.experiment){
    const ex=this.#vault.get(found.asset.report);
    if(ex.kind!=="experiment")throw Error("wrong experiment kind");
    const b=ex.data.binding,p=ex.data.qualification.performance;
    if(b.tenant===s.tenant&&b.actor===s.actor&&b.session===s.session&&b.permissionEpoch===s.permissionEpoch&&b.subject===job.subject){
     const proof=this.#evidence.assess(s,{subject:job.subject,claim:"complete",asOf:now});
     const posture=this.#registry.posture(job.asset,{now,dependencyEpoch:proof.epoch});
     if(posture==="SHADOW_APPROVED"&&proof.status==="SUPPORTED"&&p.eligibleForPerformanceReview&&ex.data.qualification.mismatches===0&&found.experiment.netUnits>0){
      units=compileFused(ex.data.plan).referenceDispatches+1;
      if(integer(p.expectedReuses)&&p.expectedReuses>0&&Number.isFinite(p.conservativeNetMs)){
       benefitMicros=Math.min(1000000,Math.max(0,Math.floor(p.conservativeNetMs*1000/p.expectedReuses)));
       eligible=benefitMicros>0;
      }
     }
    }
   }
   offers.push({id:job.traceId,units,benefitMicros,eligible});
  }
  const allocation=allocateBatch(offers,this.#budget-this.#registry.budgetStatus().spent);
  // Every selected job traverses the full execution gate again; allocation
  // alone is not authority. Failed selections do not bypass the budget.
  const results=allocation.selected.map(k=>({traceId:k,result:this.execute(s,byId.get(k))}));
  return {allocation,results,productionAuthority:false};
 }
 metrics(){return {...this.#metrics,remainingBudget:this.#budget-this.#registry.budgetStatus().spent,unsettled:this.#registry.budgetStatus().unsettled,productionAuthority:false}}
}
module.exports={CapitalRuntime};
