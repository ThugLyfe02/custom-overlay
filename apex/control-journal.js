"use strict";
const fs=require("node:fs"),path=require("node:path");
const {canonicalDigest}=require("./proof"),{strict,id,integer}=require("../intelligence/scope");
const HASH=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),ZERO="0".repeat(64),MAX=4*1024*1024;
function syncDir(d){const fd=fs.openSync(d,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function initial(){return {budget:null,spent:0,dependencies:new Map(),snapshots:new Map(),gateway:null,signer:null,cache:new Map(),breakers:new Map(),publications:new Map()}}
function apply(s,e){
 if(!e||typeof e.type!=="string")throw Error("invalid control event");
 switch(e.type){
 case "BUDGET":
  if(!strict(e,["type","limit"])||!integer(e.limit)||e.limit<1||e.limit>256||s.budget!==null)throw Error("invalid budget policy");
  s.budget=e.limit;break;
 case "CHARGE":
  if(!strict(e,["type","request"])||!HASH(e.request)||s.budget===null||s.spent>=s.budget)throw Error("compute budget exhausted");
  s.spent++;break;
 case "DEPENDENCY":
  if(!strict(e,["type","id","version"])||!id(e.id)||!integer(e.version)||e.version<=(s.dependencies.get(e.id)??1)||!s.dependencies.has(e.id)&&s.dependencies.size>=64)throw Error("nonmonotonic dependency");
  s.dependencies.set(e.id,e.version);break;
 case "SIGNER":
  if(!strict(e,["type","digest"])||!HASH(e.digest)||s.signer!==null)throw Error("invalid signer pin");
  s.signer=e.digest;break;
 case "CACHE":
  if(!strict(e,["type","key","receipt","expiresAt"])||!HASH(e.key)||!HASH(e.receipt)||!integer(e.expiresAt)||s.signer===null||!s.cache.has(e.key)&&s.cache.size>=1024)throw Error("invalid durable cache entry");
  s.cache.set(e.key,{receipt:e.receipt,expiresAt:e.expiresAt});break;
 case "GATEWAY":
  if(!strict(e,["type","policy"])||!HASH(e.policy)||s.gateway!==null)throw Error("gateway already pinned");
  s.gateway=e.policy;break;
 case "PUBLICATION":{
  const validAnchor=a=>strict(a,["sequence","head"])&&integer(a.sequence)&&a.sequence>0&&HASH(a.head);
  if(!strict(e,["type","mission","dossier","scopeDigest","flight","release","at"])||![e.mission,e.dossier,e.scopeDigest].every(HASH)||!validAnchor(e.flight)||!validAnchor(e.release)||!integer(e.at)||s.publications.has(e.mission)||s.publications.size>=1024)throw Error("invalid or duplicate publication");
  s.publications.set(e.mission,structuredClone(e));break;
 }
 case "PROVIDER_FAILURE":
 case "PROVIDER_RESET":{
  if(!strict(e,["type","provider"])||!id(e.provider)||s.gateway===null||!s.breakers.has(e.provider)&&s.breakers.size>=32)throw Error("invalid provider breaker event");
  const old=s.breakers.get(e.provider)??0;
  if(e.type==="PROVIDER_RESET"&&old===0||e.type==="PROVIDER_FAILURE"&&old>=3)throw Error("redundant breaker transition");
  s.breakers.set(e.provider,e.type==="PROVIDER_RESET"?0:old+1);break;
 }
 case "SNAPSHOT_BATCH":{
  if(!strict(e,["type","entries"])||!Array.isArray(e.entries)||e.entries.length<1||e.entries.length>8)throw Error("invalid snapshot batch");
  const seen=new Set();
  for(const item of e.entries){
   if(!strict(item,["stream","version","digest"])||seen.has(item.stream))throw Error("duplicate or invalid snapshot stream");
   seen.add(item.stream);apply(s,{type:"SNAPSHOT",...item});
  }
  break;
 }
 case "SNAPSHOT":{
  if(!strict(e,["type","stream","version","digest"])||!HASH(e.stream)||!HASH(e.digest)||!integer(e.version)||e.version<1||s.gateway===null)throw Error("invalid snapshot watermark");
  const prior=s.snapshots.get(e.stream);
  if(prior&&e.version<=prior.version||!prior&&s.snapshots.size>=1024)throw Error("snapshot rollback or capacity");
  s.snapshots.set(e.stream,{version:e.version,digest:e.digest});break;
 }
 default:throw Error("unknown control event");
 }
}
class ControlJournal{
 #dir;#fd=null;#lock=null;#head=ZERO;#sequence=0;#bytes=0;#state=initial();#failed=false;
 constructor(directory,{anchor=null}={}){
  this.#dir=fs.realpathSync(directory);const filename=path.join(this.#dir,"control.wal");
  this.#lock=fs.openSync(path.join(this.#dir,"control.lock"),"wx",0o600);
  try{
   fs.writeFileSync(this.#lock,String(process.pid));fs.fsyncSync(this.#lock);syncDir(this.#dir);
   const flags=fs.constants.O_RDWR|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK;
   try{this.#fd=fs.openSync(filename,flags)}catch(e){if(e.code!=="ENOENT"||anchor!==null)throw e;this.#fd=fs.openSync(filename,flags|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);fs.fsyncSync(this.#fd);syncDir(this.#dir)}
   const st=fs.fstatSync(this.#fd);if(!st.isFile()||st.size>MAX)throw Error("invalid control journal");
   const b=fs.readFileSync(this.#fd);if(b.length!==st.size||b.length&&b.at(-1)!==10)throw Error("incomplete control journal");
   for(const line of b.toString("utf8").split("\n").slice(0,-1)){
    const row=JSON.parse(line),body={sequence:this.#sequence+1,previous:this.#head,event:row.event};
    if(this.#sequence>=8192||!strict(row,["sequence","previous","event","hash"])||row.sequence!==body.sequence||row.previous!==body.previous||row.hash!==canonicalDigest(body))throw Error("control integrity failure");
    apply(this.#state,row.event);this.#sequence++;this.#head=row.hash;
   }
   this.#bytes=b.length;
   if(anchor&&(anchor.sequence!==this.#sequence||anchor.head!==this.#head))throw Error("control anchor mismatch");
  }catch(e){this.close();throw e}
 }
 #ready(){if(this.#fd===null||this.#failed)throw Error("control journal unavailable")}
 #append(event){
  this.#ready();const next=structuredClone(this.#state);apply(next,event);
  const body={sequence:this.#sequence+1,previous:this.#head,event},row={...body,hash:canonicalDigest(body)},b=Buffer.from(JSON.stringify(row)+"\n");
  if(this.#sequence>=8192||this.#bytes+b.length>MAX)throw Error("control journal capacity");
  try{let n=0;while(n<b.length){const w=fs.writeSync(this.#fd,b,n,b.length-n);if(w<=0)throw Error("short control write");n+=w}fs.fsyncSync(this.#fd)}catch(e){this.#failed=true;throw e}
  this.#state=next;this.#head=row.hash;this.#sequence++;this.#bytes+=b.length;
 }
 pinBudget(limit){this.#ready();if(this.#state.budget===null)this.#append({type:"BUDGET",limit});else if(this.#state.budget!==limit)throw Error("compute budget policy changed")}
 charge(request){this.#ready();if(this.#state.budget===null)throw Error("budget not pinned");if(this.#state.spent>=this.#state.budget)return false;this.#append({type:"CHARGE",request});return true}
 spent(){this.#ready();return this.#state.spent}
 dependency(name){this.#ready();return this.#state.dependencies.get(name)??1}
 advance(id,version){this.#append({type:"DEPENDENCY",id,version})}
 pinGateway(policy){this.#ready();if(this.#state.gateway===null)this.#append({type:"GATEWAY",policy});else if(this.#state.gateway!==policy)throw Error("gateway policy pin mismatch")}
 pinSigner(digest){this.#ready();if(this.#state.signer===null)this.#append({type:"SIGNER",digest});else if(this.#state.signer!==digest)throw Error("matrix signer pin mismatch")}
 cacheEntry(key){this.#ready();const e=this.#state.cache.get(key);return e?{...e}:null}
 remember(key,receipt,expiresAt){this.#append({type:"CACHE",key,receipt,expiresAt})}
 publication(mission){this.#ready();const p=this.#state.publications.get(mission);return p?structuredClone(p):null}
 publish({mission,dossier,scopeDigest,flight,release,at}){this.#append({type:"PUBLICATION",mission,dossier,scopeDigest,flight,release,at})}
 providerFailures(provider){this.#ready();if(!id(provider))throw Error("invalid provider");return this.#state.breakers.get(provider)??0}
 recordProviderFailure(provider){const n=this.providerFailures(provider);if(n<3)this.#append({type:"PROVIDER_FAILURE",provider});return this.providerFailures(provider)}
 resetProvider(provider){if(this.providerFailures(provider)>0)this.#append({type:"PROVIDER_RESET",provider});return 0}
 acceptBatch(entries){
  this.#ready();
  if(!Array.isArray(entries)||entries.length<1||entries.length>8)throw Error("invalid snapshot batch");
  const fresh=[],seen=new Set();
  for(const e of entries){
   if(!strict(e,["stream","version","digest"])||!HASH(e.stream)||!HASH(e.digest)||!integer(e.version)||e.version<1||seen.has(e.stream))throw Error("invalid snapshot batch entry");
   seen.add(e.stream);const old=this.#state.snapshots.get(e.stream);
   if(old&&e.version===old.version&&e.digest===old.digest)continue;
   if(old&&e.version<=old.version)throw Error("snapshot rollback or equivocation");
   fresh.push({...e});
  }
  if(fresh.length)this.#append({type:"SNAPSHOT_BATCH",entries:fresh});
  return fresh.length;
 }
 snapshot(stream){this.#ready();const p=this.#state.snapshots.get(stream);return p?{...p}:null}
 snapshotCount(){this.#ready();return this.#state.snapshots.size}
 accept(stream,version,digest){
  this.#ready();const prior=this.#state.snapshots.get(stream);
  if(prior&&version===prior.version&&digest===prior.digest)return false;
  if(prior&&version<=prior.version)throw Error("snapshot rollback or equivocation");
  this.#append({type:"SNAPSHOT",stream,version,digest});return true;
 }
 report(){this.#ready();return {sequence:this.#sequence,head:this.#head,budget:this.#state.budget,spent:this.#state.spent,dependencies:Object.fromEntries(this.#state.dependencies),snapshots:this.#state.snapshots.size,cachedReceipts:this.#state.cache.size,providerBreakers:Object.fromEntries(this.#state.breakers),publications:this.#state.publications.size,productionAuthority:false}}
 anchor(){const {sequence,head}=this.report();return {sequence,head}}
 close(){if(this.#fd!==null){fs.closeSync(this.#fd);this.#fd=null}if(this.#lock!==null){const fd=this.#lock;this.#lock=null;try{const a=fs.fstatSync(fd),b=fs.lstatSync(path.join(this.#dir,"control.lock"));if(a.ino!==b.ino||a.dev!==b.dev)throw Error("control lock changed");fs.unlinkSync(path.join(this.#dir,"control.lock"));syncDir(this.#dir)}finally{fs.closeSync(fd)}}}
}
module.exports={ControlJournal};
