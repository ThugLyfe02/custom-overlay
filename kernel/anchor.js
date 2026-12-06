"use strict";
const {createPrivateKey,createPublicKey,sign,verify}=require("node:crypto");
const {replayPacket}=require("./ledger");
const DOMAIN="mav-sovereign/anchor/v1\n";
const HEX=/^[a-f0-9]{64}$/;
function payload(x){
 if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==7||x.format!==1||x.mode!=="synthetic"||typeof x.stream!=="string"||!/^[A-Za-z0-9_-]{1,80}$/.test(x.stream)||!Number.isSafeInteger(x.sequence)||x.sequence<0||typeof x.head!=="string"||typeof x.stateHash!=="string"||!HEX.test(x.head)||!HEX.test(x.stateHash)||!Number.isSafeInteger(x.issuedAt)||x.issuedAt<0)throw Error("invalid anchor payload");
 return {format:1,mode:"synthetic",stream:x.stream,sequence:x.sequence,head:x.head,stateHash:x.stateHash,issuedAt:x.issuedAt};
}
function key(x,kind){const k=x?.type===kind?x:kind==="private"?createPrivateKey(x):createPublicKey(x);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
const bytes=x=>Buffer.from(DOMAIN+JSON.stringify(payload(x)));
function signAnchor(packet,{stream,issuedAt,privateKey}){
 replayPacket(packet);
 const p=payload({format:1,mode:"synthetic",stream,sequence:packet.sequence,head:packet.head,stateHash:packet.stateHash,issuedAt});
 return {payload:p,signature:sign(null,bytes(p),key(privateKey,"private")).toString("base64")};
}
function verifyAnchor(envelope,{publicKey,stream,minSequence=0,asOf,maxAgeMs}){
 if(!envelope||Object.keys(envelope).length!==2||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))throw Error("invalid signed envelope");
 const p=payload(envelope.payload),sig=Buffer.from(envelope.signature,"base64");
 if(sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),key(publicKey,"public"),sig))throw Error("anchor signature invalid");
 if(p.stream!==stream||!Number.isSafeInteger(minSequence)||minSequence<0||p.sequence<minSequence)throw Error("anchor stream or sequence mismatch");
 if(!Number.isSafeInteger(asOf)||asOf<0||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0||p.issuedAt>asOf||asOf-p.issuedAt>maxAgeMs)throw Error("anchor freshness mismatch");
 return Object.freeze({head:p.head,sequence:p.sequence,stateHash:p.stateHash});
}
module.exports={signAnchor,verifyAnchor};
