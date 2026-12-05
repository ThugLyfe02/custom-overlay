"use strict";
const {sign,verify,createPublicKey,createPrivateKey}=require("node:crypto");
const {strict,id,integer,scope,scopeKey}=require("../intelligence/scope");
const {encode}=require("../intelligence/scientific-vault"),{canonicalDigest}=require("./proof");
const {describe}=require("./capabilities"),{ControlJournal}=require("./control-journal");
const DOMAIN=Buffer.from("mav-sovereign/connector-snapshot/v1\n");
const KNOWN=new Set(describe().map(x=>x.capability));
function key(raw,type){const k=raw?.type===type?raw:type==="private"?createPrivateKey(raw):createPublicKey(raw);if(k.type!==type||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 required");return k}
function canonical(x){
 if(!strict(x,["format","mode","provider","scopeDigest","capability","version","issuedAt","expiresAt","input"])||x.format!==1||x.mode!=="synthetic-snapshot"||!id(x.provider)||typeof x.scopeDigest!=="string"||!/^[a-f0-9]{64}$/.test(x.scopeDigest)||!KNOWN.has(x.capability)||!integer(x.version)||x.version<1||!integer(x.issuedAt)||!integer(x.expiresAt)||x.expiresAt<=x.issuedAt||encode(x.input).length>65536)throw Error("invalid connector snapshot");
 return structuredClone(x);
}
const bytes=p=>Buffer.concat([DOMAIN,encode(canonical(p))]);
function signSnapshot(p,privateKey){const payload=canonical(p);return {payload,signature:sign(null,bytes(payload),key(privateKey,"private")).toString("base64")}}
class SnapshotGateway{
 #providers=new Map();#control;#authorize;#latest=new Map();#limit;
 constructor({providers,authorize,maxSnapshots=256,control=null}){
  if(!Array.isArray(providers)||providers.length<1||providers.length>32||typeof authorize!=="function"||!integer(maxSnapshots)||maxSnapshots<1||maxSnapshots>1024)throw Error("invalid gateway policy");
  if(control!==null&&!(control instanceof ControlJournal))throw Error("invalid control journal");this.#control=control;
  this.#authorize=authorize;this.#limit=maxSnapshots;
  for(const p of providers){
   if(!strict(p,["id","publicKey","capabilities"])||!id(p.id)||this.#providers.has(p.id)||!Array.isArray(p.capabilities)||!p.capabilities.length||p.capabilities.some(c=>!KNOWN.has(c)))throw Error("invalid provider pin");
   this.#providers.set(p.id,{key:key(p.publicKey,"public"),capabilities:new Set(p.capabilities),failures:0,open:false});
  }
  if(control)control.pinGateway(canonicalDigest({maxSnapshots,providers:[...this.#providers].map(([id,p])=>({id,key:p.key.export({type:"spki",format:"der"}).toString("hex"),capabilities:[...p.capabilities].sort()})).sort((a,b)=>a.id.localeCompare(b.id))}));
 }
 #scope(s){s=scope(s);let current;try{current=scope(this.#authorize(s.session,"connector-read"))}catch{throw Error("connector scope denied")}if(!s.optIn||scopeKey(current)!==scopeKey(s))throw Error("connector scope denied");return s}
 read(requested,envelope,now){
  const s=this.#scope(requested);
  if(!integer(now)||!strict(envelope,["payload","signature"]))throw Error("invalid snapshot request");
  const p=canonical(envelope.payload),provider=this.#providers.get(p.provider);
  if(!provider||!provider.capabilities.has(p.capability)||provider.open)throw Error("provider unavailable");
  if(p.scopeDigest!==scopeKey(s)||now<p.issuedAt||now>=p.expiresAt)throw Error("snapshot scope or freshness mismatch");
  const sig=typeof envelope.signature==="string"?Buffer.from(envelope.signature,"base64"):Buffer.alloc(0);
  if(sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),provider.key,sig))throw Error("snapshot signature invalid");
  const k=canonicalDigest([p.scopeDigest,p.provider,p.capability]),d=canonicalDigest(p),prior=this.#control?this.#control.snapshot(k):this.#latest.get(k);
  if(prior&&(p.version<prior.version||p.version===prior.version&&prior.digest!==d))throw Error("snapshot rollback or equivocation");
  if(!prior&&(this.#control?this.#control.snapshotCount():this.#latest.size)>=this.#limit)throw Error("snapshot capacity");
  if(this.#control)this.#control.accept(k,p.version,d);
  this.#latest.set(k,{version:p.version,digest:d});
  return {provider:p.provider,capability:p.capability,version:p.version,input:structuredClone(p.input),digest:d,expiresAt:p.expiresAt,productionAuthority:false};
 }
 // Trusted operator controls, not driven by untrusted rejected signatures.
 recordFailure(provider){const p=this.#providers.get(provider);if(!p)throw Error("unknown provider");if(++p.failures>=3)p.open=true}
 reset(provider){const p=this.#providers.get(provider);if(!p)throw Error("unknown provider");p.failures=0;p.open=false}
}
module.exports={SnapshotGateway,signSnapshot};
