"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {setup,scope}=require("./mission-fixture"),{canonicalDigest}=require("./proof"),{scopeKey}=require("../intelligence/scope"),{qualify}=require("./mission-qualify"),{verifyPackage}=require("./mission-verify");
function dir(t){const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-publication-"));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
test("completed dossier requires a durable publication marker bound to exact flight finish",async t=>{
 const x=setup(dir(t),{durable:true});try{
  const r=await x.runtime.execute(scope,x.mission("published",{clean:true})),p=x.control.publication(r.mission);
  assert.equal(r.status,"REVIEW_READY");assert.equal(p.dossier,r.dossier);assert.equal(p.scopeDigest,scopeKey(scope));assert.deepEqual(p.flight,x.recorder.anchor());assert.deepEqual(p.release,x.release.anchor());
  assert.equal(x.runtime.recall(scope,"published").status,"CURRENT_DOSSIER");
  assert.throws(()=>x.control.publish({...p}),/duplicate/);
 }finally{x.close()}
});
test("fault at publication boundary leaves historical finish but no operational recall after restart",async t=>{
 const d=dir(t),x=setup(d,{durable:true});let anchors;const mission=canonicalDigest([scopeKey(scope),"unpublished"]);
 try{
  // Trusted fault fixture: throw at the exact durable publication call, after
  // FINISH has been synchronized. Never a network-accessible injection.
  x.control.publish=()=>{throw Error("injected publication failure")};
  await assert.rejects(x.runtime.execute(scope,x.mission("unpublished",{clean:true})),/publication failure/);
  assert.equal(x.recorder.lookup(mission).status,"REVIEW_READY");assert.equal(x.control.publication(mission),null);
  assert.equal(x.runtime.recall(scope,"unpublished").status,"ABSTAIN");
  anchors={anchor:x.recorder.anchor(),controlAnchor:x.control.anchor(),releaseAnchor:x.release.anchor()};
 }finally{x.close()}
 const y=setup(d,{...anchors,keys:x.pair,durable:true});try{
  assert.equal(y.runtime.recall(scope,"unpublished").status,"ABSTAIN");
  assert.equal((await y.runtime.execute(scope,y.mission("unpublished",{clean:true}))).reason,"DUPLICATE_OR_INTERRUPTED_MISSION");
  assert.equal(y.matrix.metrics().computed,0);
 }finally{y.close()}
});
test("offline replay verifies all four coordinated publication markers",async()=>{
 const report=await qualify(),r=verifyPackage(report);assert.equal(r.publications,4);
 // Remove a publication and rebuild the untrusted control chain. An external
 // anchor would also catch this; the semantic verifier must reject it anyway.
 const mutated=structuredClone(report),last=mutated.controlLog.pop();assert.equal(last.event.type,"PUBLICATION");
 mutated.restartControl.sequence--;mutated.restartControl.head=last.previous;
 assert.throws(()=>verifyPackage(mutated),/publication marker/);
});

test("historical publication must match the exact flight finish and a verified release prefix",async t=>{
 const d=dir(t),x=setup(d,{durable:true});let anchors;const mission=canonicalDigest([scopeKey(scope),"misbound"]);
 try{
  x.control.publish=()=>{throw Error("publication withheld")};
  await assert.rejects(x.runtime.execute(scope,x.mission("misbound",{clean:true})),/publication withheld/);
  const row=x.recorder.lookup(mission),actual=x.recorder.finishAnchor(mission);
  assert.deepEqual(actual,x.recorder.anchor());assert.equal(x.release.hasAnchor(x.release.anchor()),true);
  // Trusted local corruption fixture. Even a syntactically valid marker in the
  // control chain cannot authorize a mismatched flight completion.
  delete x.control.publish;
  x.control.publish({mission,dossier:row.dossier,scopeDigest:scopeKey(scope),flight:{sequence:actual.sequence,head:"a".repeat(64)},release:x.release.anchor(),at:100});
  assert.equal(x.runtime.recall(scope,"misbound").status,"ABSTAIN");
  anchors={anchor:x.recorder.anchor(),controlAnchor:x.control.anchor(),releaseAnchor:x.release.anchor()};
 }finally{x.close()}
 const y=setup(d,{...anchors,keys:x.pair,durable:true});try{
  assert.equal(y.recorder.finishAnchor(mission).sequence,8);assert.equal(y.release.hasAnchor(anchors.releaseAnchor),true);assert.equal(y.runtime.recall(scope,"misbound").status,"ABSTAIN");
 }finally{y.close()}
});
test("later valid release journal events preserve historical prefix verification",async t=>{
 const x=setup(dir(t),{durable:true});try{
  const result=await x.runtime.execute(scope,x.mission("prefix",{clean:true})),p=x.control.publication(result.mission);
  x.release.activate(x.proposal.asset,100);assert.notDeepEqual(x.release.anchor(),p.release);assert.equal(x.release.hasAnchor(p.release),true);
  assert.equal(x.runtime.recall(scope,"prefix").status,"CURRENT_DOSSIER");
 }finally{x.close()}
});
