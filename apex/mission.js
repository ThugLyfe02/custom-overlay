"use strict";
const {strict,id,integer,scope,scopeKey}=require("../intelligence/scope"),{canonicalDigest,verifyProof,signProof}=require("./proof");
const {ScientificVault}=require("../intelligence/scientific-vault"),{FlightRecorder}=require("./flight-recorder"),{ApexMatrix}=require("./matrix"),{SnapshotGateway}=require("./gateway"),{AirTraffic}=require("./traffic"),{ReleaseAuthority}=require("./release");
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
 #matrix;#release;#gateway;#recorder;#vault;#traffic;#key;#signer;#authorize;#clock;#last=0;#active=false;#breakers=new Map();
 constructor({matrix,release,gateway,recorder,vault,publicKey,privateKey,authorize,clock=()=>Date.now(),traffic=new AirTraffic()}){
  if(!(matrix instanceof ApexMatrix)||!(release instanceof ReleaseAuthority)||!(gateway instanceof SnapshotGateway)||!(recorder instanceof FlightRecorder)||!(vault instanceof ScientificVault)||!(traffic instanceof AirTraffic)||!publicKey||!privateKey||typeof authorize!=="function"||typeof clock!=="function")throw Error("invalid mission boundary");
  if(!matrix.usesRelease(release))throw Error("matrix must use pinned release");
  this.#matrix=matrix;this.#release=release;this.#gateway=gateway;this.#recorder=recorder;this.#vault=vault;this.#traffic=traffic;this.#key=publicKey;this.#signer=privateKey;this.#authorize=authorize;this.#clock=clock;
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
  if(this.#active)throw Error("mission already active");
  const s=this.#scope(requested),plan=compile(raw),now=this.#now(),mission=canonicalDigest([scopeKey(s),plan.id]);
  if(this.#recorder.lookup(mission))return {status:"ABSTAIN",reason:"DUPLICATE_OR_INTERRUPTED_MISSION",productionAuthority:false};
  const sources=new Map();
  for(const node of plan.nodes.slice(0,5)){const source=this.#gateway.read(s,plan.snapshots[node.id],now);if(source.capability!==node.capability)throw Error("snapshot capability mismatch");sources.set(node.id,source)}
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
   try{this.#scope(s);for(const n of plan.nodes){const active=this.#release.current(n.capability,at);if(!active||releaseAsset!==null&&releaseAsset!==active)throw Error("release unavailable");releaseAsset=active}for(const n of plan.nodes.slice(0,5))this.#gateway.read(s,plan.snapshots[n.id],at);for(const r of outcomes.values())if(r.status==="RESULT")this.#verify(s,r.node,r.input,r.result,at)}catch{valid=false}
   const status=!valid?"ABSTAIN":findings.length?"HOLD":"REVIEW_READY";
   const data={format:1,mode:"synthetic-convergence",mission,plan:planRef,status,findings:valid?findings:[{domain:"mission",reason:"FINAL_REVALIDATION_FAILED"}],receipts:valid?[...outcomes.values()].filter(x=>x.status==="RESULT").map(x=>({node:x.node.id,receipt:x.result.receipt})):[],productionAuthority:false};
   let proof=null;
   if(valid&&data.receipts.length===plan.nodes.length){
    const dependencies=[...new Map(plan.nodes.flatMap(n=>this.#matrix.dependencies(n.capability)).map(d=>[d.id,d])).values()];
    const expiresAt=Math.min(...[...sources.values()].map(x=>x.expiresAt),...[...outcomes.values()].map(x=>x.result.proof.payload.expiresAt));
    proof=signProof({format:1,mode:"synthetic-apex-proof",capability:"mission.convergence",scopeDigest:scopeKey(s),inputDigest:canonicalDigest(plan),outputDigest:canonicalDigest(data),releaseAsset,dependencies,issuedAt:at,expiresAt,productionAuthority:false},this.#signer);
    verifyProof(proof,{publicKey:this.#key,now:at,capability:"mission.convergence",scopeDigest:scopeKey(s),input:plan,result:data,dependencies,releaseAsset});
   }
   const dossier=this.#vault.put("receipt",{...data,proof});this.#recorder.append({type:"FINISH",mission,at:this.#now(),status,dossier});return {...data,proof,dossier};
  }finally{this.#active=false}
 }
 metrics(){return {traffic:this.#traffic.metrics(),breakers:[...this.#breakers],productionAuthority:false}}
}
module.exports={MissionRuntime,compile};
