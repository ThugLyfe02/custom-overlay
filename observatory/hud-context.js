"use strict";
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.MavHudContext=api})(globalThis,function(){
 const finite=x=>typeof x==="number"&&Number.isFinite(x),count=x=>Number.isSafeInteger(x)&&x>=0,hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const pct=x=>finite(x)?(100*x).toFixed(1)+"%":"Not measured";
 function project(report){
  if(report?.mode!=="synthetic-rsi"||report.productionPromotion!==false)throw Error("invalid context report");
  const surfaces=[];
  const add=(id,label,rows)=>surfaces.push({id,label,rows,kind:"historical-synthetic-qualification",productionAuthority:false});
  const n=report.neshama;
  if(count(n?.evaluation?.graded)&&Array.isArray(n.reports))add("context-neshama","NESHAMA · qualification",[
   ["Held-out tasks",String(n.evaluation.graded)],["Review-eligible skills",String(n.reports.filter(x=>x.eligibleForHumanReview===true).length)],["Limitation","No measured real user delight or model-token benefit"]]);
  const a=report.apex;
  if(a?.mode==="synthetic-apex-qualification"&&a.productionAuthority===false&&Array.isArray(a.results)){
   const stress=a.results.find(x=>x.job==="stress"&&x.capability==="finance.stress");
   const s=stress?.result;
   if(s?.kind==="synthetic-monte-carlo"&&count(s.paths)&&[s.p05,s.p50,s.p95,s.seed].every(finite)&&hex(stress.receipt))add("context-risk","MIDAS · stress result",[
    ["Seeded paths",String(s.paths)],["Terminal p05 / p50 / p95",[s.p05,s.p50,s.p95].map(x=>String(x)).join(" / ")],["Modeled loss frequency",pct(s.lossFrequency)],["Evidence receipt",stress.receipt],["Counterargument","Fixed synthetic assumptions, no live market data or valuation"]]);
   const legal=a.results.find(x=>x.job==="redline"&&x.capability==="legal.redline"),l=legal?.result;
   if(l?.kind==="structured-playbook-diff"&&l.requiresHumanReview===true&&Array.isArray(l.changes)&&l.changes.length<=32&&hex(legal.receipt))add("context-legal","THEMIS · playbook exceptions",[
    ["Draft changes",String(l.changes.length)],["Review boundary","Human review required"],["Evidence receipt",legal.receipt],["Counterargument","Structured fixture comparison, not legal advice or contract parsing"]]);
  }
  const c=report.convergence;
  if(c?.mode==="synthetic-convergence-qualification"&&c.productionAuthority===false&&Array.isArray(c.missions)&&c.missions.length<=8){
   for(const [i,m] of c.missions.entries())if(["HOLD","REVIEW_READY","ABSTAIN"].includes(m.status)&&count(m.receipts)&&Array.isArray(m.findings)&&hex(m.dossier))add("context-mission-"+i,"CONVERGENCE · mission "+(i+1),[
    ["Mission posture",m.status],["Verified receipts",String(m.receipts)],["Finding count",String(m.findings.length)],["Dossier",m.dossier],["Authority","Historical fixture; no operational release or client decision"]]);
  }
  const e=report.resilience;
  if(e?.mode==="synthetic-resilience-report"&&e.productionAuthority===false&&count(e.singleFlight?.requests)&&count(e.singleFlight?.cold))add("context-resilience","RECOVERY · compute evidence",[
   ["Requests / cold pods",e.singleFlight.requests+" / "+e.singleFlight.cold],["Recovery admission",e.recovery?.recoveryGateVerified===true?"Verified":"Unverified"],["Limitation","Dispatch counts are not real-world latency savings"]]);
  return surfaces;
 }
 return Object.freeze({project});
});
