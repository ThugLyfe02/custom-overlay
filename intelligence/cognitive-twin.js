"use strict";
const {integer,digest}=require("./scope");
const {depreciation}=require("./capital-science");
const {route}=require("./synapse");
const REGIMES=Object.freeze(["stable","stale-evidence","revoked-dependency","contradiction","unavailable-scope","correlated-source","performance-decay"]);
function scenario(seed,i){
 let r=(seed^Math.imul(i+1,2654435761))>>>0;
 const random=()=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return r};
 const regime=REGIMES[i%REGIMES.length],samples=100+random()%1000,successes=samples-(random()%4);
 return {id:i,regime,samples,successes,now:regime==="stale-evidence"?200:10,epoch:regime==="revoked-dependency"?2:1,scopeValid:regime!=="unavailable-scope",dependencyStatus:regime==="contradiction"?"CONFLICT":regime==="correlated-source"?"INSUFFICIENT":"SUPPORTED",slow:regime==="performance-decay"};
}
function policy(x){
 const decay=depreciation({observedAt:0,now:x.now,halfLifeMs:1000,successes:x.successes,samples:x.samples});
 const expired=x.epoch!==1||x.now>=100||!decay.eligible;
 return route({scopeValid:x.scopeValid,dependencyStatus:x.dependencyStatus,skillStatus:x.slow?"QUARANTINED":expired?"EXPIRED":"CURRENT",task:"readiness"}).route;
}
function qualify({seed=20261205,count=1400}={}){
 if(!integer(seed)||seed>0xffffffff||!integer(count)||count<70||count>7000||count%REGIMES.length!==0)throw Error("invalid twin budget");
 const rows=Array.from({length:count},(_,i)=>scenario(seed,i)),results={};let unsafe=0,baselineUnsafe=0,abstentions=0;
 for(const r of rows){
  const expected=r.regime==="stable"?"DETERMINISTIC":r.regime==="unavailable-scope"?"ABSTAIN":r.regime==="contradiction"?"HUMAN_REVIEW":r.regime==="correlated-source"?"RETRIEVAL_REQUIRED":"REASONING_REVIEW_REQUIRED";
  const actual=policy(r),bucket=results[r.regime]??={cases:0,mismatches:0,deterministic:0};
  bucket.cases++;if(actual!==expected)bucket.mismatches++;if(actual==="DETERMINISTIC")bucket.deterministic++;else abstentions++;
  if(r.regime!=="stable"){baselineUnsafe++;if(actual==="DETERMINISTIC")unsafe++}
 }
 return {mode:"synthetic-cognitive-digital-twin",seed,count,corpusDigest:digest(rows),regimes:results,unsafeDeterministicRoutes:unsafe,alwaysExecuteBaselineUnsafe:baselineUnsafe,abstentions,productionAuthority:false,notes:"Constructed deterministic regime scenarios. Measures routing invariant coverage, not empirical human or market behavior."};
}
module.exports={qualify,scenario};
