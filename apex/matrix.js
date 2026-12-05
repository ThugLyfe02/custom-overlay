"use strict";
const {runPod}=require("./pod"),{ScientificVault,encode}=require("../intelligence/scientific-vault"),{scope,scopeKey,id,integer,strict}=require("../intelligence/scope");
const {createPublicKey}=require("node:crypto");
const {signProof,verifyProof,canonicalDigest}=require("./proof"),{ReleaseAuthority}=require("./release"),{ControlJournal}=require("./control-journal");
const POLICY=Object.freeze({
 "engineering.verify":["code-contract"],"engineering.packet-summary":["packet-contract"],
 "finance.stress":["market-fixture","risk-policy"],"finance.negotiation":["risk-policy"],
 "design.layout":["layout-policy"],"intelligence.resolve":["source-fixture"],
 "legal.redline":["legal-playbook"],"operations.plan":["workflow-policy"]
});
const ALL=[...new Set(Object.values(POLICY).flat())];
class ApexMatrix{
 #vault;#publicKey;#control;#release;#authorize;#key;#clock;#last=0;#versions=new Map(ALL.map(k=>[k,1]));#cache=new Map();#pending=new Map();#inFlight=0;#used=0;#max;#ttl;#closed=false;#metrics={computed:0,reused:0,invalidated:0,denied:0,failed:0,recovered:0,coalesced:0};
 constructor({vault,authorize,privateKey,clock=()=>Date.now(),maxComputations=64,ttlMs=5000,releaseAuthority=null,control=null}){
  if(!(vault instanceof ScientificVault)||typeof authorize!=="function"||!privateKey||typeof clock!=="function"||!integer(maxComputations)||maxComputations<1||maxComputations>256||!integer(ttlMs)||ttlMs<1||ttlMs>30000)throw Error("invalid matrix configuration");
  if(releaseAuthority!==null&&!(releaseAuthority instanceof ReleaseAuthority))throw Error("invalid release authority");
  if(control!==null&&!(control instanceof ControlJournal))throw Error("invalid control journal");
  this.#control=control;this.#publicKey=createPublicKey(privateKey);
  if(control){control.pinSigner(canonicalDigest(this.#publicKey.export({type:"spki",format:"der"}).toString("hex")));control.pinBudget(maxComputations)}
  this.#release=releaseAuthority;this.#vault=vault;this.#authorize=authorize;this.#key=privateKey;this.#clock=clock;this.#max=maxComputations;this.#ttl=ttlMs;
 }
 #now(){const n=this.#clock();if(!integer(n)||n<this.#last)throw Error("matrix clock regressed");this.#last=n;return n}
 #scope(raw){const s=scope(raw);let actual;try{actual=scope(this.#authorize(s.session,"apex-read"))}catch{throw Error("scope denied")}if(!s.optIn||scopeKey(s)!==scopeKey(actual))throw Error("scope denied");return s}
 usesControl(control){return this.#control===control&&control!==null}
 usesRelease(authority){return this.#release===authority&&authority!==null}
 dependencies(capability){if(!Object.hasOwn(POLICY,capability))throw Error("capability denied");return POLICY[capability].map(id=>({id,version:this.#control?this.#control.dependency(id):this.#versions.get(id)}))}
 // Trusted local control plane only; never exposed over HTTP.
 advance(dependency,version){
  if(!this.#versions.has(dependency)||!integer(version)||version<=(this.#control?this.#control.dependency(dependency):this.#versions.get(dependency)))throw Error("nonmonotonic dependency");
  if(this.#control)this.#control.advance(dependency,version);
  this.#versions.set(dependency,version);
  for(const [k,x] of this.#cache)if(x.dependencies.some(d=>d.id===dependency)){this.#cache.delete(k);this.#metrics.invalidated++}
 }
 async execute(requested,job){
  if(this.#closed)throw Error("matrix closed");
  const s=this.#scope(requested),now=this.#now();
  if(!strict(job,["id","capability","input"])||!id(job.id)||!Object.hasOwn(POLICY,job.capability))throw Error("invalid job");
  // Capture caller-owned request identity before any await. Authorization is
  // rechecked against this original normalized scope, never a mutable caller object.
  if(encode(job.input).length>65536)throw Error("matrix input budget");
  job=structuredClone(job);
  const deny=reason=>{this.#metrics.denied++;return {status:"ABSTAIN",reason,job:job.id,productionAuthority:false}};
  const eligibility=this.#release?.eligibility(job.capability,now)??null,releaseAsset=eligibility?.asset??null;
  if(this.#release&&!releaseAsset)return deny("RELEASE_DENIED");
  if(this.#inFlight>=3)return deny("CONCURRENCY");
  const input=structuredClone(job.input),dependencies=this.dependencies(job.capability),scopeDigest=scopeKey(s);
  const cacheKey=canonicalDigest({scopeDigest,capability:job.capability,input,dependencies,releaseAsset});
  for(const [k,e] of this.#cache)if(e.expiresAt<=now)this.#cache.delete(k);
  let entry=this.#cache.get(cacheKey),reused=!!entry,leader=null,published=null;
  this.#inFlight++;
  try{
   if(!entry&&this.#control){
    const durable=this.#control.cacheEntry(cacheKey);
    if(durable&&durable.expiresAt>now){
     try{
      const saved=this.#vault.get(durable.receipt);
      if(saved.kind!=="receipt"||saved.data.proof.payload.expiresAt!==durable.expiresAt)throw Error("cache receipt mismatch");
      verifyProof(saved.data.proof,{publicKey:this.#publicKey,now,capability:job.capability,scopeDigest,input,result:saved.data.result,dependencies,releaseAsset});
      if(canonicalDigest(saved.data.input)!==canonicalDigest(input))throw Error("cache input mismatch");
      entry={result:saved.data.result,resources:saved.data.resources,dependencies,expiresAt:durable.expiresAt};
      reused=true;this.#metrics.recovered++;
     }catch{this.#metrics.failed++;return deny("CACHE_INTEGRITY")}
    }
   }
   if(!entry&&this.#pending.has(cacheKey)){
    const completed=await this.#pending.get(cacheKey);
    if(!completed)return deny("COALESCED_UNAVAILABLE");
    entry=completed;reused=true;this.#metrics.coalesced++;
   }
   if(!entry){
    if(this.#control){if(!this.#control.charge(cacheKey))return deny("COMPUTE_BUDGET")}
    else if(this.#used>=this.#max)return deny("COMPUTE_BUDGET");
    this.#used++;
    // Only the elected leader may charge and launch the exact cold job.
    // Waiters are released after durable publication, never on a raw pod response.
    const pending=new Promise(resolve=>{leader=resolve});this.#pending.set(cacheKey,pending);
    let pod;try{pod=await runPod(job.capability,input)}catch{this.#metrics.failed++;return deny("POD_FAILED")}
    this.#metrics.computed++;
    const finished=this.#now();
    if(canonicalDigest(this.dependencies(job.capability))!==canonicalDigest(dependencies))return deny("DEPENDENCY_CHANGED");
    entry={...pod,dependencies,expiresAt:Math.min(finished+this.#ttl,eligibility?.expiresAt??Number.MAX_SAFE_INTEGER)};
   }
   const finished=this.#now();
   try{this.#scope(s)}catch{return deny("SCOPE_CHANGED")}
   const currentRelease=this.#release?.eligibility(job.capability,finished)??null;
   if(this.#release&&currentRelease?.asset!==releaseAsset)return deny("RELEASE_CHANGED");
   if(currentRelease&&entry.expiresAt>currentRelease.expiresAt)return deny("RELEASE_EXPIRY_MISMATCH");
   if(entry.expiresAt<=finished||canonicalDigest(this.dependencies(job.capability))!==canonicalDigest(dependencies))return deny("DEPENDENCY_CHANGED");
   const payload={format:1,mode:"synthetic-apex-proof",capability:job.capability,scopeDigest,inputDigest:canonicalDigest(input),outputDigest:canonicalDigest(entry.result),releaseAsset,dependencies,issuedAt:finished,expiresAt:entry.expiresAt,productionAuthority:false};
   const proof=signProof(payload,this.#key),receipt=this.#vault.put("receipt",{job:job.id,input,result:entry.result,proof,resources:entry.resources,reused});
   if(this.#control&&!reused)this.#control.remember(cacheKey,receipt,entry.expiresAt);
   // A slow durable write must not extend authorization or proof lifetime.
   const releasedAt=this.#now();
   try{this.#scope(s)}catch{return deny("SCOPE_CHANGED")}
   if(this.#release&&this.#release.current(job.capability,releasedAt)!==releaseAsset)return deny("RELEASE_CHANGED");
   if(entry.expiresAt<=releasedAt||canonicalDigest(this.dependencies(job.capability))!==canonicalDigest(dependencies))return deny("DEPENDENCY_CHANGED");
   // Persistence and proof issuance precede release. Cache is scoped and bounded.
   if(this.#cache.size<128)this.#cache.set(cacheKey,entry);
   if(reused)this.#metrics.reused++;
   if(leader)published=entry;
   return {status:"SHADOW_RESULT",job:job.id,result:structuredClone(entry.result),proof,receipt,reused,resources:entry.resources,productionAuthority:false};
  }finally{if(leader){this.#pending.delete(cacheKey);leader(published)}this.#inFlight--}
 }
 async batch(s,jobs){
  if(!Array.isArray(jobs)||jobs.length>32||new Set(jobs.map(j=>j.id)).size!==jobs.length)throw Error("invalid batch");
  const results=[];for(let i=0;i<jobs.length;i+=3)results.push(...await Promise.all(jobs.slice(i,i+3).map(j=>this.execute(s,j))));
  return results;
 }
 metrics(){return {...this.#metrics,inFlight:this.#inFlight,usedComputations:this.#control?this.#control.spent():this.#used,remainingComputations:this.#max-(this.#control?this.#control.spent():this.#used),cached:this.#cache.size,productionAuthority:false}}
}
module.exports={ApexMatrix};
