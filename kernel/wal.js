"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {randomBytes}=require("node:crypto");
const {RingLedger}=require("./ledger");
const MAX_BYTES=32*1024*1024,MAX_RECORD_BYTES=4096,FORMAT=1;
const C=fs.constants;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function syncDirectory(dir){const fd=fs.openSync(dir,C.O_RDONLY);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function writeAll(fd,data){let offset=0;while(offset<data.length){const n=fs.writeSync(fd,data,offset,data.length-offset);if(n<=0)throw Error("short journal write");offset+=n}}
function readBounded(fd){
 const s=fs.fstatSync(fd);if(!s.isFile()||s.size<1||s.size>MAX_BYTES)throw Error("journal size or type invalid");
 const b=Buffer.alloc(s.size);let i=0;while(i<b.length){const n=fs.readSync(fd,b,i,b.length-i,i);if(n<=0)throw Error("journal changed during read");i+=n}
 if(fs.fstatSync(fd).size!==s.size||b.at(-1)!==10)throw Error("incomplete journal; reconcile before reopen");
 return b;
}
function header(packet){return Buffer.from(JSON.stringify({type:"base",format:FORMAT,packet})+"\n")}
function line(record){const b=Buffer.from(JSON.stringify({type:"record",record})+"\n");if(b.length>MAX_RECORD_BYTES)throw Error("record byte budget exceeded");return b}
function parse(fd,capacity){
 const bytes=readBounded(fd),lines=bytes.toString("utf8").slice(0,-1).split("\n");
 const first=JSON.parse(lines.shift());
 if(first.type!=="base"||first.format!==FORMAT||first.packet?.capacity!==capacity)throw Error("journal base mismatch");
 const ledger=RingLedger.restore(first.packet);
 if(lines.length>10000)throw Error("journal record budget exceeded");
 for(const raw of lines){
  if(!raw||Buffer.byteLength(raw)+1>MAX_RECORD_BYTES)throw Error("invalid journal frame");
  const x=JSON.parse(raw);
  if(x.type!=="record"||!x.record)throw Error("invalid journal record");
  let r;try{r=ledger.append(x.record.event,x.record.stateHash)}catch(e){throw new Error("journal record integrity mismatch",{cause:e})}
  if(!same(r,x.record))throw Error("journal integrity mismatch");
 }
 return {ledger,records:lines.length,bytes:bytes.length};
}
class JournalStore{
 #dir;#file;#lock;#lockFd=null;#fd=null;#ledger;#poisoned=false;#records=0;#bytes=0;#compactEvery;
 constructor(directory,{capacity=256,expectedAnchor=null,compactEvery=1024}={}){
  if(!Number.isInteger(capacity)||capacity<1||capacity>10000||!Number.isInteger(compactEvery)||compactEvery<1||compactEvery>10000)throw Error("invalid journal limits");
  this.#dir=fs.realpathSync(directory);this.#file=path.join(this.#dir,"events.wal");this.#lock=path.join(this.#dir,"writer.lock");this.#compactEvery=compactEvery;
  this.#lockFd=fs.openSync(this.#lock,"wx",0o600);
  try{
   writeAll(this.#lockFd,Buffer.from(JSON.stringify({pid:process.pid,mode:"synthetic-wal"})+"\n"));fs.fsyncSync(this.#lockFd);syncDirectory(this.#dir);
   // Never silently interpret a legacy checkpoint directory as a fresh stream.
   try{fs.lstatSync(path.join(this.#dir,"checkpoint.json"));throw Error("legacy checkpoint present; explicit migration required")}catch(e){if(e.code!=="ENOENT")throw e}
   try{this.#fd=fs.openSync(this.#file,C.O_RDWR|C.O_APPEND|C.O_NOFOLLOW)}catch(e){if(e.code!=="ENOENT")throw e;if(expectedAnchor!==null)throw Error("expected journal missing")}
   if(this.#fd===null){this.#ledger=new RingLedger(capacity);this.#replace(this.#ledger.export())}
   else{const r=parse(this.#fd,capacity);this.#ledger=r.ledger;this.#records=r.records;this.#bytes=r.bytes}
   const packet=this.#ledger.export();
   if(expectedAnchor!==null&&(expectedAnchor.head!==packet.head||expectedAnchor.sequence!==packet.sequence||expectedAnchor.stateHash!==packet.stateHash))throw Error("external journal anchor mismatch");
  }catch(e){try{this.close()}catch(cleanup){throw new AggregateError([e,cleanup],"journal open and cleanup failed")}throw e}
 }
 #readable(){if(this.#poisoned||this.#fd===null)throw Error("journal unavailable; reconcile required")}
 #replace(packet){
  const data=header(packet);if(data.length>MAX_BYTES-MAX_RECORD_BYTES)throw Error("journal base too large");
  const temp=path.join(this.#dir,".wal-"+randomBytes(12).toString("hex")+".tmp");let fd=null;
  try{
   fd=fs.openSync(temp,C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,0o600);writeAll(fd,data);fs.fsyncSync(fd);fs.closeSync(fd);fd=null;
   fs.renameSync(temp,this.#file);syncDirectory(this.#dir);
   const next=fs.openSync(this.#file,C.O_RDWR|C.O_APPEND|C.O_NOFOLLOW),old=this.#fd;
   this.#fd=next;if(old!==null)fs.closeSync(old);this.#bytes=data.length;this.#records=0;
  }catch(e){this.#poisoned=true;throw e}
  finally{if(fd!==null)try{fs.closeSync(fd)}catch{}try{fs.unlinkSync(temp)}catch(e){if(e.code!=="ENOENT")this.#poisoned=true}}
  if(this.#poisoned)throw Error("journal replacement uncertain");
 }
 get poisoned(){return this.#poisoned}
 snapshot(){this.#readable();return this.#ledger.snapshot()}
 evidence(){this.#readable();return this.#ledger.export()}
 verify(){this.#readable();return this.#ledger.verify()}
 stats(){return {format:FORMAT,retainedBytes:this.#bytes,recordsSinceCompaction:this.#records,compactEvery:this.#compactEvery,poisoned:this.#poisoned}}
 compact(){this.#readable();this.#replace(this.#ledger.export());return this.stats()}
 commit(event,verifiedHash){
  this.#readable();const rec=this.#ledger.preview(event,verifiedHash),data=line(rec);
  if(this.#records>=this.#compactEvery||this.#bytes+data.length>MAX_BYTES)this.compact();
  if(this.#bytes+data.length>MAX_BYTES)throw Error("journal byte budget exhausted");
  try{
   // Only the incremental record is written on the normal commit path.
   writeAll(this.#fd,data);fs.fsyncSync(this.#fd);
   const applied=this.#ledger.append(rec.event,rec.stateHash);if(!same(applied,rec))throw Error("durable record application mismatch");
   this.#bytes+=data.length;this.#records++;return applied;
  }catch(e){this.#poisoned=true;throw e}
 }
 close(){
  let failure=null;
  if(this.#fd!==null){const fd=this.#fd;this.#fd=null;try{fs.closeSync(fd)}catch(e){failure=e}}
  if(this.#lockFd!==null){
   const fd=this.#lockFd;this.#lockFd=null;
   try{const owned=fs.fstatSync(fd),current=fs.lstatSync(this.#lock);if(owned.dev!==current.dev||owned.ino!==current.ino)throw Error("writer lock identity changed");fs.unlinkSync(this.#lock);syncDirectory(this.#dir)}
   catch(e){failure??=e}finally{try{fs.closeSync(fd)}catch(e){failure??=e}}
  }
  if(failure)throw failure;
 }
}
module.exports={JournalStore};
