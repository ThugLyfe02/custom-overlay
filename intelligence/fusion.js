"use strict";
const S=require("./synapse"),N=require("./neshama"),{strict,digest}=require("./scope");
const {performance}=require("node:perf_hooks");
const {economics}=require("./capital-economics");
// Closed fused evaluator: no dynamic source generation, eval, network or tools.
// Compiler first validates the complete graph using the existing typed compiler.
function compileFused(plan){
 const reference=S.compile(plan),nodes=new Map(plan.nodes.map(n=>[n.id,n])),outputs=plan.outputs.map(k=>({key:k,op:nodes.get(k).op}));
 const execute=raw=>{
  const x=N.input(raw),ready=N.oracle(x),fresh=x.sourceVersion>0&&x.observedAt<=x.asOf&&x.asOf-x.observedAt<=x.maxAgeMs;
  const value=op=>{switch(op){
   case"readiness":return {status:ready.status,reasons:[...ready.reasons],productionAuthority:false};
   case"gaps":return {reasons:[...ready.reasons],productionAuthority:false};
   case"freshness":return {fresh,productionAuthority:false};
   case"dossier":return {reasons:[...ready.reasons],fresh,productionAuthority:false};
   default:throw Error("unknown fused op");
  }};
  return {outputs:Object.fromEntries(outputs.map(o=>[o.key,value(o.op)])),dispatches:1,productionAuthority:false};
 };
 return {version:digest({compiler:"closed-fusion-v1",plan:reference.version}),referenceVersion:reference.version,execute,reference:raw=>reference.execute(raw)};
}
function qualifyFusion(plan,rows,{expectedReuses=1024,batchSize=32}={}){
 if(!Array.isArray(rows)||rows.length<512||rows.length>4096||rows.length%batchSize!==0)throw Error("invalid qualification rows");
 const start=performance.now(),f=compileFused(plan),corpus=rows.map(N.input),counterexamples=[];let mismatches=0;
 for(const x of corpus){const a=f.reference(x),b=f.execute(x);if(digest(a.outputs)!==digest(b.outputs)){mismatches++;if(counterexamples.length<16)counterexamples.push({input:x,reference:a.outputs,candidate:b.outputs})}}
 const qualificationMs=performance.now()-start;
 for(const x of corpus.slice(0,64)){f.reference(x);f.execute(x)}
 const deltasMs=[];let baselineMs=0,candidateMs=0;
 for(let i=0;i<corpus.length;i+=batchSize){
  const batch=corpus.slice(i,i+batchSize);let a,b;
  const old=()=>{const t=performance.now();for(const x of batch)f.reference(x);a=performance.now()-t};
  const next=()=>{const t=performance.now();for(const x of batch)f.execute(x);b=performance.now()-t};
  if((i/batchSize)%2){next();old()}else{old();next()}
  baselineMs+=a;candidateMs+=b;deltasMs.push(a-b);
 }
 const performanceReport=economics({deltasMs,batchSize,qualificationMs,expectedReuses,mismatches});
 return {version:f.version,referenceVersion:f.referenceVersion,cases:corpus.length,mismatches,counterexamples,baselineMs,candidateMs,deltasMs,performance:performanceReport,observedNetMs:baselineMs-candidateMs-qualificationMs,productionPromotion:false};
}
module.exports={compileFused,qualifyFusion};
