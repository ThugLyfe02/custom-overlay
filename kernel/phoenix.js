"use strict";
const {performance}=require("node:perf_hooks");
const {Cell}=require("./supervisor");
const {ProcessCell}=require("./process-cell");
const {RingLedger}=require("./ledger");
const {CheckpointStore}=require("./checkpoint");
const {JournalStore}=require("./wal");
const {reduce,digest}=require("./model");
const {POLICY,admit,validateFaults,posture}=require("./constitution");
class Phoenix{
 #slots=[null,null,null];#spares=[];#owned=new Set();#tasks=new Set();#history=[];#historySeq=0;
 #nextId=0;#attempt=0;#store=null;#ledger=null;#ready=false;#starting=false;#closing=false;#deciding=false;
 #deadline;#startup;#capacity;#directory;#anchor;#reserve;#backend;#persistence;
 constructor({deadlineMs=150,startupMs=5000,capacity=256,directory=null,expectedAnchor=null,reserve=2,backend="thread",persistence="checkpoint"}={}){
  if(!["checkpoint","wal"].includes(persistence)||persistence==="wal"&&directory===null||!["thread","process"].includes(backend)||!Number.isSafeInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000||!Number.isSafeInteger(startupMs)||startupMs<100||startupMs>30000||!Number.isSafeInteger(capacity)||capacity<1||capacity>POLICY.maxRing||!Number.isInteger(reserve)||reserve<0||reserve>2||expectedAnchor!==null&&directory===null)throw Error("invalid kernel configuration");
  this.#deadline=deadlineMs;this.#startup=startupMs;this.#capacity=capacity;this.#directory=directory;this.#anchor=expectedAnchor;this.#reserve=reserve;this.#backend=backend;this.#persistence=persistence;
 }
 #cell(){if(this.#owned.size>=3+this.#reserve)throw Error("cell budget exhausted");const CellType=this.#backend==="process"?ProcessCell:Cell;const c=new CellType(++this.#nextId,this.#startup);this.#owned.add(c);return {cell:c,busy:false}}
 #audit(entry){const auditSequence=++this.#historySeq;this.#history.push({sequence:auditSequence,...entry,auditSequence});if(this.#history.length>POLICY.maxAudit)this.#history.shift()}
 #track(p){this.#tasks.add(p);p.then(()=>this.#tasks.delete(p),()=>this.#tasks.delete(p));return p}
 #readable(){if(!this.#ready||this.#closing||this.#store?.poisoned)throw Error("kernel unavailable; reconcile durable state if required")}
 async start(){
  if(this.#ready||this.#starting||this.#closing)throw Error("invalid kernel lifecycle");this.#starting=true;
  try{
   if(this.#directory!==null){const Store=this.#persistence==="wal"?JournalStore:CheckpointStore;this.#store=new Store(this.#directory,{capacity:this.#capacity,expectedAnchor:this.#anchor})}
   else this.#ledger=new RingLedger(this.#capacity);
   const all=Array.from({length:3+this.#reserve},()=>this.#cell());
   const results=await Promise.allSettled(all.map(x=>x.cell.boot()));
   if(results.some(x=>x.status!=="fulfilled"))throw Error("startup cell readiness failed");
   this.#slots=all.slice(0,3);this.#spares=all.slice(3);this.#ready=true;return this;
  }catch(e){await Promise.allSettled([...this.#owned].map(c=>c.stop()));this.#owned.clear();this.#store?.close();this.#closing=true;throw e}
  finally{this.#starting=false}
 }
 #takeSpare(){const i=this.#spares.findIndex(x=>x.cell.worker&&!x.busy);return i<0?null:this.#spares.splice(i,1)[0]}
 #fill(entry){const i=this.#slots.indexOf(null);if(i>=0){this.#slots[i]=entry;return}if(this.#spares.length<this.#reserve){this.#spares.push(entry);return}throw Error("unexpected spare overflow")}
 #retire(entry,slot,reason,attempt){
  const detected=performance.now();let promoted=null;
  if(slot!==null&&this.#slots[slot]===entry){promoted=this.#takeSpare();this.#slots[slot]=promoted}
  else this.#spares=this.#spares.filter(x=>x!==entry);
  this.#audit({type:"cell-fault",attempt,slot,cell:entry.cell.index,reason,spare:promoted?.cell.index??null,activationMs:promoted?performance.now()-detected:null});
  const task=(async()=>{
   try{await entry.cell.stop();this.#owned.delete(entry.cell)}
   catch{this.#audit({type:"retirement-failed",attempt,slot,cell:entry.cell.index});return}
   if(this.#closing)return;
   let next;
   try{next=this.#cell();await next.cell.boot();if(this.#closing){await next.cell.stop();this.#owned.delete(next.cell);return}this.#fill(next);this.#audit({type:"replenished",attempt,cell:next.cell.index,elapsedMs:performance.now()-detected})}
   catch{if(next){await next.cell.stop().catch(()=>{});this.#owned.delete(next.cell)}this.#audit({type:"replenishment-failed",attempt,slot})}
  })();
  this.#track(task);
 }
 #sweep(){
  for(const x of [...this.#spares])if(!x.cell.worker)this.#retire(x,null,"idle-exit",null);
  this.#slots.forEach((x,i)=>{if(x&&!x.busy&&!x.cell.worker)this.#retire(x,i,"idle-exit",null)});
 }
 health(){return {mode:POLICY.mode,backend:this.#backend,productionAuthority:false,ready:this.#ready&&!this.#closing&&!this.#store?.poisoned,readyVoters:this.#slots.filter(x=>x&&!x.busy&&x.cell.worker).length,activeVoters:this.#slots.filter(x=>x&&x.cell.worker).length,readySpares:this.#spares.filter(x=>x.cell.worker).length,ownedCells:this.#owned.size,maxCells:3+this.#reserve,backgroundTasks:this.#tasks.size,deciding:this.#deciding,durability:this.#store?(this.#store.poisoned?"uncertain":this.#persistence):"memory"}}
 snapshot(){this.#readable();return this.#store?this.#store.snapshot():this.#ledger.snapshot()}
 evidence(){this.#readable();return this.#store?this.#store.evidence():this.#ledger.export()}
 verify(){this.#readable();return this.#store?this.#store.verify():this.#ledger.verify()}
 posture(options){return posture(this.snapshot(),options)}
 audit(){return structuredClone(this.#history)}
 async observe(raw,{faults=["none","none","none"]}={}){
  this.#readable();if(this.#deciding)throw Error("decision already in flight");
  const event=admit(raw),faultPlan=validateFaults(faults),state=this.snapshot(),expected=reduce(state,event),hash=digest(expected);
  this.#sweep();const voters=this.#slots.map((entry,slot)=>({entry,slot})).filter(({entry})=>entry&&!entry.busy&&entry.cell.worker);
  const attempt=++this.#attempt,start=performance.now();
  if(voters.length<2){this.#audit({type:"decision",attempt,status:"NO_READY_QUORUM",accepted:0,sequence:state.sequence});return {status:"NO_READY_QUORUM",attempt,sequence:state.sequence,record:null,votes:[],pending:0,decisionMs:performance.now()-start,mode:POLICY.mode,productionAuthority:false}}
  this.#deciding=true;
  return new Promise(resolve=>{
   let settled=false,remaining=voters.length;const votes=[];
   const finish=()=>{
    if(settled)return;const accepted=votes.filter(v=>v.accepted).length;
    if(accepted<2&&accepted+remaining>=2)return;
    settled=true;let record=null,status="NO_QUORUM";
    if(accepted>=2){try{record=this.#store?this.#store.commit(event,hash):this.#ledger.append(event,hash);status="COMMITTED"}catch{status="PERSISTENCE_UNCERTAIN";this.#ready=false}}
    const sequence=record?.sequence??state.sequence,decisionMs=performance.now()-start;
    this.#audit({type:"decision",attempt,status,accepted,pending:remaining,sequence,decisionMs});
    this.#deciding=false;
    resolve({status,attempt,sequence,record,votes:structuredClone(votes),pending:remaining,decisionMs,mode:POLICY.mode,productionAuthority:false});
   };
   for(const {entry,slot} of voters){
    entry.busy=true;
    const task=(async()=>{
     let result;try{result=await entry.cell.call({requestId:attempt,state,event},this.#deadline,faultPlan[slot])}catch{result={ok:false,reason:"dispatch"}}
     let accepted=false;if(result.ok){try{accepted=result.reply.hash===hash&&digest(result.reply.result)===hash}catch{}}
     const reason=accepted?"verified":result.ok?"divergent":result.reason;
     entry.busy=false;votes.push({slot,cell:entry.cell.index,accepted,reason,elapsedMs:result.elapsedMs??null});remaining--;
     if(!accepted)this.#retire(entry,slot,reason,attempt);
     this.#audit({type:"vote",attempt,slot,cell:entry.cell.index,accepted,reason});
     finish();
    })();
    this.#track(task);
   }
  })
 }
 async drain(){while(this.#tasks.size)await Promise.allSettled([...this.#tasks])}
 async close(){
  if(this.#starting||this.#deciding)throw Error("kernel lifecycle busy");
  if(this.#closing)return;
  this.#closing=true;this.#ready=false;await this.drain();
  await Promise.allSettled([...this.#owned].map(c=>c.stop()));this.#owned.clear();this.#slots=[null,null,null];this.#spares=[];this.#store?.close();
 }
}
module.exports={Phoenix};
