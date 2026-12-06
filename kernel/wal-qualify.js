"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),{CheckpointStore}=require("./checkpoint"),{JournalStore}=require("./wal"),{reduce,digest}=require("./model");
const stats=x=>{const a=[...x].sort((a,b)=>a-b),p=n=>Number(a[Math.ceil(a.length*n)-1].toFixed(3));return {n:a.length,p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99),maxMs:p(1)}};
function qualify(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"aegis-durable-"));let a,b;
 try{
  const first=fs.mkdirSync(path.join(root,"checkpoint"),{recursive:true}),second=fs.mkdirSync(path.join(root,"wal"),{recursive:true});
  a=new CheckpointStore(first,{capacity:64});b=new JournalStore(second,{capacity:64,compactEvery:64});
  const rows=[[],[]],write=(s,event,values)=>{const h=digest(reduce(s.snapshot(),event)),start=performance.now();const rec=s.commit(event,h);if(values)values.push(performance.now()-start);return rec};
  for(let i=1;i<=160;i++){
   const event={type:"observe",service:"MAPS",sourceVersion:i,observedAt:i,status:"available",evidence:"synthetic:durable-"+i},record=i>10;
   let x,y;if(i%2){x=write(a,event,record?rows[0]:null);y=write(b,event,record?rows[1]:null)}else{y=write(b,event,record?rows[1]:null);x=write(a,event,record?rows[0]:null)}
   assert.deepEqual(x,y);
  }
  assert.deepEqual(a.evidence(),b.evidence());const packet=b.evidence(),info=b.stats();a.close();a=null;b.close();b=null;
  b=new JournalStore(second,{capacity:64,compactEvery:64,expectedAnchor:{sequence:packet.sequence,head:packet.head,stateHash:packet.stateHash}});assert.deepEqual(b.evidence(),packet);
  return {mode:"synthetic-local-fsync",productionAuthority:false,checkpoint:stats(rows[0]),wal:stats(rows[1]),sequence:packet.sequence,retainedRecords:packet.records.length,walStats:info,head:packet.head,notes:"Same events and retained capacity, alternating order; WAL includes scheduled compaction. Local filesystem fsync, not power-loss or production performance proof."};
 }finally{a?.close();b?.close();fs.rmSync(root,{recursive:true,force:true})}
}
if(require.main===module){const r=qualify();console.error("PALIMPSEST matched p99 ms: checkpoint="+r.checkpoint.p99Ms+" wal="+r.wal.p99Ms+" (150 each; compaction included)");console.log(JSON.stringify(r,null,2))}
module.exports={qualify};
