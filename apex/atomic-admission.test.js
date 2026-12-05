"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {setup,scope}=require("./mission-fixture"),{ControlJournal}=require("./control-journal"),{SnapshotGateway}=require("./gateway");
const dir=t=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),"apex-atomic-"));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d};
const items=m=>Object.values(m.snapshots).map(envelope=>({capability:envelope.payload.capability,envelope}));
test("invalid last snapshot cannot advance any durable watermark or compute budget",async t=>{
 const x=setup(dir(t),{durable:true});try{
  const before=x.control.report(),mission=x.mission("bad",{version:2});mission.snapshots.design.signature="invalid";
  await assert.rejects(x.runtime.execute(scope,mission),/signature/);assert.deepEqual(x.control.report(),before);assert.equal(x.recorder.anchor().sequence,0);
  const good=await x.runtime.execute(scope,x.mission("good",{version:1,clean:true}));assert.equal(good.status,"REVIEW_READY");
 }finally{x.close()}
});
test("valid admission uses one atomic watermark event and read-only current validation never writes",t=>{
 const d=dir(t),x=setup(d,{durable:true});try{
  const a=x.control.anchor(),list=items(x.mission("batch",{version:1}));assert.throws(()=>x.gateway.current(scope,list,100),/not admitted/);
  assert.deepEqual(x.control.anchor(),a);assert.equal(x.gateway.readMany(scope,list,100).length,5);
  const b=x.control.anchor();assert.equal(b.sequence,a.sequence+1);assert.equal(x.control.snapshotCount(),5);
  x.gateway.current(scope,list,100);assert.deepEqual(x.control.anchor(),b);
  const records=fs.readFileSync(path.join(d,"control.wal"),"utf8").trim().split("\n").map(JSON.parse);assert.equal(records.at(-1).event.type,"SNAPSHOT_BATCH");assert.equal(records.at(-1).event.entries.length,5);
  assert.throws(()=>x.gateway.current(scope,items(x.mission("future",{version:2})),100),/not admitted/);assert.deepEqual(x.control.anchor(),b);
 }finally{x.close()}
});
test("provider circuit state persists through restart and requires explicit reset",t=>{
 const d=dir(t),x=setup(d,{durable:true});let anchors;try{
  const list=items(x.mission("batch"));x.gateway.readMany(scope,list,100);
  for(let i=0;i<4;i++)x.gateway.recordFailure("fixture-provider");
  assert.equal(x.control.providerFailures("fixture-provider"),3);assert.throws(()=>x.gateway.current(scope,list,100),/provider unavailable/);
  anchors={anchor:x.recorder.anchor(),releaseAnchor:x.release.anchor(),controlAnchor:x.control.anchor()};
 }finally{x.close()}
 const y=setup(d,{...anchors,keys:x.pair,durable:true});try{
  const list=items(y.mission("batch"));assert.throws(()=>y.gateway.readMany(scope,list,100),/provider unavailable/);
  y.gateway.reset("fixture-provider");assert.equal(y.gateway.current(scope,list,100).length,5);assert.equal(y.control.providerFailures("fixture-provider"),0);
 }finally{y.close()}
});
test("release-denied mission never admits new snapshot watermarks",async t=>{
 const x=setup(dir(t),{durable:true});try{
  x.release.revoke(x.proposal.asset,100);const before=x.control.anchor(),r=await x.runtime.execute(scope,x.mission("revoked",{version:9}));
  assert.equal(r.status,"ABSTAIN");assert.equal(r.proof,null);assert.deepEqual(x.control.anchor(),before);
 }finally{x.close()}
});
