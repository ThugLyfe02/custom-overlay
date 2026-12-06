"use strict";
const assert=require("node:assert/strict"),{loadBounded}=require("./review-capsule"),{verifyDecision}=require("./review-council"),{canonicalDigest}=require("../apex/proof");
async function replay(capsule,policy,challenge,{pins,reviewers,sourceRoot,author,quorum,issuedAt,expiresAt,now}){
 // Inputs are provided by the verifier's trusted policy, not selected by the packet.
 const options={pins,reviewers,sourceRoot,author,quorum,issuedAt,expiresAt};
 const accepted=await verifyDecision(capsule,policy,options,challenge.packet,now);
 assert.equal(accepted.status,"REVIEW_ACCEPTED");assert.equal(canonicalDigest(accepted),canonicalDigest(challenge.accepted),"accepted report mismatch");
 const rejected=await verifyDecision(capsule,policy,options,{...challenge.packet,receipts:[...challenge.packet.receipts,challenge.vetoReceipt]},now);
 assert.equal(rejected.status,"REJECTED");assert.equal(canonicalDigest(rejected),canonicalDigest(challenge.veto),"veto report mismatch");
 return {format:1,mode:"synthetic-council-replay",asset:accepted.asset,acceptanceVerified:true,vetoVerified:true,blocked:accepted.blocked,productionAuthority:false,accreditation:false};
}
async function main(){
 const [file,commit,run,keyPath,challengeFile,trustFile,sourceRoot]=process.argv.slice(2);
 if(!sourceRoot)throw Error("usage: council-verify.js capsule commit run public-key.pem challenge.json trusted-policy.json checkout");
 const json=(p,limit)=>JSON.parse(loadBounded(p,limit).toString("utf8")),trust=json(trustFile,65536);
 const result=await replay(json(file),{commit,run,publicKey:loadBounded(keyPath,65536)},json(challengeFile,2*1024*1024),{...trust,reviewers:trust.reviewers.map(x=>({id:x.id,publicKey:x.pem})),sourceRoot});
 console.error("COUNCIL REPLAY: exact review acceptance and veto independently verified");console.log(JSON.stringify(result,null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={replay};
