"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {setup,scope}=require("./mission-fixture");
function dir(t){const d=fs.mkdtempSync(path.join(os.tmpdir(),"apex-recall-"));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
test("recall revalidates scope, expiry, dependency and release; never recomputes",async t=>{
 const x=setup(dir(t));try{
  const result=await x.runtime.execute(scope,x.mission("recall",{clean:true}));assert.equal(result.status,"REVIEW_READY");
  const before=x.matrix.metrics().computed,read=x.runtime.recall(scope,"recall");assert.equal(read.status,"CURRENT_DOSSIER");assert.equal(read.dossier,result.dossier);
  assert.equal(x.runtime.recall({...scope,tenant:"other"},"recall").status,"ABSTAIN");assert.equal(x.runtime.recall(scope,"missing").status,"ABSTAIN");
  x.setScope({...scope,permissionEpoch:2});assert.equal(x.runtime.recall(scope,"recall").status,"ABSTAIN");assert.equal(x.runtime.recall({...scope,permissionEpoch:2},"recall").status,"ABSTAIN");
  x.setScope(scope);x.matrix.advance("risk-policy",2);assert.equal(x.runtime.recall(scope,"recall").status,"ABSTAIN");assert.equal(x.matrix.metrics().computed,before);
 }finally{x.close()}
});
test("recall rejects expired signed source and does not disclose old data",async t=>{
 const x=setup(dir(t));try{await x.runtime.execute(scope,x.mission("expire",{clean:true,expiresAt:110}));x.setTime(110);const r=x.runtime.recall(scope,"expire");assert.deepEqual(r,{status:"ABSTAIN",reason:"DOSSIER_UNAVAILABLE",productionAuthority:false})}finally{x.close()}
});
test("recall rejects corrupted content address and returns uniform denial",async t=>{
 const d=dir(t),x=setup(d);try{const r=await x.runtime.execute(scope,x.mission("tamper",{clean:true}));fs.writeFileSync(path.join(d,r.dossier+".json"),"{}");assert.deepEqual(x.runtime.recall(scope,"tamper"),x.runtime.recall(scope,"missing"))}finally{x.close()}
});
