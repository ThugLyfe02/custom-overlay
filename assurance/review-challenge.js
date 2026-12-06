"use strict";
const assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto"),{verifyCapsule,verifyBytes}=require("./review-capsule"),{pinsFromEvidence}=require("./trust-pins"),{validate}=require("./source-inventory"),{prepare,decision,verifyDecision,signReview}=require("./review-council");
async function qualify(capsule,policy,sourceRoot){
 const bytes=verifyBytes(capsule,policy),json=name=>JSON.parse(bytes.entries.get(name).toString("utf8"));
 const pins=pinsFromEvidence({convergence:json("convergence.json"),recovery:json("recovery.json"),source:validate(json("source-inventory.json"),policy.commit),manifestKey:policy.publicKey});
 const keys=Array.from({length:3},()=>generateKeyPairSync("ed25519")),reviewers=keys.map((k,i)=>({id:"reviewer-"+i,publicKey:k.publicKey}));
 const options={pins,sourceRoot,author:"fixture-author",reviewers,quorum:2,issuedAt:100,expiresAt:200};
 const prepared=await prepare(capsule,policy,options),receipt=(i,decision)=>signReview({format:1,asset:prepared.asset,report:prepared.contract.reportDigest,author:options.author,reviewer:reviewers[i].id,decision,issuedAt:110,expiresAt:190},keys[i].privateKey);
 const approvals=[receipt(0,"SHADOW_ONLY"),receipt(1,"SHADOW_ONLY")],veto=receipt(2,"REJECT"),check=(receipts,now=120)=>decision(prepared,{...options,receipts,now});
 assert.equal(check(approvals.slice(0,1)).status,"INSUFFICIENT_REVIEW");assert.equal(check(approvals).status,"REVIEW_ACCEPTED");assert.equal(check([...approvals,veto]).status,"REJECTED");
 const packet={contract:prepared.contract,asset:prepared.asset,receipts:approvals},accepted=await verifyDecision(capsule,policy,options,packet,120);assert.equal(accepted.status,"REVIEW_ACCEPTED");
 const cases=[];
 async function reject(id,fn){try{await fn();throw Error("UNEXPECTED_ACCEPTANCE:"+id)}catch(e){if(e.message.startsWith("UNEXPECTED_ACCEPTANCE:"))throw e;cases.push({id,status:"REJECTED"})}}
 const clone=()=>structuredClone(pins);
 await reject("manifest-key-substitution",()=>verifyCapsule(capsule,{...policy,publicKey:keys[0].publicKey}));
 await reject("missing-restart-anchor",()=>{const p=clone();delete p.missionAnchors.restartControl;return verifyCapsule(capsule,policy,{pins:p})});
 await reject("changed-recovery-seal",()=>{const p=clone();p.recoveryAfter="0".repeat(64);return verifyCapsule(capsule,policy,{pins:p})});
 await reject("source-tree-substitution",()=>{const p=clone();p.sourceTree="0".repeat(40);return verifyCapsule(capsule,policy,{pins:p})});
 await reject("role-key-reuse",()=>prepare(capsule,policy,{...options,reviewers:[{id:"reviewer-0",publicKey:policy.publicKey},reviewers[1]]}));
 await reject("duplicate-review",()=>check([approvals[0],approvals[0]]));
 await reject("expired-review",()=>check(approvals,190));
 await reject("altered-assessment",()=>{const p=structuredClone(prepared);p.report.blocked=[];return decision(p,{...options,receipts:approvals,now:120})});
 await reject("review-packet-substitution",()=>verifyDecision(capsule,policy,options,{...packet,asset:"0".repeat(64)},120));
 const signedFalseReports=await require("./semantic-challenge").qualify(capsule);
 return {format:1,mode:"synthetic-adversarial-review",cases,signedFalseReports,accepted,insufficient:check(approvals.slice(0,1)),veto:check([...approvals,veto]),packet,vetoReceipt:veto,reviewers:keys.map((k,i)=>({id:reviewers[i].id,pem:k.publicKey.export({type:"spki",format:"pem"})})),pins,productionAuthority:false,notes:"All keys and pins originate from CI synthetic fixtures. Not independently administered trust. Rejections are deliberate mutations, not a penetration test."};
}
if(require.main===module){const [file,commit,run,keyPath,root]=process.argv.slice(2),{loadBounded}=require("./review-capsule");qualify(JSON.parse(loadBounded(file).toString("utf8")),{commit,run,publicKey:loadBounded(keyPath,65536)},root).then(r=>{console.error("COUNCIL: "+r.cases.length+" adversarial cases rejected; "+r.signedFalseReports.length+" authenticated false reports rejected; quorum, veto and exact replay verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1})}
module.exports={qualify};
