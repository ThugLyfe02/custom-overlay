"use strict";
const {performance}=require("node:perf_hooks"),{id,integer,strict,digest,scope,scopeKey}=require("./scope"),{input,compileSkill}=require("./neshama");
const INTENTS=Object.freeze(["readiness","evidence-gaps","freshness"]);
const FITTED=new WeakSet();
const CONTEXTS=new Set(["map-opened","deal-opened","review-opened","dashboard-opened"]);
function transition(x){
 if(!strict(x,["id","context","intent"])||!id(x.id)||!CONTEXTS.has(x.context)||!INTENTS.includes(x.intent))throw Error("invalid coarse workflow transition");
 return {id:x.id,context:x.context,intent:x.intent};
}
function wilson(success,n){if(!n)return 0;const z=1.96,p=success/n,z2=z*z;return (p+z2/(2*n)-z*Math.sqrt(p*(1-p)/n+z2/(4*n*n)))/(1+z2/n)}
function fit(training,holdout,{minSamples=50,threshold=.85}={}){
 if(!Array.isArray(training)||!Array.isArray(holdout)||training.length<1||holdout.length<1||training.length>20000||holdout.length>20000||!integer(minSamples)||minSamples<50||typeof threshold!=="number"||!Number.isFinite(threshold)||threshold<.85||threshold>1)throw Error("invalid calibration budget");
 const train=training.map(transition),test=holdout.map(transition),ids=new Set();
 for(const x of [...train,...test]){if(ids.has(x.id))throw Error("duplicate or leaked transition");ids.add(x.id)}
 const result={};
 for(const context of CONTEXTS){
  const counts=Object.fromEntries(INTENTS.map(i=>[i,0])),rows=train.filter(x=>x.context===context);
  for(const x of rows)counts[x.intent]++;
  const ranked=INTENTS.slice().sort((a,b)=>counts[b]-counts[a]||a.localeCompare(b));
  const checks=test.filter(x=>x.context===context);
  const predictions=ranked.map((intent,index)=>{const successes=checks.filter(x=>x.intent===intent).length,lower=wilson(successes,checks.length);return {intent,trainingCount:counts[intent],samples:checks.length,successes,empiricalPrecision:checks.length?successes/checks.length:null,lower95:lower,eligible:index===0&&counts[intent]>0&&checks.length>=minSamples&&lower>=threshold}});
  result[context]=predictions;
 }
 // Only calibrated single-next-intent predictions are eligible; cannot honestly
 // assign >85% probability to three mutually exclusive outcomes.
 const model=Object.freeze({version:digest({train,test,minSamples,threshold}),threshold,minSamples,predict(context){if(!CONTEXTS.has(context))throw Error("unknown workflow context");return structuredClone(result[context].filter(x=>x.eligible).slice(0,3))},report(){return structuredClone(result)}});
 FITTED.add(model);return model;
}
function fitSequence(training,holdout,{minSamples=50,threshold=.85}={}){
 if(!Array.isArray(training)||!Array.isArray(holdout)||training.length<1||holdout.length<1||training.length>20000||holdout.length>20000||!integer(minSamples)||minSamples<50||!Number.isFinite(threshold)||threshold<.85||threshold>1)throw Error("invalid sequence calibration budget");
 const normalize=x=>{
  if(!strict(x,["id","context","intents"])||!id(x.id)||!CONTEXTS.has(x.context)||!Array.isArray(x.intents)||x.intents.length!==3||x.intents.some(v=>!INTENTS.includes(v)))throw Error("invalid coarse sequence");
  return {id:x.id,context:x.context,intents:[...x.intents]};
 };
 const train=training.map(normalize),test=holdout.map(normalize),ids=new Set(),result={};
 for(const x of [...train,...test]){if(ids.has(x.id))throw Error("duplicate or leaked sequence");ids.add(x.id)}
 for(const context of CONTEXTS){
  const rows=train.filter(x=>x.context===context),checks=test.filter(x=>x.context===context),counts=new Map();
  for(const x of rows){const k=JSON.stringify(x.intents);counts.set(k,(counts.get(k)??0)+1)}
  const chosen=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  if(!chosen){result[context]=[];continue}
  const intents=JSON.parse(chosen[0]);let prefixEligible=true;const seen=new Set();
  result[context]=intents.map((intent,i)=>{
   const horizon=i+1,successes=checks.filter(x=>intents.slice(0,horizon).every((v,j)=>x.intents[j]===v)).length,lower95=wilson(successes,checks.length);
   prefixEligible=prefixEligible&&checks.length>=minSamples&&lower95>=threshold;
   // Repeated intents need no duplicate work. A prefix may be qualified without
   // offering a second copy of the same pure snapshot computation.
   const eligible=prefixEligible&&!seen.has(intent);seen.add(intent);
   return {horizon,intent,trainingCount:chosen[1],samples:checks.length,successes,empiricalPrecision:checks.length?successes/checks.length:null,lower95,prefixQualified:prefixEligible,eligible};
  });
 }
 const model=Object.freeze({version:digest({kind:"sequence-v1",train,test,minSamples,threshold}),threshold,minSamples,predict(context){if(!CONTEXTS.has(context))throw Error("unknown workflow context");return structuredClone(result[context].filter(x=>x.eligible).slice(0,3))},report(){return structuredClone(result)}});
 FITTED.add(model);return model;
}
const SKILL_VERSION=compileSkill("fused-v1").version;
function pure(intent,raw){
 const x=input(raw),r=compileSkill("fused-v1").execute(x).result;
 if(intent==="readiness")return r;
 if(intent==="evidence-gaps")return {reasons:r.reasons,productionAuthority:false};
 if(intent==="freshness")return {fresh:x.sourceVersion>0&&x.observedAt<=x.asOf&&x.asOf-x.observedAt<=x.maxAgeMs,productionAuthority:false};
 throw Error("unknown shadow intent");
}
class Phantom{
 #model;#currentScope;#epoch;#cache=new Map();#max;#ttl;#clock;#last=0;#budget;#counts={prepared:0,hits:0,misses:0,invalidations:0,abstentions:0,budgetRejected:0};
 constructor({model,currentScope,graphEpoch,maxEntries=64,ttlMs=2000,maxComputations=256,clock=()=>performance.now()}){
  if(!FITTED.has(model)||typeof currentScope!=="function"||typeof graphEpoch!=="function"||!integer(maxEntries)||maxEntries<1||maxEntries>512||!integer(ttlMs)||ttlMs<1||ttlMs>10000||!integer(maxComputations)||maxComputations<1||maxComputations>4096||typeof clock!=="function")throw Error("invalid shadow configuration");
  this.#model=model;this.#currentScope=currentScope;this.#epoch=graphEpoch;this.#max=maxEntries;this.#ttl=ttlMs;this.#clock=clock;this.#budget=maxComputations;
 }
 #now(){const now=this.#clock();if(!Number.isFinite(now)||now<0||now<this.#last)throw Error("invalid monotonic clock");this.#last=now;return now}
 #trusted(requested){
  const s=scope(requested);let actual;
  try{actual=scope(this.#currentScope(s.session))}catch{return null}
  return s.optIn&&actual.optIn&&scopeKey(s)===scopeKey(actual)?actual:null;
 }
 #key(s,intent,x,epoch){return digest({scope:scopeKey(s),intent,input:digest(x),epoch,model:this.#model.version,skill:SKILL_VERSION})}
 #sweep(now){for(const [k,v] of this.#cache)if(v.expires<=now){this.#cache.delete(k);this.#counts.invalidations++}}
 prepare(requested,{context,raw}){
  const s=this.#trusted(requested);if(!s){this.#counts.abstentions++;return {status:"CONSENT_OR_SCOPE_DENIED",prepared:[]}}
  const x=input(raw),now=this.#now(),epoch=this.#epoch(s);if(!integer(epoch))throw Error("invalid graph epoch");
  this.#sweep(now);const predictions=this.#model.predict(context),prepared=[];
  for(const p of predictions){
   if(!INTENTS.includes(p.intent)||!integer(p.samples)||p.samples<50||!Number.isFinite(p.lower95)||p.lower95<.85||p.lower95>1)continue;
   const key=this.#key(s,p.intent,x,epoch);
   if(this.#cache.has(key)){prepared.push(p.intent);continue}
   if(this.#budget===0||this.#cache.size>=this.#max){this.#counts.budgetRejected++;continue}
   this.#budget--;const result=pure(p.intent,x);
   this.#cache.set(key,{session:s.session,scope:scopeKey(s),epoch,expires:now+this.#ttl,result});this.#counts.prepared++;prepared.push(p.intent);
  }
  if(!prepared.length)this.#counts.abstentions++;
  return {status:prepared.length?"SHADOW_READY":"ABSTAIN",prepared,productionAuthority:false};
 }
 trigger(requested,{intent,raw}){
  if(!INTENTS.includes(intent))throw Error("unknown intent");
  const s=this.#trusted(requested);if(!s){this.purgeSession(scope(requested).session);this.#counts.misses++;return {status:"DENIED",productionAuthority:false}}
  const now=this.#now(),x=input(raw),epoch=this.#epoch(s);if(!integer(epoch))throw Error("invalid graph epoch");this.#sweep(now);
  const key=this.#key(s,intent,x,epoch),entry=this.#cache.get(key);
  for(const [k,v] of this.#cache)if(v.session===s.session&&(v.scope!==scopeKey(s)||v.epoch!==epoch)){this.#cache.delete(k);this.#counts.invalidations++}
  if(!entry){this.#counts.misses++;return {status:"MISS",productionAuthority:false}}
  this.#cache.delete(key);this.#counts.hits++;return {status:"HIT",result:structuredClone(entry.result),productionAuthority:false};
 }
 purgeSession(session){if(!id(session))throw Error("invalid session");for(const [k,v] of this.#cache)if(v.session===session){this.#cache.delete(k);this.#counts.invalidations++}}
 metrics(){return {...this.#counts,cached:this.#cache.size,remainingComputations:this.#budget,productionAuthority:false}}
}
module.exports={fit,fitSequence,wilson,Phantom};
