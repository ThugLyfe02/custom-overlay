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
function renderCanonical(c,t){
 if(c?.mode!=="synthetic-capital-v2"||c.productionPromotion!==false||t?.mode!=="synthetic-transfer-qualification"||t.productionPromotion!==false)throw Error("invalid canonical evidence");
 put("canonical-cases",String(c.qualification.cases));put("canonical-mismatch",String(c.qualification.mismatches));put("canonical-vault",c.vaultRecovered?"VERIFIED":"FAILED");put("canonical-groups",String(t.transfer.baseline.groups));put("canonical-net",ms(c.qualification.observedNetMs)+" ms");put("canonical-gate",c.eligible?"REVIEW ELIGIBLE":"HOLD");put("canonical-unsigned",c.unsignedExecutionBlocked?"DENIED":"UNVERIFIED");put("canonical-budget",String(c.metrics.remainingBudget));put("canonical-rule",t.transfer.selected??"ABSTAIN");put("canonical-transfer",t.transfer.baseline.falseAccepts+" → "+(t.transfer.candidate?.falseAccepts??"—"));put("canonical-loss",t.transfer.baseline.loss+" → "+(t.transfer.candidate?.loss??"—"));put("canonical-allocation",t.allocation.selected.join(" + ")+" / "+t.allocation.spent);
}
function renderApex(a){
 if(a?.mode!=="synthetic-apex-qualification"||a.productionAuthority!==false)throw Error("invalid Apex evidence");
 put("apex-capabilities",String(a.capabilities.length));put("apex-proofs",String(a.results.length));put("apex-checks",String(a.twin.checks));put("apex-reuse",String(a.metrics.reused));
 put("apex-commits",String(a.isolation.committed));put("apex-latency",ms(a.isolation.baseline.p99Ms)+" / "+ms(a.isolation.loaded.p99Ms)+" ms");put("apex-overlap",String(a.isolation.overlap));put("apex-recompute",a.dependentRecomputation.join(", "));put("apex-release",a.releaseVerified?"VERIFIED":"UNVERIFIED");put("apex-regression",a.science.regression.status);
 const labels={"engineering":"HEPHAESTUS","finance":"MIDAS","design":"DAEDALUS","intelligence":"ARGUS","operations-legal":"THEMIS"},grid=$("apex-domains");grid.replaceChildren();
 for(const [domain,name] of Object.entries(labels)){
  const card=el("article",undefined,"concept");card.append(el("small",domain),el("strong",name));
  for(const task of a.results.filter(x=>a.capabilities.some(c=>c.capability===x.capability&&c.domain===domain))){
   let text=task.capability;const v=task.result;
   if(task.job==="verify"||task.job==="mutant")text+=" · "+v.mismatches+" mismatches";
   if(task.job==="stress")text+=" · "+v.paths+" paths";
   if(task.job==="layout")text+=" · "+v.contrastRatio.toFixed(2)+":1 contrast";
   if(task.job==="entities")text+=" · "+v.conflicts+" conflict";
   if(task.job==="redline")text+=" · "+v.changes.length+" draft changes";
   if(task.job==="workflow")text+=" · "+v.externalActions+" external actions";
   if(task.job==="stress"||task.job==="redline"){
    const contextId=task.job==="stress"?"context-risk":"context-legal",line=el("button",text+" · Inspect","context-inspect");
    line.type="button";line.dataset.hudContext=contextId;line.setAttribute("aria-label","Inspect "+task.capability+" qualification evidence");
    line.addEventListener("focus",()=>window.dispatchEvent(new CustomEvent("mav-hud-select-context",{detail:{id:contextId,open:false}})));
    line.addEventListener("click",()=>window.dispatchEvent(new CustomEvent("mav-hud-select-context",{detail:{id:contextId,open:true}})));
    card.append(line);
   }else card.append(el("p",text,"note"));
  }
  grid.append(card);
 }
}
let missionEvidence=[];
function inspectMission(){
 const item=missionEvidence[Number($("conv-select").value)],root=$("conv-detail");root.replaceChildren();
 if(!item||$("conv-select").value==="")return;
 const title=el("div",undefined,"skill-row");title.append(el("strong",item.status),el("span",item.signed?"Complete dossier signed":"No complete signature"),el("b",item.receipts+" receipts"));root.append(title);
 for(const finding of item.findings){const row=el("div",undefined,"skill-row");row.append(el("strong",finding.domain),el("span",finding.reason));root.append(row)}
 if(!item.findings.length)root.append(el("p","No findings under the synthetic fixture rules; human review remains required.","note"));
 const detail=el("p","Dossier: "+item.dossier,"note");detail.style.overflowWrap="anywhere";root.append(detail);
}
$("conv-select").addEventListener("change",inspectMission);
function renderConvergence(c){
 if(c?.mode!=="synthetic-convergence-qualification"||c.productionAuthority!==false||!Array.isArray(c.missions))throw Error("invalid convergence evidence");
 const v=c.continuity;if(!v||!v.controlRecovered)throw Error("missing continuity evidence");
 put("continuity-reuse",String(v.restartReuse.results));put("continuity-budget",v.spent+" / "+v.budget);put("continuity-states",String(v.disclosure.reference.states));put("continuity-mutants",String(v.disclosure.mutants.filter(x=>x.killed).length));put("continuity-compute",String(v.restartReuse.newComputations));put("continuity-recall",v.recall.revokedReleaseDenied?"DENIED":"UNVERIFIED");put("continuity-transitions",String(v.disclosure.reference.checks));
 missionEvidence=c.missions;put("conv-events",String(c.flightEvents));put("conv-recovered",c.releaseRecovered&&c.flightRecovered?"VERIFIED":"UNVERIFIED");put("conv-repeat",String(c.repeatComputations));put("conv-revoke",c.revoked);
 const root=$("conv-missions"),select=$("conv-select");root.replaceChildren();select.replaceChildren(el("option","Select mission"));select.firstChild.value="";
 for(const [i,m] of c.missions.entries()){const row=el("div",undefined,"skill-row");row.dataset.hudContext="context-mission-"+i;row.tabIndex=0;row.append(el("strong","Mission "+(i+1)),el("span",m.receipts+" verified receipts · "+m.findings.length+" findings"),el("b",m.status));root.append(row);const option=el("option","Mission "+(i+1)+" — "+m.status);option.value=String(i);select.append(option)}
 select.value="0";inspectMission();put("conv-allocation","Selected: "+c.allocation.selected.join(", ")+"; "+c.allocation.spent+" modeled research units. Constructed uncertainty estimates, not financial value.");
}
function renderResilience(v){
 if(v?.mode!=="synthetic-resilience-report"||v.productionAuthority!==false||!v.recovery||!v.singleFlight)throw Error("invalid resilience evidence");
 const a=v.recovery,b=v.singleFlight;
 if(!Number.isSafeInteger(b.requests)||b.requests<1||!Number.isSafeInteger(b.cold)||!Number.isSafeInteger(b.coalesced)||b.cold+b.coalesced!==b.requests||!Array.isArray(b.elapsedMs)||b.elapsedMs.length!==b.bursts||b.elapsedMs.some(x=>!Number.isFinite(x)||x<0))throw Error("invalid measured workload");
 put("recovery-signal",a.signal);put("recovery-charges",a.spentBefore+" → "+a.spentAfter);put("recovery-interrupted",String(a.interrupted));put("recovery-gate",a.recoveryGateVerified?"VERIFIED":"UNVERIFIED");put("recovery-publications",String(v.publications));
 const trace=$("recovery-trace");trace.replaceChildren();
 for(const [name,verified] of [["Interrupted work retained",a.interrupted>0&&a.spentAfter>a.spentBefore],["Old coordinated seal rejected",a.oldSealDenied],["Signed recovery admission",a.recoveryGateVerified],["Duplicate execution blocked",a.duplicateDenied],["Settled dossier recalled",a.settledRecallVerified]]){const item=el("li"),label=el("span",name),status=el("b",verified?"VERIFIED":"UNVERIFIED",verified?"recovery-pass":"recovery-hold");item.append(label,status);trace.append(item)}
 const anchors=$("recovery-anchors");anchors.replaceChildren();
 for(const name of ["flight","control","release"]){const old=a.before[name],next=a.after[name];if(!old||!next)throw Error("missing journal anchor");const row=el("div",undefined,"anchor-row");row.append(el("strong",name.toUpperCase()+" · "+old.sequence+" → "+next.sequence),el("small","Prior tip"),el("code",old.head),el("small","Recovered tip"),el("code",next.head));anchors.append(row)}
 put("single-flight-savings",pct(b.coalesced/b.requests));put("single-flight-total",String(b.requests));put("single-flight-cold",String(b.cold));put("single-flight-coalesced",String(b.coalesced));put("single-flight-budget",String(b.remaining));
 $("work-total").max=b.requests;$("work-total").value=b.requests;$("work-cold").max=b.requests;$("work-cold").value=b.cold;
 const sorted=[...b.elapsedMs].sort((a,b)=>a-b);put("single-flight-latency",ms(sorted[Math.ceil(sorted.length*.5)-1])+" / "+ms(sorted.at(-1)));
 const bursts=$("single-flight-bursts");bursts.replaceChildren();for(const [i,t] of b.elapsedMs.entries()){const tile=el("div",undefined,"burst-cell");tile.append(el("small","BURST "+String(i+1).padStart(2,"0")),el("strong",t.toFixed(1)+" ms"));bursts.append(tile)}
}
let assuranceEvidence=null;
function filterAssurance(){
 const root=$("assurance-claims"),filter=$("assurance-filter").value;root.replaceChildren();
 if(!assuranceEvidence)return;
 for(const c of assuranceEvidence.claims.filter(x=>filter==="all"||filter==="reported"&&["SIGNED_REPORT_CHECKED","REPORT_RECONCILED"].includes(x.status)||x.status===filter)){
  const item=el("article",undefined,"assurance-claim"),head=el("div",undefined,"assurance-claim-head");
  head.append(el("strong",c.title),el("span",c.status.replaceAll("_"," "),c.status==="REPLAY_VERIFIED"?"recovery-pass":c.status==="HOLD"?"recovery-hold":"note"));item.append(head,el("p",c.metric,"assurance-metric"),el("p",c.boundary,"note"));root.append(item);
 }
 if(!root.children.length)root.append(el("p","No claims in this category.","note"));
}
$("assurance-filter").addEventListener("change",filterAssurance);
function renderAssurance(r){
 if(r?.mode!=="synthetic-assurance-review"||r.productionAuthority!==false||r.accreditation!==false||!Array.isArray(r.claims)||!Array.isArray(r.blocked))throw Error("invalid assurance review");
 assuranceEvidence=r;put("assurance-replayed",String(r.claims.filter(c=>c.status==="REPLAY_VERIFIED").length));put("assurance-reported",String(r.claims.filter(c=>["SIGNED_REPORT_CHECKED","REPORT_RECONCILED"].includes(c.status)).length));put("assurance-gate",r.claims.find(c=>c.id==="optimization").status.replaceAll("_"," "));
 const blocked=$("assurance-blocked");blocked.replaceChildren();for(const b of r.blocked){const item=el("div",undefined,"skill-row");item.append(el("strong",b),el("b","UNQUALIFIED"));blocked.append(item)}filterAssurance();
}
let decisionEvidence=null;
function decisionRow(title,value,detail){
 const a=el("div",undefined,"skill-row");a.append(el("strong",title),el("span",value),el("b",detail));return a;
}
function selectDecision(){
 if(!decisionEvidence)return;
 const a=decisionEvidence.result.alternatives.find(v=>v.id===$("decision-select").value);if(!a)return;
 const c=$("decision-cone"),ctx=c.getContext("2d"),series=a.series;
 if(ctx){
  const lo=Math.min(0,...series.map(p=>p.p05)),hi=Math.max(1,...series.map(p=>p.p95)),x=i=>48+i/(series.length-1)*(c.width-64),y=v=>c.height-25-(v-lo)/(hi-lo)*(c.height-45);
  ctx.clearRect(0,0,c.width,c.height);ctx.font="12px system-ui";ctx.fillStyle="#a6a7ad";ctx.strokeStyle="#34363b";
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,j=y(v);ctx.beginPath();ctx.moveTo(48,j);ctx.lineTo(c.width-16,j);ctx.stroke();ctx.fillText((v/1000).toFixed(0)+"k",4,j+4)}
  ctx.beginPath();series.forEach((p,i)=>i?ctx.lineTo(x(i),y(p.p95)):ctx.moveTo(x(i),y(p.p95)));for(let i=series.length-1;i>=0;i--)ctx.lineTo(x(i),y(series[i].p05));ctx.closePath();ctx.fillStyle="#ca8a043b";ctx.fill();
  ctx.beginPath();series.forEach((p,i)=>i?ctx.lineTo(x(i),y(p.p50)):ctx.moveTo(x(i),y(p.p50)));ctx.strokeStyle="#e5c476";ctx.lineWidth=2;ctx.stroke();ctx.fillStyle="#a6a7ad";ctx.fillText("MONTH 0",48,c.height-5);ctx.fillText("MONTH "+(series.length-1),c.width-84,c.height-5);
 }
 put("decision-values","P05 / median / P95: "+[a.summary.p05,a.summary.p50,a.summary.p95].map(v=>Math.round(v).toLocaleString("en-US")).join(" / ")+" · paired mean delta: "+Math.round(a.pairedMeanVsReference).toLocaleString("en-US"));
 const regimes=$("decision-regimes");regimes.replaceChildren();for(const g of a.regimes)regimes.append(decisionRow(g.id,g.failureCount+" / "+g.worlds+" breaches","95% interval: "+g.failureInterval95.map(v=>(v*100).toFixed(1)+"%").join(" – ")));
 const objections=$("decision-objections");objections.replaceChildren();for(const o of a.objections)objections.append(decisionRow(o.role,o.code,o.regime??"mandatory gate"));if(!a.objections.length)objections.append(el("p","No unresolved objections under the fixture rubrics. Human review remains required.","note"));
}
$("decision-select").addEventListener("change",selectDecision);
function renderDecision(d){
 if(d?.mode!=="synthetic-decision-lab"||d.productionAuthority!==false||d.result?.worlds!==10000||!Array.isArray(d.result.alternatives)||d.result.alternatives.length!==3)throw Error("invalid decision evidence");
 decisionEvidence=d;put("decision-worlds",String(d.result.worlds));put("decision-evals",String(d.result.alternativeEvaluations));put("decision-candidate",d.result.reviewCandidate??"HOLD");put("decision-timing",d.elapsedMs.toFixed(1)+" ms");put("decision-receipt",d.receipt);
 const select=$("decision-select");select.replaceChildren();for(const a of d.result.alternatives){const o=el("option",a.id);o.value=a.id;select.append(o)}select.value=d.result.reviewCandidate??d.result.alternatives[0].id;selectDecision();
 const sensitivity=$("decision-sensitivity");sensitivity.replaceChildren();for(const s of d.sensitivity)sensitivity.append(decisionRow(s.id,s.reviewCandidate??"No eligible alternative",s.posture));
 const game=$("decision-game");game.replaceChildren(decisionRow("Explicit payoff matrix","Pure equilibria: "+d.gameResult.pure.length,"No private incentives inferred"),decisionRow("Matching pennies","Mixed probabilities "+d.mixedGameResult.mixed.rowFirstProbability+" / "+d.mixedGameResult.mixed.columnFirstProbability,"Hypothetical game"));
 const routes=$("decision-routes");routes.replaceChildren();for(const [i,r] of d.routeChecks.entries())routes.append(decisionRow("Policy case "+(i+1),r.route,r.reason));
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
 put("misses",String(p.execution.misses));put("invalidated",String(p.metrics.invalidations));put("ghost-time",ms(p.timing.direct.p99Ms)+" / "+ms(p.timing.release.p99Ms));put("prep-time",ms(p.timing.precompute.p99Ms));renderCapital(r.capital);renderCanonical(r.canonical,r.transfer);renderApex(r.apex);renderConvergence(r.convergence);renderResilience(r.resilience);renderAssurance(r.review);renderDecision(r.decisionLab);$("cog-report").hidden=false;
 if(window.MavHudContext){try{window.dispatchEvent(new CustomEvent("mav-hud-context",{detail:window.MavHudContext.project(r)}))}catch{window.dispatchEvent(new Event("mav-hud-context-clear"))}}
}
async function refresh(){
 const g=++generation;controller?.abort();clearTimeout(timer);const c=new AbortController();controller=c;const deadline=setTimeout(()=>c.abort(),3000);
 try{const res=await fetch("/api/observatory/v1/cognition",{signal:c.signal,cache:"no-store",credentials:"omit"});if(!res.ok)throw Error("unavailable");const d=await res.json();if(g!==generation)return;if(d?.format!==1||d.mode!=="synthetic-cognition"||d.productionAuthority!==false)throw Error("invalid evidence");
 put("cog-status",d.status);if(d.status==="COMPLETE"){render(d.report);put("cog-detail","Completed local synthetic qualification.");return}
 $("cog-report").hidden=true;window.dispatchEvent(new Event("mav-hud-context-clear"));put("cog-detail",d.status==="DISABLED"?"Launch with --cognitive.":d.status==="RUNNING"?"Evaluating isolated fixture tasks.":"Qualification failed.");if(d.status==="RUNNING")timer=setTimeout(refresh,600);
 }catch{if(g===generation){$("cog-report").hidden=true;window.dispatchEvent(new Event("mav-hud-context-clear"));put("cog-status","EVIDENCE UNAVAILABLE");put("cog-detail","Local report could not be verified.")}}finally{clearTimeout(deadline)}
}
$("cog-refresh").addEventListener("click",refresh);refresh();