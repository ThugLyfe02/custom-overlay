"use strict";
const {sign,verify,createPrivateKey,createPublicKey}=require("node:crypto");
const {strict,id,integer}=require("../intelligence/scope"),{encode}=require("../intelligence/scientific-vault");
const {canonicalDigest}=require("./proof"),{ControlJournal}=require("./control-journal"),{FlightRecorder}=require("./flight-recorder"),{DurableReleaseAuthority}=require("./durable-release"),{ApexMatrix}=require("./matrix");
const DOMAIN=Buffer.from("mav-sovereign/recovery-seal/v1\n"),H=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function anchor(x){if(!strict(x,["head","sequence"])||!H(x.head)||!integer(x.sequence)||x.sequence>8192)throw Error("invalid recovery anchor");return {head:x.head,sequence:x.sequence}}
function canonical(p){
 if(!strict(p,["format","mode","stream","issuedAt","anchors","interrupted","productionAuthority"])||p.format!==1||p.mode!=="synthetic-recovery-seal"||!id(p.stream)||!integer(p.issuedAt)||p.productionAuthority!==false||!strict(p.anchors,["control","flight","release"])||!Array.isArray(p.interrupted)||p.interrupted.length>256)throw Error("invalid recovery seal");
 const seen=new Set(),interrupted=p.interrupted.map(x=>{
  if(!strict(x,["mission","steps","budget"])||!H(x.mission)||seen.has(x.mission)||!integer(x.steps)||!integer(x.budget)||x.budget<1||x.budget>32||x.steps>x.budget)throw Error("invalid interrupted mission");
  seen.add(x.mission);return {mission:x.mission,steps:x.steps,budget:x.budget};
 }).sort((a,b)=>a.mission.localeCompare(b.mission));
 return {format:1,mode:p.mode,stream:p.stream,issuedAt:p.issuedAt,anchors:{control:anchor(p.anchors.control),flight:anchor(p.anchors.flight),release:anchor(p.anchors.release)},interrupted,productionAuthority:false};
}
function key(raw,type){const k=raw?.type===type?raw:type==="private"?createPrivateKey(raw):createPublicKey(raw);if(k.type!==type||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 required");return k}
const bytes=p=>Buffer.concat([DOMAIN,encode(canonical(p))]);
function observe({control,flight,release,matrix}){
 if(!(control instanceof ControlJournal)||!(flight instanceof FlightRecorder)||!(release instanceof DurableReleaseAuthority)||!(matrix instanceof ApexMatrix)||!matrix.usesRelease(release)||!matrix.usesControl(control))throw Error("recovery components not connected");
 if(matrix.metrics().inFlight!==0)throw Error("matrix not quiescent");
 return {anchors:{control:control.anchor(),flight:flight.anchor(),release:release.anchor()},interrupted:flight.interrupted()};
}
function sealRecovery(components,{stream,issuedAt,privateKey,acknowledgeInterrupted=false}){
 if(typeof acknowledgeInterrupted!=="boolean")throw Error("invalid recovery acknowledgment");
 const state=observe(components);
 if(state.interrupted.length&&!acknowledgeInterrupted)throw Error("interrupted mission requires explicit reconciliation");
 const payload=canonical({format:1,mode:"synthetic-recovery-seal",stream,issuedAt,...state,productionAuthority:false});
 return {payload,signature:sign(null,bytes(payload),key(privateKey,"private")).toString("base64")};
}
function verifySeal(envelope,{publicKey,stream,now,maxAgeMs,minSequences={control:0,flight:0,release:0}}){
 if(!strict(envelope,["payload","signature"])||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)||!id(stream)||!integer(now)||!integer(maxAgeMs)||!strict(minSequences,["control","flight","release"])||Object.values(minSequences).some(x=>!integer(x)))throw Error("invalid recovery trust contract");
 const p=canonical(envelope.payload),sig=Buffer.from(envelope.signature,"base64");
 if(sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),key(publicKey,"public"),sig))throw Error("recovery signature invalid");
 if(p.stream!==stream||p.issuedAt>now||now-p.issuedAt>maxAgeMs)throw Error("recovery stream or freshness mismatch");
 if(Object.keys(p.anchors).some(k=>p.anchors[k].sequence<minSequences[k]))throw Error("recovery rollback");
 return structuredClone(p);
}
function matchRecovery(components,payload){
 const p=canonical(payload),actual=observe(components);
 if(canonicalDigest(actual.anchors)!==canonicalDigest(p.anchors)||canonicalDigest(actual.interrupted)!==canonicalDigest(p.interrupted))throw Error("coordinated recovery mismatch");
 return {matched:true,interrupted:actual.interrupted.length,productionAuthority:false};
}
module.exports={sealRecovery,verifySeal,matchRecovery};
