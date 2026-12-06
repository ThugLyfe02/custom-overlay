"use strict";
const {strict,id,integer,digest}=require("../intelligence/scope"),{canonicalDigest}=require("../apex/proof");
const n=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
function validate(x){
 if(!strict(x,["seed","worlds","months","initial","failureFloor","maxFailureBps","strategies","regimes"])||!n(x.seed,0,0xffffffff)||!n(x.worlds,1000,10000)||!n(x.months,1,12)||!n(x.initial,1,100000000)||!n(x.failureFloor,-100000000,x.initial)||!n(x.maxFailureBps,0,10000)||!Array.isArray(x.strategies)||x.strategies.length<2||x.strategies.length>8||!Array.isArray(x.regimes)||x.regimes.length<2||x.regimes.length>4)throw Error("invalid decision experiment");
 const unique=a=>new Set(a.map(v=>v.id)).size===a.length;
 if(!unique(x.strategies)||!unique(x.regimes))throw Error("duplicate scenario identity");
 for(const s of x.strategies)if(!strict(s,["id","upfront","monthlyNet","shockExposureBps","recoveryCost","reviewedEvidence","rollbackReady"])||!id(s.id)||!n(s.upfront,0,100000000)||!n(s.monthlyNet,-10000000,10000000)||!n(s.shockExposureBps,0,10000)||!n(s.recoveryCost,0,10000000)||typeof s.reviewedEvidence!=="boolean"||typeof s.rollbackReady!=="boolean")throw Error("invalid strategy");
 for(const q of x.regimes)if(!strict(q,["id","shockBps","dependencyBps","severity","monthlyAdjustment"])||!id(q.id)||!n(q.shockBps,0,10000)||!n(q.dependencyBps,0,10000)||!n(q.severity,0,10000000)||!n(q.monthlyAdjustment,-10000000,10000000))throw Error("invalid regime");
 return structuredClone(x);
}
function rng(seed){let v=seed>>>0;return ()=>{v=(Math.imul(v,1664525)+1013904223)>>>0;return v/4294967296}}
function interval(k,n){
 const p=k/n,z=1.959963984540054,d=1+z*z/n,m=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
 return [Math.max(0,m-h),Math.min(1,m+h)];
}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
function stats(values,failures){
 const sorted=[...values].sort((a,b)=>a-b),at=p=>sorted[Math.ceil(p*sorted.length)-1],tail=sorted.slice(0,Math.ceil(sorted.length*.05));
 return {worlds:sorted.length,mean:mean(sorted),p05:at(.05),p50:at(.5),p95:at(.95),lowerTailMean:mean(tail),failureCount:failures,failureRate:failures/sorted.length,failureInterval95:interval(failures,sorted.length)};
}
function simulate(raw){
 const x=validate(raw),random=rng(x.seed),buckets=x.strategies.map(s=>({strategy:s,terminal:[],failures:0,regimes:x.regimes.map(q=>({id:q.id,values:[],failures:0,causes:{shock:0,dependency:0,cash:0}})),series:Array.from({length:x.months+1},()=>[])}));
 for(let w=0;w<x.worlds;w++){
  const ri=w%x.regimes.length,q=x.regimes[ri],draws=Array.from({length:x.months},()=>({shock:random()*10000<q.shockBps,dependency:random()*10000<q.dependencyBps}));
  // All alternatives face the same draws: paired counterfactuals, not
  // independent lucky seeds. Each regime is a test stratum, not a probability forecast.
  for(const b of buckets){
   const s=b.strategy,g=b.regimes[ri];let v=x.initial-s.upfront,failed=v<x.failureFloor,cause=failed?"cash":null;b.series[0].push(v);
   for(let t=0;t<x.months;t++){
    const d=draws[t],shock=d.shock?Math.round(q.severity*s.shockExposureBps/10000):0,dependency=d.dependency?s.recoveryCost:0;
    v+=s.monthlyNet+q.monthlyAdjustment-shock-dependency;b.series[t+1].push(v);
    if(!failed&&v<x.failureFloor){failed=true;cause=dependency>shock&&dependency>0?"dependency":shock>0?"shock":"cash"}
   }
   b.terminal.push(v);g.values.push(v);if(failed){b.failures++;g.failures++;g.causes[cause]++}
  }
 }
 const alternatives=buckets.map((b,i)=>{
  const summary=stats(b.terminal,b.failures),regimes=b.regimes.map(g=>({id:g.id,...stats(g.values,g.failures),firstBreachAttribution:g.causes}));
  const paired=b.terminal.map((v,j)=>v-buckets[0].terminal[j]),series=b.series.map((v,t)=>{const a=[...v].sort((x,y)=>x-y),at=p=>a[Math.ceil(p*a.length)-1];return {month:t,p05:at(.05),p50:at(.5),p95:at(.95)}});
  const objections=[];
  for(const g of regimes)if(g.failureInterval95[1]*10000>x.maxFailureBps)objections.push({role:"risk-review",code:"FAILURE_BOUND",regime:g.id});
  if(!b.strategy.reviewedEvidence)objections.push({role:"evidence-review",code:"EVIDENCE_MISSING",regime:null});
  if(!b.strategy.rollbackReady)objections.push({role:"operations-review",code:"ROLLBACK_MISSING",regime:null});
  return {id:b.strategy.id,summary,regimes,series,pairedMeanVsReference:mean(paired),worstRegimeMean:Math.min(...regimes.map(g=>g.mean)),objections,reviewEligible:objections.length===0};
 });
 const eligible=alternatives.filter(a=>a.reviewEligible).sort((a,b)=>b.worstRegimeMean-a.worstRegimeMean||a.id.localeCompare(b.id));
 const best=eligible[0]?.id??null;
 return {mode:"synthetic-multiverse",inputDigest:canonicalDigest(x),worlds:x.worlds,alternativeEvaluations:x.worlds*x.strategies.length,months:x.months,alternatives,posture:best?"REVIEW_READY":"HOLD",reviewCandidate:best,productionAuthority:false,notes:"Equal-sized constructed regime strata, paired draws, fixed cash-flow assumptions. Wilson intervals describe simulated draws only; first-breach labels are heuristic attribution, not causal proof. No real future prediction or guaranteed optimum."};
}
function solve(game){
 if(!strict(game,["a","b"])||![game.a,game.b].every(m=>Array.isArray(m)&&m.length===2&&m.every(r=>Array.isArray(r)&&r.length===2&&r.every(v=>n(v,-1000000,1000000)))))throw Error("invalid 2x2 payoff matrix");
 const [A,B]=[game.a,game.b],pure=[];
 for(let i=0;i<2;i++)for(let j=0;j<2;j++)if(A[i][j]>=A[1-i][j]&&B[i][j]>=B[i][1-j])pure.push({row:i,column:j,payoffs:[A[i][j],B[i][j]]});
 const da=A[0][0]-A[1][0]-A[0][1]+A[1][1],db=B[0][0]-B[0][1]-B[1][0]+B[1][1],q=da===0?null:(A[1][1]-A[0][1])/da,p=db===0?null:(B[1][1]-B[1][0])/db;
 let mixed=null;
 if(p!==null&&q!==null&&p>0&&p<1&&q>0&&q<1){
  const ar=[q*A[0][0]+(1-q)*A[0][1],q*A[1][0]+(1-q)*A[1][1]],bc=[p*B[0][0]+(1-p)*B[1][0],p*B[0][1]+(1-p)*B[1][1]];
  const payoffs=[p*ar[0]+(1-p)*ar[1],q*bc[0]+(1-q)*bc[1]],regret=[Math.max(...ar)-payoffs[0],Math.max(...bc)-payoffs[1]];
  if(regret.some(v=>Math.abs(v)>1e-7))throw Error("equilibrium residual");
  mixed={rowFirstProbability:p,columnFirstProbability:q,payoffs,regret};
 }
 const degenerate=da===0||db===0||[0,1].includes(p)||[0,1].includes(q)||[0,1].some(j=>A[0][j]===A[1][j])||[0,1].some(i=>B[i][0]===B[i][1]);
 return {kind:"finite-2x2-nash",pure,mixed,degenerate,completeEnumeration:!degenerate,productionAuthority:false,notes:"Explicit hypothetical payoff matrices only; degenerate continua are not enumerated. Equilibrium is not a guarantee of outcomes or hidden stakeholder incentives."};
}
function fixture(){
 return {seed:20261205,worlds:10000,months:6,initial:100000,failureFloor:20000,maxFailureBps:1000,strategies:[
 {id:"reference",upfront:10000,monthlyNet:4500,shockExposureBps:8500,recoveryCost:9000,reviewedEvidence:true,rollbackReady:true},
 {id:"accelerated",upfront:30000,monthlyNet:12000,shockExposureBps:10000,recoveryCost:20000,reviewedEvidence:false,rollbackReady:false},
 {id:"staged",upfront:16000,monthlyNet:6500,shockExposureBps:2500,recoveryCost:3000,reviewedEvidence:true,rollbackReady:true}
 ],regimes:[{id:"stable",shockBps:500,dependencyBps:300,severity:15000,monthlyAdjustment:0},{id:"adverse",shockBps:1800,dependencyBps:1000,severity:26000,monthlyAdjustment:-2000},{id:"severe",shockBps:3000,dependencyBps:1600,severity:40000,monthlyAdjustment:-5000}]};
}
module.exports={simulate,solve,fixture};
