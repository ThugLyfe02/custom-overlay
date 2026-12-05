"use strict";
const {createPublicKey,createPrivateKey,sign,verify}=require("node:crypto");
const {id,integer,strict,digest}=require("./scope");
const HEX=/^[a-f0-9]{64}$/;
const hash=x=>typeof x==="string"&&HEX.test(x);
const DOMAIN="mav-sovereign/capital-review/v1\n";
function payload(x){
 if(!strict(x,["format","asset","report","author","reviewer","decision","issuedAt","expiresAt"])||x.format!==1||!hash(x.asset)||!hash(x.report)||!id(x.author)||!id(x.reviewer)||x.author===x.reviewer||!["SHADOW_ONLY","REJECT"].includes(x.decision)||!integer(x.issuedAt)||!integer(x.expiresAt)||x.expiresAt<=x.issuedAt)throw Error("invalid review payload");
 return {format:1,asset:x.asset,report:x.report,author:x.author,reviewer:x.reviewer,decision:x.decision,issuedAt:x.issuedAt,expiresAt:x.expiresAt};
}
function key(x,kind){const k=x?.type===kind?x:kind==="private"?createPrivateKey(x):createPublicKey(x);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
const bytes=x=>Buffer.from(DOMAIN+JSON.stringify(payload(x)));
function signReview(x,privateKey){const p=payload(x);return {payload:p,signature:sign(null,bytes(p),key(privateKey,"private")).toString("base64")}}
class Tribunal{
 #pins=new Map();#quorum;#policyDigest;
 constructor({reviewers,quorum=2}){
  if(!Array.isArray(reviewers)||reviewers.length<2||reviewers.length>16||!integer(quorum)||quorum<2||quorum>reviewers.length)throw Error("invalid tribunal configuration");
  const fingerprints=new Set();
  for(const r of reviewers){
   if(!strict(r,["id","publicKey"])||!id(r.id)||this.#pins.has(r.id))throw Error("invalid reviewer");
   const k=key(r.publicKey,"public"),f=k.export({type:"spki",format:"der"}).toString("hex");
   if(fingerprints.has(f))throw Error("reviewers share a signing key");
   fingerprints.add(f);this.#pins.set(r.id,k);
  }
  this.#quorum=quorum;
  this.#policyDigest=digest({quorum,reviewers:[...this.#pins].map(([id,k])=>({id,key:k.export({type:"spki",format:"der"}).toString("hex")})).sort((a,b)=>a.id.localeCompare(b.id))});
 }
 policyDigest(){return this.#policyDigest}
 decide({asset,report,author,now,receipts}){
  if(!hash(asset)||!hash(report)||!id(author)||!integer(now)||!Array.isArray(receipts)||receipts.length>16)throw Error("invalid tribunal request");
  const seen=new Set(),approved=[];
  for(const r of receipts){
   if(!strict(r,["payload","signature"])||typeof r.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(r.signature))throw Error("invalid review envelope");
   const p=payload(r.payload),k=this.#pins.get(p.reviewer),sig=Buffer.from(r.signature,"base64");
   if(!k||seen.has(p.reviewer)||sig.length!==64||sig.toString("base64")!==r.signature||!verify(null,bytes(p),k,sig))throw Error("review signature or independence failure");
   if(p.asset!==asset||p.report!==report||p.author!==author||p.issuedAt>now||p.expiresAt<=now)throw Error("stale or mismatched review");
   seen.add(p.reviewer);approved.push(p);
  }
  const veto=approved.some(p=>p.decision==="REJECT"),status=veto?"REJECTED":approved.length>=this.#quorum?"SHADOW_APPROVED":"INSUFFICIENT_REVIEW";
  return {status,asset,report,reviewers:[...seen].sort(),reviewDigest:digest(receipts),expiresAt:approved.length?Math.min(...approved.map(x=>x.expiresAt)):null,productionPromotion:false};
 }
}
module.exports={Tribunal,signReview,hash};
