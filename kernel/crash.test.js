"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{spawnSync}=require("node:child_process"),path=require("node:path"),os=require("node:os"),fs=require("node:fs"),{CheckpointStore}=require("./checkpoint");
for(const mode of ["before","after"])test("real process termination "+mode+" durable commit preserves exact recoverable anchor",t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"aegis-crash-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const child=spawnSync(process.execPath,[path.join(__dirname,"checkpoint-crash-fixture.js"),dir,mode],{encoding:"utf8",timeout:5000,maxBuffer:8192});assert.equal(child.error,undefined);assert.equal(child.signal,"SIGKILL");assert.equal(child.status,null);
 const anchor=JSON.parse(child.stdout);assert.equal(anchor.sequence,mode==="after"?1:0);
 assert.throws(()=>new CheckpointStore(dir,{capacity:4}),/EEXIST/);
 // The test operator has proof that the direct child exited. Remove only its stale lock.
 fs.unlinkSync(path.join(dir,"writer.lock"));
 const reopened=new CheckpointStore(dir,{capacity:4,expectedAnchor:anchor});
 try{assert.equal(reopened.verify().sequence,anchor.sequence);assert.equal(reopened.evidence().head,anchor.head)}finally{reopened.close()}
});
