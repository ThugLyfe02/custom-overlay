"use strict";
const assert=require("node:assert/strict"),{generateKeyPairSync,createHash}=require("node:crypto"),{performance}=require("node:perf_hooks"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {fixture,simulate,solve}=require("./lab"),{route,dispatch}=require("./router"),{ScientificVault,encode}=require("../intelligence/scientific-vault"),{signProof,verifyProof,canonicalDigest}=require("../apex/proof"),{scopeKey}=require("../intelligence/scope"),{scope}=require("../intelligence/fixtures");
function sensitivity(input){
 const stressed=structuredClone(input);for(const r of stressed.regimes)r.severity=Math.min(10000000,Math.ceil(r.severity*1.25));
 const unavailable=structuredClone(input);for(const s of unavailable.strategies)s.reviewedEvidence=false;
 const a=simulate(stressed),b=simulate(unavailable);
 const summarize=r=>({posture:r.posture,reviewCandidate:r.reviewCandidate,alternatives:r.alternatives.map(v=>({id:v.id,worstRegimeMean:v.worstRegimeMean,reviewEligible:v.reviewEligible,objections:v.objections}))});
 return [{id:"severity-plus-25pct",...summarize(a)},{id:"evidence-unavailable",...summarize(b)}];
}
const MIXED_GAME=Object.freeze({a:[[1,-1],[-1,1]],b:[[-1,1],[1,-1]]});
function verifyEvidence(e){
 assert.equal(e.mode,"synthetic-decision-lab");assert.equal(e.productionAuthority,false);
 assert.deepEqual(e.result,simulate(e.input));assert.deepEqual(e.gameResult,solve(e.game));
 assert.deepEqual(e.routeChecks,e.policies.map(route));assert.deepEqual(e.sensitivity,sensitivity(e.input));assert.deepEqual(e.mixedGameResult,solve(MIXED_GAME));
 assert.equal(e.receipt,createHash("sha256").update(encode({format:1,mode:"synthetic-only",kind:"receipt",data:{input:e.input,result:e.result,proof:e.proof}})).digest("hex"));
 assert.equal(verifyProof(e.proof,{publicKey:e.publicKey,now:100,capability:"strategy.multiverse",scopeDigest:scopeKey(scope),input:e.input,result:e.result,dependencies:[{id:"scenario-policy",version:1}],releaseAsset:null}).verified,true);
 assert.equal(e.result.worlds,10000);assert.equal(e.result.alternativeEvaluations,30000);
 assert.ok(Number.isFinite(e.elapsedMs)&&e.elapsedMs>=0);
 return {verified:true,worlds:e.result.worlds,alternativeEvaluations:e.result.alternativeEvaluations,reviewCandidate:e.result.reviewCandidate,productionAuthority:false};
}
function qualify(){
 const input=fixture(),base={task:"strategy.multiverse",classification:"synthetic",budgetMs:3000,consentExternal:false,providerApproved:false,zeroRetentionVerified:false};
 const start=performance.now(),{result}=dispatch(base,input),elapsedMs=performance.now()-start;
 const game={a:[[3,0],[5,1]],b:[[3,5],[0,1]]},gameResult=solve(game);
 const policies=[base,{...base,task:"frontier.synthesis",budgetMs:50},{...base,task:"frontier.synthesis",classification:"confidential",consentExternal:true,providerApproved:true,zeroRetentionVerified:true},{...base,task:"frontier.synthesis",consentExternal:true,providerApproved:true,zeroRetentionVerified:true},{...base,classification:"restricted"}],routeChecks=policies.map(route);
 const keys=generateKeyPairSync("ed25519"),proof=signProof({format:1,mode:"synthetic-apex-proof",capability:"strategy.multiverse",scopeDigest:scopeKey(scope),inputDigest:canonicalDigest(input),outputDigest:canonicalDigest(result),releaseAsset:null,dependencies:[{id:"scenario-policy",version:1}],issuedAt:100,expiresAt:1000,productionAuthority:false},keys.privateKey);
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-decision-"));
 try{
  const vault=new ScientificVault(d),receipt=vault.put("receipt",{input,result,proof});assert.deepEqual(vault.get(receipt).data.result,result);
  const report={mode:"synthetic-decision-lab",input,result,game,gameResult,mixedGameResult:solve(MIXED_GAME),sensitivity:sensitivity(input),policies,routeChecks,proof,receipt,publicKey:keys.publicKey.export({type:"spki",format:"pem"}),elapsedMs,productionAuthority:false};verifyEvidence(report);return report;
 }finally{fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module){const r=qualify();console.error("MULTIVERSE: "+r.result.worlds+" paired worlds; "+r.result.alternativeEvaluations+" alternative evaluations; "+r.result.posture+"; "+r.elapsedMs.toFixed(3)+" ms; signed replay verified");console.log(JSON.stringify(r,null,2))}
module.exports={qualify,verifyEvidence,sensitivity};
