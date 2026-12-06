"use strict";
const {createPublicKey,createHash}=require("node:crypto"),{canonicalDigest}=require("../apex/proof");
const strict=(x,k)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const h=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function fingerprint(k){const key=k?.type==="public"?k:createPublicKey(k);if(key.asymmetricKeyType!=="ed25519")throw Error("Ed25519 public key required");return createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex")}
function anchor(a){if(!strict(a,["sequence","head"])||!Number.isSafeInteger(a.sequence)||a.sequence<0||a.sequence>8192||!h(a.head))throw Error("invalid trust anchor");return {sequence:a.sequence,head:a.head}}
function keyPins(keys){
 if(!strict(keys,["proof","provider","reviewers"])||!Array.isArray(keys.reviewers)||keys.reviewers.length<2||keys.reviewers.length>16)throw Error("incomplete mission key pins");
 const reviewers=keys.reviewers.map(r=>{if(!strict(r,["id","pem"])||typeof r.id!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(r.id))throw Error("invalid reviewer pin");return {id:r.id,fingerprint:fingerprint(r.pem)}}).sort((a,b)=>a.id.localeCompare(b.id));
 if(new Set(reviewers.map(r=>r.id)).size!==reviewers.length)throw Error("duplicate reviewer pin");
 const proof=fingerprint(keys.proof),provider=fingerprint(keys.provider);
 return {proof,provider,reviewers};
}
function pinsFromEvidence({convergence:c,recovery:r,source,manifestKey}){
 if(!c?.restartEvidence||!c.restartControl||!r?.before?.payload||!r?.after?.payload)throw Error("incomplete continuity evidence");
 const keys=keyPins(c.publicKeys);
 const pins={format:1,mode:"synthetic-review-pins",manifestSigner:fingerprint(manifestKey),sourceTree:source.tree,sourceInventory:source.inventoryDigest,missionKeys:keys,missionAnchors:{flight:anchor(c.anchor),release:anchor(c.releaseAnchor),control:anchor({sequence:c.controlBefore.sequence,head:c.controlBefore.head}),restartFlight:anchor(c.restartFlightAnchor),restartControl:anchor({sequence:c.restartControl.sequence,head:c.restartControl.head})},recoverySigner:fingerprint(r.publicKey),recoveryBefore:canonicalDigest(r.before.payload),recoveryAfter:canonicalDigest(r.after.payload)};
 const identities=[pins.manifestSigner,keys.proof,keys.provider,...keys.reviewers.map(x=>x.fingerprint),pins.recoverySigner];if(new Set(identities).size!==identities.length)throw Error("cross-role key reuse");
 if(typeof pins.sourceTree!=="string"||!/^[a-f0-9]{40}$/.test(pins.sourceTree)||!h(pins.sourceInventory))throw Error("invalid source pins");
 return pins;
}
function checkPins(expected,evidence){
 const actual=pinsFromEvidence(evidence);
 if(!strict(expected,Object.keys(actual))||canonicalDigest(expected)!==canonicalDigest(actual))throw Error("complete trust pin mismatch");
 return {matched:true,policyDigest:canonicalDigest(actual),roles:4+actual.missionKeys.reviewers.length,missionAnchors:5,productionAuthority:false};
}
module.exports={fingerprint,pinsFromEvidence,checkPins};
