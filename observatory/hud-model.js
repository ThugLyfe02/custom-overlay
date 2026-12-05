"use strict";
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.MavHudModel=api})(globalThis,function(){
 const SERVICES=Object.freeze(["ACCESS","DEALS","DISCLOSURE","INGESTION","MAPS","MAVAI","PERSISTENCE","TELEMETRY"]);
 const SCENARIOS=Object.freeze({base:{seed:42,paths:4096,initial:100000,periods:12,shockBps:1500,probabilityBps:500,downBps:200,upBps:300},adverse:{seed:42,paths:4096,initial:100000,periods:12,shockBps:2500,probabilityBps:1200,downBps:300,upBps:200},severe:{seed:42,paths:4096,initial:100000,periods:12,shockBps:4000,probabilityBps:2000,downBps:400,upBps:100}});
 function parseCommand(text){
  if(typeof text!=="string"||text.length>240)return null;
  const s=text.trim().toLowerCase().replace(/[.!?]+$/,"").replace(/\s+/g," ");
  if(["stress-test this pitch against a cynical tier-1 vc and rebuild the numbers visually","stress test this pitch against a cynical tier-1 vc and rebuild the numbers visually","stress test","stress-test","run stress test","compare scenarios","stress-test assumptions"].includes(s))return "adverse";
  if(["severe stress","severe stress test"].includes(s))return "severe";
  return null;
 }
 const bounded=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 function scenario(name){
  if(!Object.hasOwn(SCENARIOS,name))throw Error("unknown scenario");
  const x={...SCENARIOS[name]},values=[],series=Array.from({length:x.periods+1},()=>[]);let seed=x.seed>>>0,drawdowns=0,losses=0;
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  for(let i=0;i<x.paths;i++){let v=x.initial,peak=v,maxDraw=0;series[0].push(v);
   for(let t=0;t<x.periods;t++){const shock=next()*10000<x.probabilityBps,delta=shock?-x.shockBps:(next()<.5?-x.downBps:x.upBps);v=Math.round(v*(10000+delta)/10000);peak=Math.max(peak,v);maxDraw=Math.max(maxDraw,(peak-v)/peak);series[t+1].push(v)}
   if(v<x.initial)losses++;if(maxDraw>=.2)drawdowns++;values.push(v);
  }
  values.sort((a,b)=>a-b);const at=(a,p)=>a[Math.ceil(p*a.length)-1],tail=values.slice(0,Math.ceil(values.length*.05));
  const summary={kind:"synthetic-monte-carlo",paths:x.paths,periods:x.periods,initial:x.initial,p05:at(values,.05),p50:at(values,.5),p95:at(values,.95),expectedShortfallValue:Math.round(tail.reduce((a,b)=>a+b,0)/tail.length),lossFrequency:losses/x.paths,drawdown20Frequency:drawdowns/x.paths,seed:x.seed,liveMarketData:false,execution:false};
  return {format:1,mode:"synthetic-hud-simulation",name,input:x,summary,series:series.map((a,t)=>{a.sort((x,y)=>x-y);return {t,p05:at(a,.05),p50:at(a,.5),p95:at(a,.95)}}),productionAuthority:false};
 }
 function challenge(a,b){return [{domain:"MIDAS / downside",finding:"5th percentile change",value:b.summary.p05-a.summary.p05},{domain:"NEMESIS / stress",finding:"Loss frequency change (percentage points)",value:(b.summary.lossFrequency-a.summary.lossFrequency)*100},{domain:"TRIBUNAL / qualification",finding:"Fixed assumptions; no commercial valuation or recommendation",value:null}]}
 function diff(a,b){
  if(!a?.state?.services||!b?.state?.services||!bounded(a.sequence,0,Number.MAX_SAFE_INTEGER)||!bounded(b.sequence,0,Number.MAX_SAFE_INTEGER)||a.sequence>b.sequence)throw Error("invalid history");
  return SERVICES.map(service=>{const x=a.state.services[service],y=b.state.services[service];if(!x||!y)throw Error("missing service");return {service,before:{status:x.status,version:x.sourceVersion,evidence:x.evidence??null},after:{status:y.status,version:y.sourceVersion,evidence:y.evidence??null},changed:x.status!==y.status||x.sourceVersion!==y.sourceVersion||x.evidence!==y.evidence||x.observedAt!==y.observedAt}});
 }
 function graph(snapshot){if(!snapshot?.health||!Array.isArray(snapshot.audit))throw Error("invalid telemetry");const h=snapshot.health;return {voters:h.readyVoters,reserves:h.readySpares,deciding:h.deciding===true,events:snapshot.audit.slice(-8).map(e=>({auditSequence:e.auditSequence??e.sequence,type:e.type,status:e.status??e.reason??(e.accepted===true?"verified":e.accepted===false?"rejected":"recorded"),attempt:e.attempt??null})),faults:snapshot.audit.filter(e=>e.type==="cell-fault").length,repairs:snapshot.audit.filter(e=>e.type==="replenished").length}}
 const ZERO="0".repeat(64),H=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 function canonical(x,depth=0){
  if(depth>16)throw Error("artifact depth");
  if(x===null||typeof x==="boolean"||typeof x==="string")return x;
  if(typeof x==="number"&&Number.isFinite(x))return x;
  if(Array.isArray(x)){if(x.length>64)throw Error("artifact array budget");return x.map(v=>canonical(v,depth+1))}
  if(!x||typeof x!=="object"||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length>32)throw Error("invalid artifact object");
  return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k],depth+1)]));
 }
 const stable=x=>JSON.stringify(canonical(x));
 async function hash(x){
  const bytes=new TextEncoder().encode("mav-hud-branch/v1\n"+stable(x));
  if(bytes.length>65536)throw Error("artifact byte budget");
  return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 }
 function artifact(result){
  if(result?.productionAuthority!==false||result.baseline?.name!=="base"||!["adverse","severe"].includes(result.candidate?.name)||result.baseline.productionAuthority!==false||result.candidate.productionAuthority!==false)throw Error("invalid scenario artifact");
  const {baseline,candidate,findings}=result;
  if(!Array.isArray(findings)||findings.length!==3||baseline.series?.length!==13||candidate.series?.length!==13||baseline.summary?.paths!==4096||candidate.summary?.paths!==4096)throw Error("invalid scenario evidence");
  return canonical({baseline,candidate,findings,productionAuthority:false});
 }
 async function appendBranch(history,result,parent=null){
  if(!Array.isArray(history)||history.length>=8||parent!==null&&(!bounded(parent,1,history.length)))throw Error("invalid branch parent or budget");
  const body={sequence:history.length+1,previous:history.at(-1)?.hash??ZERO,parent,artifact:artifact(result)};
  return {...body,hash:await hash(body)};
 }
 async function verifyJournal(history,{recompute=false}={}){
  if(!Array.isArray(history)||history.length<1||history.length>8||typeof recompute!=="boolean")throw Error("invalid branch history");
  let previous=ZERO;
  for(let i=0;i<history.length;i++){
   const item=history[i];if(!item||Object.keys(item).length!==5||!H(item.hash)||item.sequence!==i+1||item.previous!==previous||item.parent!==null&&!bounded(item.parent,1,i))throw Error("invalid branch linkage");
   const body={sequence:item.sequence,previous:item.previous,parent:item.parent,artifact:artifact(item.artifact)};
   if(await hash(body)!==item.hash)throw Error("branch digest mismatch");
   if(recompute){const baseline=scenario("base"),candidate=scenario(body.artifact.candidate.name),expected=artifact({baseline,candidate,findings:challenge(baseline,candidate),productionAuthority:false});if(stable(expected)!==stable(body.artifact))throw Error("branch numerical replay mismatch")}
   previous=item.hash;
  }
  return {branches:history.length,head:previous,verified:true,productionAuthority:false};
 }
 function branchDiff(a,b){
  const x=artifact(a).candidate.summary,y=artifact(b).candidate.summary;
  return {median:y.p50-x.p50,p05:y.p05-x.p05,lossPercentagePoints:(y.lossFrequency-x.lossFrequency)*100};
 }
 async function verifyDraft(draft){
  if(!draft||Object.keys(draft).length!==6||draft.format!==1||draft.mode!=="synthetic-local-draft"||draft.productionAuthority!==false||!H(draft.selected)||!Array.isArray(draft.journal)||draft.sequence!==draft.journal.length||draft.sequence<1||draft.sequence>8)throw Error("invalid draft envelope");
  const result=await verifyJournal(draft.journal,{recompute:true});
  if(result.head!==draft.selected)throw Error("draft selection mismatch");
  return {...result,selected:draft.selected,scenario:draft.journal.at(-1).artifact.candidate.name,mode:"synthetic-draft-replay",productionAuthority:false};
 }
 return Object.freeze({SERVICES,parseCommand,scenario,challenge,diff,graph,appendBranch,verifyJournal,branchDiff,verifyDraft});
});
