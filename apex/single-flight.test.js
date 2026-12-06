"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{generateKeyPairSync}=require("node:crypto");
const {ApexMatrix}=require("./matrix"),{ControlJournal}=require("./control-journal"),{ScientificVault}=require("../intelligence/scientific-vault"),{scope}=require("../intelligence/fixtures"),{jobs}=require("./fixtures"),{ReleaseAuthority}=require("./release"),{Tribunal,signReview}=require("../intelligence/tribunal"),{describe}=require("./capabilities"),{verifyProof}=require("./proof"),{scopeKey}=require("../intelligence/scope");
function setup(t,{release=null,limit=1}={}){const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-coalesce-")),keys=generateKeyPairSync("ed25519"),control=new ControlJournal(d);let time=100,actual=scope;t.after(()=>{control.close();fs.rmSync(d,{recursive:true,force:true})});const m=new ApexMatrix({vault:new ScientificVault(d),control,authorize:()=>actual,privateKey:keys.privateKey,clock:()=>time,maxComputations:limit,releaseAuthority:release});return {m,keys,control,time:n=>time=n,scope:s=>actual=s}}
const job=jobs().find(x=>x.id==="layout"),burst=m=>Promise.all(["a","b","c"].map(id=>m.execute(scope,{...job,id})));
test("three concurrent identical jobs share one durable cold charge and get separately bound receipts",async t=>{const x=setup(t),r=await burst(x.m);assert.ok(r.every(x=>x.status==="SHADOW_RESULT"));assert.equal(new Set(r.map(x=>x.receipt)).size,3);assert.equal(x.m.metrics().computed,1);assert.equal(x.m.metrics().coalesced,2);assert.equal(x.control.spent(),1)});
test("dependency change invalidates leader and waiters; no leaked cache publication",async t=>{const x=setup(t),p=burst(x.m);x.m.advance("layout-policy",2);const r=await p;assert.ok(r.every(x=>x.status==="ABSTAIN"));assert.equal(r[0].reason,"DEPENDENCY_CHANGED");assert.equal(x.m.metrics().cached,0);assert.equal(x.control.spent(),1)});
test("distinct exact inputs never share a cold budget",async t=>{const x=setup(t);const r=await Promise.all([x.m.execute(scope,job),x.m.execute(scope,{...job,id:"distinct",input:{...job.input,width:400}})]);assert.equal(r[0].status,"SHADOW_RESULT");assert.equal(r[1].reason,"COMPUTE_BUDGET");assert.equal(x.m.metrics().coalesced,0)});
test("failed leader releases waiters without a second dispatch or hung request",async t=>{const x=setup(t);const r=await Promise.all(["a","b","c"].map(id=>x.m.execute(scope,{...job,id,input:{...job.input,width:0}})));assert.equal(r[0].reason,"POD_FAILED");assert.ok(r.slice(1).every(x=>x.reason==="COALESCED_UNAVAILABLE"));assert.equal(x.control.spent(),1);assert.equal(x.m.metrics().inFlight,0)});
test("proof validity cannot outlive the signed active release approval",async t=>{
 const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")],tribunal=new Tribunal({reviewers:keys.map((k,i)=>({id:"r"+i,publicKey:k.publicKey}))}),release=new ReleaseAuthority(tribunal);
 const p=release.propose({catalog:describe(),qualification:{checks:1,failures:0,unsafeRoutes:0,regressions:0},author:"fixture",at:1});
 const receipts=keys.map((k,i)=>signReview({format:1,asset:p.asset,report:p.report,author:"fixture",reviewer:"r"+i,decision:"SHADOW_ONLY",issuedAt:1,expiresAt:110},k.privateKey));release.review(p.asset,{receipts,at:2});release.activate(p.asset,3);
 const x=setup(t,{release}),r=await x.m.execute(scope,job);assert.equal(r.proof.payload.expiresAt,110);assert.throws(()=>verifyProof(r.proof,{publicKey:x.keys.publicKey,now:110,capability:job.capability,scopeDigest:scopeKey(scope),input:job.input,result:r.result,dependencies:x.m.dependencies(job.capability),releaseAsset:p.asset}),/freshness/);
 x.time(110);assert.equal((await x.m.execute(scope,job)).reason,"RELEASE_DENIED");
});

test("mutable caller scope cannot launder old authorization into a new epoch",async t=>{
 const x=setup(t),requested={...scope},pending=x.m.execute(requested,job);
 const next={...scope,permissionEpoch:scope.permissionEpoch+1};x.scope(next);Object.assign(requested,next);
 const r=await pending;assert.equal(r.reason,"SCOPE_CHANGED");assert.equal(x.m.metrics().cached,0);assert.equal(x.control.spent(),1);
});
test("caller mutation during subprocess cannot change committed job identity or result",async t=>{
 const x=setup(t),request=structuredClone(job),pending=x.m.execute(scope,request);
 request.id="changed";request.capability="finance.stress";request.input.width=999;
 const r=await pending;assert.equal(r.status,"SHADOW_RESULT");assert.equal(r.job,job.id);assert.equal(r.result.capability,job.capability);
 assert.equal(verifyProof(r.proof,{publicKey:x.keys.publicKey,now:100,capability:job.capability,scopeDigest:scopeKey(scope),input:job.input,result:r.result,dependencies:x.m.dependencies(job.capability)}).verified,true);
});
