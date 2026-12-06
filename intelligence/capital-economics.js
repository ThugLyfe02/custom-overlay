"use strict";
const {performance}=require("node:perf_hooks"),{digest,integer}=require("./scope"),N=require("./neshama"),S=require("./synapse");
function economics({deltasMs,batchSize,qualificationMs,expectedReuses,maintenanceMs=0,mismatches=0}){
 if(!Array.isArray(deltasMs)||deltasMs.length<16||deltasMs.length>256||deltasMs.some(x=>!Number.isFinite(x))||!integer(batchSize)||batchSize<1||!integer(expectedReuses)||expectedReuses<1||expectedReuses>1000000||!Number.isFinite(qualificationMs)||qualificationMs<0||!Number.isFinite(maintenanceMs)||maintenanceMs<0||!integer(mismatches))throw Error("invalid matched economics");
 const a=[...deltasMs].sort((x,y)=>x-y),lower=a[Math.ceil(a.length*.1)-1]/batchSize,median=a[Math.ceil(a.length*.5)-1]/batchSize,overhead=qualificationMs+maintenanceMs;
 const conservativeNet=lower*expectedReuses-overhead;
 return {samples:a.length,batchSize,lowerDecileDeltaPerUseMs:lower,medianDeltaPerUseMs:median,qualificationMs,maintenanceMs,expectedReuses,conservativeNetMs:conservativeNet,breakEvenReuses:lower>0?Math.ceil(overhead/lower):null,eligibleForPerformanceReview:mismatches===0&&lower>0&&conservativeNet>0,productionPromotion:false,notes:"Observed lower decile is a descriptive conservative estimate, not a statistical confidence bound; forecast reuse and maintenance assumptions are not measured future demand."};
}
function compilePair(plans){
 if(!Array.isArray(plans)||plans.length<2||plans.length>8)throw Error("invalid plans");
 const separate=plans.map(S.compile),nodes=[],outputs=[];
 plans.forEach((plan,i)=>{const prefix="p"+i+"-";for(const n of plan.nodes)nodes.push({id:prefix+n.id,op:n.op,deps:n.deps.map(d=>d==="input"?d:prefix+d)});outputs.push(...plan.outputs.map(x=>prefix+x))});
 const combined=S.compile({nodes,outputs});
 function reference(x){const out={};for(let i=0;i<separate.length;i++)for(const [k,v] of Object.entries(separate[i].execute(x).outputs))out["p"+i+"-"+k]=v;return out}
 return {reference,candidate:x=>combined.execute(x).outputs};
}
function measure(plans,rows,{qualificationMs=0,expectedReuses=1024,batchSize=32}={}){
 if(!Array.isArray(rows)||!integer(batchSize)||batchSize<1||rows.length%batchSize!==0||rows.length/batchSize<16||rows.length/batchSize>256)throw Error("invalid batch corpus");
 const compiledAt=performance.now(),p=compilePair(plans),compileMs=performance.now()-compiledAt,corpus=rows.map(N.input);let mismatches=0;
 // Check correctness outside timed batches. Warm both paths on the same rows.
 for(const x of corpus)if(digest(p.reference(x))!==digest(p.candidate(x)))mismatches++;
 for(const x of corpus.slice(0,64)){p.reference(x);p.candidate(x)}
 const deltasMs=[];let baselineMs=0,candidateMs=0;
 for(let i=0;i<corpus.length;i+=batchSize){
  const batch=corpus.slice(i,i+batchSize);let a,b;
  const old=()=>{const start=performance.now();for(const x of batch)p.reference(x);a=performance.now()-start};
  const next=()=>{const start=performance.now();for(const x of batch)p.candidate(x);b=performance.now()-start};
  if((i/batchSize)%2){next();old()}else{old();next()}
  baselineMs+=a;candidateMs+=b;deltasMs.push(a-b);
 }
 const report=economics({deltasMs,batchSize,qualificationMs:qualificationMs+compileMs,expectedReuses,mismatches});
 return {...report,baselineMs,candidateMs,mismatches,corpusDigest:digest(corpus),observedNetMs:baselineMs-candidateMs-report.qualificationMs,productionPromotion:false};
}
module.exports={economics,measure,compilePair};
