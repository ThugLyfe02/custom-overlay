"use strict";
const $=id=>document.getElementById(id),put=(id,value)=>{$(id).textContent=value},el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e};
const ms=x=>Number.isFinite(x)?x.toFixed(4):"—",pct=x=>Number.isFinite(x)?(x*100).toFixed(1)+"%":"—";
let generation=0,controller=null,timer=null,layoutEvidence=null,previewed=false;
const canonicalPanels=["neshama","omnis","phantom"];
function applyOrder(order){if(!Array.isArray(order)||order.length!==3||new Set(order).size!==3||order.some(x=>!canonicalPanels.includes(x)))throw Error("invalid panel order");const root=$("cognition-panels");for(const name of order)root.append($("panel-"+name))}
$("layout-toggle").addEventListener("click",()=>{if(!layoutEvidence?.eligibleForPreview)return;previewed=!previewed;applyOrder(previewed?layoutEvidence.candidateOrder:canonicalPanels);put("layout-toggle",previewed?"Restore original order":"Preview qualified order")});
function renderCapital(c){
 if(c?.mode!=="synthetic-capital"||c.productionPromotion!==false||!c.economics||!c.registry||!c.twin)throw Error("invalid capital evidence");
 put("capital-cases",String(c.consolidation.cases));put("capital-avoided",String(c.workUnitModel.avoided));put("capital-twin",String(c.twin.count));put("capital-reviews",String(c.review.reviewers.length));
 put("capital-net",ms(c.economics.observedNetMs)+" ms");put("capital-projection",ms(c.economics.conservativeNetMs)+" ms");put("capital-gate",c.economics.eligibleForPerformanceReview?"REVIEW ELIGIBLE":"HOLD / NO PROVEN BENEFIT");
 put("capital-transfer",c.transfer.baseline.falseAccepts+" → "+c.transfer.transfer.falseAccepts+" / "+(c.transfer.coverageDelta*100).toFixed(1)+" pp");put("capital-sequence",String(c.registry.sequence));
 $("capital-assets").replaceChildren();for(const a of c.registry.assets){const row=el("div",undefined,"skill-row");row.append(el("strong",a.asset.slice(0,12)),el("span",a.author),el("b",a.status));$("capital-assets").append(row)}
 $("capital-regimes").replaceChildren();for(const [name,r] of Object.entries(c.twin.regimes)){const row=el("div",undefined,"skill-row");row.append(el("strong",name),el("span",r.cases+" cases"),el("b",r.mismatches+" routing mismatches"));$("capital-regimes").append(row)}
}
function render(r){
 if(r?.mode!=="synthetic-rsi"||r.productionPromotion!==false||!r.neshama||!r.hypergraph||!r.phantom)throw Error("invalid cognition evidence");
 const n=r.neshama,w=n.reports.find(x=>x.eligibleForHumanReview),g=r.hypergraph,p=r.phantom;
 put("graded",String(n.evaluation.graded));put("dispatches",w?String(w.baselineDispatches/w.cases)+" → "+String(w.candidateDispatches/w.cases):"—");put("hits",String(p.execution.hits));put("training",String(n.proposal.samples));put("tokens",n.evaluation.meanTokens===null?"Not measured":String(n.evaluation.meanTokens));put("delight",n.evaluation.meanDelight===null?"Not measured":String(n.evaluation.meanDelight));put("skill-time",ms(n.timing.baseline.p99Ms)+" / "+ms(n.timing.fused.p99Ms));
 $("skill-list").replaceChildren();for(const item of n.reports){const row=el("div",undefined,"skill-row");row.append(el("strong",item.variant),el("span",item.mismatches+" mismatches / "+item.cases+" cases"),el("b",item.eligibleForHumanReview?"REVIEW ELIGIBLE":"REJECTED",item.eligibleForHumanReview?"qualified":"rejected"));$("skill-list").append(row)}
 put("graph-revoke",g.before.nodes+" nodes / "+g.before.edges+" hyperedges before revocation → "+g.after.nodes+" nodes / "+g.after.edges+" hyperedges after revocation. Historical access also filtered. The diagram below is the explicitly historical pre-revocation fixture.");
 $("concepts").replaceChildren();for(const item of g.concepts){const cell=el("article",undefined,"concept");cell.append(el("small",item.domain),el("strong",item.concept));$("concepts").append(cell)}
 $("relations").replaceChildren();for(const item of g.relationships){const row=el("div",undefined,"relation-row");row.append(el("strong",item.members.join(" ↔ ")),el("span",item.epistemicRole));$("relations").append(row)}
 $("confidence").replaceChildren();for(const [context,rows] of Object.entries(p.calibration)){const top=rows[0],row=el("div",undefined,"confidence-row"),a=el("div");a.append(el("strong",context+" → "+top.intent),el("span"," · "+top.samples+" held-out samples"));const meter=el("meter");meter.min=0;meter.max=1;meter.low=.85;meter.high=.95;meter.optimum=1;meter.value=top.lower95;meter.setAttribute("aria-label",context+" lower confidence bound");a.append(meter);row.append(a,el("span",(top.eligible?"PREPARE":"ABSTAIN")+" / lower 95% "+pct(top.lower95)));$("confidence").append(row)}
 const horizon=$("horizons");horizon.replaceChildren();for(const h of p.multiHorizon.calibration["deal-opened"]){const row=el("div",undefined,"confidence-row");row.append(el("strong","Step "+h.horizon+" / "+h.intent),el("span",(h.prefixQualified?"PREFIX QUALIFIED":"ABSTAIN")+" · joint lower 95% "+pct(h.lower95)));horizon.append(row)}
 layoutEvidence=r.layout;previewed=false;applyOrder(canonicalPanels);$("layout-toggle").disabled=!layoutEvidence.eligibleForPreview;put("layout-toggle","Preview qualified order");put("layout-result",layoutEvidence.baseline.logicalSteps+" → "+layoutEvidence.candidate.logicalSteps+" logical navigation steps across "+layoutEvidence.holdoutSamples+" held-out synthetic tasks. "+(layoutEvidence.eligibleForPreview?"Candidate eligible for local preview.":"Candidate rejected."));
 put("misses",String(p.execution.misses));put("invalidated",String(p.metrics.invalidations));put("ghost-time",ms(p.timing.direct.p99Ms)+" / "+ms(p.timing.release.p99Ms));put("prep-time",ms(p.timing.precompute.p99Ms));renderCapital(r.capital);$("cog-report").hidden=false;
}
async function refresh(){
 const g=++generation;controller?.abort();clearTimeout(timer);const c=new AbortController();controller=c;const deadline=setTimeout(()=>c.abort(),3000);
 try{const res=await fetch("/api/observatory/v1/cognition",{signal:c.signal,cache:"no-store",credentials:"omit"});if(!res.ok)throw Error("unavailable");const d=await res.json();if(g!==generation)return;if(d?.format!==1||d.mode!=="synthetic-cognition"||d.productionAuthority!==false)throw Error("invalid evidence");
 put("cog-status",d.status);if(d.status==="COMPLETE"){render(d.report);put("cog-detail","Completed local synthetic qualification.");return}
 $("cog-report").hidden=true;put("cog-detail",d.status==="DISABLED"?"Launch with --cognitive.":d.status==="RUNNING"?"Evaluating isolated fixture tasks.":"Qualification failed.");if(d.status==="RUNNING")timer=setTimeout(refresh,600);
 }catch{if(g===generation){$("cog-report").hidden=true;put("cog-status","EVIDENCE UNAVAILABLE");put("cog-detail","Local report could not be verified.")}}finally{clearTimeout(deadline)}
}
$("cog-refresh").addEventListener("click",refresh);refresh();