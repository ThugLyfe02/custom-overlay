"use strict";
const {createPublicKey,createPrivateKey,sign,verify}=require("node:crypto");
const {id,integer,strict,digest}=require("./scope");
const {encode}=require("./scientific-vault");
const DOMAIN="mav-sovereign/transfer-dataset/v1\n";
const MODES=new Set(["synthetic","adjudicated-offline"]);
const DOMAINS=new Set(["real-estate","finance","civil-engineering","cybersecurity","law"]);
const RULES=Object.freeze(["primary","corroboration","contradiction-aware"]);
function key(x,kind){const k=x?.type===kind?x:kind==="private"?createPrivateKey(x):createPublicKey(x);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
function canonical(raw){
 if(!strict(raw,["format","mode","datasetId","adjudicator","sourceDigest","issuedAt","rows"])||raw.format!==1||!MODES.has(raw.mode)||!id(raw.datasetId)||!id(raw.adjudicator)||typeof raw.sourceDigest!=="string"||!/^[a-f0-9]{64}$/.test(raw.sourceDigest)||!integer(raw.issuedAt)||!Array.isArray(raw.rows)||raw.rows.length<64||raw.rows.length>4096)throw Error("invalid adjudicated dataset");
 const ids=new Set(),rows=raw.rows.map(x=>{
  if(!strict(x,["id","group","domain","observedAt","primary","independent","contradiction","truth"])||!id(x.id)||ids.has(x.id)||!id(x.group)||!DOMAINS.has(x.domain)||!integer(x.observedAt)||x.observedAt>raw.issuedAt||["primary","independent","contradiction","truth"].some(k=>typeof x[k]!=="boolean"))throw Error("invalid labeled row");
  ids.add(x.id);return {id:x.id,group:x.group,domain:x.domain,observedAt:x.observedAt,primary:x.primary,independent:x.independent,contradiction:x.contradiction,truth:x.truth};
 });
 return {format:1,mode:raw.mode,datasetId:raw.datasetId,adjudicator:raw.adjudicator,sourceDigest:raw.sourceDigest,issuedAt:raw.issuedAt,rows};
}
const bytes=x=>Buffer.concat([Buffer.from(DOMAIN),encode(canonical(x))]);
function signDataset(raw,privateKey){const payload=canonical(raw);return {payload,signature:sign(null,bytes(payload),key(privateKey,"private")).toString("base64")}}
function readSigned(envelope,pins,{now,maxAgeMs}){
 if(!strict(envelope,["payload","signature"])||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)||!(pins instanceof Map)||!integer(now)||!integer(maxAgeMs)||maxAgeMs<1)throw Error("invalid dataset envelope");
 const p=canonical(envelope.payload),k=pins.get(p.adjudicator),sig=Buffer.from(envelope.signature,"base64");
 if(!k||sig.length!==64||sig.toString("base64")!==envelope.signature||!verify(null,bytes(p),key(k,"public"),sig))throw Error("dataset signature invalid");
 if(p.issuedAt>now||now-p.issuedAt>maxAgeMs)throw Error("stale dataset");
 return p;
}
function evaluate(rule,rows){
 if(!RULES.includes(rule))throw Error("unknown transfer policy");
 let accepted=0,falseAccepts=0,missedTrue=0,trueCount=0;
 const groups=new Map();
 for(const x of rows){
  const accept=x.primary&&(rule==="primary"||x.independent)&&(rule!=="contradiction-aware"||!x.contradiction);
  if(x.truth)trueCount++;
  if(accept){accepted++;if(!x.truth)falseAccepts++}else if(x.truth)missedTrue++;
  const g=groups.get(x.group)??{rows:0,falseAccepts:0,accepted:0};
  g.rows++;if(accept){g.accepted++;if(!x.truth)g.falseAccepts++}groups.set(x.group,g);
 }
 return {cases:rows.length,accepted,falseAccepts,missedTrue,trueCount,coverage:accepted/rows.length,groups:groups.size,groupsWithFalseAccept:[...groups.values()].filter(x=>x.falseAccepts>0).length,loss:5*falseAccepts+missedTrue};
}
function qualifyTransfer({training,holdout,pins,now,maxAgeMs=60000}){
 const a=readSigned(training,pins,{now,maxAgeMs}),b=readSigned(holdout,pins,{now,maxAgeMs});
 if(a.mode!==b.mode||a.datasetId===b.datasetId||a.sourceDigest===b.sourceDigest||a.adjudicator===b.adjudicator)throw Error("dataset separation required");
 const ka=key(pins.get(a.adjudicator),"public").export({type:"spki",format:"der"}),kb=key(pins.get(b.adjudicator),"public").export({type:"spki",format:"der"});if(ka.equals(kb))throw Error("adjudicator keys must differ");
 const ids=new Set(a.rows.map(x=>x.id)),groups=new Set(a.rows.map(x=>x.group)),maxTrain=Math.max(...a.rows.map(x=>x.observedAt));
 if(b.rows.some(x=>ids.has(x.id)||groups.has(x.group)||x.observedAt<=maxTrain))throw Error("group, identity or temporal leakage");
 const trainingScores=RULES.map(rule=>({rule,...evaluate(rule,a.rows)}));
 const selected=trainingScores.filter(x=>x.coverage>=.25).sort((x,y)=>x.loss-y.loss||RULES.indexOf(x.rule)-RULES.indexOf(y.rule))[0];
 const baseline=evaluate("primary",b.rows),candidate=selected?evaluate(selected.rule,b.rows):null;
 const eligible=!!candidate&&candidate.coverage>=.25&&candidate.loss<baseline.loss&&candidate.falseAccepts<=baseline.falseAccepts;
 return {format:1,mode:a.mode==="synthetic"?"synthetic-transfer":"adjudicated-offline-transfer",trainingDigest:digest(a),holdoutDigest:digest(b),trainingScores,selected:selected?.rule??null,baseline,candidate,eligibleForReview:eligible,productionPromotion:false,notes:"Pinned signatures bind supplied labels and source digest; they do not prove truth, representativeness, source rights or independent institutional custody. No causal transfer claim."};
}
module.exports={signDataset,qualifyTransfer};
