"use strict";
const {Tribunal,signReview}=require("../intelligence/tribunal"),{canonicalDigest}=require("../apex/proof"),{fingerprint}=require("./trust-pins");
const {verifyCapsule}=require("./review-capsule");
const strict=(x,k)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function panel({reviewers,quorum,pins}){
 if(!Array.isArray(reviewers)||!pins||!pins.missionKeys||!Array.isArray(pins.missionKeys.reviewers))throw Error("independent review policy required");
 const excluded=new Set([pins.manifestSigner,pins.recoverySigner,pins.missionKeys.proof,pins.missionKeys.provider,...pins.missionKeys.reviewers.map(x=>x.fingerprint)]);
 for(const r of reviewers)if(excluded.has(fingerprint(r.publicKey)))throw Error("review key overlaps evidence role");
 return new Tribunal({reviewers,quorum});
}
async function prepare(capsule,policy,{pins,sourceRoot,author,reviewers,quorum=2,issuedAt,expiresAt}){
 if(!pins||typeof sourceRoot!=="string"||!sourceRoot||!integer(issuedAt)||!integer(expiresAt)||expiresAt<=issuedAt||expiresAt-issuedAt>86400000||typeof author!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(author))throw Error("invalid review contract");
 const tribunal=panel({reviewers,quorum,pins});
 if(reviewers.some(r=>r.id===author))throw Error("author cannot review");
 const report=await verifyCapsule(capsule,policy,{pins,sourceRoot});
 if(!report.trustPins?.matched||!report.source?.checkedAgainstLocalCheckout||report.productionAuthority!==false||report.accreditation!==false)throw Error("incomplete assurance");
 const reportDigest=canonicalDigest(report),contract={format:1,mode:"synthetic-review-council",commit:policy.commit,run:policy.run,manifestDigest:report.manifestDigest,trustDigest:report.trustPins.policyDigest,reportDigest,panelDigest:tribunal.policyDigest(),author,issuedAt,expiresAt,productionAuthority:false};
 return {contract,asset:canonicalDigest(contract),report};
}
function decision(prepared,{reviewers,quorum=2,pins,receipts,now}){
 if(!integer(now)||!prepared||!strict(prepared,["contract","asset","report"]))throw Error("invalid review request");
 const c=prepared.contract,r=prepared.report,tribunal=panel({reviewers,quorum,pins});
 if(!strict(c,["format","mode","commit","run","manifestDigest","trustDigest","reportDigest","panelDigest","author","issuedAt","expiresAt","productionAuthority"])||c.format!==1||c.mode!=="synthetic-review-council"||c.productionAuthority!==false||!integer(c.issuedAt)||!integer(c.expiresAt)||now<c.issuedAt||now>=c.expiresAt||c.expiresAt-c.issuedAt>86400000||!hash(c.reportDigest)||prepared.asset!==canonicalDigest(c)||canonicalDigest(r)!==c.reportDigest||tribunal.policyDigest()!==c.panelDigest||canonicalDigest(pins)!==c.trustDigest||r.productionAuthority!==false||r.accreditation!==false||r.source?.checkedAgainstLocalCheckout!==true||r.trustPins?.matched!==true)throw Error("review contract mismatch");
 if(!Array.isArray(receipts)||receipts.some(x=>!x?.payload||x.payload.issuedAt<c.issuedAt||x.payload.expiresAt>c.expiresAt))throw Error("review interval mismatch");
 const result=tribunal.decide({asset:prepared.asset,report:c.reportDigest,author:c.author,now,receipts});
 return {format:1,mode:"synthetic-review-decision",status:result.status==="SHADOW_APPROVED"?"REVIEW_ACCEPTED":result.status,asset:prepared.asset,reportDigest:c.reportDigest,reviewers:result.reviewers,expiresAt:result.expiresAt,blocked:structuredClone(r.blocked),productionAuthority:false,accreditation:false};
}
async function verifyDecision(capsule,policy,options,packet,now){
 const prepared=await prepare(capsule,policy,options);
 if(!strict(packet,["contract","asset","receipts"])||canonicalDigest(packet.contract)!==canonicalDigest(prepared.contract)||packet.asset!==prepared.asset)throw Error("review packet mismatch");
 return decision(prepared,{...options,receipts:packet.receipts,now});
}
module.exports={prepare,decision,verifyDecision,signReview};
