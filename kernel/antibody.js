"use strict";
const {digest}=require("./model"),{validateFaults}=require("./constitution");
const OUTCOMES=new Set(["COMMITTED","NO_QUORUM"]);
class RegressionCatalog{
 #cases=new Map();#limit;
 constructor(limit=64){if(!Number.isInteger(limit)||limit<1||limit>256)throw Error("invalid catalog budget");this.#limit=limit}
 capture({backend,faults,receipt,audit}){
  const plan=validateFaults(faults);
  if(!["thread","process"].includes(backend)||!receipt||!Number.isSafeInteger(receipt.attempt)||!OUTCOMES.has(receipt.status)||!Array.isArray(audit))throw Error("invalid regression evidence");
  if(plan.every(x=>x==="none"))throw Error("no injected incident");
  const decision=audit.find(x=>x.type==="decision"&&x.attempt===receipt.attempt);
  if(!decision||decision.status!==receipt.status||decision.sequence!==receipt.sequence)throw Error("unconfirmed decision evidence");
  const incidents=audit.filter(x=>x.type==="cell-fault"&&x.attempt===receipt.attempt);
  const expectedSlots=plan.flatMap((x,i)=>x==="none"?[]:[i]);
  if(incidents.length!==expectedSlots.length||expectedSlots.some(i=>!incidents.some(x=>x.slot===i)))throw Error("incomplete incident evidence");
  const observed=incidents.map(x=>({slot:x.slot,reason:x.reason})).sort((a,b)=>a.slot-b.slot);
  if(observed.some(x=>!["deadline","exception","exit","malformed","divergent","dispatch","offline"].includes(x.reason)))throw Error("unknown incident classification");
  const descriptor={format:1,backend,faults:plan,expected:receipt.status,observed},fingerprint=digest(descriptor),old=this.#cases.get(fingerprint);
  if(old){old.occurrences++;return fingerprint}
  if(this.#cases.size>=this.#limit)throw Error("catalog capacity exhausted; export and review required");
  this.#cases.set(fingerprint,{fingerprint,...descriptor,occurrences:1});return fingerprint;
 }
 export(){return structuredClone([...this.#cases.values()].sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint)))}
}
module.exports={RegressionCatalog};
