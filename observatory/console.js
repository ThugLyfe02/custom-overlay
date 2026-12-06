"use strict";
const $=id=>document.getElementById(id),put=(id,v)=>{$(id).textContent=v},el=(tag,v,cls)=>{const x=document.createElement(tag);if(v!==undefined)x.textContent=v;if(cls)x.className=cls;return x};
const num=x=>Number.isFinite(x)?String(x):"—",ms=x=>Number.isFinite(x)?x.toFixed(3)+" ms":"—";
let paused=false,controller=null,timer=null,generation=0;
let historyController=null,historyGeneration=0,historyReady=false,historyMin=0,historyMax=0,historyResult=null;
function invalidateHistory(message){
 historyGeneration++;historyController?.abort();historyResult=null;
 put("history-status",message);$("history-state").replaceChildren();put("history-head","—");put("history-digest","—");
}
function clearHistory(message){
 historyReady=false;invalidateHistory(message);$("history-sequence").disabled=true;$("history-inspect").disabled=true;
 put("history-selected","—");put("history-bounds","Awaiting current retained bounds");
}
function updateHistoryBounds(integrity){
 const low=integrity.checkpointSequence,high=integrity.sequence;
 if(!Number.isSafeInteger(low)||!Number.isSafeInteger(high)||low<0||high<low)throw Error("invalid historical bounds");
 const range=$("history-sequence"),previous=historyReady?Number(range.value):high;
 const next=Math.min(high,Math.max(low,previous));
 if(historyReady&&previous!==next)invalidateHistory("Selection was evicted. Inspect a retained sequence.");
 historyMin=low;historyMax=high;historyReady=true;range.min=String(low);range.max=String(high);range.value=String(next);range.disabled=false;$("history-inspect").disabled=false;
 put("history-selected",String(next));put("history-bounds","Retained "+low+" – "+high);
 if(historyResult&&(historyResult.sequence<low||historyResult.sequence>high))invalidateHistory("Historical state no longer retained.");
}
async function inspectHistory(){
 if(!historyReady||paused||document.hidden)return;
 const sequence=Number($("history-sequence").value);
 if(!Number.isSafeInteger(sequence)||sequence<historyMin||sequence>historyMax)return;
 invalidateHistory("Verifying retained sequence "+sequence+"…");
 const g=historyGeneration,request=new AbortController();historyController=request;
 const deadline=setTimeout(()=>request.abort(),2500);
 try{
  const r=await fetch("/api/observatory/v1/history/"+sequence,{signal:request.signal,cache:"no-store",credentials:"omit"});
  if(!r.ok)throw Error("historical state unavailable");
  const d=await r.json();
  if(g!==historyGeneration||!historyReady||paused||document.hidden)return;
  if(d?.format!==1||d.mode!=="synthetic-historical"||d.productionAuthority!==false||d.sequence!==sequence||d.state?.sequence!==sequence||!d.state.services||!/^[a-f0-9]{64}$/.test(d.head)||!/^[a-f0-9]{64}$/.test(d.stateHash))throw Error("invalid historical evidence");
  historyResult=d;put("history-status","HISTORICAL • sequence "+sequence+" • recorded observations, not current health");
  const container=$("history-state");container.replaceChildren();
  for(const [name,record] of Object.entries(d.state.services)){
   const cell=el("article",undefined,"history-card");
   cell.append(el("strong",name),el("span",String(record.status).toUpperCase()),el("small",record.sourceVersion?"Source version "+record.sourceVersion:"No observation"),el("small",record.evidence??"No evidence reference"));
   container.append(cell);
  }
  put("history-head",d.head);put("history-digest",d.stateHash);
 }catch{if(g===historyGeneration&&historyReady)invalidateHistory("Historical evidence unavailable; refresh or select a retained state.")}
 finally{clearTimeout(deadline);if(historyController===request)historyController=null}
}
$("history-sequence").addEventListener("input",()=>{put("history-selected",$("history-sequence").value);invalidateHistory("Inspect the selected sequence to verify its state.")});
$("history-inspect").addEventListener("click",inspectHistory);

