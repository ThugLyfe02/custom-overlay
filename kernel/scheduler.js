"use strict";
const {performance}=require("node:perf_hooks");
const {admit}=require("./constitution");
const CRITICAL=new Set(["ACCESS","DISCLOSURE","PERSISTENCE"]);
class ObservationScheduler{
 #runtime;#clock;#lastTime=0;#normal=[];#critical=[];#active=null;#pumpTask=null;#closed=false;
 #limit;#reserve;#perService;#burst;#streak=0;#maxTTL;#nextId=0;
 #stats={submitted:0,admitted:0,completed:0,committed:0,rejectedCapacity:0,expired:0,cancelled:0,runtimeRejected:0,runtimeError:0,peakQueued:0};
 constructor(runtime,{maxQueued=64,criticalReserve=16,maxPerService=16,criticalBurst=3,maxTTL=30000,clock=()=>performance.now()}={}){
  if(!runtime||typeof runtime.observe!=="function"||!Number.isInteger(maxQueued)||maxQueued<2||maxQueued>512||!Number.isInteger(criticalReserve)||criticalReserve<1||criticalReserve>=maxQueued||!Number.isInteger(maxPerService)||maxPerService<1||maxPerService>maxQueued||!Number.isInteger(criticalBurst)||criticalBurst<1||criticalBurst>16||!Number.isInteger(maxTTL)||maxTTL<1||maxTTL>60000||typeof clock!=="function")throw Error("invalid scheduler configuration");
  this.#runtime=runtime;this.#clock=clock;this.#limit=maxQueued;this.#reserve=criticalReserve;this.#perService=maxPerService;this.#burst=criticalBurst;this.#maxTTL=maxTTL;
 }
 #now(){const n=this.#clock();if(!Number.isFinite(n)||n<0||n<this.#lastTime)throw Error("invalid monotonic clock");this.#lastTime=n;return n}
 #queued(){return this.#normal.length+this.#critical.length}
 health(){return {...this.#stats,queued:this.#queued(),normalQueued:this.#normal.length,criticalQueued:this.#critical.length,inFlight:this.#active?1:0,maxQueued:this.#limit,criticalReserve:this.#reserve,closed:this.#closed,productionAuthority:false}}
 submit(raw,{ttlMs=this.#maxTTL}={}){
  if(this.#closed)return Promise.resolve({status:"REJECTED_CLOSED",productionAuthority:false});
  const event=admit(raw);
  if(!Number.isInteger(ttlMs)||ttlMs<1||ttlMs>this.#maxTTL)throw Error("invalid observation TTL");
  const now=this.#now(),critical=CRITICAL.has(event.service),id=++this.#nextId;
  this.#stats.submitted++;
  const sameService=[...this.#normal,...this.#critical].filter(x=>x.event.service===event.service).length+(this.#active?.event.service===event.service?1:0);
  if(this.#queued()>=this.#limit||!critical&&this.#normal.length>=this.#limit-this.#reserve||sameService>=this.#perService){
   this.#stats.rejectedCapacity++;return Promise.resolve({status:"REJECTED_CAPACITY",id,service:event.service,productionAuthority:false});
  }
  const promise=new Promise(resolve=>{(critical?this.#critical:this.#normal).push({id,event,enqueued:now,deadline:now+ttlMs,resolve})});
  this.#stats.admitted++;this.#stats.peakQueued=Math.max(this.#stats.peakQueued,this.#queued());this.#kick();return promise;
 }
 #take(){
  if(this.#critical.length&&(this.#streak<this.#burst||!this.#normal.length)){this.#streak=Math.min(this.#burst,this.#streak+1);return this.#critical.shift()}
  this.#streak=0;return this.#normal.shift();
 }
 #finish(job,status,detail={}){
  this.#stats.completed++;
  job.resolve({id:job.id,service:job.event.service,status,...detail,productionAuthority:false});
 }
 #kick(){
  if(!this.#pumpTask)this.#pumpTask=Promise.resolve().then(()=>this.#run());
 }
 async #run(){
  try{
   while(this.#queued()){
    const job=this.#take();this.#active=job;let now;
    try{now=this.#now()}catch{this.#stats.runtimeError++;this.#finish(job,"SCHEDULER_CLOCK_ERROR");this.#active=null;continue}
    const queueWaitMs=now-job.enqueued;
    if(now>=job.deadline){this.#stats.expired++;this.#finish(job,"EXPIRED",{queueWaitMs});this.#active=null;continue}
    try{
     // No retries, injected faults, command interface, or policy authority.
     const receipt=await this.#runtime.observe(job.event);
     const allowed=new Set(["COMMITTED","NO_QUORUM","NO_READY_QUORUM","PERSISTENCE_UNCERTAIN"]);
     if(!receipt||receipt.productionAuthority!==false||!allowed.has(receipt.status))throw Error("invalid runtime receipt");
     if(receipt.status==="COMMITTED")this.#stats.committed++;else this.#stats.runtimeRejected++;
     this.#finish(job,receipt.status,{queueWaitMs,receipt});
    }catch{
     this.#stats.runtimeError++;this.#finish(job,"RUNTIME_REJECTED",{queueWaitMs});
    }finally{this.#active=null}
   }
  }finally{this.#pumpTask=null;if(this.#queued())this.#kick()}
 }
 async drain(){while(this.#pumpTask)await this.#pumpTask}
 async close({cancelQueued=false}={}){
  this.#closed=true;
  if(cancelQueued){for(const q of [this.#critical,this.#normal])while(q.length){this.#stats.cancelled++;this.#finish(q.shift(),"CANCELLED")}}
  await this.drain();
 }
}
module.exports={ObservationScheduler};
