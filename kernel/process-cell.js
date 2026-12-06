"use strict";
const {fork}=require("node:child_process"),{resolve}=require("node:path"),{performance}=require("node:perf_hooks");
const PROTOCOL=1;
class ProcessCell{
 constructor(index,startupMs){this.index=index;this.startupMs=startupMs;this.worker=null;this.generation=0}
 async boot(){
  if(this.worker)throw Error("process cell already running");
  const child=fork(resolve(__dirname,"process-worker.js"),[],{cwd:__dirname,env:{NODE_ENV:"test"},execArgv:["--max-old-space-size=32","--max-semi-space-size=4"],stdio:["ignore","ignore","ignore","ipc"],serialization:"json"});
  this.worker=child;this.generation++;
  child.on("error",()=>{});
  child.once("exit",()=>{if(this.worker===child)this.worker=null});
  try{await new Promise((resolve,reject)=>{
   let done=false;const finish=e=>{if(done)return;done=true;clearTimeout(timer);child.off("message",message);child.off("error",error);child.off("exit",exit);e?reject(e):resolve()};
   const message=m=>finish(m?.ready===true&&m.protocol===PROTOCOL?null:Error("invalid process handshake"));
   const error=()=>finish(Error("process startup error")),exit=()=>finish(Error("process startup exit"));
   const timer=setTimeout(()=>finish(Error("process startup deadline")),this.startupMs);
   child.on("message",message);child.once("error",error);child.once("exit",exit);
  })}catch(e){await this.stop(child);throw e}
 }
 async stop(child=this.worker){
  if(!child)return;
  if(child.exitCode!==null||child.signalCode!==null||!child.pid){if(this.worker===child)this.worker=null;return}
  await new Promise((resolve,reject)=>{
   let done=false;const finish=e=>{if(done)return;done=true;clearTimeout(timer);child.off("exit",exit);child.off("error",error);e?reject(e):resolve()};
   const exit=()=>finish(),error=e=>finish(e),timer=setTimeout(()=>finish(Error("process termination not confirmed")),3000);
   child.once("exit",exit);child.once("error",error);
   try{if(!child.kill("SIGKILL")&&child.exitCode===null&&child.signalCode===null)finish(Error("process kill not acknowledged"))}catch(e){finish(e)}
  });
  if(this.worker===child)this.worker=null;
 }
 async call(request,deadlineMs,fault){
  const child=this.worker;if(!child||!child.connected||child.exitCode!==null||child.signalCode!==null)return {cell:this.index,generation:this.generation,ok:false,reason:"offline"};
  const start=performance.now();
  return new Promise(resolve=>{
   let done=false;const finish=(ok,reason,reply)=>{if(done)return;done=true;clearTimeout(timer);child.off("message",message);child.off("exit",exit);child.off("error",error);child.off("disconnect",disconnect);resolve({cell:this.index,generation:this.generation,ok,reason,reply,elapsedMs:performance.now()-start})};
   const message=m=>{if(m?.protocol!==PROTOCOL||m.requestId!==request.requestId||!m.result||typeof m.hash!=="string"){finish(false,"malformed");return}finish(true,"reply",m)};
   const exit=()=>finish(false,"exit"),error=()=>finish(false,"exception"),disconnect=()=>finish(false,"exit");
   const timer=setTimeout(()=>finish(false,"deadline"),deadlineMs);
   child.on("message",message);child.once("exit",exit);child.once("error",error);child.once("disconnect",disconnect);
   try{child.send({...request,protocol:PROTOCOL,fault},err=>{if(err)finish(false,"dispatch")})}catch{finish(false,"dispatch")}
  })
 }
}
module.exports={ProcessCell,PROTOCOL};
