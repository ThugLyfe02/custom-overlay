"use strict";
const {id,integer,strict,digest,scope,scopeKey}=require("./scope");
const DOMAINS=new Set(["real-estate","civil-engineering","cybersecurity","game-theory","finance","law","ui","physics","jurisprudence"]);
const CLAIMS=new Set(["complete","fresh","corroborated","eligible"]);
const MAX_DEPTH=32;
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const readContext=x=>scope(x);
function record(raw){
 if(!strict(raw,["id","revision","source","domain","subject","claim","value","knownAt","observedAt","expiresAt","dependencies"])||!id(raw.id)||!integer(raw.revision)||raw.revision<1||!id(raw.source)||!DOMAINS.has(raw.domain)||!id(raw.subject)||!CLAIMS.has(raw.claim)||typeof raw.value!=="boolean"||!integer(raw.knownAt)||!integer(raw.observedAt)||!integer(raw.expiresAt)||raw.observedAt>raw.knownAt||raw.expiresAt<=raw.observedAt||!Array.isArray(raw.dependencies)||raw.dependencies.length>8)throw Error("invalid typed evidence");
 const deps=raw.dependencies.map(d=>{if(!strict(d,["id","revision","digest"])||!id(d.id)||!integer(d.revision)||d.revision<1||!hash(d.digest))throw Error("invalid dependency reference");return {id:d.id,revision:d.revision,digest:d.digest}});
 if(new Set(deps.map(d=>d.id)).size!==deps.length||deps.some(d=>d.id===raw.id))throw Error("duplicate or cyclic dependency");
 deps.sort((a,b)=>a.id.localeCompare(b.id));
 return {id:raw.id,revision:raw.revision,source:raw.source,domain:raw.domain,subject:raw.subject,claim:raw.claim,value:raw.value,knownAt:raw.knownAt,observedAt:raw.observedAt,expiresAt:raw.expiresAt,dependencies:deps};
}
class EvidenceStore{
 #scopes=new Map();#sources;#groups;#authorize;#maxScopes;#maxRecords;
 constructor({sources,authorize,sourceGroups=null,maxScopes=32,maxRecords=2048}){
  if(!Array.isArray(sources)||!sources.length||sources.length>64||sources.some(s=>!id(s))||new Set(sources).size!==sources.length||typeof authorize!=="function"||!integer(maxScopes)||maxScopes<1||maxScopes>64||!integer(maxRecords)||maxRecords<1||maxRecords>4096)throw Error("invalid evidence boundary");
  if(sourceGroups!==null&&(!strict(sourceGroups,sources)||sources.some(x=>!id(sourceGroups[x]))))throw Error("invalid source independence groups");
  this.#groups=new Map(sources.map(x=>[x,sourceGroups===null?x:sourceGroups[x]]));this.#sources=new Set(sources);this.#authorize=authorize;this.#maxScopes=maxScopes;this.#maxRecords=maxRecords;
 }
 #context(requested,action){
  const s=readContext(requested);let actual;
  try{actual=scope(this.#authorize(s.session,action))}catch{throw Error("scope denied")}
  if(scopeKey(actual)!==scopeKey(s))throw Error("scope denied");
  return actual;
 }
 #partition(s,create=false){
  const k=s.tenant+":"+s.actor+":"+s.permissionEpoch;let p=this.#scopes.get(k);
  if(!p&&create){if(this.#scopes.size>=this.#maxScopes)throw Error("evidence partition capacity");p={epoch:0,knownAt:0,count:0,records:new Map(),revoked:new Set()};this.#scopes.set(k,p)}
  return p;
 }
 #ref(r){return {id:r.id,revision:r.revision,digest:digest(r)}}
 #current(p,ref,asOf,stack=new Set(),memo=new Map()){
  if(stack.size>=MAX_DEPTH)return null;
  const key=ref.id+":"+ref.revision+":"+ref.digest;
  if(stack.has(ref.id))return null;
  if(memo.has(key))return memo.get(key);
  if(!p||p.revoked.has(ref.id)||stack.has(ref.id))return null;
  const r=p.records.get(ref.id)?.at(-1);
  if(!r||r.revision!==ref.revision||digest(r)!==ref.digest||r.knownAt>asOf||r.expiresAt<=asOf)return null;
  const next=new Set(stack);next.add(r.id);
  const found=r.dependencies.every(d=>this.#current(p,d,asOf,next,memo))?r:null;memo.set(key,found);return found;
 }
 ingest(requested,raw){
  const s=this.#context(requested,"ingest"),r=record(raw);
  if(!this.#sources.has(r.source))throw Error("source not allowlisted");
  const p=this.#partition(s,true),last=p.records.get(r.id)?.at(-1);
  if(p.revoked.has(r.id)||r.revision!==(last?.revision??0)+1||r.knownAt<p.knownAt)throw Error("invalid evidence revision or revoked identity");
  if(last&&(r.source!==last.source||r.subject!==last.subject||r.claim!==last.claim||r.domain!==last.domain))throw Error("evidence identity changed");
  if(p.count>=this.#maxRecords)throw Error("evidence capacity");
  // Parents must exist before this revision, be exact/current, and be independent
  // of the identity being revised. A correction never resurrects old derivations.
  const depthMemo=new Map();
  const depth=(ref,stack=new Set([r.id]))=>{
   if(stack.has(ref.id)||stack.size>=MAX_DEPTH)throw Error("dependency depth or cycle");
   if(depthMemo.has(ref.id))return depthMemo.get(ref.id);
   const parent=p.records.get(ref.id)?.at(-1);
   if(!parent||!this.#current(p,ref,r.knownAt))throw Error("invalid or stale dependency");
   const next=new Set(stack);next.add(ref.id);
   const d=1+Math.max(0,...parent.dependencies.map(x=>depth(x,next)));depthMemo.set(ref.id,d);return d;
  };
  for(const d of r.dependencies)if(depth(d)>=MAX_DEPTH)throw Error("dependency depth exceeded");
  p.records.set(r.id,[...(p.records.get(r.id)??[]),r]);p.count++;p.knownAt=r.knownAt;p.epoch++;
  return {reference:this.#ref(r),epoch:p.epoch,productionAuthority:false};
 }
 revoke(requested,recordId,knownAt){
  const s=this.#context(requested,"revoke"),p=this.#partition(s);
  if(!id(recordId)||!integer(knownAt)||!p||!p.records.has(recordId)||knownAt<p.knownAt)throw Error("invalid evidence revocation");
  if(!p.revoked.has(recordId)){p.revoked.add(recordId);p.knownAt=knownAt;p.epoch++}
  return p.epoch;
 }
 inspect(requested,ref,asOf){
  const s=this.#context(requested,"read");
  if(!strict(ref,["id","revision","digest"])||!id(ref.id)||!integer(ref.revision)||!hash(ref.digest)||!integer(asOf))throw Error("invalid evidence lookup");
  const p=this.#partition(s),r=this.#current(p,ref,asOf);
  return r?structuredClone(r):null;
 }
 assess(requested,{subject,claim,asOf,minSources=2}){
  const s=this.#context(requested,"read"),p=this.#partition(s);
  if(!id(subject)||!CLAIMS.has(claim)||!integer(asOf)||!integer(minSources)||minSources<2||minSources>8)throw Error("invalid claim assessment");
  const positive=[],negative=[],unavailable=[];const roots=new Map();
  const currentMemo=new Map(),rootMemo=new Map();
  const rootSources=r=>{
   if(rootMemo.has(r.id))return rootMemo.get(r.id);
   const result=new Set();
   if(!r.dependencies.length)result.add(this.#groups.get(r.source));
   else for(const d of r.dependencies){const parent=this.#current(p,d,asOf,new Set(),currentMemo);if(parent)for(const src of rootSources(parent))result.add(src)}
   rootMemo.set(r.id,result);return result;
  };
  for(const versions of p?.records.values()??[]){
   const r=versions.at(-1);if(r.subject!==subject||r.claim!==claim)continue;
   const ref=this.#ref(r),current=this.#current(p,ref,asOf,new Set(),currentMemo);
   if(!current){unavailable.push(ref);continue}
   (r.value?positive:negative).push(ref);
   roots.set(ref.id,new Set(rootSources(r)));
  }
  const posSources=new Set(positive.flatMap(r=>[...roots.get(r.id)])),negSources=new Set(negative.flatMap(r=>[...roots.get(r.id)]));
  const status=positive.length&&negative.length?"CONFLICT":posSources.size>=minSources?"SUPPORTED":negSources.size>=minSources?"REFUTED":"INSUFFICIENT";
  return {status,positive,negative,unavailableCount:unavailable.length,independentPositiveSources:posSources.size,independentNegativeSources:negSources.size,epoch:p?.epoch??0,productionAuthority:false};
 }
 questions(requested,{subject,asOf}){
  const questions=[];
  for(const claim of CLAIMS){
   const r=this.assess(requested,{subject,claim,asOf});
   if(r.status==="CONFLICT")questions.push({claim,priority:0,kind:"RESOLVE_CONTRADICTION"});
   else if(r.status==="INSUFFICIENT")questions.push({claim,priority:1,kind:"OBTAIN_INDEPENDENT_EVIDENCE"});
   else if(r.status==="REFUTED")questions.push({claim,priority:2,kind:"REVIEW_NEGATIVE_EVIDENCE"});
  }
  return questions.sort((a,b)=>a.priority-b.priority||a.claim.localeCompare(b.claim));
 }
 epoch(requested){const s=this.#context(requested,"read");return this.#partition(s)?.epoch??0}
}
module.exports={EvidenceStore,canonicalEvidence:record};
