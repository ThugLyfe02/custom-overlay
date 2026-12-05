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
 usesControl(control){return this.#control===control&&control!==null}
 #scope(s){s=scope(s);let current;try{current=scope(this.#authorize(s.session,"connector-read"))}catch{throw Error("connector scope denied")}if(!s.optIn||scopeKey(current)!==scopeKey(s))throw Error("connector scope denied");return s}
 #validate(s,envelope,now,expected){
  if(!integer(now)||!strict(envelope,["payload","signature"]))throw Error("invalid snapshot request");
  const p=canonical(envelope.payload),provider=this.#providers.get(p.provider);
  if(!provider||!provider.capabilities.has(p.capability)||(this.#control?this.#control.providerFailures(p.provider)>=3:provider.open))throw Error("provider unavailable");
  if(expected!==null&&p.capability!==expected)throw Error("snapshot capability mismatch");
  if(p.scopeDigest!==scopeKey(s)||now<p.issuedAt||now>=p.expiresAt)throw Error("snapshot scope or freshness mismatch");
  if(typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))throw Error("snapshot signature invalid");
  const sig=Buffer.from(envelope.signature,"base64");
  if(sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),provider.key,sig))throw Error("snapshot signature invalid");
  const stream=canonicalDigest([p.scopeDigest,p.provider,p.capability]),digest=canonicalDigest(p),prior=this.#control?this.#control.snapshot(stream):this.#latest.get(stream);
  if(prior&&(p.version<prior.version||p.version===prior.version&&prior.digest!==digest))throw Error("snapshot rollback or equivocation");
  return {watermark:{stream,version:p.version,digest},prior,output:{provider:p.provider,capability:p.capability,version:p.version,input:structuredClone(p.input),digest,expiresAt:p.expiresAt,productionAuthority:false}};
 }
 readMany(requested,items,now,{currentOnly=false}={}){
  const s=this.#scope(requested);
  if(!Array.isArray(items)||items.length<1||items.length>8||typeof currentOnly!=="boolean")throw Error("invalid snapshot batch");
  const entries=items.map(item=>{
   if(!strict(item,["capability","envelope"])||item.capability!==null&&!KNOWN.has(item.capability))throw Error("invalid snapshot item");
   return this.#validate(s,item.envelope,now,item.capability);
  });
  if(new Set(entries.map(e=>e.watermark.stream)).size!==entries.length)throw Error("duplicate snapshot stream");
  if(currentOnly){
   if(entries.some(e=>!e.prior||e.prior.version!==e.watermark.version||e.prior.digest!==e.watermark.digest))throw Error("snapshot not admitted");
   return entries.map(e=>e.output);
  }
  const count=this.#control?this.#control.snapshotCount():this.#latest.size;
  if(count+entries.filter(e=>!e.prior).length>this.#limit)throw Error("snapshot capacity");
  // No persistent or in-memory change before every signature, version and
  // scope has been validated. The whole batch is one durable journal event.
  this.#scope(s);
  if(this.#control)this.#control.acceptBatch(entries.map(e=>e.watermark));
  else for(const e of entries)this.#latest.set(e.watermark.stream,{version:e.watermark.version,digest:e.watermark.digest});
  return entries.map(e=>e.output);
 }
 read(requested,envelope,now){return this.readMany(requested,[{capability:null,envelope}],now)[0]}
 current(requested,items,now){return this.readMany(requested,items,now,{currentOnly:true})}

 // Trusted operator controls, not driven by untrusted rejected signatures.
 recordFailure(provider){const p=this.#providers.get(provider);if(!p)throw Error("unknown provider");if(this.#control)this.#control.recordProviderFailure(provider);else if(++p.failures>=3)p.open=true}
 reset(provider){const p=this.#providers.get(provider);if(!p)throw Error("unknown provider");if(this.#control)this.#control.resetProvider(provider);else{p.failures=0;p.open=false}}
}
module.exports={SnapshotGateway,signSnapshot};
