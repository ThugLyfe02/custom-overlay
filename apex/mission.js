"use strict";
const {strict,id,integer,scope,scopeKey}=require("../intelligence/scope"),{canonicalDigest,verifyProof,signProof}=require("./proof");
const {ScientificVault}=require("../intelligence/scientific-vault"),{FlightRecorder}=require("./flight-recorder"),{ApexMatrix}=require("./matrix"),{SnapshotGateway}=require("./gateway"),{AirTraffic}=require("./traffic"),{ReleaseAuthority}=require("./release");
const {ControlJournal}=require("./control-journal"),{DurableReleaseAuthority}=require("./durable-release"),{verifySeal,matchRecovery}=require("./recovery-seal");
const ROLES=Object.freeze({engineering:"engineering.verify",risk:"finance.stress",identity:"intelligence.resolve",legal:"legal.redline",design:"design.layout",operations:"operations.plan"});
const ORDER=Object.freeze(["engineering","risk","identity","legal","design","operations"]);
function compile(raw){
 if(!strict(raw,["id","objective","snapshots","maxLossBps"])||!id(raw.id)||raw.objective!=="commercial-review"||!integer(raw.maxLossBps)||raw.maxLossBps>10000||!strict(raw.snapshots,ORDER.slice(0,5)))throw Error("invalid mission objective");
 // Inputs come from signed snapshots, not instructions emitted by other pods.
 const nodes=ORDER.map(id=>({id,capability:ROLES[id],deps:id==="operations"?ORDER.slice(0,5):[]}));
 return {id:raw.id,objective:raw.objective,maxLossBps:raw.maxLossBps,snapshots:structuredClone(raw.snapshots),nodes};
}
function challenge(node,output,limit){
 const v=output.result;
 switch(node){
 case"engineering":return v.mismatches===0&&v.imports===0?[]:["ENGINEERING_MISMATCH"];
 case"risk":return v.lossFrequency*10000<=limit?[]:["RISK_LIMIT"];
 case"identity":return v.entities.length>0&&v.entities.every(e=>e.status==="CORROBORATED_LABELS")?[]:["IDENTITY_UNRESOLVED"];
 case"legal":return v.changes.length===0&&v.unmapped.length===0?[]:["LEGAL_REVIEW"];
 case"design":return v.normalTextContrastPass&&!v.requiresScroll?[]:["LAYOUT_REVIEW"];
 case"operations":return v.externalActions===0&&v.approvalRequired?[]:["OPERATION_AUTHORITY"];
 default:throw Error("unknown challenge role");
 }
}
class MissionRuntime{
 #matrix;#control;#recoveryTrust;#recoveryOpen;#release;#gateway;#recorder;#vault;#traffic;#key;#signer;#authorize;#clock;#last=0;#active=false;#breakers=new Map();
 constructor({matrix,release,gateway,recorder,vault,publicKey,privateKey,authorize,clock=()=>Date.now(),traffic=new AirTraffic(),control=null,recoveryTrust=null}){
  if(!(matrix instanceof ApexMatrix)||!(release instanceof ReleaseAuthority)||!(gateway instanceof SnapshotGateway)||!(recorder instanceof FlightRecorder)||!(vault instanceof ScientificVault)||!(traffic instanceof AirTraffic)||!publicKey||!privateKey||typeof authorize!=="function"||typeof clock!=="function")throw Error("invalid mission boundary");
  if(!matrix.usesRelease(release))throw Error("matrix must use pinned release");
  if(control!==null&&(!(control instanceof ControlJournal)||!(release instanceof DurableReleaseAuthority)||!matrix.usesControl(control)||!gateway.usesControl(control)))throw Error("mission publication boundary mismatch");
  if(recoveryTrust!==null&&(!control||!strict(recoveryTrust,["publicKey","stream","maxAgeMs","minSequences"])||!id(recoveryTrust.stream)||!integer(recoveryTrust.maxAgeMs)||!recoveryTrust.publicKey))throw Error("invalid recovery trust");
  this.#control=control;this.#recoveryTrust=recoveryTrust===null?null:{...recoveryTrust,minSequences:structuredClone(recoveryTrust.minSequences)};this.#recoveryOpen=recoveryTrust===null;
  this.#matrix=matrix;this.#release=release;this.#gateway=gateway;this.#recorder=recorder;this.#vault=vault;this.#traffic=traffic;this.#key=publicKey;this.#signer=privateKey;this.#authorize=authorize;this.#clock=clock;
 }
 admitRecovery(envelope){
  if(this.#recoveryOpen||this.#active||!this.#recoveryTrust)throw Error("recovery gate not locked");
  const p=verifySeal(envelope,{...this.#recoveryTrust,now:this.#now()});
  const matched=matchRecovery({control:this.#control,flight:this.#recorder,release:this.#release,matrix:this.#matrix},p);
  this.#recoveryOpen=true;return {status:"RECOVERY_ADMITTED",interrupted:matched.interrupted,productionAuthority:false};
 }
 #now(){const t=this.#clock();if(!integer(t)||t<this.#last)throw Error("mission clock regressed");this.#last=t;return t}
 #scope(raw){const s=scope(raw);let a;try{a=scope(this.#authorize(s.session,"mission-read"))}catch{throw Error("mission scope denied")}if(!s.optIn||scopeKey(a)!==scopeKey(s))throw Error("mission scope denied");return s}
 #verify(s,node,input,result,now){
  const releaseAsset=this.#release.current(node.capability,now);
  if(!releaseAsset)throw Error("release unavailable");
  verifyProof(result.proof,{publicKey:this.#key,now,capability:node.capability,scopeDigest:scopeKey(s),input,result:result.result,dependencies:this.#matrix.dependencies(node.capability),releaseAsset});
  const saved=this.#vault.get(result.receipt);
  if(saved.kind!=="receipt"||canonicalDigest(saved.data.result)!==canonicalDigest(result.result)||canonicalDigest(saved.data.proof)!==canonicalDigest(result.proof))throw Error("receipt mismatch");
 }
 async execute(requested,raw){
  if(!this.#recoveryOpen)return {status:"ABSTAIN",reason:"RECOVERY_NOT_ADMITTED",productionAuthority:false};
  if(this.#active)throw Error("mission already active");
  const s=this.#scope(requested),plan=compile(raw),now=this.#now(),mission=canonicalDigest([scopeKey(s),plan.id]);
  if(this.#recorder.lookup(mission))return {status:"ABSTAIN",reason:"DUPLICATE_OR_INTERRUPTED_MISSION",productionAuthority:false};
  const sourceNodes=plan.nodes.slice(0,5),items=sourceNodes.map(node=>({capability:node.capability,envelope:plan.snapshots[node.id]}));
  // Do not update provider watermarks for a mission that lacks release authority.
  if(plan.nodes.some(n=>!this.#release.current(n.capability,now)))return {status:"ABSTAIN",reason:"RELEASE_DENIED",proof:null,receipts:[],productionAuthority:false};
  const admitted=this.#gateway.readMany(s,items,now),sources=new Map(sourceNodes.map((node,i)=>[node.id,admitted[i]]));
  const planRef=this.#vault.put("experiment",{plan,scopeDigest:scopeKey(s)});
  this.#recorder.append({type:"START",mission,at:now,scopeDigest:scopeKey(s),plan:planRef,budget:plan.nodes.length});this.#active=true;
  const outcomes=new Map(),findings=[];
  const record=(node,status,receipt,reason)=>this.#recorder.append({type:"STEP",mission,at:this.#now(),node:node.id,status,receipt,reason});
  const run=async(node,input)=>{
   if((this.#breakers.get(node.capability)??0)>=2){record(node,"BLOCKED",null,"CIRCUIT_OPEN");return {node,input,status:"BLOCKED",reason:"CIRCUIT_OPEN"}}
   try{
    this.#scope(s);const r=await this.#matrix.execute(s,{id:node.id,capability:node.capability,input});
    if(r.status!=="SHADOW_RESULT"){if(r.reason==="POD_FAILED")this.#breakers.set(node.capability,(this.#breakers.get(node.capability)??0)+1);record(node,"BLOCKED",null,r.reason);return {node,input,status:"BLOCKED",reason:r.reason}}
    this.#verify(this.#scope(s),node,input,r,this.#now());this.#breakers.delete(node.capability);
    record(node,"RESULT",r.receipt,null);return {node,input,status:"RESULT",result:r};
   }catch{record(node,"FAILED",null,"VERIFICATION_FAILED");return {node,input,status:"FAILED",reason:"VERIFICATION_FAILED"}}
  };
  try{
   const first=await Promise.all(plan.nodes.slice(0,5).map(n=>this.#traffic.submit(()=>run(n,sources.get(n.id).input),{critical:["engineering","identity","legal"].includes(n.id)}).then(r=>{if(r.status==="CAPACITY"){record(n,"BLOCKED",null,"CAPACITY");return {node:n,status:"BLOCKED",reason:"CAPACITY"}}return r})));
   for(const r of first){outcomes.set(r.node.id,r);if(r.status!=="RESULT")findings.push({domain:r.node.id,reason:r.reason});else for(const reason of challenge(r.node.id,r.result.result,plan.maxLossBps))findings.push({domain:r.node.id,reason})}
   // Actual downstream synthesis: review tasks derive from every upstream challenge.
   // No email/calendar/CRM send or external execution is permitted.
   const operation=plan.nodes.at(-1),tasks=[{id:"review",kind:"review",deps:[]}];
   for(const n of plan.nodes.slice(0,5))tasks.push({id:"review-"+n.id,kind:"review",deps:["review"]});
   if(findings.length===0)tasks.push({id:"draft-summary",kind:"draft-crm",deps:plan.nodes.slice(0,5).map(n=>"review-"+n.id)});
   const final=await this.#traffic.submit(()=>run(operation,{tasks}),{critical:true});if(final.status==="CAPACITY"){record(operation,"BLOCKED",null,"CAPACITY");findings.push({domain:"operations",reason:"CAPACITY"})}else{outcomes.set(operation.id,final);if(final.status!=="RESULT")findings.push({domain:"operations",reason:final.reason});else for(const reason of challenge(operation.id,final.result.result,plan.maxLossBps))findings.push({domain:"operations",reason})}
   // Final release requires every source and every output still current.
   let valid=true,releaseAsset=null;const at=this.#now();
   try{this.#scope(s);for(const n of plan.nodes){const active=this.#release.current(n.capability,at);if(!active||releaseAsset!==null&&releaseAsset!==active)throw Error("release unavailable");releaseAsset=active}this.#gateway.current(s,items,at);for(const r of outcomes.values())if(r.status==="RESULT")this.#verify(s,r.node,r.input,r.result,at)}catch{valid=false}
   const status=!valid?"ABSTAIN":findings.length?"HOLD":"REVIEW_READY";
   const data={format:1,mode:"synthetic-convergence",mission,plan:planRef,status,findings:valid?findings:[{domain:"mission",reason:"FINAL_REVALIDATION_FAILED"}],receipts:valid?[...outcomes.values()].filter(x=>x.status==="RESULT").map(x=>({node:x.node.id,receipt:x.result.receipt})):[],productionAuthority:false};
   let proof=null;
   if(valid&&data.receipts.length===plan.nodes.length){
    const dependencies=[...new Map(plan.nodes.flatMap(n=>this.#matrix.dependencies(n.capability)).map(d=>[d.id,d])).values()];
    const expiresAt=Math.min(...[...sources.values()].map(x=>x.expiresAt),...[...outcomes.values()].map(x=>x.result.proof.payload.expiresAt));
    proof=signProof({format:1,mode:"synthetic-apex-proof",capability:"mission.convergence",scopeDigest:scopeKey(s),inputDigest:canonicalDigest(plan),outputDigest:canonicalDigest(data),releaseAsset,dependencies,issuedAt:at,expiresAt,productionAuthority:false},this.#signer);
    verifyProof(proof,{publicKey:this.#key,now:at,capability:"mission.convergence",scopeDigest:scopeKey(s),input:plan,result:data,dependencies,releaseAsset});
   }
   const dossier=this.#vault.put("receipt",{...data,proof});
   const finish=this.#recorder.append({type:"FINISH",mission,at:this.#now(),status,dossier});
   if(proof&&this.#control){
    // Publication is the last durable commit. An interrupted FINISH without
    // this marker is audit-only, even if the dossier signature itself is valid.
    this.#control.publish({mission,dossier,scopeDigest:scopeKey(s),flight:{sequence:finish.sequence,head:finish.hash},release:this.#release.anchor(),at:this.#now()});
   }
   // Do not release a result whose authority expired during synchronized writes.
   if(!valid)return {...data,proof,dossier};
   const releasedAt=this.#now();
   try{this.#scope(s);for(const node of plan.nodes)if(this.#release.current(node.capability,releasedAt)!==releaseAsset)throw Error("release changed");this.#gateway.current(s,items,releasedAt);for(const r of outcomes.values())if(r.status==="RESULT")this.#verify(s,r.node,r.input,r.result,releasedAt)}catch{return {status:"ABSTAIN",reason:"PUBLICATION_REVALIDATION_FAILED",proof:null,receipts:[],productionAuthority:false}}
   return {...data,proof,dossier};
  }finally{this.#active=false}
 }
 // Recall is an authorization boundary, not a raw vault read. Historical
 // evidence can remain auditable without remaining releasable.
 recall(requested,missionId){
  const deny=()=>({status:"ABSTAIN",reason:"DOSSIER_UNAVAILABLE",productionAuthority:false});
  try{
   if(!this.#recoveryOpen||!id(missionId)||this.#active)return deny();
   const s=this.#scope(requested),now=this.#now(),mission=canonicalDigest([scopeKey(s),missionId]),flight=this.#recorder.lookup(mission);
   if(!flight||!["HOLD","REVIEW_READY"].includes(flight.status)||flight.scopeDigest!==scopeKey(s))return deny();
   if(this.#control){const p=this.#control.publication(mission);if(!p||p.dossier!==flight.dossier||p.scopeDigest!==scopeKey(s)||canonicalDigest(p.flight)!==canonicalDigest(this.#recorder.finishAnchor(mission))||!this.#release.hasAnchor(p.release))return deny()}
   const stored=this.#vault.get(flight.dossier),planObject=this.#vault.get(flight.plan);
   if(stored.kind!=="receipt"||planObject.kind!=="experiment"||planObject.data.scopeDigest!==scopeKey(s))return deny();
   const {proof,...data}=stored.data,plan=planObject.data.plan;
   if(!proof||data.mission!==mission||data.plan!==flight.plan||data.status!==flight.status||data.productionAuthority!==false||data.receipts.length!==ORDER.length||flight.steps.length!==ORDER.length)return deny();
   const {nodes,...raw}=plan,compiled=compile(raw);
   if(canonicalDigest(compiled)!==canonicalDigest(plan)||plan.id!==missionId)return deny();
   const deps=new Map(),sourceNodes=nodes.filter(n=>n.id!=="operations"),current=this.#gateway.current(s,sourceNodes.map(n=>({capability:n.capability,envelope:plan.snapshots[n.id]})),now),sources=new Map(sourceNodes.map((n,i)=>[n.id,current[i]]));let releaseAsset=null;
   for(const node of nodes){
    const current=this.#release.current(node.capability,now);
    if(!current||releaseAsset!==null&&releaseAsset!==current)return deny();
    releaseAsset=current;for(const d of this.#matrix.dependencies(node.capability))deps.set(d.id,d);

   }
   verifyProof(proof,{publicKey:this.#key,now,capability:"mission.convergence",scopeDigest:scopeKey(s),input:plan,result:data,dependencies:[...deps.values()],releaseAsset});
   const refs=new Map(data.receipts.map(x=>[x.node,x.receipt]));
   if(refs.size!==ORDER.length)return deny();
   for(const node of nodes){
    const receipt=refs.get(node.id),step=flight.steps.find(x=>x.node===node.id);
    if(!receipt||step?.status!=="RESULT"||step.receipt!==receipt)return deny();
    const saved=this.#vault.get(receipt);
    if(saved.kind!=="receipt"||saved.data.job!==node.id)return deny();
    if(node.id!=="operations"&&canonicalDigest(saved.data.input)!==canonicalDigest(sources.get(node.id).input))return deny();
    this.#verify(s,node,saved.data.input,{proof:saved.data.proof,result:saved.data.result,receipt},now);
   }
   this.#scope(s);
   return {status:"CURRENT_DOSSIER",dossier:flight.dossier,data:structuredClone(data),proof:structuredClone(proof),productionAuthority:false};
  }catch{return deny()}
 }
 metrics(){return {recoveryAdmitted:this.#recoveryOpen,traffic:this.#traffic.metrics(),breakers:[...this.#breakers],productionAuthority:false}}
}
module.exports={MissionRuntime,compile};
