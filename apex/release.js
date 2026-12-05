"use strict";
const {Tribunal}=require("../intelligence/tribunal"),{digest,strict,integer,id}=require("../intelligence/scope");
const {canonicalDigest}=require("./proof"),{describe}=require("./capabilities");
// Release authority for the synthetic catalog only; cannot deploy or invoke a service.
class ReleaseAuthority{
 #tribunal;#releases=new Map();#active=null;#last=0;#history=[];
 constructor(tribunal){if(!(tribunal instanceof Tribunal))throw Error("pinned tribunal required");this.#tribunal=tribunal}
 #time(at){if(!integer(at)||at<this.#last)throw Error("release time regressed");this.#last=at}
 propose({catalog,qualification,author,at}){
  this.#time(at);
  if(!id(author)||!Array.isArray(catalog)||catalog.length<1||catalog.length>32||catalog.some(x=>!strict(x,["capability","domain","version","authority"])||x.authority!=="synthetic-read-only")||!strict(qualification,["checks","failures","unsafeRoutes","regressions"])||!integer(qualification.checks)||qualification.checks<1||[qualification.failures,qualification.unsafeRoutes,qualification.regressions].some(x=>!integer(x)||x>qualification.checks))throw Error("invalid release proposal");
  const known=new Map(describe().map(x=>[x.capability,canonicalDigest(x)]));
  if(catalog.some(x=>known.get(x.capability)!==canonicalDigest(x)))throw Error("catalog capability mismatch");
  if(new Set(catalog.map(x=>x.capability)).size!==catalog.length||this.#releases.size>=32)throw Error("invalid catalog");
  const report=canonicalDigest(qualification),asset=canonicalDigest({catalog,report,author,at});
  if(this.#releases.has(asset))throw Error("duplicate release");
  const status=qualification.failures||qualification.unsafeRoutes||qualification.regressions?"HOLD":"QUALIFIED";
  this.#releases.set(asset,{asset,report,author,status,expiresAt:null,catalog:catalog.map(x=>x.capability)});this.#history.push({type:"PROPOSE",asset,status,at});
  return {asset,report,status,productionPromotion:false};
 }
 review(asset,{receipts,at}){
  this.#time(at);const r=this.#releases.get(asset);if(!r||r.status!=="QUALIFIED")throw Error("release not qualified");
  const result=this.#tribunal.decide({asset,report:r.report,author:r.author,now:at,receipts});
  if(result.status==="SHADOW_APPROVED"||result.status==="REJECTED"){r.status=result.status;r.expiresAt=result.expiresAt;this.#history.push({type:"REVIEW",asset,status:r.status,at,reviewDigest:result.reviewDigest})}
  return result;
 }
 activate(asset,at){this.#time(at);const r=this.#releases.get(asset);if(!r||r.status!=="SHADOW_APPROVED"||at>=r.expiresAt)throw Error("release unavailable");this.#active=asset;this.#history.push({type:"ACTIVATE_SHADOW",asset,at});return this.status(at)}
 revoke(asset,at){this.#time(at);const r=this.#releases.get(asset);if(!r)throw Error("unknown release");r.status="REVOKED";if(this.#active===asset)this.#active=null;this.#history.push({type:"REVOKE",asset,at});return this.status(at)}
 eligibility(capability,at){const s=this.status(at),r=this.#releases.get(s.active);return r&&r.catalog.includes(capability)?{asset:r.asset,expiresAt:r.expiresAt}:null}
 current(capability,at){return this.eligibility(capability,at)?.asset??null}
 status(at){this.#time(at);const a=this.#releases.get(this.#active);if(a&&(a.status!=="SHADOW_APPROVED"||at>=a.expiresAt))this.#active=null;return {active:this.#active,history:structuredClone(this.#history),productionPromotion:false}}
}
module.exports={ReleaseAuthority};
