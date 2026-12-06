"use strict";
const {fork}=require("node:child_process"),{resolve}=require("node:path");
const MAX_BYTES=1024*1024;
function runCognition({deadlineMs=30000}={}){
 if(!Number.isInteger(deadlineMs)||deadlineMs<100||deadlineMs>60000)throw Error("invalid cognition deadline");
 const child=fork(resolve(__dirname,"cognitive-worker.js"),[],{cwd:__dirname,env:{NODE_ENV:"test"},execArgv:["--max-old-space-size=128"],stdio:["ignore","ignore","ignore","ipc"],serialization:"json",detached:process.platform!=="win32"});
 const stop=()=>{try{if(process.platform!=="win32"&&child.pid)process.kill(-child.pid,"SIGKILL");else child.kill("SIGKILL")}catch(e){if(e.code!=="ESRCH")throw e}};
 let result=null,failure=null,settled=false;
 const promise=new Promise((resolve,reject)=>{
  const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(value)};
  const timer=setTimeout(()=>{failure=Error("cognition deadline");stop()},deadlineMs);
  child.on("message",m=>{
   if(result||!m||m.format!==1||m.mode!=="synthetic-cognition-worker"||m.pid!==child.pid||m.report?.mode!=="synthetic-rsi"||m.report.productionPromotion!==false||m.report.canonical?.productionPromotion!==false||m.report.transfer?.productionPromotion!==false||m.report.apex?.productionAuthority!==false||m.report.convergence?.productionAuthority!==false||m.report.resilience?.productionAuthority!==false||m.report.review?.productionAuthority!==false||m.report.review?.accreditation!==false||m.report.decisionLab?.productionAuthority!==false||Buffer.byteLength(JSON.stringify(m))>MAX_BYTES){failure=Error("invalid cognition IPC");stop();return}
   result=m;
  });
  child.once("error",()=>finish(Error("cognition process failure")));
  child.once("exit",(code,signal)=>{if(failure||code!==0||signal||!result)finish(failure??Error("cognition incomplete"));else finish(null,result.report)});
 });
 return {promise,pid:child.pid,cancel(){if(!settled){failure=Error("cognition cancelled");stop()}}};
}
module.exports={runCognition};
