"use strict";
const {performance}=require("node:perf_hooks");
const N=require("./neshama"),S=require("./synapse"),{SkillLifecycle,Dividend}=require("./lifecycle");
const {id,integer,strict,digest,scope,scopeKey}=require("./scope");
// This gate is local and synthetic. Trusted adapters must supply verified identity,
// independent review, and source authorization. No capability to invoke external tools.
class CognitiveRuntime{
 #store;#authorize;#review;#clock;#last=0;#skills=new Map();#proposals=new Map();#life=new SkillLifecycle();#dividend=new Dividend();#audit=[];#limit;
 constructor({evidence,authorize,review,clock=()=>Date.now(),maxSkills=16}){
  if(!evidence||typeof evidence.assess!=="function"||typeof authorize!=="function"||typeof review!=="function"||typeof clock!=="function"||!integer(maxSkills)||maxSkills<1||maxSkills>32)throw Error("invalid cognitive runtime boundary");
  this.#store=evidence;this.#authorize=authorize;this.#review=review;this.#clock=clock;this.#limit=maxSkills;
 }
 #time(){const n=this.#clock();if(!integer(n)||n<this.#last)throw Error("cognitive clock regressed");this.#last=n;return n}
 #scope(requested,action){const s=scope(requested);let actual;try{actual=scope(this.#authorize(s.session,action))}catch{throw Error("scope denied")}if(scopeKey(s)!==scopeKey(actual))throw Error("scope denied");return actual}
 #record(x){if(this.#audit.length>=4096)throw Error("audit capacity; export required");this.#audit.push(structuredClone(x))}
 propose(requested,{subject,plan,training,holdout,ttlMs=10000}){
  const s=this.#scope(requested,"propose"),now=this.#time();
  if(!id(subject)||!integer(ttlMs)||ttlMs<1||ttlMs>60000||!Array.isArray(training)||training.length<32||training.length>10000||!Array.isArray(holdout)||holdout.length<64||holdout.length>10000)throw Error("invalid composition proposal");
  if(this.#proposals.size>=this.#limit)throw Error("proposal budget");
  const train=training.map(N.input),test=holdout.map(N.input),seen=new Set(train.map(digest));
  if(test.some(x=>seen.has(digest(x))))throw Error("training/holdout leakage");
  const t=performance.now(),compiled=S.compile(plan),report=S.qualify(plan,test),qualificationMs=performance.now()-t;
  const proof=this.#store.assess(s,{subject,claim:"complete",asOf:now});
  if(proof.status!=="SUPPORTED")throw Error("insufficient independent evidence for proposal");
  const binding={tenant:s.tenant,actor:s.actor,permissionEpoch:s.permissionEpoch,subject,dependencyEpoch:proof.epoch,trainingDigest:digest(train),reportDigest:report.reportDigest,qualifiedAt:now,expiresAt:now+ttlMs};
  if(!Number.isSafeInteger(binding.expiresAt))throw Error("expiry overflow");
  const version=digest({plan:compiled.version,binding});
  if(this.#proposals.has(version))throw Error("duplicate proposal");
  this.#record({type:"PROPOSAL",version,reportDigest:report.reportDigest,at:now});
  this.#proposals.set(version,{binding,compiled,report,qualificationMs,charged:false});
  return {version,binding:structuredClone(binding),report:structuredClone(report),productionPromotion:false};
 }
 approve(requested,{version,reportDigest,reviewer}){
  const s=this.#scope(requested,"approve"),now=this.#time(),p=this.#proposals.get(version);
  if(!p||!p.report.eligibleForReview||p.report.reportDigest!==reportDigest||!id(reviewer)||reviewer===s.actor||this.#skills.has(version)||this.#skills.size>=this.#limit)throw Error("candidate not eligible for independent shadow review");
  const b=p.binding;
  if(b.tenant!==s.tenant||b.actor!==s.actor||b.permissionEpoch!==s.permissionEpoch||now>=b.expiresAt||this.#store.epoch(s)!==b.dependencyEpoch)throw Error("proposal stale or scope changed");
  if(this.#review({version,reportDigest,reviewer,tenant:s.tenant,actor:s.actor,decision:"SHADOW_ONLY"})!==true)throw Error("independent review denied");
  // Fixed sample budget. Baseline timing comes from a real matched qualification
  // fixture, not a caller-provided speed target.
  const times=[];
  for(let i=0;i<32;i++){
   const input=N.fixtures(i+1,1)[0],t=performance.now();
   p.compiled.execute(input,{optimized:false});times.push(performance.now()-t);
  }
  const baseline=Math.max(.000001,times.sort((a,b)=>a-b)[15]);
  this.#life.register({version,reportDigest,dependencyEpoch:b.dependencyEpoch,qualifiedAt:now,expiresAt:b.expiresAt,baselineLatencyMs:baseline,reviewer});
  this.#record({type:"SHADOW_APPROVAL",version,reportDigest,reviewer,at:now});
  this.#skills.set(version,p);return {status:"SHADOW_APPROVED",version,productionPromotion:false};
 }
 execute(requested,{version,subject,traceId,raw}){
  const s=this.#scope(requested,"execute"),now=this.#time();
  if(!id(subject)||!id(traceId))throw Error("invalid execution request");
  const x=N.input(raw),p=this.#skills.get(version);
  if(!p)return {status:"ABSTAIN",reason:"UNAPPROVED",productionAuthority:false};
  const b=p.binding;
  if(b.tenant!==s.tenant||b.actor!==s.actor||b.permissionEpoch!==s.permissionEpoch||b.subject!==subject)return {status:"ABSTAIN",reason:"SCOPE_CHANGED",productionAuthority:false};
  const assessment=this.#store.assess(s,{subject,claim:"complete",asOf:now}),status=this.#life.status(version,{now,dependencyEpoch:assessment.epoch});
  const route=S.route({scopeValid:true,dependencyStatus:assessment.status,skillStatus:status==="RETIRED"?"QUARANTINED":status,task:"readiness"});
  if(route.route!=="DETERMINISTIC"){this.#record({type:"ABSTAIN",version,traceId,route,at:now});return {status:"ABSTAIN",reason:route.reason,route:route.route,productionAuthority:false}}
  // Repeated qualification calls are deliberately retained in the shadow lab.
  // No result is released until the reference and candidate agree.
  const a0=performance.now(),a=p.compiled.execute(x,{optimized:false}),aMs=performance.now()-a0,b0=performance.now(),candidate=p.compiled.execute(x),bMs=performance.now()-b0;
  const correct=digest(a.outputs)===digest(candidate.outputs);
  const outcome=this.#life.observe(version,{id:traceId,at:now,correct,latencyMs:bMs,dependencyEpoch:assessment.epoch});
  if(outcome.status==="DUPLICATE")return {status:"ABSTAIN",reason:"DUPLICATE_TRACE",productionAuthority:false};
  const pair=(result,latencyMs)=>({resultDigest:digest(result.outputs),dispatches:result.dispatches,latencyMs,tokens:null,costMicros:null});
  this.#dividend.add({id:digest({version,traceId}),baseline:pair(a,aMs),candidate:pair(candidate,bMs),qualificationMs:p.charged?0:p.qualificationMs,precomputeMs:0});p.charged=true;
  this.#record({type:"SHADOW_EVALUATION",version,traceId,correct,outcome:outcome.status,at:now});
  if(!correct||outcome.status!=="CURRENT")return {status:"ABSTAIN",reason:"QUARANTINED",productionAuthority:false};
  return {status:"SHADOW_RESULT",outputs:candidate.outputs,dispatches:candidate.dispatches,productionAuthority:false};
 }
 report(){return {audit:structuredClone(this.#audit),lifecycle:this.#life.history(),dividend:this.#dividend.report(),productionAuthority:false}}
}
module.exports={CognitiveRuntime};
