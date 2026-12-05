"use strict";
const {performance}=require("node:perf_hooks"),{id,integer,strict,digest}=require("./scope");
const FIELDS=["sourceVersion","observedAt","asOf","maxAgeMs","ndaProof","visibilityProof","requiredFields","presentFields","sourceCount"];
const TASK="deal-readiness-v1";
function input(raw){
 if(!strict(raw,FIELDS)||FIELDS.filter(k=>!["ndaProof","visibilityProof"].includes(k)).some(k=>!integer(raw[k]))||typeof raw.ndaProof!=="boolean"||typeof raw.visibilityProof!=="boolean"||raw.requiredFields<1||raw.requiredFields>100||raw.presentFields>raw.requiredFields||raw.sourceCount>100)throw Error("invalid readiness input");
 return Object.fromEntries(FIELDS.map(k=>[k,raw[k]]));
}
const CHECKS=Object.freeze([
 ["NDA_EVIDENCE_MISSING",x=>x.ndaProof],
 ["VISIBILITY_EVIDENCE_MISSING",x=>x.visibilityProof],
 ["UNOBSERVED",x=>x.sourceVersion>0],
 ["FUTURE_EVIDENCE",x=>x.observedAt<=x.asOf],
 ["STALE_EVIDENCE",x=>x.asOf-x.observedAt<=x.maxAgeMs],
 ["INCOMPLETE_FIELDS",x=>x.presentFields===x.requiredFields],
 ["UNCORROBORATED",x=>x.sourceCount>=2]
]);
function output(reasons){return {status:reasons.length?"REVIEW_REQUIRED":"CANDIDATE",reasons,productionAuthority:false}}
function staged(raw){const x=input(raw),reasons=[];for(const [reason,check] of CHECKS){if(!check(x))reasons.push(reason)}return {result:output(reasons),dispatches:CHECKS.length}}
function compileSkill(variant){
 if(!["fused-v1","omit-visibility","strict-freshness"].includes(variant))throw Error("unknown closed skill candidate");
 // Fixed pure function: no generated executable source, network, storage or authorization.
 const execute=raw=>{
  const x=input(raw),reasons=[];
  if(!x.ndaProof)reasons.push("NDA_EVIDENCE_MISSING");
  if(variant!=="omit-visibility"&&!x.visibilityProof)reasons.push("VISIBILITY_EVIDENCE_MISSING");
  if(x.sourceVersion===0)reasons.push("UNOBSERVED");
  if(x.observedAt>x.asOf)reasons.push("FUTURE_EVIDENCE");
  if(variant==="strict-freshness"?x.asOf-x.observedAt>=x.maxAgeMs:x.asOf-x.observedAt>x.maxAgeMs)reasons.push("STALE_EVIDENCE");
  if(x.presentFields<x.requiredFields)reasons.push("INCOMPLETE_FIELDS");
  if(x.sourceCount<2)reasons.push("UNCORROBORATED");
  return {result:output(reasons),dispatches:1};
 };
 return Object.freeze({id:variant,version:digest({task:TASK,variant,contract:1}),execute});
}
// Independent direct specification, does not call the staged or compiled implementation.
function oracle(raw){
 const x=input(raw);
 const conditions=[!x.ndaProof,!x.visibilityProof,x.sourceVersion===0,x.asOf<x.observedAt,x.observedAt<x.asOf-x.maxAgeMs,x.requiredFields!==x.presentFields,x.sourceCount<2];
 const codes=["NDA_EVIDENCE_MISSING","VISIBILITY_EVIDENCE_MISSING","UNOBSERVED","FUTURE_EVIDENCE","STALE_EVIDENCE","INCOMPLETE_FIELDS","UNCORROBORATED"];
 return output(codes.filter((_,i)=>conditions[i]));
}
function fixtures(seed,count){
 if(!integer(seed)||seed>0xffffffff||!integer(count)||count<1||count>10000)throw Error("invalid fixture budget");
 let r=seed>>>0;const next=n=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return (r>>>8)%n};
 const rows=[];
 for(let i=0;i<count;i++){const requiredFields=1+next(10);rows.push({sourceVersion:next(3),observedAt:next(200),asOf:next(200),maxAgeMs:next(100),ndaProof:next(2)===1,visibilityProof:next(2)===1,requiredFields,presentFields:next(requiredFields+1),sourceCount:next(5)})}
 return rows;
}
const boundary=()=>{const base={sourceVersion:1,observedAt:10,asOf:20,maxAgeMs:10,ndaProof:true,visibilityProof:true,requiredFields:3,presentFields:3,sourceCount:2};return [base,{...base,visibilityProof:false},{...base,ndaProof:false},{...base,maxAgeMs:9},{...base,observedAt:21},{...base,sourceVersion:0},{...base,presentFields:2},{...base,sourceCount:1},{...base,asOf:Number.MAX_SAFE_INTEGER,observedAt:0,maxAgeMs:Number.MAX_SAFE_INTEGER}]};
const equality=(a,b)=>digest(a)===digest(b);
class Evaluator{
 #queue=[];#seen=new Set();#records=[];#active=null;#closed=false;#limit;#maxRecords;
 constructor({maxQueued=64,maxRecords=4096}={}){
  if(!integer(maxQueued)||maxQueued<1||maxQueued>256||!integer(maxRecords)||maxRecords<1||maxRecords>10000)throw Error("invalid evaluator budget");
  this.#limit=maxQueued;this.#maxRecords=maxRecords;
 }
 submit({traceId,task,raw,execution,latencyMs,tokens=null,delight=null}){
  if(this.#closed)throw Error("evaluator closed");
  if(!id(traceId)||task!==TASK||!execution||!integer(execution.dispatches)||execution.dispatches<1||execution.dispatches>64||typeof latencyMs!=="number"||!Number.isFinite(latencyMs)||latencyMs<0||tokens!==null&&!integer(tokens)||delight!==null&&(!integer(delight)||delight<1||delight>5))throw Error("invalid evaluation trace");
  if(this.#seen.has(traceId))return Promise.resolve({status:"DUPLICATE"});
  if(this.#queue.length>=this.#limit||this.#seen.size>=this.#maxRecords)return Promise.resolve({status:"CAPACITY"});
  const x=input(raw),copy=structuredClone(execution.result);
  // Store only the bounded result digest; raw synthetic input remains in the ephemeral task.
  if(!strict(copy,["status","reasons","productionAuthority"])||!["CANDIDATE","REVIEW_REQUIRED"].includes(copy.status)||copy.productionAuthority!==false||!Array.isArray(copy.reasons)||copy.reasons.length>CHECKS.length||copy.reasons.some(v=>!CHECKS.some(([k])=>k===v)))throw Error("invalid execution result");
  const trace={traceId,task,raw:x,digest:digest(copy),dispatches:execution.dispatches,latencyMs,tokens,delight};
  this.#seen.add(traceId);
  const promise=new Promise(resolve=>this.#queue.push({trace,resolve}));
  if(!this.#active)this.#active=new Promise(resolve=>setImmediate(resolve)).then(()=>this.#drain());
  return promise;
 }
 #drain(){
  try{while(this.#queue.length){
   const {trace:t,resolve}=this.#queue.shift(),correct=t.digest===digest(oracle(t.raw));
   const record={traceId:t.traceId,task:t.task,correct,dispatches:t.dispatches,latencyMs:t.latencyMs,tokens:t.tokens,delight:t.delight};
   this.#records.push(record);resolve({status:"GRADED",record:structuredClone(record)});
  }}finally{this.#active=null}
 }
 async close(){this.#closed=true;while(this.#active)await this.#active}
 proposal(){
  const staged=this.#records.filter(x=>x.dispatches===CHECKS.length);
  if(staged.length<32||staged.some(x=>!x.correct))return {status:"INSUFFICIENT_EVIDENCE",samples:staged.length,productionPromotion:false};
  return {status:"QUALIFY_CANDIDATE",variant:"fused-v1",samples:staged.length,traceDigest:digest(staged),productionPromotion:false};
 }
 summary(){
  const n=this.#records.length,correct=this.#records.filter(x=>x.correct).length;
  const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
  return {graded:n,correct,accuracy:n?correct/n:null,meanDispatches:mean(this.#records.map(x=>x.dispatches)),meanLatencyMs:mean(this.#records.map(x=>x.latencyMs)),meanTokens:mean(this.#records.flatMap(x=>x.tokens===null?[]:[x.tokens])),meanDelight:mean(this.#records.flatMap(x=>x.delight===null?[]:[x.delight])),tokenSamples:this.#records.filter(x=>x.tokens!==null).length,delightSamples:this.#records.filter(x=>x.delight!==null).length,productionPromotion:false};
 }
}
function qualify({training,holdout,variant}){
 if(!Array.isArray(training)||!Array.isArray(holdout)||training.length<32||holdout.length<64||training.length>10000||holdout.length>10000)throw Error("qualification corpus budget");
 const train=training.map(input),test=holdout.map(input),trainKeys=new Set(train.map(digest));
 if(test.some(x=>trainKeys.has(digest(x))))throw Error("training/holdout leakage");
 const skill=compileSkill(variant),rows=[...test,...boundary()],examples=[];let mismatches=0,baselineMismatches=0,baselineDispatches=0,candidateDispatches=0;
 for(const x of rows){const expected=oracle(x),a=staged(x),b=skill.execute(x);baselineDispatches+=a.dispatches;candidateDispatches+=b.dispatches;if(!equality(a.result,expected))baselineMismatches++;if(!equality(b.result,expected)){mismatches++;if(examples.length<3)examples.push({inputDigest:digest(x),expected,actual:b.result})}}
 return {task:TASK,variant,skillVersion:skill.version,trainingDigest:digest(train),holdoutDigest:digest(rows),cases:rows.length,baselineMismatches,mismatches,baselineDispatches,candidateDispatches,eligibleForHumanReview:baselineMismatches===0&&mismatches===0&&candidateDispatches<baselineDispatches,examples,productionPromotion:false};
}
class ShadowSkills{
 #skills=new Map();#reports=new Map();
 register({training,holdout,variant}){
  const report=qualify({training,holdout,variant});
  if(this.#reports.size>=8&&!this.#reports.has(report.skillVersion))throw Error("skill registry capacity");
  const bound={...report,reportDigest:digest(report)};
  const previous=this.#reports.get(report.skillVersion);
  if(previous&&previous.reportDigest!==bound.reportDigest)this.#skills.delete(report.skillVersion);
  this.#reports.set(report.skillVersion,structuredClone(bound));
  return structuredClone(bound);
 }
 approve(version,{reviewer,decision,reportDigest}){
  const r=this.#reports.get(version);
  if(!id(reviewer)||decision!=="SHADOW_ONLY"||!r?.eligibleForHumanReview||reportDigest!==r.reportDigest)throw Error("candidate not eligible for shadow review");
  this.#skills.set(version,compileSkill(r.variant));return {version,reviewer,reportDigest,mode:"synthetic-shadow",productionPromotion:false};
 }
 execute(version,raw){const skill=this.#skills.get(version);if(!skill)throw Error("unapproved shadow skill");return skill.execute(raw)}
 revoke(version){return this.#skills.delete(version)}
}
module.exports={TASK,input,staged,compileSkill,oracle,fixtures,Evaluator,qualify,ShadowSkills};
