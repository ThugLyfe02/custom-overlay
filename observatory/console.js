"use strict";
const $=id=>document.getElementById(id),put=(id,v)=>{$(id).textContent=v},el=(tag,v,cls)=>{const x=document.createElement(tag);if(v!==undefined)x.textContent=v;if(cls)x.className=cls;return x};
const num=x=>Number.isFinite(x)?String(x):"—",ms=x=>Number.isFinite(x)?x.toFixed(3)+" ms":"—";
let paused=false,controller=null,timer=null,generation=0;
function clearView(reason){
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
  r.append(el("strong",name),el("span",status,tone),el("span",String(x.freshness).toUpperCase()));svc.append(r)
 }
 const last=[...d.audit].reverse().find(x=>x.type==="decision");put("latency",ms(last?.decisionMs));put("last-decision",last?String(last.status):"No recorded decision");
 const audit=$("audit");audit.replaceChildren();
 for(const x of [...d.audit].reverse()){const tr=el("tr");for(const value of [num(x.sequence),String(x.type),num(x.attempt),String(x.status??x.reason??(x.type==="vote"?(x.accepted?"verified":"rejected"):"—")),ms(x.decisionMs??x.activationMs??x.elapsedMs)])tr.append(el("td",value));audit.append(tr)}
 if(!d.audit.length){const r=el("tr"),c=el("td","No recorded runtime events.");c.colSpan=5;r.append(c);audit.append(r)}
 put("head",String(d.integrity.head));put("checkpoint",num(d.integrity.checkpointSequence));put("retained",num(d.integrity.retainedRecords));put("durability",String(h.durability));
}
async function refresh(){
 if(paused||document.hidden)return;const g=++generation;controller=new AbortController();const deadline=setTimeout(()=>controller.abort(),2500);
 try{const r=await fetch("/api/observatory/v1",{signal:controller.signal,cache:"no-store",credentials:"omit"});if(!r.ok)throw Error("unavailable");const d=await r.json();if(g===generation&&!paused&&!document.hidden)render(d)}
 catch{if(g===generation&&!paused&&!document.hidden){put("connection","CONNECTION LOST");put("last-sync","No current evidence");clearView("Local evidence unavailable")}}
 finally{clearTimeout(deadline);if(g===generation&&!paused&&!document.hidden)timer=setTimeout(refresh,600)}
}
function stop(){generation++;controller?.abort();clearTimeout(timer)}
$("pause").addEventListener("click",()=>{paused=!paused;stop();put("pause",paused?"Resume updates":"Pause updates");if(paused){put("connection","PAUSED");put("last-sync","No current evidence");clearView("Updates paused")}else refresh()});
document.addEventListener("visibilitychange",()=>{stop();if(!document.hidden&&!paused){clearView("Refreshing evidence");refresh()}});
if(location.protocol==="file:"){put("connection","LOCAL SERVER REQUIRED");put("last-sync","Run node observatory/server.js --demo");clearView("Open the loopback Observatory server");$("pause").disabled=true}else refresh();
