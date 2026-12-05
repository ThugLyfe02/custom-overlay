"use strict";
const assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto"),{digest}=require("./scope"),{signDataset,qualifyTransfer}=require("./transfer-dataset"),{allocateBatch}=require("./capital-allocator");
function qualify(){
 const ka=generateKeyPairSync("ed25519"),kb=generateKeyPairSync("ed25519"),pins=new Map([["fixture-train",ka.publicKey],["fixture-hold",kb.publicKey]]);
 const make=(prefix,adjudicator,offset)=>({format:1,mode:"synthetic",datasetId:prefix,adjudicator,sourceDigest:digest(prefix),issuedAt:10000,rows:Array.from({length:512},(_,i)=>({id:prefix+"-"+i,group:prefix+"-g"+Math.floor(i/16),domain:i%2?"real-estate":"civil-engineering",observedAt:offset+i,primary:i%8!==0,independent:i%4!==0,contradiction:i%16===3,truth:i%32===7?false:i%8!==0&&i%4!==0&&i%16!==3}))});
 const training=signDataset(make("train","fixture-train",1),ka.privateKey),holdout=signDataset(make("hold","fixture-hold",2000),kb.privateKey);
 const transfer=qualifyTransfer({training,holdout,pins,now:10001});assert.equal(transfer.selected,"contradiction-aware");assert.equal(transfer.eligibleForReview,true);
 const allocation=allocateBatch([{id:"large",units:6,benefitMicros:12,eligible:true},{id:"left",units:5,benefitMicros:9,eligible:true},{id:"right",units:5,benefitMicros:9,eligible:true},{id:"unqualified",units:1,benefitMicros:100,eligible:false}],10);
 assert.deepEqual(allocation.selected,["left","right"]);
 return {mode:"synthetic-transfer-qualification",transfer,allocation,corpora:{training,holdout},publicKeys:[...pins].map(([id,k])=>({id,pem:k.export({type:"spki",format:"pem"})})),productionPromotion:false,notes:"Complete synthetic signed corpora for reproduction. Fixture keys are ephemeral and do not establish independent institutional review."};
}
if(require.main===module){const r=qualify();console.error("TRANSFER V2: "+r.transfer.baseline.cases+" holdout rows, "+r.transfer.baseline.groups+" disjoint holdout groups; false accepts "+r.transfer.baseline.falseAccepts+" -> "+r.transfer.candidate.falseAccepts+"; exact budget allocation verified");console.log(JSON.stringify(r,null,2))}
module.exports={qualify};
