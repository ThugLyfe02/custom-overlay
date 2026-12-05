"use strict";
const {strict,id,integer,digest}=require("../intelligence/scope");
const {compileWasm}=require("../kernel/wasm-predicate"),{candidates,dataset,oracle}=require("../kernel/genesis");
const {encode}=require("../intelligence/scientific-vault");
const bounded=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function requireShape(x,keys){if(!strict(x,keys))throw Error("invalid capability input")}
function rng(seed){let x=seed>>>0;return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}}
function engineering(x){
 requireShape(x,["variant","seed","cases"]);
 if(!id(x.variant)||!bounded(x.seed,0,0xffffffff)||!bounded(x.cases,64,4096))throw Error("invalid verification budget");
 const candidate=candidates().find(c=>c.id===x.variant);if(!candidate)throw Error("unknown closed AST candidate");
 const w=compileWasm(candidate.ast),rows=dataset(x.seed,x.cases),counterexamples=[];let mismatches=0;
 for(const row of rows){const expected=oracle(row),actual=w.evaluate(row);if(expected!==actual){mismatches++;if(counterexamples.length<8)counterexamples.push({row,expected,actual})}}
 return {kind:"bounded-differential-verification",cases:rows.length,mismatches,counterexamples,wasmHash:w.hash,imports:w.imports,eligibleForReview:mismatches===0,formalProof:false};
}
function packets(x){
 requireShape(x,["frames"]);if(!Array.isArray(x.frames)||x.frames.length>256)throw Error("invalid frame budget");
 const counts={TCP:0,UDP:0,OTHER:0},flags={truncated:0,oversized:0},total={bytes:0};
 for(const f of x.frames){requireShape(f,["protocol","capturedBytes","declaredBytes"]);if(!Object.hasOwn(counts,f.protocol)||!bounded(f.capturedBytes,0,65535)||!bounded(f.declaredBytes,0,65535))throw Error("invalid frame metadata");counts[f.protocol]++;total.bytes+=f.capturedBytes;if(f.capturedBytes<f.declaredBytes)flags.truncated++;if(f.capturedBytes>f.declaredBytes)flags.oversized++}
 return {kind:"offline-packet-metadata",frames:x.frames.length,counts,flags,total,liveCapture:false};
}
function finance(x){
 requireShape(x,["seed","paths","initial","periods","shockBps","probabilityBps","downBps","upBps"]);
 if(!bounded(x.seed,0,0xffffffff)||!bounded(x.paths,128,10000)||!bounded(x.initial,1,100000000)||!bounded(x.periods,1,24)||!bounded(x.shockBps,0,10000)||!bounded(x.probabilityBps,0,10000)||!bounded(x.downBps,0,5000)||!bounded(x.upBps,0,1000))throw Error("invalid simulation input");
 const next=rng(x.seed),values=[];let drawdowns=0,losses=0;
 for(let i=0;i<x.paths;i++){let v=x.initial,peak=v,maxDraw=0;
  for(let t=0;t<x.periods;t++){const shock=next()*10000<x.probabilityBps,delta=shock?-x.shockBps:(next()<.5?-x.downBps:x.upBps);v=Math.round(v*(10000+delta)/10000);peak=Math.max(peak,v);maxDraw=Math.max(maxDraw,(peak-v)/peak)}
  if(v<x.initial)losses++;if(maxDraw>=.2)drawdowns++;values.push(v);
 }
 values.sort((a,b)=>a-b);const at=p=>values[Math.ceil(p*values.length)-1],tail=values.slice(0,Math.ceil(values.length*.05));
 return {kind:"synthetic-monte-carlo",paths:x.paths,periods:x.periods,initial:x.initial,p05:at(.05),p50:at(.5),p95:at(.95),expectedShortfallValue:Math.round(tail.reduce((a,b)=>a+b,0)/tail.length),lossFrequency:losses/x.paths,drawdown20Frequency:drawdowns/x.paths,seed:x.seed,liveMarketData:false,execution:false};
}
function negotiation(x){
 requireShape(x,["offers"]);if(!Array.isArray(x.offers)||x.offers.length<1||x.offers.length>16)throw Error("invalid scenario");
 const seen=new Set(),ranked=x.offers.map(o=>{requireShape(o,["id","outcomes"]);if(!id(o.id)||seen.has(o.id)||!Array.isArray(o.outcomes)||o.outcomes.length<2||o.outcomes.length>16||o.outcomes.some(v=>!bounded(v,-1000000,1000000)))throw Error("invalid payoff");seen.add(o.id);return {id:o.id,worst:Math.min(...o.outcomes),mean:o.outcomes.reduce((a,b)=>a+b,0)/o.outcomes.length}});
 ranked.sort((a,b)=>b.worst-a.worst||b.mean-a.mean||a.id.localeCompare(b.id));
 return {kind:"synthetic-maximin",ranked,scenarioChoice:ranked[0].id,assumptions:"Fixed payoff table; no prediction of counterpart behavior."};
}
function design(x){
 requireShape(x,["width","height","gap","minWidth","cards","foreground","background"]);
 if(!bounded(x.width,240,2560)||!bounded(x.height,240,2160)||!bounded(x.gap,0,64)||!bounded(x.minWidth,100,x.width)||!Array.isArray(x.cards)||x.cards.length<1||x.cards.length>24||new Set(x.cards).size!==x.cards.length||x.cards.some(v=>!id(v)))throw Error("invalid layout");
 const color=c=>{if(typeof c!=="string"||!/^#[0-9a-fA-F]{6}$/.test(c))throw Error("invalid color");return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,n,i)=>a+n*[.2126,.7152,.0722][i],0)};
 const l=[color(x.foreground),color(x.background)].sort((a,b)=>b-a),contrast=(l[0]+.05)/(l[1]+.05);
 const columns=Math.max(1,Math.floor((x.width+x.gap)/(x.minWidth+x.gap))),w=Math.floor((x.width-x.gap*(columns-1))/columns),h=112;
 const placements=x.cards.map((id,i)=>({id,x:(i%columns)*(w+x.gap),y:Math.floor(i/columns)*(h+x.gap),width:w,height:h}));
 const contentHeight=placements.at(-1).y+h;
 return {kind:"bounded-spatial-layout",columns,placements,contentHeight,requiresScroll:contentHeight>x.height,contrastRatio:contrast,normalTextContrastPass:contrast>=4.5,automaticUIRelease:false};
}
function intelligence(x){
 requireShape(x,["records"]);if(!Array.isArray(x.records)||x.records.length<1||x.records.length>256)throw Error("invalid record budget");
 const groups=new Map(),seen=new Set();
 for(const r of x.records){requireShape(r,["id","organization","registration","source","observedAt"]);if(!id(r.id)||seen.has(r.id)||!id(r.organization)||!id(r.registration)||!id(r.source)||!integer(r.observedAt))throw Error("invalid synthetic organization record");seen.add(r.id);const g=groups.get(r.registration)??[];g.push(r);groups.set(r.registration,g)}
 const entities=[...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([registration,rows])=>{const names=[...new Set(rows.map(v=>v.organization))].sort(),sources=[...new Set(rows.map(v=>v.source))].sort();return {registration,names,sources,evidence:rows.map(v=>v.id).sort(),status:names.length!==1?"CONFLICT":sources.length>=2?"CORROBORATED_LABELS":"UNVERIFIED"}});
 return {kind:"synthetic-organization-resolution",entities,conflicts:entities.filter(e=>e.status==="CONFLICT").length,sourceLabelsAuthenticated:false,personalData:false};
}
function legal(x){
 requireShape(x,["playbook","document"]);if(!Array.isArray(x.playbook)||!Array.isArray(x.document)||x.playbook.length<1||x.playbook.length>32||x.document.length>32)throw Error("invalid clause budget");
 const actual=new Map(),required=new Set(),changes=[];
 for(const c of x.document){requireShape(c,["clause","value"]);if(!id(c.clause)||!id(c.value)||actual.has(c.clause))throw Error("invalid document clause");actual.set(c.clause,c.value)}
 for(const c of x.playbook){requireShape(c,["clause","expected"]);if(!id(c.clause)||!id(c.expected)||required.has(c.clause))throw Error("invalid playbook clause");required.add(c.clause);const value=actual.get(c.clause);if(value!==c.expected)changes.push({clause:c.clause,from:value??null,to:c.expected,operation:value===undefined?"INSERT_DRAFT":"REPLACE_DRAFT"})}
 return {kind:"structured-playbook-diff",changes,unmapped:[...actual.keys()].filter(k=>!required.has(k)).sort(),requiresHumanReview:true,legalOpinion:false};
}
function operations(x){
 requireShape(x,["tasks"]);if(!Array.isArray(x.tasks)||x.tasks.length<1||x.tasks.length>32)throw Error("invalid workflow budget");
 const nodes=new Map(),allowed=new Set(["draft-email","draft-calendar","draft-crm","draft-webhook","review"]);
 for(const n of x.tasks){requireShape(n,["id","kind","deps"]);if(!id(n.id)||nodes.has(n.id)||!allowed.has(n.kind)||!Array.isArray(n.deps)||n.deps.length>8||n.deps.some(v=>!id(v))||new Set(n.deps).size!==n.deps.length)throw Error("invalid draft step");nodes.set(n.id,n)}
 const stack=new Set(),done=new Set(),steps=[];
 function visit(k){if(done.has(k))return;if(stack.has(k)||!nodes.has(k))throw Error("cycle or unknown workflow dependency");stack.add(k);const n=nodes.get(k);n.deps.forEach(visit);stack.delete(k);done.add(k);steps.push({id:k,kind:n.kind,dependsOn:[...n.deps],status:"DRAFT_ONLY"})}
 for(const k of nodes.keys())visit(k);
 return {kind:"draft-workflow-plan",steps,externalActions:0,approvalRequired:true};
}
const CAPS=Object.freeze({
 "engineering.verify":{domain:"engineering",run:engineering},"engineering.packet-summary":{domain:"engineering",run:packets},
 "finance.stress":{domain:"finance",run:finance},"finance.negotiation":{domain:"finance",run:negotiation},
 "design.layout":{domain:"design",run:design},"intelligence.resolve":{domain:"intelligence",run:intelligence},
 "legal.redline":{domain:"operations-legal",run:legal},"operations.plan":{domain:"operations-legal",run:operations}
});
function describe(){return Object.entries(CAPS).map(([capability,c])=>({capability,domain:c.domain,version:1,authority:"synthetic-read-only"}))}
function run(capability,input){
 if(!Object.hasOwn(CAPS,capability))throw Error("capability denied");
 if(encode(input).length>65536)throw Error("capability input budget");
 const result=CAPS[capability].run(input);
 return {format:1,mode:"synthetic-apex",capability,domain:CAPS[capability].domain,inputDigest:digest(JSON.parse(encode(input))),result,productionAuthority:false};
}
module.exports={describe,run};
