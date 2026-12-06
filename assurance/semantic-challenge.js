"use strict";
const {createHash,generateKeyPairSync,sign}=require("node:crypto"),assert=require("node:assert/strict");
const {verifyBytes,verifyCapsule}=require("./review-capsule");
// Trusted test fixture only. Re-sign a deliberately false report to distinguish
// byte authentication from semantic validity. No production key is accepted.
function mutate(capsule,filename,change){
 const copy=structuredClone(capsule),entry=copy.entries.find(e=>e.name===filename),file=copy.manifest.payload.files.find(e=>e.name===filename);
 if(!entry||!file)throw Error("unknown fixture entry");
 const parsed=JSON.parse(Buffer.from(entry.base64,"base64").toString("utf8"));change(parsed);
 const bytes=Buffer.from(JSON.stringify(parsed));entry.base64=bytes.toString("base64");file.bytes=bytes.length;file.sha256=createHash("sha256").update(bytes).digest("hex");
 const keys=generateKeyPairSync("ed25519"),body=Buffer.from("mav-sovereign/qualification-manifest/v1\n"+JSON.stringify(copy.manifest.payload));
 copy.manifest.signature=sign(null,body,keys.privateKey).toString("base64");
 return {capsule:copy,policy:{commit:copy.manifest.payload.commit,run:copy.manifest.payload.run,publicKey:keys.publicKey}};
}
async function qualify(capsule){
 const cases=[
 ["disclosure-counterexample","disclosure.json",x=>{x.reference.counterexamples.push({property:"fixture",path:[]})}],
 ["compute-inflation","single-flight.json",x=>{x.metrics.coalesced++}],
 ["provenance-substitution","provenance.json",x=>{x.run="999"}],
 ["recovery-seal-mutation","recovery.json",x=>{x.after.payload.interrupted=[]}],
 ["hud-selection-substitution","hud-draft.json",x=>{x.selected="0".repeat(64)}],
 ["mission-finding-suppression","convergence.json",x=>{x.evidence[0].dossier.findings=[]}],
 ["optimization-gate-inversion","capital-v2.json",x=>{x.eligible=!x.eligible}]
 ];
 const results=[];
 for(const [id,file,change] of cases){
  const x=mutate(capsule,file,change);assert.equal(verifyBytes(x.capsule,x.policy).integrity.verified,true);
  let rejected=false;try{await verifyCapsule(x.capsule,x.policy)}catch{rejected=true}
  assert.ok(rejected,"semantic mutation accepted: "+id);
  results.push({id,file,signatureVerified:true,semanticRejected:true});
 }
 return results;
}
module.exports={qualify,mutate};
