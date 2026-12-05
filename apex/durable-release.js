"use strict";
const fs=require("node:fs"),path=require("node:path");
const {ReleaseAuthority}=require("./release"),{Tribunal}=require("../intelligence/tribunal"),{canonicalDigest}=require("./proof");
const {strict,integer}=require("../intelligence/scope");
const ZERO="0".repeat(64),MAX=4*1024*1024;
function syncDir(d){const fd=fs.openSync(d,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
class DurableReleaseAuthority extends ReleaseAuthority{
 #dir;#fd=null;#lock=null;#head=ZERO;#sequence=0;#bytes=0;#failed=false;#pin;#replaying=false;#tips=new Map();
 constructor(directory,tribunal,{anchor=null}={}){
  super(tribunal);
  this.#dir=fs.realpathSync(directory);this.#pin=tribunal.policyDigest();
  this.#lock=fs.openSync(path.join(this.#dir,"release.lock"),"wx",0o600);
  try{
   fs.writeFileSync(this.#lock,String(process.pid));fs.fsyncSync(this.#lock);syncDir(this.#dir);
   const f=path.join(this.#dir,"release.wal"),flags=fs.constants.O_RDWR|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK;
   try{this.#fd=fs.openSync(f,flags)}catch(e){if(e.code!=="ENOENT"||anchor!==null)throw e;this.#fd=fs.openSync(f,flags|fs.constants.O_CREAT|fs.constants.O_EXCL,0o600);fs.fsyncSync(this.#fd);syncDir(this.#dir)}
   const stat=fs.fstatSync(this.#fd);if(!stat.isFile()||stat.size>MAX)throw Error("invalid release journal");
   const b=fs.readFileSync(this.#fd);if(b.length!==stat.size||b.length&&b.at(-1)!==10)throw Error("incomplete release journal");
   this.#replaying=true;
   for(const line of b.toString("utf8").split("\n").slice(0,-1)){
    const row=JSON.parse(line),body={sequence:this.#sequence+1,previous:this.#head,policy:this.#pin,event:row.event};
    if(this.#sequence>=4096||!strict(row,["sequence","previous","policy","event","hash"])||row.sequence!==body.sequence||row.previous!==body.previous||row.policy!==this.#pin||row.hash!==canonicalDigest(body))throw Error("release policy or journal integrity mismatch");
    this.#apply(row.event);this.#head=row.hash;this.#sequence++;this.#tips.set(this.#sequence,this.#head);
   }
   this.#replaying=false;this.#bytes=b.length;
   if(anchor&&(anchor.head!==this.#head||anchor.sequence!==this.#sequence))throw Error("release anchor mismatch");
  }catch(e){this.#replaying=false;this.close();throw e}
 }
 #ready(){if(this.#fd===null||this.#failed)throw Error("release authority unavailable")}
 #apply(e){
  if(!strict(e,["action","args"])||!Array.isArray(e.args))throw Error("invalid release event");
  switch(e.action){
  case"propose":if(e.args.length!==1)break;return super.propose(...e.args);
  case"review":if(e.args.length!==2)break;return super.review(...e.args);
  case"activate":if(e.args.length!==2)break;return super.activate(...e.args);
  case"revoke":if(e.args.length!==2)break;return super.revoke(...e.args);
  }
  throw Error("invalid release event action");
 }
 #record(action,args){
  this.#ready();
  const event={action,args:structuredClone(args)},body={sequence:this.#sequence+1,previous:this.#head,policy:this.#pin,event},row={...body,hash:canonicalDigest(body)},b=Buffer.from(JSON.stringify(row)+"\n");
  if(this.#sequence>=4096||this.#bytes+b.length>MAX)throw Error("release journal capacity");
  // The validated in-memory state transition is not acknowledged until fsync.
  // On uncertain persistence this instance is poisoned, including all reads.
  const result=this.#apply(event);
  try{let n=0;while(n<b.length){const w=fs.writeSync(this.#fd,b,n,b.length-n);if(w<=0)throw Error("short release write");n+=w}fs.fsyncSync(this.#fd)}catch(e){this.#failed=true;throw e}
  this.#head=row.hash;this.#sequence++;this.#bytes+=b.length;this.#tips.set(this.#sequence,this.#head);return result;
 }
 propose(...args){return this.#record("propose",args)}
 review(...args){return this.#record("review",args)}
 activate(...args){return this.#record("activate",args)}
 revoke(...args){return this.#record("revoke",args)}
 status(at){this.#ready();return super.status(at)}
 hasAnchor(anchor){this.#ready();return strict(anchor,["sequence","head"])&&integer(anchor.sequence)&&anchor.sequence>0&&this.#tips.get(anchor.sequence)===anchor.head}
 anchor(){this.#ready();return {sequence:this.#sequence,head:this.#head}}
 close(){if(this.#fd!==null){fs.closeSync(this.#fd);this.#fd=null}if(this.#lock!==null){const fd=this.#lock;this.#lock=null;try{const a=fs.fstatSync(fd),b=fs.lstatSync(path.join(this.#dir,"release.lock"));if(a.ino!==b.ino||a.dev!==b.dev)throw Error("release lock changed");fs.unlinkSync(path.join(this.#dir,"release.lock"));syncDir(this.#dir)}finally{fs.closeSync(fd)}}}
}
module.exports={DurableReleaseAuthority};
