"use strict";
const {generateKeyPairSync}=require("node:crypto"),{SignedEvidence,signEvidence}=require("./signed-evidence"),{CognitiveRuntime}=require("./cognitive-runtime");
const assert=require("node:assert/strict"),{performance}=require("node:perf_hooks"),{EvidenceStore}=require("./evidence"),S=require("./synapse"),N=require("./neshama"),F=require("./fixtures"),{SkillLifecycle,Dividend,CounterfactualMemory}=require("./lifecycle"),{digest}=require("./scope");
function qualify(){
 const A=F.scope,store=new EvidenceStore({sources:["source-a","source-b","source-c"],authorize:()=>A});
 const raw=(id,source,extra={})=>({id,source,revision:1,domain:"real-estate",subject:"deal",claim:"complete",value:true,knownAt:10,observedAt:10,expiresAt:100,dependencies:[],...extra});
 const root=store.ingest(A,raw("origin","source-a")).reference;
 const derived=store.ingest(A,raw("derived","source-b",{dependencies:[root]})).reference;
 assert.equal(store.assess(A,{subject:"deal",claim:"complete",asOf:20}).status,"INSUFFICIENT");
 store.ingest(A,raw("independent","source-b"));
 const supported=store.assess(A,{subject:"deal",claim:"complete",asOf:20});assert.equal(supported.status,"SUPPORTED");
 const rows=N.fixtures(20261206,1024),plan=S.example(),start=performance.now(),composition=S.qualify(plan,rows),qualificationMs=performance.now()-start;
 assert.equal(composition.eligibleForReview,true);
 const compiled=S.compile(plan),dividend=new Dividend(),memory=new CounterfactualMemory(),life=new SkillLifecycle();
 life.register({version:composition.version,reportDigest:composition.reportDigest,dependencyEpoch:store.epoch(A),qualifiedAt:20,expiresAt:80,baselineLatencyMs:1,reviewer:"synthetic-reviewer"});
 const firstRoute=S.route({scopeValid:true,dependencyStatus:supported.status,skillStatus:life.status(composition.version,{now:20,dependencyEpoch:store.epoch(A)}),task:"readiness"});
 assert.equal(firstRoute.route,"DETERMINISTIC");
 for(let i=0;i<rows.length;i++){
  let a,b,ta,tb;const old=()=>{const t=performance.now();a=compiled.execute(rows[i],{optimized:false});ta=performance.now()-t},next=()=>{const t=performance.now();b=compiled.execute(rows[i]);tb=performance.now()-t};
  if(i%2){next();old()}else{old();next()}
  const pair=x=>({resultDigest:digest(x.outputs),dispatches:x.dispatches,latencyMs:x===a?ta:tb,tokens:null,costMicros:null});
  dividend.add({id:"pair-"+i,baseline:pair(a),candidate:pair(b),qualificationMs:i===0?qualificationMs:0,precomputeMs:0});
 }
 const measured=dividend.report();assert.equal(measured.equivalent,1024);assert.equal(measured.dispatchesAvoided,2048);
 const train=N.fixtures(101,128),trainingSet=new Set(train.map(digest)),holdout=N.fixtures(202,256).filter(x=>!trainingSet.has(digest(x))),bad=N.qualify({training:train,holdout,variant:"omit-visibility"});
 const keyA=generateKeyPairSync("ed25519"),keyB=generateKeyPairSync("ed25519"),keyC=generateKeyPairSync("ed25519");let clock=20;
 const signedStore=new SignedEvidence({issuers:[{source:"source-a",group:"a",publicKey:keyA.publicKey},{source:"source-b",group:"b",publicKey:keyB.publicKey},{source:"source-c",group:"c",publicKey:keyC.publicKey}],authorize:()=>A,clock:()=>clock});
 const accept=(r,k)=>signedStore.ingest(A,signEvidence(A,r,{issuedAt:clock,privateKey:k.privateKey}));
 accept(raw("signed-a","source-a"),keyA);accept(raw("signed-b","source-b"),keyB);
 const runtime=new CognitiveRuntime({evidence:signedStore,authorize:()=>A,review:r=>r.reviewer==="synthetic-independent"&&r.decision==="SHADOW_ONLY",clock:()=>clock});
 const proposed=runtime.propose(A,{subject:"deal",plan,training:train,holdout,ttlMs:50});
 assert.equal(runtime.approve(A,{version:proposed.version,reportDigest:proposed.report.reportDigest,reviewer:"synthetic-independent"}).status,"SHADOW_APPROVED");
 const run=(traceId)=>runtime.execute(A,{version:proposed.version,subject:"deal",traceId,raw:F.input});
 assert.equal(run("before-conflict").status,"SHADOW_RESULT");
 clock=30;accept(raw("signed-conflict","source-c",{value:false,knownAt:30,observedAt:30}),keyC);
 assert.equal(run("after-conflict").route,"HUMAN_REVIEW");clock=31;signedStore.revoke(A,"signed-conflict",31);assert.equal(run("after-revocation").status,"ABSTAIN");
 const integrated=runtime.report();
 assert.ok(bad.mismatches>0);memory.record({version:bad.skillVersion,reportDigest:digest(bad),reason:"MISMATCH",counterexampleDigests:bad.examples.map(x=>x.inputDigest)});
 store.ingest(A,raw("contradiction","source-c",{knownAt:30,observedAt:30,value:false}));
 const conflict=store.assess(A,{subject:"deal",claim:"complete",asOf:30}),questions=store.questions(A,{subject:"deal",asOf:30});
 assert.equal(conflict.status,"CONFLICT");assert.equal(questions[0].kind,"RESOLVE_CONTRADICTION");
 const expired=life.status(composition.version,{now:30,dependencyEpoch:store.epoch(A)});assert.equal(expired,"EXPIRED");
 const blocked=S.route({scopeValid:true,dependencyStatus:conflict.status,skillStatus:expired,task:"readiness"});assert.equal(blocked.route,"HUMAN_REVIEW");
 store.revoke(A,"origin",40);assert.equal(store.inspect(A,derived,20),null);
 life.retire(composition.version,{at:40,reason:"REVOKED"});
 return {format:1,mode:"synthetic-compounding",productionAuthority:false,composition,dividend:measured,epistemic:{supported:supported.status,conflict:conflict.status,questions,descendantInvalidated:true},routing:{before:firstRoute,after:blocked},lifecycle:{expired,terminal:life.status(composition.version,{now:40,dependencyEpoch:store.epoch(A)}),history:life.history()},counterfactuals:memory.export(),integrated,notes:"Deterministic local skill composition; synthetic source labels not independent real-world sources; no external execution, model training or release."};
}
if(require.main===module){const r=qualify();console.error("COMPOUNDING: "+r.dividend.equivalent+" equivalent matched compositions; "+r.dividend.dispatchesAvoided+" local dispatches avoided; net measured ms "+r.dividend.netLatencyDeltaMs.toFixed(3)+"; contradiction and transitive invalidation verified");console.log(JSON.stringify(r,null,2))}
module.exports={qualify};
