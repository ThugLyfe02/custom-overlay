"use strict";
const {CheckpointStore}=require("./checkpoint"),{reduce,digest}=require("./model"),fs=require("node:fs");
const mode=process.argv[3];if(!["before","after"].includes(mode))throw Error("unsupported crash fixture");
const store=new CheckpointStore(process.argv[2],{capacity:4});
const event={type:"observe",service:"MAPS",sourceVersion:1,observedAt:1,status:"available",evidence:"synthetic:crash"};
if(mode==="after")store.commit(event,digest(reduce(store.snapshot(),event)));
const p=store.evidence();fs.writeSync(1,JSON.stringify({head:p.head,sequence:p.sequence})+"\n");
// Only this fixture process is terminated. No lock cleanup intentionally.
process.kill(process.pid,"SIGKILL");
