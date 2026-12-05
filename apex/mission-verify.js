"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{createHash}=require("node:crypto");
const {canonicalDigest,verifyProof}=require("./proof"),{encode}=require("../intelligence/scientific-vault"),{scope,scopeKey}=require("../intelligence/scope"),{SnapshotGateway}=require("./gateway"),{ReleaseAuthority}=require("./release"),{Tribunal}=require("../intelligence/tribunal"),{run,describe}=require("./capabilities");
const ZERO="0".repeat(64),vaultDigest=x=>createHash("sha256").update(encode(x)).digest("hex");
function chain(rows,anchor,policy){
 assert.ok(Array.isArray(rows)&&rows.length<=8192);
 let head=ZERO,sequence=0;
 for(const row of rows){const body=policy===undefined?{sequence:++sequence,previous:head,event:row.event}:{sequence:++sequence,previous:head,policy,event:row.event};assert.equal(row.sequence,sequence);assert.equal(row.previous,head);if(policy!==undefined)assert.equal(row.policy,policy);assert.equal(row.hash,canonicalDigest(body));head=row.hash}
 assert.deepEqual({sequence,head},anchor);return sequence;
}
const DEPENDENCIES=Object.freeze({"engineering.verify":["code-contract"],"finance.stress":["market-fixture","risk-policy"],"intelligence.resolve":["source-fixture"],"legal.redline":["legal-playbook"],"design.layout":["layout-policy"],"operations.plan":["workflow-policy"]});
const ROLES=Object.freeze({engineering:"engineering.verify",risk:"finance.stress",identity:"intelligence.resolve",legal:"legal.redline",design:"design.layout",operations:"operations.plan"});
function verifyPackage(report,{pins=null}={}){
 assert.equal(report.mode,"synthetic-convergence-qualification");assert.equal(report.productionAuthority,false);
 if(pins!==null){
  assert.equal(canonicalDigest(report.publicKeys),canonicalDigest(pins.publicKeys),"external key pins mismatch");
  assert.deepEqual(report.anchor,pins.flightAnchor,"external flight anchor mismatch");
  assert.deepEqual(report.releaseAnchor,pins.releaseAnchor,"external release anchor mismatch");
  if(pins.controlAnchor)assert.deepEqual({sequence:report.controlBefore.sequence,head:report.controlBefore.head},pins.controlAnchor,"external control anchor mismatch");
  if(pins.restartFlightAnchor)assert.deepEqual(report.restartFlightAnchor,pins.restartFlightAnchor,"external restart flight anchor mismatch");
  if(pins.restartControlAnchor)assert.deepEqual({sequence:report.restartControl.sequence,head:report.restartControl.head},pins.restartControlAnchor,"external restart control anchor mismatch");
 }
 const s=scope(report.scope),scopeDigest=scopeKey(s),keys=pins?.publicKeys??report.publicKeys,tribunal=new Tribunal({reviewers:keys.reviewers.map(k=>({id:k.id,publicKey:k.pem}))}),release=new ReleaseAuthority(tribunal);
 const releaseEvents=chain(report.releaseLog,report.releaseAnchor,tribunal.policyDigest());
 for(const row of report.releaseLog){const {action,args}=row.event;assert.ok(["propose","review","activate","revoke"].includes(action));release[action](...args)}
 const flightEvents=chain(report.flightLog,report.anchor),gateway=new SnapshotGateway({providers:[{id:"fixture-provider",publicKey:keys.provider,capabilities:describe().map(x=>x.capability)}],authorize:()=>s});
 assert.equal(report.evidence.length,3);assert.equal(report.missions.length,3);
 const allEvidence=report.restartEvidence?[...report.evidence,report.restartEvidence]:report.evidence;
 const fullFlight=report.restartEvidence?report.restartFlightLog:report.flightLog;
 let recoveredReceipts=0,controlEvents=0;
 if(report.restartEvidence){
  chain(fullFlight,report.restartFlightAnchor);assert.equal(fullFlight.length,report.flightLog.length+8);assert.deepEqual(fullFlight.slice(0,report.flightLog.length),report.flightLog);
  const finalControl=report.restartControl??report.controlBefore;
  controlEvents=chain(report.controlLog,{sequence:finalControl.sequence,head:finalControl.head});
  chain(report.controlLog.slice(0,report.controlBefore.sequence),{sequence:report.controlBefore.sequence,head:report.controlBefore.head});
  assert.equal(report.controlLog.filter(x=>x.event.type==="CHARGE").length,report.controlBefore.spent);
  assert.equal(report.controlAfter.spent,report.controlBefore.spent);
  assert.equal(report.restartReuse.newComputations,0);assert.equal(report.restartReuse.results,6);
  const cached=new Map(report.controlLog.filter(x=>x.event.type==="CACHE").map(x=>[x.event.receipt,x.event]));
  const previous=new Map(report.evidence.flatMap(e=>e.steps.map(s=>[canonicalDigest([s.node,s.receipt.data.input]),s.receipt])).map(([k,v])=>[k,v]));
  for(const s of report.restartEvidence.steps){
   const candidates=report.evidence.flatMap(e=>e.steps).filter(p=>p.node===s.node&&canonicalDigest(p.receipt.data.input)===canonicalDigest(s.receipt.data.input));
   assert.ok(candidates.some(p=>cached.has(vaultDigest(p.receipt))&&canonicalDigest(p.receipt.data.result)===canonicalDigest(s.receipt.data.result)&&p.receipt.data.proof.payload.expiresAt===s.receipt.data.proof.payload.expiresAt));
   assert.equal(s.receipt.data.reused,true);recoveredReceipts++;
  }
 }
 let receipts=0,dossiers=0,snapshots=0;
 for(const [i,item] of allEvidence.entries()){
  const {dossier,proof,...data}=item.dossier;assert.equal(canonicalDigest(item.dossier),canonicalDigest(i<3?report.missions[i]:report.restartEvidence.dossier));assert.equal(item.plan.kind,"experiment");assert.equal(vaultDigest(item.plan),data.plan);assert.equal(item.plan.data.scopeDigest,scopeDigest);
  const plan=item.plan.data.plan,now=proof.payload.issuedAt,releaseAsset=release.current("finance.stress",now);
  assert.equal(data.mission,canonicalDigest([scopeDigest,plan.id]));assert.equal(data.receipts.length,6);assert.equal(item.steps.length,6);
  const nodeIds=new Set(),deps=new Map(),results=new Map(),findings=[];
  for(const entry of item.steps){
   assert.ok(Object.hasOwn(ROLES,entry.node)&&!nodeIds.has(entry.node));nodeIds.add(entry.node);
   const capability=ROLES[entry.node],saved=entry.receipt,ref=data.receipts.find(x=>x.node===entry.node);
   assert.equal(saved.kind,"receipt");assert.equal(vaultDigest(saved),ref.receipt);assert.equal(saved.data.job,entry.node);
   const input=saved.data.input;
   if(entry.node!=="operations"){const source=gateway.read(s,plan.snapshots[entry.node],now);assert.equal(source.capability,capability);assert.equal(canonicalDigest(source.input),canonicalDigest(input));snapshots++}
   const expected=run(capability,input);assert.equal(canonicalDigest(expected),canonicalDigest(saved.data.result));
   const dependencies=DEPENDENCIES[capability].map(id=>({id,version:1}));for(const d of dependencies)deps.set(d.id,d);
   assert.equal(verifyProof(saved.data.proof,{publicKey:keys.proof,now,capability,scopeDigest,input,result:saved.data.result,dependencies,releaseAsset}).verified,true);
   results.set(entry.node,{value:expected.result,input});receipts++;
  }
  const v=n=>results.get(n).value;
  if(v("engineering").mismatches||v("engineering").imports!==0)findings.push({domain:"engineering",reason:"ENGINEERING_MISMATCH"});
  if(v("risk").lossFrequency*10000>plan.maxLossBps)findings.push({domain:"risk",reason:"RISK_LIMIT"});
  if(!v("identity").entities.length||v("identity").entities.some(e=>e.status!=="CORROBORATED_LABELS"))findings.push({domain:"identity",reason:"IDENTITY_UNRESOLVED"});
  if(v("legal").changes.length||v("legal").unmapped.length)findings.push({domain:"legal",reason:"LEGAL_REVIEW"});
  if(!v("design").normalTextContrastPass||v("design").requiresScroll)findings.push({domain:"design",reason:"LAYOUT_REVIEW"});
  assert.deepEqual(data.findings,findings);assert.equal(data.status,findings.length?"HOLD":"REVIEW_READY");
  const tasks=[{id:"review",kind:"review",deps:[]}];for(const id of Object.keys(ROLES).slice(0,5))tasks.push({id:"review-"+id,kind:"review",deps:["review"]});
  if(!findings.length)tasks.push({id:"draft-summary",kind:"draft-crm",deps:Object.keys(ROLES).slice(0,5).map(id=>"review-"+id)});
  assert.equal(canonicalDigest(results.get("operations").input),canonicalDigest({tasks}));assert.equal(v("operations").externalActions,0);assert.equal(v("operations").approvalRequired,true);
  assert.equal(verifyProof(proof,{publicKey:keys.proof,now,capability:"mission.convergence",scopeDigest,input:plan,result:data,dependencies:[...deps.values()],releaseAsset}).verified,true);
  assert.equal(vaultDigest({format:1,mode:"synthetic-only",kind:"receipt",data:{...data,proof}}),dossier);
  const events=fullFlight.filter(row=>row.event.mission===data.mission).map(row=>row.event);assert.equal(events.length,8);assert.equal(events[0].type,"START");assert.equal(events[0].plan,data.plan);assert.equal(events[0].scopeDigest,scopeDigest);assert.equal(events.at(-1).dossier,dossier);assert.equal(events.at(-1).status,data.status);
  if(report.restartControl){
   const markers=report.controlLog.filter(row=>row.event.type==="PUBLICATION"&&row.event.mission===data.mission);assert.equal(markers.length,1,"one publication marker required");
   const p=markers[0].event,finish=fullFlight.find(row=>row.event.type==="FINISH"&&row.event.mission===data.mission);
   assert.equal(p.dossier,dossier);assert.equal(p.scopeDigest,scopeDigest);assert.deepEqual(p.flight,{sequence:finish.sequence,head:finish.hash});assert.deepEqual(p.release,report.releaseAnchor);
   assert.ok(p.at>=finish.event.at&&p.at<proof.payload.expiresAt);
  }
  for(const r of data.receipts)assert.ok(events.some(e=>e.type==="STEP"&&e.node===r.node&&e.receipt===r.receipt&&e.status==="RESULT"));
  dossiers++;
 }
 return {mode:"synthetic-convergence-independent-replay",dossiers:3,receipts:receipts-recoveredReceipts,snapshots:snapshots-(recoveredReceipts?5:0),flightEvents,releaseEvents,recoveredDossiers:dossiers-3,recoveredReceipts,controlEvents,publications:report.restartControl?report.controlLog.filter(x=>x.event.type==="PUBLICATION").length:0,verified:true,productionAuthority:false,trust:pins?"Externally supplied key and anchor pins":"Bundled synthetic public keys; independently pin keys and anchors for external trust."};
}
if(require.main===module){const report=verifyPackage(JSON.parse(fs.readFileSync(process.argv[2]||"convergence.json","utf8")),{pins:process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],"utf8")):null});console.error("CONVERGENCE REPLAY: "+report.dossiers+" dossiers, "+report.receipts+" receipts, "+report.snapshots+" signed snapshots, "+report.flightEvents+" flight events; "+report.recoveredReceipts+" recovered receipts; "+report.controlEvents+" control events");console.log(JSON.stringify(report,null,2))}
module.exports={verifyPackage};
