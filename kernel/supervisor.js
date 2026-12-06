"use strict";
const {Worker}=require("node:worker_threads");
const {performance}=require("node:perf_hooks");
const {resolve}=require("node:path");
const {normalize,reduce,digest}=require("./model");
const {RingLedger}=require("./ledger");
const modes=new Set(["none","hang","throw","exit","malformed","diverge"]);
class Cell{
 constructor(index,startupMs){this.index=index;this.startupMs=startupMs;this.worker=null;this.generation=0;this.lastExit=null}
 async boot(){
  if(this.worker)throw Error("cell already running");
  const w=new Worker(resolve(__dirname,"worker.js"),{resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8,stackSizeMb:2}});
  this.worker=w;this.generation++;
  w.on("error",()=>{}); // failure is captured by the active request/startup listener
  w.on("exit",code=>{this.lastExit=code;if(this.worker===w)this.worker=null});
  try{await new Promise((resolve,reject)=>{
   let done=false;const finish=err=>{if(done)return;done=true;clearTimeout(timer);w.off("message",message);w.off("error",error);w.off("exit",exit);err?reject(err):resolve()};
   const message=m=>finish(m&&m.ready===true?null:Error("invalid startup handshake")),error=()=>finish(Error("startup error")),exit=()=>finish(Error("startup exit"));
   const timer=setTimeout(()=>finish(Error("startup deadline")),this.startupMs);
   w.on("message",message);w.once("error",error);w.once("exit",exit);
  })}catch(err){await this.stop(w);throw err}
 }
 async stop(w=this.worker){if(this.worker===w)this.worker=null;if(w)await w.terminate()}
 async call(request,deadlineMs,fault){
  const w=this.worker;if(!w)return {cell:this.index,generation:this.generation,ok:false,reason:"offline"};
  const start=performance.now();
  return new Promise(resolve=>{
   let done=false;const finish=(ok,reason,reply)=>{if(done)return;done=true;clearTimeout(timer);w.off("message",message);w.off("error",error);w.off("exit",exit);resolve({cell:this.index,generation:this.generation,ok,reason,reply,elapsedMs:performance.now()-start})};
   const message=m=>{if(!m||m.requestId!==request.requestId||!m.result||typeof m.hash!=="string"){finish(false,"malformed");return}finish(true,"reply",m)};
   const error=()=>finish(false,"exception"),exit=()=>finish(false,"exit");
   const timer=setTimeout(()=>finish(false,"deadline"),deadlineMs);
   w.on("message",message);w.once("error",error);w.once("exit",exit);
   try{w.postMessage({...request,fault})}catch{finish(false,"dispatch")}
  })
 }
}
class Supervisor{
 #cells;#ledger;#deadlineMs;#busy=false;#closed=false;#attempt=0;#ready=false;
 constructor({deadlineMs=150,startupMs=3000,capacity=256}={}){
  if(!Number.isSafeInteger(deadlineMs)||deadlineMs<10||deadlineMs>10000||!Number.isSafeInteger(startupMs)||startupMs<100||startupMs>30000)throw Error("invalid watchdog budget");
  this.#deadlineMs=deadlineMs;this.#ledger=new RingLedger(capacity);this.#cells=Array.from({length:3},(_,i)=>new Cell(i,startupMs))
 }
 async start(){if(this.#closed||this.#busy||this.#ready)throw Error("invalid supervisor lifecycle");this.#busy=true;try{const results=await Promise.allSettled(this.#cells.map(c=>c.boot()));if(results.filter(r=>r.status==="fulfilled").length<2){await Promise.allSettled(this.#cells.map(c=>c.stop()));this.#closed=true;throw Error("startup quorum unavailable")}this.#ready=true}finally{this.#busy=false}return this}
 snapshot(){return this.#ledger.snapshot()}
 evidence(){return this.#ledger.export()}
 verify(){return this.#ledger.verify()}
 health(){return {ready:this.#ready&&!this.#closed,activeCells:this.#cells.filter(c=>c.worker).length,generations:this.#cells.map(c=>c.generation),productionAuthority:false}}
 async observe(raw,{faults=["none","none","none"]}={}){
  if(this.#closed||!this.#ready||this.#busy)throw Error("supervisor unavailable or busy");
  if(!Array.isArray(faults)||faults.length!==3||faults.some(f=>!modes.has(f)))throw Error("invalid synthetic fault plan");
  const event=normalize(raw),state=this.#ledger.snapshot(),expected=reduce(state,event),expectedHash=digest(expected);
  this.#busy=true;const start=performance.now();
  try{
   const request={requestId:++this.#attempt,state,event};
   const replies=await Promise.all(this.#cells.map((c,i)=>c.call(request,this.#deadlineMs,faults[i])));
   const votes=replies.map(r=>{let valid=false;if(r.ok){try{valid=r.reply.hash===expectedHash&&digest(r.reply.result)===expectedHash}catch{valid=false}}return {cell:r.cell,generation:r.generation,accepted:valid,reason:valid?"verified":r.ok?"divergent":r.reason,elapsedMs:r.elapsedMs??null}});
   const accepted=votes.filter(v=>v.accepted).length;
   const record=accepted>=2?this.#ledger.append(event,expectedHash):null;
   const decisionMs=performance.now()-start,repairStart=performance.now();
   const replacements=await Promise.all(votes.filter(v=>!v.accepted).map(async v=>{const c=this.#cells[v.cell];try{await c.stop();await c.boot();return {cell:v.cell,generation:c.generation,status:"replaced"}}catch{return {cell:v.cell,generation:c.generation,status:"replacement-failed"}}}));
   return {status:record?"COMMITTED":"NO_QUORUM",observationAccepted:!!record,sequence:this.#ledger.snapshot().sequence,record,votes,replacements,decisionMs,repairMs:performance.now()-repairStart,totalMs:performance.now()-start,activeCells:this.health().activeCells,mode:"synthetic",productionAuthority:false}
  }finally{this.#busy=false}
 }
 async close(){if(this.#busy)throw Error("supervisor busy");this.#closed=true;this.#ready=false;await Promise.allSettled(this.#cells.map(c=>c.stop()))}
}
module.exports={Supervisor,Cell};
