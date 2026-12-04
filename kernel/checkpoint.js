"use strict";
const fs=require("node:fs"),path=require("node:path"),{randomBytes}=require("node:crypto");
const {RingLedger,replayPacket}=require("./ledger");
const LIMIT=32*1024*1024;
function readPacket(file){
 const info=fs.lstatSync(file);
 if(!info.isFile()||info.size>LIMIT)throw Error("checkpoint must be a bounded regular file");
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const data=fs.readFileSync(fd);if(data.length>LIMIT)throw Error("checkpoint too large");return JSON.parse(data.toString("utf8"))}finally{fs.closeSync(fd)}
}
function syncDir(dir){const fd=fs.openSync(dir,fs.constants.O_RDONLY);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
class CheckpointStore{
 #file;#dir;#lock;#lockFd=null;#ledger;#poisoned=false;
 constructor(directory,{capacity=256,expectedAnchor=null}={}){
  this.#dir=fs.realpathSync(directory);this.#file=path.join(this.#dir,"checkpoint.json");this.#lock=path.join(this.#dir,"writer.lock");
  this.#lockFd=fs.openSync(this.#lock,"wx",0o600);
  try{
   fs.writeFileSync(this.#lockFd,JSON.stringify({pid:process.pid,mode:"synthetic"})+"\n");fs.fsyncSync(this.#lockFd);syncDir(this.#dir);
   // Refuse a split history when a different durable backend already owns this directory.
   try{fs.lstatSync(path.join(this.#dir,"events.wal"));throw Error("WAL present; explicit migration required")}catch(e){if(e.code!=="ENOENT")throw e}
   let existing=null;try{existing=readPacket(this.#file)}catch(e){if(e.code!=="ENOENT")throw e}
   if(existing===null){if(expectedAnchor!==null)throw Error("expected checkpoint missing");this.#ledger=new RingLedger(capacity);this.#persist(this.#ledger.export())}
   else{this.#ledger=RingLedger.restore(existing);if(existing.capacity!==capacity)throw Error("checkpoint capacity mismatch");if(expectedAnchor&&(expectedAnchor.head!==existing.head||expectedAnchor.sequence!==existing.sequence))throw Error("external checkpoint anchor mismatch")}
  }catch(e){this.close();throw e}
 }
 #persist(packet){
  const data=Buffer.from(JSON.stringify(packet)+"\n");if(data.length>LIMIT)throw Error("checkpoint too large");
  const tmp=path.join(this.#dir,".checkpoint-"+randomBytes(12).toString("hex")+".tmp");let fd=null;
  try{fd=fs.openSync(tmp,"wx",0o600);fs.writeFileSync(fd,data);fs.fsyncSync(fd);fs.closeSync(fd);fd=null;fs.renameSync(tmp,this.#file);syncDir(this.#dir)}
  catch(e){this.#poisoned=true;throw e}
  finally{if(fd!==null)try{fs.closeSync(fd)}catch{}try{fs.unlinkSync(tmp)}catch(e){if(e.code!=="ENOENT")this.#poisoned=true}}
 }
 snapshot(){return this.#ledger.snapshot()}
 evidence(){return this.#ledger.export()}
 get poisoned(){return this.#poisoned}
 commit(event,hash){
  if(this.#poisoned||this.#lockFd===null)throw Error("checkpoint writer unavailable");
  const next=RingLedger.restore(this.#ledger.export()),rec=next.append(event,hash);
  // Full-packet write intentionally bounded; no success until file and directory fsync complete.
  this.#persist(next.export());if(this.#poisoned)throw Error("checkpoint persistence uncertain");
  this.#ledger=next;return rec;
 }
 verify(){return replayPacket(this.evidence())}
 close(){if(this.#lockFd!==null){const fd=this.#lockFd;this.#lockFd=null;fs.closeSync(fd);fs.unlinkSync(this.#lock);syncDir(this.#dir)}}
}
module.exports={CheckpointStore};
