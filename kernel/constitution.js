"use strict";
const {normalize,assertState,SERVICES}=require("./model");
const POLICY=Object.freeze({format:1,mode:"synthetic",productionAuthority:false,maxCells:5,maxRing:10000,maxAudit:512,maxEventBytes:2048,maxDecisionInflight:1});
function admit(raw){
 const e=normalize(raw);
 if(Buffer.byteLength(JSON.stringify(e))>POLICY.maxEventBytes)throw Error("event exceeds budget");
 return e;
}
function validateFaults(faults){
 const allowed=new Set(["none","hang","throw","exit","malformed","diverge"]);
 if(!Array.isArray(faults)||faults.length!==3||faults.some(f=>!allowed.has(f)))throw Error("invalid synthetic fault plan");
 return [...faults];
}
function posture(state,{asOf,maxAgeMs}){
 assertState(state);
 if(!Number.isSafeInteger(asOf)||asOf<0||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)throw Error("invalid freshness contract");
 return {mode:POLICY.mode,productionAuthority:false,sequence:state.sequence,services:Object.fromEntries(SERVICES.map(name=>{
  const x=state.services[name],freshness=x.sourceVersion===0?"unknown":x.observedAt>asOf?"future":asOf-x.observedAt>maxAgeMs?"stale":"fresh";
  return [name,{...x,freshness,displayStatus:freshness==="fresh"?x.status:"unknown"}]
 }))};
}
// Observation is never authorization. No command, tool, or execution interface is exported.
module.exports={POLICY,admit,validateFaults,posture};
