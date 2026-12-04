"use strict";
const fs=require("node:fs"),{JournalStore}=require("./wal"),{reduce,digest}=require("./model");
const s=new JournalStore(process.argv[2]),event={type:"observe",service:"MAPS",sourceVersion:1,observedAt:1,status:"available",evidence:"synthetic:wal-crash"};
s.commit(event,digest(reduce(s.snapshot(),event)));const p=s.evidence();
fs.writeSync(1,JSON.stringify({head:p.head,sequence:p.sequence,stateHash:p.stateHash})+"\n");process.kill(process.pid,"SIGKILL");
