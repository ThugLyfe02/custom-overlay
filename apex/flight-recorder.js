"use strict";
const fs=require("node:fs"),path=require("node:path");
const {id,integer,strict}=require("../intelligence/scope"),{canonicalDigest}=require("./proof");
const H=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),GENESIS="0".repeat(64),MAX=16*1024*1024;
function syncDir(d){const fd=fs.openSync(d,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function normalize(e){
 if(!e||!H(e.mission)||!integer(e.at))throw Error("invalid flight event");
 if(e.type==="START"&&strict(e,["type","mission","at","scopeDigest","plan","budget"])&&H(e.scopeDigest)&&H(e.plan)&&integer(e.budget)&&e.budget>0&&e.budget<=32)return e;
 if(e.type==="STEP"&&strict(e,["type","mission","at","node","status","receipt","reason"])&&id(e.node)&&["RESULT","BLOCKED","FAILED"].includes(e.status)&&(e.status==="RESULT"?H(e.receipt)&&e.reason===null:e.receipt===null&&id(e.reason)))return e;
 if(e.type==="FINISH"&&strict(e,["type","mission","at","status","dossier"])&&["REVIEW_READY","HOLD","ABSTAIN"].includes(e.status)&&H(e.dossier))return e;
 throw Error("invalid flight transition");
}
function apply(state,e){
 if(e.at<state.lastAt)throw Error("flight clock regressed");
 const prior=state.missions.get(e.mission);
 if(e.type==="START"){if(prior)throw Error("mission already admitted");state.missions.set(e.mission,{...e,steps:new Map(),status:"RUNNING"})}
 else {
  if(!prior||prior.status!=="RUNNING")throw Error("mission not running");
  if(e.type==="STEP"){if(prior.steps.has(e.node)||prior.steps.size>=prior.budget)throw Error("duplicate or excessive step");prior.steps.set(e.node,e)}
  else{if(prior.steps.size!==prior.budget)throw Error("incomplete mission cannot finish");if(e.status==="REVIEW_READY"&&[...prior.steps.values()].some(step=>step.status!=="RESULT"))throw Error("review-ready requires complete results");prior.status=e.status;prior.dossier=e.dossier}
 }
 state.lastAt=e.at;
}
class FlightRecorder{
 #fd=null;#lock=null;#dir;#state={lastAt:0,missions:new Map()};#head=GENESIS;#sequence=0;#bytes=0;#poisoned=false;#finishTips=new Map();
 constructor(directory,{anchor=null}={}){
  this.#dir=fs.realpathSync(directory);const file=path.join(this.#dir,"flight.wal");
  this.#lock=fs.openSync(path.join(this.#dir,"flight.lock"),"wx",0o600);
  try{
   fs.writeFileSync(this.#lock,String(process.pid));fs.fsyncSync(this.#lock);syncDir(this.#dir);
   const flags=fs.constants.O_RDWR|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK;
   try{this.#fd=fs.openSync(file,flags)}catch(e){if(e.code!=="ENOENT"||anchor!==null)throw e;this.#fd=fs.openSync(file,flags|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);fs.fsyncSync(this.#fd);syncDir(this.#dir)}
   const stat=fs.fstatSync(this.#fd);if(!stat.isFile()||stat.size>MAX)throw Error("invalid flight journal");
   const bytes=fs.readFileSync(this.#fd);if(bytes.length!==stat.size||bytes.length&&bytes.at(-1)!==10)throw Error("incomplete flight journal");
   for(const line of bytes.toString("utf8").split("\n").slice(0,-1)){
    const row=JSON.parse(line),e=normalize(row.event),body={sequence:this.#sequence+1,previous:this.#head,event:e};
    if(this.#sequence>=8192||!strict(row,["sequence","previous","event","hash"])||row.sequence!==body.sequence||row.previous!==body.previous||row.hash!==canonicalDigest(body))throw Error("flight integrity failure");
    apply(this.#state,e);this.#sequence++;this.#head=row.hash;
    if(e.type==="FINISH")this.#finishTips.set(e.mission,{sequence:row.sequence,head:row.hash});
   }
   this.#bytes=bytes.length;if(anchor&&(anchor.sequence!==this.#sequence||anchor.head!==this.#head))throw Error("flight anchor mismatch");
  }catch(e){this.close();throw e}
 }
 #ready(){if(this.#fd===null||this.#poisoned)throw Error("flight recorder unavailable")}
 append(raw){
  this.#ready();const event=normalize(structuredClone(raw)),next=structuredClone(this.#state);apply(next,event);
  const body={sequence:this.#sequence+1,previous:this.#head,event},row={...body,hash:canonicalDigest(body)},bytes=Buffer.from(JSON.stringify(row)+"\n");
  if(this.#sequence>=8192||this.#bytes+bytes.length>MAX)throw Error("flight journal capacity");
  try{let n=0;while(n<bytes.length){const written=fs.writeSync(this.#fd,bytes,n,bytes.length-n);if(written<=0)throw Error("short write");n+=written}fs.fsyncSync(this.#fd)}catch(e){this.#poisoned=true;throw e}
  this.#state=next;this.#sequence++;this.#head=row.hash;this.#bytes+=bytes.length;if(event.type==="FINISH")this.#finishTips.set(event.mission,{sequence:row.sequence,head:row.hash});return structuredClone(row);
 }
 lookup(mission){this.#ready();const m=this.#state.missions.get(mission);return m?structuredClone({...m,steps:[...m.steps.values()]}):null}
 finishAnchor(mission){this.#ready();const tip=this.#finishTips.get(mission);return tip?{...tip}:null}
 interrupted(){this.#ready();return [...this.#state.missions.values()].filter(m=>m.status==="RUNNING").map(m=>({mission:m.mission,steps:m.steps.size,budget:m.budget})).sort((a,b)=>a.mission.localeCompare(b.mission))}
 anchor(){this.#ready();return {sequence:this.#sequence,head:this.#head}}
 close(){if(this.#fd!==null){fs.closeSync(this.#fd);this.#fd=null}if(this.#lock!==null){const fd=this.#lock;this.#lock=null;try{const a=fs.fstatSync(fd),b=fs.lstatSync(path.join(this.#dir,"flight.lock"));if(a.ino!==b.ino||a.dev!==b.dev)throw Error("flight lock changed");fs.unlinkSync(path.join(this.#dir,"flight.lock"));syncDir(this.#dir)}finally{fs.closeSync(fd)}}}
}
module.exports={FlightRecorder};
