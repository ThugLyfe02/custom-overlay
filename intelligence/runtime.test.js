"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {CognitiveRuntime}=require("./cognitive-runtime"),{EvidenceStore}=require("./evidence"),S=require("./synapse"),N=require("./neshama"),F=require("./fixtures"),{digest}=require("./scope");
function setup(){
 let time=20,actual=F.scope,reviewed=true;
 const authorize=()=>actual,store=new EvidenceStore({sources:["one","two","three"],authorize});
 const raw=(id,source,extra={})=>({id,source,revision:1,domain:"real-estate",subject:"deal",claim:"complete",value:true,knownAt:10,observedAt:10,expiresAt:100,dependencies:[],...extra});
 store.ingest(actual,raw("a","one"));store.ingest(actual,raw("b","two"));
 const runtime=new CognitiveRuntime({evidence:store,authorize,review:()=>reviewed,clock:()=>time});
 const training=N.fixtures(11,128),keys=new Set(training.map(digest)),holdout=N.fixtures(22,256).filter(x=>!keys.has(digest(x)));
 const propose=()=>runtime.propose(F.scope,{subject:"deal",plan:S.example(),training,holdout,ttlMs:50});
 const approve=p=>runtime.approve(F.scope,{version:p.version,reportDigest:p.report.reportDigest,reviewer:"independent"});
 const run=(p,traceId="trace-a")=>runtime.execute(F.scope,{version:p.version,subject:"deal",traceId,raw:F.input});
 return {runtime,store,raw,propose,approve,run,setTime:n=>time=n,setScope:s=>actual=s,setReview:x=>reviewed=x};
}
test("canonical cognitive boundary requires exact independent review",()=>{const x=setup(),p=x.propose();assert.equal(x.run(p).reason,"UNAPPROVED");assert.throws(()=>x.runtime.approve(F.scope,{version:p.version,reportDigest:"bad",reviewer:"independent"}));assert.throws(()=>x.runtime.approve(F.scope,{version:p.version,reportDigest:p.report.reportDigest,reviewer:F.scope.actor}));x.setReview(false);assert.throws(()=>x.approve(p),/review denied/);x.setReview(true);assert.equal(x.approve(p).status,"SHADOW_APPROVED");assert.equal(x.run(p).status,"SHADOW_RESULT");assert.equal(x.run(p).reason,"DUPLICATE_TRACE");assert.equal(x.runtime.report().dividend.pairs,1)});
test("canonical cognitive boundary blocks contradiction and permanently expires old approval",()=>{const x=setup(),p=x.propose();x.approve(p);x.setTime(30);x.store.ingest(F.scope,x.raw("c","three",{knownAt:30,observedAt:30,value:false}));const r=x.run(p);assert.equal(r.status,"ABSTAIN");assert.equal(r.route,"HUMAN_REVIEW");assert.equal(x.runtime.report().dividend.pairs,0);x.store.revoke(F.scope,"c",31);x.setTime(31);assert.equal(x.run(p,"later").status,"ABSTAIN")});
test("canonical cognitive boundary refuses stale proposal, expiry and altered permission scope",()=>{const x=setup(),p=x.propose();x.setTime(70);assert.throws(()=>x.approve(p),/stale/);const y=setup(),q=y.propose();y.approve(q);y.setScope({...F.scope,permissionEpoch:2});assert.throws(()=>y.run(q),/scope denied/);const r=y.runtime.execute({...F.scope,permissionEpoch:2},{version:q.version,subject:"deal",traceId:"new",raw:F.input});assert.equal(r.reason,"SCOPE_CHANGED")});
test("cognitive clock cannot rewind after approval",()=>{const x=setup(),p=x.propose();x.approve(p);x.setTime(19);assert.throws(()=>x.run(p),/clock regressed/)});
