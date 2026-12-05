"use strict";
const {createPublicKey,createPrivateKey,sign,verify}=require("node:crypto");
const {EvidenceStore,canonicalEvidence}=require("./evidence"),{id,integer,strict,scope,scopeKey}=require("./scope");
const DOMAIN="mav-sovereign/evidence/v1\n";
function key(x,kind){const k=x?.type===kind?x:kind==="public"?createPublicKey(x):createPrivateKey(x);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
function payload(raw){
 if(!strict(raw,["format","scope","issuedAt","record"])||raw.format!==1||!integer(raw.issuedAt))throw Error("invalid signed evidence");
 const s=scope(raw.scope),record=canonicalEvidence(raw.record);
 if(record.knownAt>raw.issuedAt||record.expiresAt<=raw.issuedAt)throw Error("invalid evidence issuance interval");
 return {format:1,scope:s,issuedAt:raw.issuedAt,record};
}
const bytes=x=>Buffer.from(DOMAIN+JSON.stringify(payload(x)));
function signEvidence(requested,raw,{issuedAt,privateKey}){
 const p=payload({format:1,scope:requested,issuedAt,record:raw});
 return {payload:p,signature:sign(null,bytes(p),key(privateKey,"private")).toString("base64")};
}
class SignedEvidence{
 #store;#keys=new Map();#clock;#last=0;#maxAge;
 constructor({issuers,authorize,clock=()=>Date.now(),maxAgeMs=30000}){
  if(!Array.isArray(issuers)||issuers.length<1||issuers.length>64||typeof clock!=="function"||!integer(maxAgeMs)||maxAgeMs<1||maxAgeMs>60000)throw Error("invalid signed evidence boundary");
  const groups={};const seenKeys=new Map();
  for(const x of issuers){
   if(!strict(x,["source","group","publicKey"])||!id(x.source)||!id(x.group)||this.#keys.has(x.source))throw Error("invalid issuer");
   const k=key(x.publicKey,"public"),fingerprint=k.export({type:"spki",format:"der"}).toString("hex");
   if(seenKeys.has(fingerprint)&&seenKeys.get(fingerprint)!==x.group)throw Error("same signing key cannot represent independent groups");
   seenKeys.set(fingerprint,x.group);this.#keys.set(x.source,k);
   Object.defineProperty(groups,x.source,{value:x.group,enumerable:true});
  }
  this.#store=new EvidenceStore({sources:[...this.#keys.keys()],sourceGroups:groups,authorize});this.#clock=clock;this.#maxAge=maxAgeMs;
 }
 #now(){const now=this.#clock();if(!integer(now)||now<this.#last)throw Error("evidence clock regressed");this.#last=now;return now}
 ingest(requested,envelope){
  if(!strict(envelope,["payload","signature"])||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))throw Error("invalid evidence envelope");
  const p=payload(envelope.payload),s=scope(requested),now=this.#now();
  if(scopeKey(s)!==scopeKey(p.scope)||p.issuedAt>now||now-p.issuedAt>this.#maxAge||p.record.expiresAt<=now)throw Error("signed scope or freshness mismatch");
  const k=this.#keys.get(p.record.source),sig=Buffer.from(envelope.signature,"base64");
  if(!k||sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),k,sig))throw Error("evidence signature invalid");
  return this.#store.ingest(s,p.record);
 }
 // Callers cannot access unsigned ingestion through this wrapper.
 inspect(s,ref,asOf){return this.#store.inspect(s,ref,asOf)}
 assess(s,q){return this.#store.assess(s,q)}
 questions(s,q){return this.#store.questions(s,q)}
 epoch(s){return this.#store.epoch(s)}
 revoke(s,id,at){return this.#store.revoke(s,id,at)}
}
module.exports={SignedEvidence,signEvidence};
