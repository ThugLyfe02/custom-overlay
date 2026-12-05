"use strict";
const {generateKeyPairSync}=require("node:crypto");
const {ScientificVault}=require("../intelligence/scientific-vault"),{Tribunal,signReview}=require("../intelligence/tribunal"),{scope}=require("../intelligence/fixtures"),{scopeKey}=require("../intelligence/scope");
const {ApexMatrix}=require("./matrix"),{ReleaseAuthority}=require("./release"),{DurableReleaseAuthority}=require("./durable-release"),{SnapshotGateway,signSnapshot}=require("./gateway"),{FlightRecorder}=require("./flight-recorder"),{MissionRuntime}=require("./mission"),{describe}=require("./capabilities"),{jobs}=require("./fixtures");
const {ControlJournal}=require("./control-journal");
function setup(directory,{anchor=null,keys=null,durable=false,releaseAnchor=null,controlAnchor=null,recoveryTrust=null}={}){
 const pair=keys??{proof:generateKeyPairSync("ed25519"),provider:generateKeyPairSync("ed25519"),reviewers:[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")]};
 let now=100,actual=scope;
 const authorize=()=>actual,vault=new ScientificVault(directory),recorder=new FlightRecorder(directory,{anchor});
 const tribunal=new Tribunal({reviewers:pair.reviewers.map((k,i)=>({id:"reviewer-"+i,publicKey:k.publicKey}))}),release=durable?new DurableReleaseAuthority(directory,tribunal,{anchor:releaseAnchor}):new ReleaseAuthority(tribunal);
 const proposal=releaseAnchor?null:release.propose({catalog:describe(),qualification:{checks:1,failures:0,unsafeRoutes:0,regressions:0},author:"fixture-author",at:1});
 const receipts=proposal?pair.reviewers.map((k,i)=>signReview({format:1,asset:proposal.asset,report:proposal.report,author:"fixture-author",reviewer:"reviewer-"+i,decision:"SHADOW_ONLY",issuedAt:2,expiresAt:10000},k.privateKey)):[];
 if(proposal){release.review(proposal.asset,{receipts,at:3});release.activate(proposal.asset,4)}
 const control=durable?new ControlJournal(directory,{anchor:controlAnchor}):null;
 const matrix=new ApexMatrix({vault,authorize,privateKey:pair.proof.privateKey,clock:()=>now,maxComputations:64,releaseAuthority:release,control});
 const gateway=new SnapshotGateway({providers:[{id:"fixture-provider",publicKey:pair.provider.publicKey,capabilities:describe().map(x=>x.capability)}],authorize,control});
 const runtime=new MissionRuntime({matrix,release,gateway,recorder,vault,publicKey:pair.proof.publicKey,privateKey:pair.proof.privateKey,authorize,clock:()=>now,control,recoveryTrust});
 const snapshot=(capability,input,version=1,expiresAt=1000)=>signSnapshot({format:1,mode:"synthetic-snapshot",provider:"fixture-provider",scopeDigest:scopeKey(scope),capability,version,issuedAt:1,expiresAt,input},pair.provider.privateKey);
 const task=id=>jobs().find(x=>x.id===id);
 function mission(id,{clean=false,version=1,expiresAt=1000}={}){
  const mapping={engineering:task("verify"),risk:task("stress"),identity:task("entities"),legal:task("redline"),design:task("layout")};
  if(clean){mapping.risk.input={...mapping.risk.input,shockBps:0,downBps:0,upBps:0};mapping.identity.input.records=mapping.identity.input.records.slice(0,2);mapping.legal.input.document=mapping.legal.input.playbook.map(x=>({clause:x.clause,value:x.expected}))}
  return {id,objective:"commercial-review",maxLossBps:clean?0:100,snapshots:Object.fromEntries(Object.entries(mapping).map(([k,v])=>[k,snapshot(v.capability,v.input,version,expiresAt)]))};
 }
 return {control,pair,proposal,receipts,matrix,release,gateway,recorder,vault,runtime,snapshot,mission,setTime:n=>now=n,setScope:s=>actual=s,close(){try{recorder.close()}finally{try{if(durable)release.close()}finally{control?.close()}}}};
}
module.exports={setup,scope};
