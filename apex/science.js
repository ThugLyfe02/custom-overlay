"use strict";
const {strict,id,integer,digest}=require("../intelligence/scope");
// Exact provenance compression; a derived record references roots by digest.
// No merging by fuzzy similarity or discarding contradictory claims.
function compress(records){
 if(!Array.isArray(records)||records.length>4096)throw Error("invalid knowledge corpus");
 const seen=new Set(),groups=new Map();
 for(const r of records){
  if(!strict(r,["id","scope","claim","value","source","revision","revoked"])||!id(r.id)||seen.has(r.id)||!id(r.scope)||!id(r.claim)||typeof r.value!=="boolean"||!id(r.source)||!integer(r.revision)||r.revision<1||typeof r.revoked!=="boolean")throw Error("invalid knowledge record");
  seen.add(r.id);if(r.revoked)continue;
  const key=digest([r.scope,r.claim,r.value]);const g=groups.get(key)??{scope:r.scope,claim:r.claim,value:r.value,roots:[]};
  g.roots.push({id:r.id,source:r.source,revision:r.revision,digest:digest(r)});groups.set(key,g);
 }
 return [...groups.values()].map(g=>({...g,roots:g.roots.sort((a,b)=>a.id.localeCompare(b.id))})).sort((a,b)=>digest([a.scope,a.claim,a.value]).localeCompare(digest([b.scope,b.claim,b.value])));
}
function radar(reference,candidate){
 for(const r of [reference,candidate]){
  if(!strict(r,["cases","falseAccepts","missedTrue","mismatches"])||!integer(r.cases)||r.cases<1||[r.falseAccepts,r.missedTrue,r.mismatches].some(x=>!integer(x)||x>r.cases))throw Error("invalid regression report");
 }
 if(reference.cases!==candidate.cases)throw Error("unmatched scenario counts");
 const reasons=[];
 for(const key of ["falseAccepts","missedTrue","mismatches"])if(candidate[key]>reference[key])reasons.push(key);
 return {status:reasons.length?"HOLD":"NO_OBSERVED_REGRESSION",reasons,productionPromotion:false};
}
// Binary entropy reduction from an explicitly supplied prior and outcome counts.
// This is a research selection estimate, not evidence of actual future utility.
function informationGain({priorPositive,priorNegative,partitions,costUnits}){
 if(!integer(priorPositive)||!integer(priorNegative)||priorPositive+priorNegative<1||priorPositive+priorNegative>1000000||!integer(costUnits)||costUnits<1||!Array.isArray(partitions)||partitions.length<1||partitions.length>16)throw Error("invalid research estimate");
 const total=priorPositive+priorNegative,H=(a,b)=>{const n=a+b;return n?[a/n,b/n].filter(p=>p>0).reduce((s,p)=>s-p*Math.log2(p),0):0};
 let positives=0,negatives=0,weighted=0;
 for(const p of partitions){if(!strict(p,["positive","negative"])||!integer(p.positive)||!integer(p.negative)||p.positive+p.negative<1||p.positive+p.negative>total)throw Error("invalid partition");positives+=p.positive;negatives+=p.negative;weighted+=(p.positive+p.negative)/total*H(p.positive,p.negative)}
 if(positives!==priorPositive||negatives!==priorNegative)throw Error("partition conservation failure");
 const gain=Math.max(0,H(priorPositive,priorNegative)-weighted);
 return {priorEntropy:H(priorPositive,priorNegative),conditionalEntropy:weighted,gainBits:gain,bitsPerUnit:gain/costUnits,productionAuthority:false};
}
module.exports={compress,radar,informationGain};
