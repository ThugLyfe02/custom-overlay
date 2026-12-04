"use strict";
const {parentPort}=require("node:worker_threads");
const {reduce,digest}=require("./model");
if(!parentPort)throw Error("worker entrypoint only");
parentPort.on("message",message=>{
 const {requestId,state,event,fault}=message;
 // These fault switches are synthetic test controls, never external input.
 if(fault==="hang"){for(;;){}}
 if(fault==="throw")throw Error("injected exception");
 if(fault==="exit")process.exit(23);
 if(fault==="malformed"){parentPort.postMessage({requestId,result:null});return}
 const next=reduce(state,event);
 if(fault==="diverge")next.services[event.service].status=event.status==="available"?"unavailable":"available";
 parentPort.postMessage({requestId,result:next,hash:digest(next)});
});
parentPort.postMessage({ready:true});
