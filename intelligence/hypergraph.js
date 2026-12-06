"use strict";
const {id,integer,strict,digest,scope}=require("./scope");
const DOMAINS=new Set(["real-estate","civil-engineering","cybersecurity","game-theory","finance","law","ui","physics","jurisprudence"]);
const RELATIONS=new Set(["analogy","supports","contradicts","depends-on"]);
const MAX=4096;
function timing(x){
 if(!integer(x.knownAt)||!integer(x.validFrom)||x.validTo!==null&&(!integer(x.validTo)||x.validTo<=x.validFrom))throw Error("invalid bitemporal interval");
}
function canonical(raw){
 if(!raw||!["node","edge"].includes(raw.kind))throw Error("invalid graph kind");
 const common=["kind","id","revision","knownAt","validFrom","validTo","evidence"];
 const extra=raw.kind==="node"?["domain","concept"]:["relation","members"];
 if(!strict(raw,[...common,...extra])||!id(raw.id)||!integer(raw.revision)||raw.revision<1||typeof raw.evidence!=="string"||!/^synthetic:[A-Za-z0-9_-]{1,80}$/.test(raw.evidence))throw Error("invalid graph record");
 timing(raw);
 if(raw.kind==="node"){
  if(!DOMAINS.has(raw.domain)||!id(raw.concept))throw Error("invalid concept");
  return {kind:"node",id:raw.id,revision:raw.revision,knownAt:raw.knownAt,validFrom:raw.validFrom,validTo:raw.validTo,evidence:raw.evidence,domain:raw.domain,concept:raw.concept};
 }
 if(!RELATIONS.has(raw.relation)||!Array.isArray(raw.members)||raw.members.length<2||raw.members.length>8||raw.members.some(x=>!id(x))||new Set(raw.members).size!==raw.members.length)throw Error("invalid hyperedge");
 return {kind:"edge",id:raw.id,revision:raw.revision,knownAt:raw.knownAt,validFrom:raw.validFrom,validTo:raw.validTo,evidence:raw.evidence,relation:raw.relation,members:[...raw.members].sort()};
}
const visible=(r,validAt)=>r.validFrom<=validAt&&(r.validTo===null||validAt<r.validTo);
class Hypergraph{
 #tenants=new Map();#limit;#tenantLimit;
 constructor({maxRecords=MAX,maxTenants=32}={}){
  if(!integer(maxRecords)||maxRecords<1||maxRecords>MAX||!integer(maxTenants)||maxTenants<1||maxTenants>64)throw Error("invalid graph capacity");this.#limit=maxRecords;this.#tenantLimit=maxTenants;
 }
 #get(s,create=false){
  const tenant=scope(s).tenant;let t=this.#tenants.get(tenant);
  if(!t&&create){if(this.#tenants.size>=this.#tenantLimit)throw Error("tenant graph capacity");t={epoch:0,latestKnown:0,count:0,records:new Map(),revoked:new Set()};this.#tenants.set(tenant,t)}
  return t;
 }
 epoch(s){return this.#get(s)?.epoch??0}
 append(s,raw){
  const r=canonical(raw),t=this.#get(s,true),key=r.kind+":"+r.id,old=t.records.get(key)??[],last=old.at(-1);
  if(t.revoked.has(key)||last&&r.revision!==last.revision+1||!last&&r.revision!==1||r.knownAt<t.latestKnown)throw Error("stale, revoked or nonmonotonic graph revision");
  if(t.count>=this.#limit)throw Error("graph record capacity");
  if(r.kind==="edge"&&r.members.some(n=>!t.records.has("node:"+n)||t.revoked.has("node:"+n)))throw Error("unknown or revoked hyperedge member");
  t.records.set(key,[...old,r]);t.count++;t.epoch++;t.latestKnown=r.knownAt;return {epoch:t.epoch,digest:digest(r)};
 }
 revoke(s,{kind,id:recordId,knownAt}){
  if(!["node","edge"].includes(kind)||!id(recordId)||!integer(knownAt))throw Error("invalid revocation");
  const t=this.#get(s),key=kind+":"+recordId;
  if(!t||!t.records.has(key)||knownAt<t.latestKnown)throw Error("unknown or stale revocation");
  if(t.revoked.has(key))return t.epoch;
  t.revoked.add(key);t.latestKnown=knownAt;t.epoch++;return t.epoch;
 }
 query(s,{seed,validAt,knownAt,maxDepth=2,maxResults=32}){
  if(!id(seed)||!integer(validAt)||!integer(knownAt)||!integer(maxDepth)||maxDepth<1||maxDepth>3||!integer(maxResults)||maxResults<1||maxResults>64)throw Error("invalid graph query");
  const t=this.#get(s);if(!t)return {epoch:0,nodes:[],edges:[],productionAuthority:false};
  // Latest revision known at the requested knowledge-time wins. Current revocations
  // always override historical access, including derived hyperedges.
  const nodes=new Map(),edges=[];
  for(const [key,versions] of t.records){
   if(t.revoked.has(key))continue;
   const r=versions.findLast(x=>x.knownAt<=knownAt);
   if(!r||!visible(r,validAt))continue;
   if(r.kind==="node")nodes.set(r.id,r);else edges.push(r);
  }
  const safe=edges.filter(e=>e.members.every(n=>nodes.has(n))).sort((a,b)=>a.id.localeCompare(b.id));
  if(!nodes.has(seed))return {epoch:t.epoch,nodes:[],edges:[],productionAuthority:false};
  const visited=new Set([seed]),included=new Map();let frontier=[seed];
  for(let depth=0;depth<maxDepth&&frontier.length;depth++){
   const next=[];
   for(const e of safe){
    if(included.has(e.id)||!e.members.some(n=>frontier.includes(n)))continue;
    const missing=e.members.filter(n=>!visited.has(n));
    if(visited.size+missing.length>maxResults||included.size>=maxResults)continue;
    included.set(e.id,{...e,epistemicRole:e.relation==="analogy"?"hypothesis-not-proof":e.relation});
    for(const n of missing){visited.add(n);next.push(n)}
   }
   frontier=next;
  }
  return structuredClone({epoch:t.epoch,nodes:[...visited].map(n=>nodes.get(n)),edges:[...included.values()],productionAuthority:false});
 }
}
module.exports={Hypergraph};
