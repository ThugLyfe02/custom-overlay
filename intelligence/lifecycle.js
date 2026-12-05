"use strict";
const {id,integer,strict,digest}=require("./scope");
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2};
class SkillLifecycle{
 #skills=new Map();#history=[];#limit;#window;#min;#maxRatio;
 constructor({maxSkills=64,window=32,minSamples=8,maxLatencyRatio=1.25}={}){
  if(!integer(maxSkills)||maxSkills<1||maxSkills>128||!integer(window)||window<8||window>256||!integer(minSamples)||minSamples<4||minSamples>window||!Number.isFinite(maxLatencyRatio)||maxLatencyRatio<1||maxLatencyRatio>4)throw Error("invalid lifecycle budget");
  this.#limit=maxSkills;this.#window=window;this.#min=minSamples;this.#maxRatio=maxLatencyRatio;
 }
 #entry(v){const x=this.#skills.get(v);if(!x)throw Error("unknown skill version");return x}
 #record(event){if(this.#history.length>=4096)throw Error("lifecycle history capacity; export required");this.#history.push(structuredClone(event))}
 register({version,reportDigest,dependencyEpoch,qualifiedAt,expiresAt,baselineLatencyMs,reviewer}){
  if(!hash(version)||!hash(reportDigest)||!integer(dependencyEpoch)||!integer(qualifiedAt)||!integer(expiresAt)||expiresAt<=qualifiedAt||typeof baselineLatencyMs!=="number"||!Number.isFinite(baselineLatencyMs)||baselineLatencyMs<=0||!id(reviewer)||this.#skills.has(version)||this.#skills.size>=this.#limit)throw Error("invalid lifecycle registration");
  this.#record({type:"REGISTER",version,reportDigest,reviewer,at:qualifiedAt});
  this.#skills.set(version,{version,reportDigest,dependencyEpoch,qualifiedAt,expiresAt,baselineLatencyMs,reviewer,state:"CURRENT",lastAt:qualifiedAt,seen:new Set(),samples:[]});
 }
 status(version,{now,dependencyEpoch}){
  if(!integer(now)||!integer(dependencyEpoch))throw Error("invalid lifecycle clock");
  const s=this.#entry(version);
  if(now<s.lastAt)throw Error("clock regressed");
  if(s.state!=="CURRENT")return s.state;
  if(now>=s.expiresAt||s.dependencyEpoch!==dependencyEpoch){this.#record({type:"EXPIRE",version,at:now,reason:now>=s.expiresAt?"TTL":"DEPENDENCY_EPOCH"});s.state="EXPIRED";s.lastAt=now;return s.state}
  return "CURRENT";
 }
 observe(version,{id:traceId,at,correct,latencyMs,dependencyEpoch}){
  const s=this.#entry(version);
  if(!id(traceId)||!integer(at)||at<s.lastAt||typeof correct!=="boolean"||typeof latencyMs!=="number"||!Number.isFinite(latencyMs)||latencyMs<0||!integer(dependencyEpoch))throw Error("invalid outcome evidence");
  if(s.seen.has(traceId))return {status:"DUPLICATE"};
  if(s.seen.size>=4096)throw Error("outcome capacity; requalify");
  if(this.status(version,{now:at,dependencyEpoch})!=="CURRENT")return {status:"REQUALIFICATION_REQUIRED"};
  const samples=[...s.samples,{correct,latencyMs}].slice(-this.#window);
  const ratio=samples.length>=this.#min?median(samples.map(x=>x.latencyMs))/s.baselineLatencyMs:null;
  const next=!correct||ratio!==null&&ratio>this.#maxRatio?"QUARANTINED":"CURRENT";
  this.#record({type:"OUTCOME",version,traceId,at,correct,latencyMs,next,ratio});
  s.seen.add(traceId);s.samples=samples;s.lastAt=at;s.state=next;
  return {status:next,ratio,productionAuthority:false};
 }
 retire(version,{at,reason}){
  const s=this.#entry(version);if(!integer(at)||at<s.lastAt||!["REPLACED","REVOKED","UNSAFE"].includes(reason))throw Error("invalid retirement");
  this.#record({type:"RETIRE",version,at,reason});s.state="RETIRED";s.lastAt=at;
 }
 history(){return structuredClone(this.#history)}
}
class Dividend{
 #rows=new Map();#limit;
 constructor(maxPairs=4096){if(!integer(maxPairs)||maxPairs<1||maxPairs>10000)throw Error("invalid dividend budget");this.#limit=maxPairs}
 add(raw){
  if(!strict(raw,["id","baseline","candidate","qualificationMs","precomputeMs"])||!id(raw.id)||!Number.isFinite(raw.qualificationMs)||raw.qualificationMs<0||!Number.isFinite(raw.precomputeMs)||raw.precomputeMs<0)throw Error("invalid matched pair");
  const normalize=x=>{
   if(!strict(x,["resultDigest","dispatches","latencyMs","tokens","costMicros"])||!hash(x.resultDigest)||!integer(x.dispatches)||!Number.isFinite(x.latencyMs)||x.latencyMs<0||x.tokens!==null&&!integer(x.tokens)||x.costMicros!==null&&!integer(x.costMicros))throw Error("invalid measurements");
   return {...x};
  };
  const a=normalize(raw.baseline),b=normalize(raw.candidate),r={id:raw.id,baseline:a,candidate:b,qualificationMs:raw.qualificationMs,precomputeMs:raw.precomputeMs};
  if(this.#rows.has(raw.id)){if(digest(this.#rows.get(raw.id))!==digest(r))throw Error("conflicting measurement");return "DUPLICATE"}
  if(this.#rows.size>=this.#limit)throw Error("dividend capacity");this.#rows.set(raw.id,r);return "RECORDED";
 }
 report(){
  const rows=[...this.#rows.values()],matched=rows.filter(x=>x.baseline.resultDigest===x.candidate.resultDigest),sum=(a,f)=>a.reduce((v,x)=>v+f(x),0);
  const pairedMetric=k=>{const valid=matched.filter(x=>x.baseline[k]!==null&&x.candidate[k]!==null);return {pairs:valid.length,saved:valid.length?sum(valid,x=>x.baseline[k]-x.candidate[k]):null}};
  const gross=sum(matched,x=>x.baseline.latencyMs-x.candidate.latencyMs),overhead=sum(rows,x=>x.qualificationMs+x.precomputeMs);
  return {pairs:rows.length,equivalent:matched.length,nonEquivalent:rows.length-matched.length,dispatchesAvoided:sum(matched,x=>x.baseline.dispatches-x.candidate.dispatches),grossLatencyDeltaMs:gross,measuredOverheadMs:overhead,netLatencyDeltaMs:gross-overhead,tokens:pairedMetric("tokens"),costMicros:pairedMetric("costMicros"),productionAuthority:false,notes:"Matched synthetic observations; negative dividend is retained; non-equivalent outcomes receive no savings credit."};
 }
}
class CounterfactualMemory{
 #rows=new Map();#limit;
 constructor(limit=64){if(!integer(limit)||limit<1||limit>256)throw Error("invalid counterfactual budget");this.#limit=limit}
 record({version,reportDigest,reason,counterexampleDigests}){
  if(!hash(version)||!hash(reportDigest)||!["MISMATCH","REGRESSION","NO_BENEFIT","EXPIRED"].includes(reason)||!Array.isArray(counterexampleDigests)||counterexampleDigests.length>16||counterexampleDigests.some(x=>!hash(x)))throw Error("invalid rejected candidate");
  const row={version,reportDigest,reason,counterexampleDigests:[...new Set(counterexampleDigests)].sort()},key=digest(row);
  if(this.#rows.has(key))return key;
  if(this.#rows.size>=this.#limit)throw Error("counterfactual capacity");
  this.#rows.set(key,row);return key;
 }
 export(){return structuredClone([...this.#rows.values()])}
}
module.exports={SkillLifecycle,Dividend,CounterfactualMemory};
