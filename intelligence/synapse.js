"use strict";
const N=require("./neshama"),{id,integer,strict,digest,scope,scopeKey}=require("./scope");
const OPS=Object.freeze({
 readiness:{inputs:["input"],run:(_args,raw)=>N.oracle(raw)},
 gaps:{inputs:["readiness"],run:([x])=>({reasons:[...x.reasons],productionAuthority:false})},
 freshness:{inputs:["input"],run:(_args,x)=>({fresh:x.sourceVersion>0&&x.observedAt<=x.asOf&&x.asOf-x.observedAt<=x.maxAgeMs,productionAuthority:false})},
 dossier:{inputs:["gaps","freshness"],run:([g,f])=>({reasons:[...g.reasons],fresh:f.fresh,productionAuthority:false})}
});
function compile(raw){
 if(!strict(raw,["nodes","outputs"])||!Array.isArray(raw.nodes)||raw.nodes.length<1||raw.nodes.length>16||!Array.isArray(raw.outputs)||raw.outputs.length<1||raw.outputs.length>8)throw Error("invalid closed plan");
 const nodes=new Map(),types=new Map([["input","input"]]);
 for(const x of raw.nodes){
  if(!strict(x,["id","op","deps"])||!id(x.id)||x.id==="input"||nodes.has(x.id)||!Object.hasOwn(OPS,x.op)||!Array.isArray(x.deps)||x.deps.length!==OPS[x.op].inputs.length||x.deps.some(d=>!id(d)))throw Error("invalid skill node");
  nodes.set(x.id,{id:x.id,op:x.op,deps:[...x.deps]});
 }
 if(new Set(raw.outputs).size!==raw.outputs.length||raw.outputs.some(x=>!nodes.has(x)))throw Error("invalid outputs");
 const ordered=[],visiting=new Set(),done=new Set();
 const visit=k=>{
  if(done.has(k)||k==="input")return;
  if(visiting.has(k))throw Error("skill cycle");
  const n=nodes.get(k);if(!n)throw Error("unknown dependency");visiting.add(k);
  n.deps.forEach(visit);
  if(n.deps.some((d,i)=>types.get(d)!==OPS[n.op].inputs[i]))throw Error("skill input type mismatch");
  visiting.delete(k);done.add(k);types.set(k,n.op);ordered.push(n);
 };
 raw.outputs.forEach(visit);
 if(done.size!==nodes.size)throw Error("unreachable skill node");
 const plan={nodes:ordered,outputs:[...raw.outputs]},version=digest({contract:1,plan});
 // Common subexpression elimination is based on operation and canonical
 // dependency identities, not untrusted output similarity.
 const aliases=new Map([["input","input"]]),unique=[],signatures=new Map();
 for(const n of ordered){
  const deps=n.deps.map(d=>aliases.get(d)),key=JSON.stringify([n.op,deps]);
  const prev=signatures.get(key);
  if(prev){aliases.set(n.id,prev);continue}
  aliases.set(n.id,n.id);signatures.set(key,n.id);unique.push({...n,deps});
 }
 return Object.freeze({version,baselineDispatches:ordered.length,optimizedDispatches:unique.length,execute(raw,{optimized=true}={}){
  const input=N.input(raw),values=new Map([["input",input]]),steps=optimized?unique:ordered;
  for(const n of steps)values.set(n.id,OPS[n.op].run(n.deps.map(d=>values.get(d)),input));
  return {outputs:Object.fromEntries(plan.outputs.map(k=>[k,structuredClone(values.get(optimized?aliases.get(k):k))])),dispatches:steps.length,productionAuthority:false};
 }});
}
const example=()=>({nodes:[{id:"ready-a",op:"readiness",deps:["input"]},{id:"ready-b",op:"readiness",deps:["input"]},{id:"gaps-a",op:"gaps",deps:["ready-a"]},{id:"gaps-b",op:"gaps",deps:["ready-b"]},{id:"fresh",op:"freshness",deps:["input"]},{id:"pack",op:"dossier",deps:["gaps-b","fresh"]}],outputs:["ready-a","gaps-a","pack"]});
function qualify(plan,holdout){
 if(!Array.isArray(holdout)||holdout.length<64||holdout.length>10000)throw Error("invalid composition corpus");
 const c=compile(plan),rows=holdout.map(N.input);let mismatches=0;
 for(const raw of rows){const a=c.execute(raw,{optimized:false}),b=c.execute(raw);if(digest(a.outputs)!==digest(b.outputs))mismatches++}
 const result={version:c.version,corpusDigest:digest(rows),cases:rows.length,mismatches,baselineDispatches:c.baselineDispatches,optimizedDispatches:c.optimizedDispatches,eligibleForReview:mismatches===0&&c.optimizedDispatches<c.baselineDispatches,productionPromotion:false};
 return {...result,reportDigest:digest(result)};
}
function route({scopeValid,dependencyStatus,skillStatus,task,simulationAvailable=false}){
 if(typeof scopeValid!=="boolean"||!["SUPPORTED","CONFLICT","REFUTED","INSUFFICIENT"].includes(dependencyStatus)||!["CURRENT","EXPIRED","QUARANTINED","ABSENT"].includes(skillStatus)||!["readiness","scenario","open-ended"].includes(task)||typeof simulationAvailable!=="boolean")throw Error("invalid routing context");
 if(!scopeValid)return {route:"ABSTAIN",reason:"SCOPE_DENIED"};
 if(dependencyStatus==="CONFLICT"||dependencyStatus==="REFUTED")return {route:"HUMAN_REVIEW",reason:"EVIDENCE_CONTRADICTION"};
 if(dependencyStatus==="INSUFFICIENT")return {route:"RETRIEVAL_REQUIRED",reason:"EVIDENCE_GAP"};
 if(task==="readiness"&&skillStatus==="CURRENT")return {route:"DETERMINISTIC",reason:"QUALIFIED"};
 if(task==="scenario"&&simulationAvailable)return {route:"SIMULATION_REQUIRED",reason:"COUNTERFACTUAL"};
 return {route:"REASONING_REVIEW_REQUIRED",reason:"NO_QUALIFIED_LOCAL_PATH"};
}
module.exports={compile,qualify,example,route};
