"use strict";
const {id,integer,strict,digest}=require("./scope");
const N=require("./neshama"),S=require("./synapse");
const {wilson}=require("./phantom");
function depreciation({observedAt,now,halfLifeMs,successes,samples}){
 if(!integer(observedAt)||!integer(now)||now<observedAt||!integer(halfLifeMs)||halfLifeMs<1||!integer(samples)||!integer(successes)||successes>samples)throw Error("invalid decay evidence");
 const retention=2**(-(now-observedAt)/halfLifeMs),lower=wilson(successes,samples);
 return {retention,lower95:lower,conservativeUtility:retention*lower,eligible:samples>=50&&retention*lower>=.85,productionAuthority:false};
}
function allocate(raw,{budget,maxJobs=16}){
 if(!integer(budget)||budget>1000000||!integer(maxJobs)||maxJobs<1||maxJobs>32||!Array.isArray(raw)||raw.length>64)throw Error("invalid resource budget");
 const seen=new Set(),jobs=raw.map(x=>{
  if(!strict(x,["id","critical","valueUnits","costUnits","qualificationUnits","valid"])||!id(x.id)||seen.has(x.id)||typeof x.critical!=="boolean"||typeof x.valid!=="boolean"||!integer(x.valueUnits)||x.valueUnits>1000000||!integer(x.costUnits)||x.costUnits<1||x.costUnits>1000000||!integer(x.qualificationUnits)||x.qualificationUnits>1000000)throw Error("invalid research job");
  seen.add(x.id);const total=x.costUnits+x.qualificationUnits;return {...x,total,net:x.valueUnits-total};
 });
 const accepted=[],rejected=[];let remaining=budget;
 // Criticality is a trusted fixture classification; never bypass correctness.
 const sorted=jobs.sort((a,b)=>Number(b.critical)-Number(a.critical)||b.net/b.total-a.net/a.total||a.id.localeCompare(b.id));
 for(const j of sorted){const reason=!j.valid?"UNQUALIFIED":j.net<=0?"NO_POSITIVE_VALUE":j.total>remaining||accepted.length>=maxJobs?"BUDGET":null;if(reason)rejected.push({id:j.id,reason});else{accepted.push(j.id);remaining-=j.total}}
 return {accepted,rejected,budget,remaining,spent:budget-remaining,productionAuthority:false};
}
// Transfer experiment: an engineering redundancy analogy motivates a strict
// corroboration check; it does not supply the evidence or establish truth.
function transfer(rows){
 if(!Array.isArray(rows)||rows.length<64||rows.length>10000)throw Error("invalid transfer corpus");
 let baselineErrors=0,transferErrors=0,baselineAnswers=0,transferAnswers=0;
 for(const x of rows){
  if(!strict(x,["primary","independent","contradiction","truth"])||typeof x.primary!=="boolean"||typeof x.independent!=="boolean"||typeof x.contradiction!=="boolean"||typeof x.truth!=="boolean")throw Error("invalid frozen scenario");
  const a=x.primary?"ACCEPT":"ABSTAIN",b=x.primary&&x.independent&&!x.contradiction?"ACCEPT":"ABSTAIN";
  if(a==="ACCEPT"){baselineAnswers++;if(!x.truth)baselineErrors++}
  if(b==="ACCEPT"){transferAnswers++;if(!x.truth)transferErrors++}
 }
 return {cases:rows.length,corpusDigest:digest(rows),baseline:{accepted:baselineAnswers,falseAccepts:baselineErrors},transfer:{accepted:transferAnswers,falseAccepts:transferErrors},coverageDelta:(transferAnswers-baselineAnswers)/rows.length,eligibleForReview:transferErrors<baselineErrors&&transferAnswers>=rows.length*.25,productionPromotion:false,notes:"Constructed synthetic labels; evidence gate ablation, not external cross-domain validity."};
}
function frozenScenarios(){
 return Array.from({length:512},(_,i)=>{const primary=i%8!==0,independent=i%4!==0,contradiction=i%16===3,truth=i%32===7?false:primary&&independent&&!contradiction;return {primary,independent,contradiction,truth}});
}
function consolidate(plans,holdout){
 if(!Array.isArray(plans)||plans.length<2||plans.length>8||!Array.isArray(holdout)||holdout.length<64||holdout.length>4096)throw Error("invalid consolidation corpus");
 const compiled=plans.map(S.compile),nodes=[],outputs=[];
 plans.forEach((plan,i)=>{const prefix="p"+i+"-";for(const n of plan.nodes)nodes.push({id:prefix+n.id,op:n.op,deps:n.deps.map(d=>d==="input"?d:prefix+d)});outputs.push(...plan.outputs.map(x=>prefix+x))});
 const combined=S.compile({nodes,outputs});let mismatches=0,baselineDispatches=0,candidateDispatches=0;
 for(const raw of holdout){
  const x=N.input(raw),expected={},actual=combined.execute(x);
  for(let i=0;i<compiled.length;i++){const r=compiled[i].execute(x);baselineDispatches+=r.dispatches;for(const [k,v] of Object.entries(r.outputs))expected["p"+i+"-"+k]=v}
  candidateDispatches+=actual.dispatches;if(digest(expected)!==digest(actual.outputs))mismatches++;
 }
 return {planDigest:combined.version,corpusDigest:digest(holdout.map(N.input)),cases:holdout.length,mismatches,baselineDispatches,candidateDispatches,eligibleForReview:mismatches===0&&candidateDispatches<baselineDispatches,productionPromotion:false};
}
module.exports={depreciation,allocate,transfer,frozenScenarios,consolidate};
