"use strict";
const {sign,verify,createPublicKey,createPrivateKey}=require("node:crypto");
const {strict,integer,digest,id}=require("../intelligence/scope"),{encode}=require("../intelligence/scientific-vault");
const H=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),DOMAIN="mav-sovereign/apex-proof/v1\n";
const canonicalDigest=x=>digest(JSON.parse(encode(x)));
function canonical(p){
 if(!strict(p,["format","mode","capability","scopeDigest","inputDigest","outputDigest","releaseAsset","dependencies","issuedAt","expiresAt","productionAuthority"])||p.format!==1||p.mode!=="synthetic-apex-proof"||typeof p.capability!=="string"||p.capability.length>80||![p.scopeDigest,p.inputDigest,p.outputDigest].every(H)||p.releaseAsset!==null&&!H(p.releaseAsset)||!integer(p.issuedAt)||!integer(p.expiresAt)||p.expiresAt<=p.issuedAt||p.productionAuthority!==false||!Array.isArray(p.dependencies)||p.dependencies.length<1||p.dependencies.length>8)throw Error("invalid proof");
 const names=new Set();const dependencies=p.dependencies.map(d=>{if(!strict(d,["id","version"])||!id(d.id)||names.has(d.id)||!integer(d.version)||d.version<1)throw Error("invalid proof dependency");names.add(d.id);return {id:d.id,version:d.version}}).sort((a,b)=>a.id.localeCompare(b.id));
 return {...p,dependencies};
}
function key(x,kind){const k=x?.type===kind?x:kind==="public"?createPublicKey(x):createPrivateKey(x);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
const bytes=p=>Buffer.concat([Buffer.from(DOMAIN),encode(canonical(p))]);
function signProof(p,privateKey){const payload=canonical(p);return {payload,signature:sign(null,bytes(payload),key(privateKey,"private")).toString("base64")}}
function verifyProof(envelope,{publicKey,now,capability,scopeDigest,input,result,dependencies,releaseAsset=null}){
 if(!strict(envelope,["payload","signature"])||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)||!integer(now))throw Error("invalid proof envelope");
 const p=canonical(envelope.payload),s=Buffer.from(envelope.signature,"base64");
 if(s.length!==64||s.toString("base64")!==envelope.signature||!verify(null,bytes(p),key(publicKey,"public"),s))throw Error("proof signature invalid");
 const expected=canonical({...p,dependencies}).dependencies;
 if(p.releaseAsset!==releaseAsset||p.capability!==capability||p.scopeDigest!==scopeDigest||p.inputDigest!==canonicalDigest(input)||p.outputDigest!==canonicalDigest(result)||canonicalDigest(p.dependencies)!==canonicalDigest(expected)||p.issuedAt>now||p.expiresAt<=now)throw Error("proof binding or freshness mismatch");
 return {verified:true,productionAuthority:false};
}
module.exports={signProof,verifyProof,canonicalDigest};
