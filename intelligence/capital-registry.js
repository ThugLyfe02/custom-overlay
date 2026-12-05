"use strict";
const fs=require("node:fs"),path=require("node:path");
const {id,integer,strict,digest}=require("./scope"),{hash,Tribunal}=require("./tribunal");
const GENESIS="0".repeat(64),MAX_BYTES=16*1024*1024;
function syncDir(dir){const fd=fs.openSync(dir,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function writeAll(fd,data){let n=0;while(n<data.length){const w=fs.writeSync(fd,data,n,data.length-n);if(w<=0)throw Error("short registry write");n+=w}}
function initial(){return {assets:new Map(),experiments:new Map(),reservations:new Map(),budget:null,spent:0,lastAt:0}}
function event(raw){
 if(!raw||!integer(raw.at)||!hash(raw.asset)||!["REGISTER","QUALIFY","REVIEW","EXPIRE","RETIRE","RESERVE","SETTLE"].includes(raw.type))throw Error("invalid capital event");
 const common={type:raw.type,asset:raw.asset,at:raw.at};
 switch(raw.type){
 case"REGISTER":
  if(!strict(raw,["type","asset","at","author","planDigest","dependencyEpoch","expiresAt"])||!id(raw.author)||!hash(raw.planDigest)||!integer(raw.dependencyEpoch)||!integer(raw.expiresAt)||raw.expiresAt<=raw.at)throw Error("invalid asset registration");
  return {...common,author:raw.author,planDigest:raw.planDigest,dependencyEpoch:raw.dependencyEpoch,expiresAt:raw.expiresAt};
 case"QUALIFY":
  if(!strict(raw,["type","asset","at","report","corpus","cases","mismatches","netUnits","eligible"])||!hash(raw.report)||!hash(raw.corpus)||!integer(raw.cases)||raw.cases<1||!integer(raw.mismatches)||raw.mismatches>raw.cases||!Number.isSafeInteger(raw.netUnits)||typeof raw.eligible!=="boolean"||raw.eligible!==(raw.mismatches===0&&raw.netUnits>0))throw Error("invalid qualification evidence");
  return {...common,report:raw.report,corpus:raw.corpus,cases:raw.cases,mismatches:raw.mismatches,netUnits:raw.netUnits,eligible:raw.eligible};
 case"REVIEW":
  if(!strict(raw,["type","asset","at","report","reviewDigest","status","expiresAt","policyDigest","receipts"])||!hash(raw.report)||!hash(raw.reviewDigest)||!hash(raw.policyDigest)||!Array.isArray(raw.receipts)||raw.receipts.length>16||!["SHADOW_APPROVED","REJECTED"].includes(raw.status)||!integer(raw.expiresAt)||raw.expiresAt<=raw.at)throw Error("invalid review receipt");
  return {...common,report:raw.report,reviewDigest:raw.reviewDigest,status:raw.status,expiresAt:raw.expiresAt,policyDigest:raw.policyDigest,receipts:structuredClone(raw.receipts)};
 case"RESERVE":
  if(!strict(raw,["type","asset","at","trace","units","budget","dependencyEpoch"])||!hash(raw.trace)||!integer(raw.units)||raw.units<1||!integer(raw.budget)||raw.budget<1||raw.budget>10000||!integer(raw.dependencyEpoch))throw Error("invalid reservation");
  return {...common,trace:raw.trace,units:raw.units,budget:raw.budget,dependencyEpoch:raw.dependencyEpoch};
 case"SETTLE":
  if(!strict(raw,["type","asset","at","trace","receipt","correct"])||!hash(raw.trace)||!hash(raw.receipt)||typeof raw.correct!=="boolean")throw Error("invalid settlement");
  return {...common,trace:raw.trace,receipt:raw.receipt,correct:raw.correct};
 default:
  if(!strict(raw,["type","asset","at","reason"])||!["TTL","DEPENDENCY","UNSAFE","REPLACED","NO_BENEFIT"].includes(raw.reason))throw Error("invalid terminal event");
  return {...common,reason:raw.reason};
 }
}
function reduce(state,e){
 if(e.at<state.lastAt)throw Error("registry time regressed");
 const old=state.assets.get(e.asset),assets=new Map(state.assets),experiments=new Map(state.experiments);
 const reservations=new Map(state.reservations);let budget=state.budget,spent=state.spent;
 if(e.type==="RESERVE"){
  if(!old||old.status!=="SHADOW_APPROVED"||old.dependencyEpoch!==e.dependencyEpoch||e.at>=old.expiresAt||e.at>=old.reviewExpiresAt)throw Error("reservation authority invalid");
  if(reservations.has(e.trace))throw Error("duplicate reservation");
  if(budget!==null&&budget!==e.budget)throw Error("budget policy changed");
  if(spent+e.units>e.budget)throw Error("budget exhausted");
  budget=e.budget;spent+=e.units;reservations.set(e.trace,{...e,status:"RESERVED"});
 }else if(e.type==="SETTLE"){
  const r=reservations.get(e.trace);if(!r||r.asset!==e.asset||r.status!=="RESERVED")throw Error("reservation unavailable");
  if(e.correct&&(!old||old.status!=="SHADOW_APPROVED"||e.at>=old.expiresAt||e.at>=old.reviewExpiresAt))throw Error("settlement authority invalid");
  reservations.set(e.trace,{...r,status:e.correct?"SETTLED":"REJECTED",receipt:e.receipt,settledAt:e.at});
  if(!e.correct&&old&&old.status==="SHADOW_APPROVED")assets.set(e.asset,{...old,status:"RETIRED",reason:"UNSAFE"});
 }else if(e.type==="REGISTER"){
  if(old||assets.size>=256)throw Error("duplicate asset or capacity");
  assets.set(e.asset,{...e,status:"PROPOSED",report:null,reviewExpiresAt:null});
 }else{
  if(!old||["EXPIRED","RETIRED","REJECTED"].includes(old.status))throw Error("asset unavailable");
  if(e.type==="QUALIFY"){
   if(old.status!=="PROPOSED"||e.at>=old.expiresAt||experiments.has(e.report))throw Error("invalid qualification transition");
   experiments.set(e.report,e);assets.set(e.asset,{...old,status:e.eligible?"QUALIFIED":"REJECTED",report:e.report});
  }else if(e.type==="REVIEW"){
   if(old.status!=="QUALIFIED"||old.report!==e.report||e.at>=old.expiresAt)throw Error("invalid review transition");
   assets.set(e.asset,{...old,status:e.status,reviewExpiresAt:e.expiresAt,reviewDigest:e.reviewDigest});
  }else assets.set(e.asset,{...old,status:e.type==="EXPIRE"?"EXPIRED":"RETIRED",reason:e.reason});
 }
 return {assets,experiments,reservations,budget,spent,lastAt:e.at};
}
class CapitalRegistry{
 #fd=null;#lock=null;#dir;#state=initial();#head=GENESIS;#seq=0;#bytes=0;#poisoned=false;#max;#tribunal;
 constructor(directory,{maxEvents=4096,expectedAnchor=null,tribunal=null}={}){
  if(!integer(maxEvents)||maxEvents<1||maxEvents>10000)throw Error("invalid registry budget");
  if(tribunal!==null&&!(tribunal instanceof Tribunal))throw Error("invalid pinned tribunal");
  this.#tribunal=tribunal;this.#max=maxEvents;this.#dir=fs.realpathSync(directory);const file=path.join(this.#dir,"capital.wal");
  this.#lock=fs.openSync(path.join(this.#dir,"capital.lock"),"wx",0o600);
  try{
   fs.writeFileSync(this.#lock,String(process.pid));fs.fsyncSync(this.#lock);syncDir(this.#dir);
   const flags=fs.constants.O_RDWR|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW;
   try{this.#fd=fs.openSync(file,flags)}catch(e){if(e.code!=="ENOENT"||expectedAnchor!==null)throw e;this.#fd=fs.openSync(file,flags|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);fs.fsyncSync(this.#fd);syncDir(this.#dir)}
   const s=fs.fstatSync(this.#fd);if(!s.isFile()||s.size>MAX_BYTES)throw Error("invalid registry file");
   const b=fs.readFileSync(this.#fd);if(b.length!==s.size||b.length&&b.at(-1)!==10)throw Error("incomplete registry tail");
   for(const line of b.toString("utf8").split("\n").slice(0,-1)){
    const x=JSON.parse(line),e=event(x.event),next={sequence:this.#seq+1,previous:this.#head,event:e};
    if(this.#seq>=this.#max||!strict(x,["sequence","previous","event","hash"])||x.sequence!==next.sequence||x.previous!==next.previous||x.hash!==digest(next))throw Error("registry integrity failure");
    if(e.type==="REVIEW")this.#verifyReview(e);
    this.#state=reduce(this.#state,e);this.#head=x.hash;this.#seq++;
   }
   this.#bytes=b.length;
   if(expectedAnchor!==null&&(expectedAnchor.sequence!==this.#seq||expectedAnchor.head!==this.#head))throw Error("registry anchor mismatch");
  }catch(e){this.close();throw e}
 }
 #verifyReview(e){
  const a=this.#state.assets.get(e.asset),t=this.#tribunal;
  if(!a||!t||t.policyDigest()!==e.policyDigest)throw Error("review policy pin mismatch");
  const r=t.decide({asset:e.asset,report:e.report,author:a.author,now:e.at,receipts:e.receipts});
  if(r.status!==e.status||r.reviewDigest!==e.reviewDigest||r.expiresAt!==e.expiresAt)throw Error("review replay mismatch");
 }
 #ready(){if(this.#fd===null||this.#poisoned)throw Error("registry unavailable; reconcile")}
 #append(raw){
  this.#ready();const e=event(raw);if(e.type==="REVIEW")this.#verifyReview(e);const state=reduce(this.#state,e),next={sequence:this.#seq+1,previous:this.#head,event:e},record={...next,hash:digest(next)},b=Buffer.from(JSON.stringify(record)+"\n");
  if(this.#seq>=this.#max||this.#bytes+b.length>MAX_BYTES)throw Error("registry capacity; export required");
  try{writeAll(this.#fd,b);fs.fsyncSync(this.#fd)}catch(e){this.#poisoned=true;throw e}
  this.#state=state;this.#head=record.hash;this.#seq++;this.#bytes+=b.length;return structuredClone(record);
 }
 register(raw){return this.#append({...raw,type:"REGISTER"})}
 qualify(raw){return this.#append({...raw,type:"QUALIFY"})}
 review(asset,{receipts,at}){
  this.#ready();const a=this.#state.assets.get(asset);
  if(!a||a.status!=="QUALIFIED")throw Error("asset not qualified");
  // Only the configured Tribunal implementation may issue the durable review.
  const tribunal=this.#tribunal;if(!tribunal)throw Error("pinned tribunal required");
  const result=tribunal.decide({asset,report:a.report,author:a.author,now:at,receipts});
  if(result.status==="INSUFFICIENT_REVIEW")return result;
  this.#append({type:"REVIEW",asset,at,report:a.report,reviewDigest:result.reviewDigest,status:result.status,expiresAt:result.expiresAt,policyDigest:tribunal.policyDigest(),receipts});return result;
 }
 posture(asset,{now,dependencyEpoch}){
  this.#ready();const a=this.#state.assets.get(asset);
  if(!integer(now)||now<this.#state.lastAt||!integer(dependencyEpoch)||!a)throw Error("invalid asset posture");
  if(["PROPOSED","QUALIFIED","SHADOW_APPROVED"].includes(a.status)){
   const reason=dependencyEpoch!==a.dependencyEpoch?"DEPENDENCY":now>=a.expiresAt||a.reviewExpiresAt!==null&&now>=a.reviewExpiresAt?"TTL":null;
   if(reason){this.#append({type:"EXPIRE",asset,at:now,reason});return "EXPIRED"}
  }
  return a.status;
 }
 retire(asset,at,reason){return this.#append({type:"RETIRE",asset,at,reason})}
 budgetStatus(){this.#ready();return {budget:this.#state.budget,spent:this.#state.spent,unsettled:[...this.#state.reservations.values()].filter(r=>r.status==="RESERVED").length}}
 reserve(raw){this.#ready();if(this.#state.reservations.has(raw.trace))return {status:"DUPLICATE"};
  if(this.#state.budget!==null&&this.#state.budget!==raw.budget)throw Error("budget policy changed");
  if(this.#state.spent+raw.units>raw.budget)return {status:"BUDGET_EXHAUSTED"};
  const record=this.#append({...raw,type:"RESERVE"});return {status:"RESERVED",record};
 }
 settle(raw){return this.#append({...raw,type:"SETTLE"})}
 lookup(asset){this.#ready();const a=this.#state.assets.get(asset);if(!a)return null;return {asset:structuredClone(a),experiment:a.report?structuredClone(this.#state.experiments.get(a.report)):null}}
 report(){this.#ready();return {sequence:this.#seq,head:this.#head,assets:structuredClone([...this.#state.assets.values()]),experiments:structuredClone([...this.#state.experiments.values()]),reservations:structuredClone([...this.#state.reservations.values()]),budget:this.budgetStatus(),productionPromotion:false}}
 close(){
  if(this.#fd!==null){fs.closeSync(this.#fd);this.#fd=null}
  if(this.#lock!==null){const fd=this.#lock;this.#lock=null;try{const a=fs.fstatSync(fd),b=fs.lstatSync(path.join(this.#dir,"capital.lock"));if(a.ino!==b.ino||a.dev!==b.dev)throw Error("registry lock identity changed");fs.unlinkSync(path.join(this.#dir,"capital.lock"));syncDir(this.#dir)}finally{fs.closeSync(fd)}}
 }
}
module.exports={CapitalRegistry};