function clearView(reason){
 window.dispatchEvent(new CustomEvent("mav-hud-clear",{detail:reason}));
 clearHistory(reason);
 for(const id of ["voters","spares","sequence","latency","active","budget","tasks","demo","head","checkpoint","retained","durability"])put(id,"—");
 put("backend","UNKNOWN");put("last-decision","No current decision");$("cells").replaceChildren(el("p",reason,"note"));$("services").replaceChildren(el("p",reason,"note"));
 const r=el("tr"),c=el("td",reason);c.colSpan=5;r.append(c);$("audit").replaceChildren(r);
}
function render(d){
 if(d?.format!==1||d.mode!=="synthetic-local"||d.productionAuthority!==false||!d.health||d.health.productionAuthority!==false||!Array.isArray(d.audit)||!Number.isFinite(d.asOf))throw Error("unsupported evidence");
 const h=d.health;if(!h.ready||!d.projection||!d.integrity){clearView("Kernel unavailable");put("connection","KERNEL UNAVAILABLE");return}
 put("connection","LOCAL KERNEL CONNECTED");put("last-sync","Observed "+new Date(d.asOf).toLocaleTimeString());
 put("voters",num(h.readyVoters));put("spares",num(h.readySpares));put("sequence",num(d.integrity.sequence));put("backend",String(h.backend).toUpperCase());put("active",num(h.activeVoters));put("budget",num(h.ownedCells)+" / "+num(h.maxCells));put("tasks",num(h.backgroundTasks));put("demo",String(d.demoStatus));
 const cells=$("cells");cells.replaceChildren();
 for(let i=0;i<3;i++){const ready=i<h.readyVoters,c=el("div",undefined,"cell"+(ready?" ready":""));c.append(el("span"),el("b",ready?"READY VOTE":"NOT READY"));cells.append(c)}
 for(let i=0;i<2;i++){const ready=i<h.readySpares,c=el("div",undefined,"cell"+(ready?" reserve":""));c.append(el("span"),el("b",ready?"WARM SPARE":"NO SPARE"));cells.append(c)}
 const svc=$("services");svc.replaceChildren();
 for(const [name,x] of Object.entries(d.projection.services)){
  const r=el("div",undefined,"service"),status=String(x.displayStatus).toUpperCase(),tone=x.freshness==="fresh"&&["available","degraded","unavailable"].includes(x.displayStatus)?"fresh-"+x.displayStatus:"unknown";
  r.dataset.hudService=name;r.tabIndex=0;r.setAttribute("aria-label",name+" evidence; focus to inspect when HUD is open");
  r.append(el("strong",name),el("span",status,tone),el("span",String(x.freshness).toUpperCase()));svc.append(r)
 }
 const last=[...d.audit].reverse().find(x=>x.type==="decision");put("latency",ms(last?.decisionMs));put("last-decision",last?String(last.status):"No recorded decision");
 const audit=$("audit");audit.replaceChildren();
 for(const x of [...d.audit].reverse()){const tr=el("tr");for(const value of [num(x.auditSequence??x.sequence),String(x.type),num(x.attempt),String(x.status??x.reason??(x.type==="vote"?(x.accepted?"verified":"rejected"):"—")),ms(x.decisionMs??x.activationMs??x.elapsedMs)])tr.append(el("td",value));audit.append(tr)}
 if(!d.audit.length){const r=el("tr"),c=el("td","No recorded runtime events.");c.colSpan=5;r.append(c);audit.append(r)}
 put("head",String(d.integrity.head));put("checkpoint",num(d.integrity.checkpointSequence));put("retained",num(d.integrity.retainedRecords));put("durability",String(h.durability));updateHistoryBounds(d.integrity);
 window.dispatchEvent(new CustomEvent("mav-hud-evidence",{detail:d}));
}
async function refresh(){
 if(paused||document.hidden)return;const g=++generation;controller=new AbortController();const deadline=setTimeout(()=>controller.abort(),2500);
 try{const r=await fetch("/api/observatory/v1",{signal:controller.signal,cache:"no-store",credentials:"omit"});if(!r.ok)throw Error("unavailable");const d=await r.json();if(g===generation&&!paused&&!document.hidden)render(d)}
 catch{if(g===generation&&!paused&&!document.hidden){put("connection","CONNECTION LOST");put("last-sync","No current evidence");clearView("Local evidence unavailable")}}
 finally{clearTimeout(deadline);if(g===generation&&!paused&&!document.hidden)timer=setTimeout(refresh,600)}
}
function stop(){generation++;controller?.abort();clearTimeout(timer)}
$("pause").addEventListener("click",()=>{paused=!paused;stop();put("pause",paused?"Resume updates":"Pause updates");if(paused){put("connection","PAUSED");put("last-sync","No current evidence");clearView("Updates paused")}else refresh()});
document.addEventListener("visibilitychange",()=>{stop();clearHistory("Updates inactive");if(!document.hidden&&!paused){clearView("Refreshing evidence");refresh()}});
if(location.protocol==="file:"){put("connection","LOCAL SERVER REQUIRED");put("last-sync","Run node observatory/server.js --demo");clearView("Open the loopback Observatory server");$("pause").disabled=true}else refresh();
