"use strict";
const {reduce,digest}=require("./model");
const PROTOCOL=1;
const FAULTS=new Set(["none","hang","throw","exit","malformed","diverge"]);
if(typeof process.send!=="function")throw Error("IPC-only worker");
process.once("disconnect",()=>process.exit(0));
process.on("message",m=>{
 if(!m||m.protocol!==PROTOCOL||!Number.isSafeInteger(m.requestId)||m.requestId<1||!FAULTS.has(m.fault))throw Error("invalid IPC envelope");
 const {requestId,state,event,fault}=m;
 if(fault==="hang"){for(;;){}}
 if(fault==="throw")throw Error("synthetic worker exception");
 if(fault==="exit")process.exit(23);
 if(fault==="malformed"){process.send({protocol:PROTOCOL,requestId,result:null});return}
 const next=reduce(state,event);
 if(fault==="diverge")next.services[event.service].status=event.status==="available"?"unavailable":"available";
 process.send({protocol:PROTOCOL,requestId,result:next,hash:digest(next)},err=>{if(err)process.exit(24)});
});
process.send({ready:true,protocol:PROTOCOL});
