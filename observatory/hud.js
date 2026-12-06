"use strict";
(function(){
 const $=id=>document.getElementById(id),put=(id,v)=>{$(id).textContent=v},el=(tag,v,cls)=>{const n=document.createElement(tag);if(v!==undefined)n.textContent=v;if(cls)n.className=cls;return n};
 const standalone=location.pathname.startsWith("/cognition/"),model=window.MavHudModel, shell=$("hud-shell"),dialog=$("hud-canvas"),launch=$("hud-launch"),services=$("hud-service");
 let evidence=null,contexts=new Map(),pollTimer=null,pollGeneration=0,pollAbort=null,selected="",tab="xray",gpu=null,diffController=null,diffGeneration=0,rsiGeneration=0,worker=null,job=0,deadline=null,recognition=null,voiceDeadline=null,voiceGeneration=0,branches=[],journal=[],current=null,currentIndex=-1,draft=null,dragToken=null;
 const pct=n=>(n*100).toFixed(1)+"%",money=n=>Math.round(n).toLocaleString("en-US"),row=(title,value,detail)=>{const d=el("div",undefined,"hud-result-row");d.append(el("small",title),el("strong",value));if(detail)d.append(el("small",detail));return d};
 for(const name of model.SERVICES){const o=el("option",name);o.value=name;services.append(o)}
 function selectTab(next){tab=next;for(const b of shell.querySelectorAll("[data-hud-tab]")){const active=b.dataset.hudTab===next;b.setAttribute("aria-pressed",String(active));$("hud-"+b.dataset.hudTab).hidden=!active}if(next==="telemetry"){renderGraph();readRsi()}}
 function inspect(name){
  if(!model.SERVICES.includes(name)&&!contexts.has(name))return;selected=name;services.value=name;renderXray();
 }
 function renderXray(){
  const root=$("hud-xray-data");root.replaceChildren();$("hud-inspect-history").disabled=!evidence||contexts.has(selected);
  if(contexts.has(selected)){const c=contexts.get(selected);root.append(row("Historical qualification",c.label,"No current health or operational authority"));for(const [label,value] of c.rows)root.append(row(label,value));return}
  if(!evidence||!selected){root.append(el("p","No registered evidence selected.","note"));return}
  const x=evidence.projection.services[selected];if(!x)return;
  root.append(row(selected,String(x.displayStatus).toUpperCase(),"Freshness: "+x.freshness),row("Observed status",String(x.status),"Version "+x.sourceVersion+" · sequence "+evidence.integrity.sequence),row("Evidence reference",x.evidence??"No observation"),row("Verified chain tip",evidence.integrity.head),row("Interpretation",x.freshness!=="fresh"?"ABSTAIN — not current":x.displayStatus==="available"?"Observation only — not authorization":"Review degraded or unavailable observation","Synthetic source; no independent commercial evidence."));
 }
 function clearDiff(reason){diffGeneration++;diffController?.abort();$("hud-diff-results").replaceChildren();put("hud-diff-status",reason)}
 function bounds(){
  const a=$("hud-from"),b=$("hud-to");if(!evidence){a.disabled=b.disabled=$("hud-diff").disabled=true;put("hud-from-label","—");put("hud-to-label","—");clearDiff("No current retained bounds.");return}
  const low=evidence.integrity.checkpointSequence,high=evidence.integrity.sequence,first=a.disabled,oldA=Number(a.value),oldB=Number(b.value);
  a.min=b.min=String(low);a.max=b.max=String(high);a.value=String(first?low:Math.max(low,Math.min(high,oldA)));b.value=String(first?high:Math.max(Number(a.value),Math.min(high,oldB)));a.disabled=b.disabled=$("hud-diff").disabled=false;put("hud-from-label",a.value);put("hud-to-label",b.value);
  if(!first&&(oldA!==Number(a.value)||oldB!==Number(b.value)))clearDiff("Retained range changed; verify again.");
 }
 async function compare(){
  if(!evidence||shell.hidden)return;const from=Number($("hud-from").value),to=Number($("hud-to").value);
  clearDiff("Verifying retained states…");const g=diffGeneration,c=new AbortController();diffController=c;const timeout=setTimeout(()=>c.abort(),2500);
  try{const r=await fetch("/api/observatory/v1/diff/"+from+"/"+to,{signal:c.signal,cache:"no-store",credentials:"omit"});if(!r.ok)throw Error("unavailable");const v=await r.json();if(g!==diffGeneration||!evidence||shell.hidden)return;
   if(v.mode!=="synthetic-historical-diff"||v.productionAuthority!==false||v.from!==from||v.to!==to||!Array.isArray(v.changes)||v.changes.length!==8||!/^([a-f0-9]{64})$/.test(v.fromHash)||!/^([a-f0-9]{64})$/.test(v.toHash)||from<evidence.integrity.checkpointSequence)throw Error("invalid diff");
   const root=$("hud-diff-results"),changed=v.changes.filter(x=>x.changed);put("hud-diff-status","HISTORICAL · "+changed.length+" changed services · "+from+" → "+to);for(const x of changed)root.append(row(x.service,x.before.status.toUpperCase()+" → "+x.after.status.toUpperCase(),"Version "+x.before.version+" → "+x.after.version));root.append(row("From state hash",v.fromHash),row("To state hash",v.toHash));
  }catch{if(g===diffGeneration)clearDiff("Historical comparison unavailable.")}finally{clearTimeout(timeout);if(diffController===c)diffController=null}
 }
 function renderGraph(){
  const root=$("hud-events");root.replaceChildren();
  if(!evidence){$("hud-gpu").hidden=true;$("hud-fallback").hidden=false;put("hud-graph-count","No current evidence");put("hud-graph-status","STANDBY");return}
  const v=model.graph(evidence);if(!gpu)gpu=window.MavHudGpu.create($("hud-gpu"));const ok=gpu.draw(v);$("hud-gpu").hidden=!ok;$("hud-fallback").hidden=ok;
  put("hud-graph-status",ok?"WEBGL · fixed topology (hardware availability not asserted)":"TEXT FALLBACK · aggregate topology");put("hud-graph-count",v.voters+" ready voters · "+v.reserves+" warm reserves · "+v.faults+" faults / "+v.repairs+" replenishments in retained audit");
  for(const e of v.events.slice().reverse())root.append(row("#"+e.auditSequence+" "+e.type,String(e.status),"Attempt "+(e.attempt??"—")));
 }
 async function readRsi(){
  const g=++rsiGeneration;put("hud-rsi","Checking local qualification…");
  try{const r=await fetch("/api/observatory/v1/cognition",{signal:AbortSignal.timeout(2000),cache:"no-store",credentials:"omit"});if(!r.ok)throw Error("unavailable");const d=await r.json();if(g!==rsiGeneration||shell.hidden||tab!=="telemetry")return;const n=d.report?.neshama;
   put("hud-rsi",d.status==="COMPLETE"&&d.productionAuthority===false&&n?"QUALIFICATION · "+n.evaluation.graded+" graded tasks · "+n.reports.filter(x=>x.eligibleForHumanReview).length+" review-eligible skill(s). Not live agent thoughts.":"Cognitive qualification: "+d.status);
  }catch{if(g===rsiGeneration)put("hud-rsi","Qualification unavailable.")}
 }
 function clear(reason){evidence=null;services.disabled=contexts.size===0;put("hud-status",reason);put("hud-launch-state","STANDBY");rsiGeneration++;put("hud-rsi","No current qualification connection.");renderXray();bounds();if(tab==="telemetry")renderGraph()}
 window.addEventListener("mav-hud-context",e=>{
  contexts=new Map(e.detail.map(x=>[x.id,x]));for(const option of Array.from(services.options))if(option.value.startsWith("context-"))option.remove();for(const c of contexts.values()){const o=el("option",c.label);o.value=c.id;services.append(o)}services.disabled=!evidence&&!contexts.size;if(!contexts.has(selected)&&selected.startsWith("context-"))selected="";services.value=selected;renderXray();
 });
 window.addEventListener("mav-hud-select-context",e=>{const name=e.detail?.id;if(!contexts.has(name))return;if(shell.hidden){if(!e.detail.open)return;open()}selectTab("xray");inspect(name)});
 window.addEventListener("mav-hud-context-clear",()=>{contexts.clear();for(const o of Array.from(services.options))if(o.value.startsWith("context-"))o.remove();if(selected.startsWith("context-"))selected="";services.value=selected;services.disabled=!evidence;renderXray()});
 window.addEventListener("mav-hud-evidence",e=>{const d=e.detail;if(d?.productionAuthority!==false||!d.integrity||!d.projection?.services)return; evidence=d;services.disabled=false;put("hud-launch-state","LOCAL");put("hud-status","LOCAL EVIDENCE · SEQ "+d.integrity.sequence);if(!shell.hidden){bounds();renderXray();if(tab==="telemetry")renderGraph()}});
 window.addEventListener("mav-hud-clear",e=>clear(String(e.detail)));document.addEventListener("visibilitychange",()=>{if(document.hidden){stopPoll();clear("Evidence suspended");stopVoice();cancelSimulation()}else if(standalone&&!shell.hidden)poll()});
 function stopPoll(){pollGeneration++;pollAbort?.abort();clearTimeout(pollTimer)}
 async function poll(){if(!standalone||shell.hidden||document.hidden)return;const g=++pollGeneration,c=new AbortController();pollAbort=c;const deadline=setTimeout(()=>c.abort(),2500);try{const res=await fetch("/api/observatory/v1",{signal:c.signal,cache:"no-store",credentials:"omit"});if(!res.ok)throw Error("unavailable");const d=await res.json();if(g!==pollGeneration)return;if(d.productionAuthority!==false||!d.health?.ready||!d.integrity||!d.projection)throw Error("unavailable");window.dispatchEvent(new CustomEvent("mav-hud-evidence",{detail:d}))}catch{if(g===pollGeneration)clear("No current kernel evidence")}finally{clearTimeout(deadline);if(g===pollGeneration&&!shell.hidden&&!document.hidden)pollTimer=setTimeout(poll,1000)}}
 function open(){shell.hidden=false;launch.setAttribute("aria-expanded","true");bounds();renderXray();selectTab(tab);if(standalone)poll();$("hud-close").focus()}
 function close(){stopPoll();if(standalone)clear("Current kernel evidence disconnected");shell.hidden=true;launch.setAttribute("aria-expanded","false");clearDiff("HUD closed.");rsiGeneration++;launch.focus()}
 launch.addEventListener("click",()=>shell.hidden?open():close());$("hud-close").addEventListener("click",close);
 shell.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();close()}});
 for(const b of shell.querySelectorAll("[data-hud-tab]"))b.addEventListener("click",()=>selectTab(b.dataset.hudTab));
 services.addEventListener("change",()=>inspect(services.value));
 function registered(element){
  const c=element?.closest?.("#cog-report [data-hud-context]"),n=element?.closest?.("#services [data-hud-service]");
  if(c&&contexts.has(c.dataset.hudContext))return c.dataset.hudContext;
  if(n&&evidence)return n.dataset.hudService;
  return null;
 }
 // A keyboard-focused registered surface has priority over incidental
 // pointer-enter events produced by scrolling it into view.
 function target(e){
  if(shell.hidden||tab!=="xray")return;
  const name=registered(e.target);if(!name)return;
  if(e.type==="pointerover"&&registered(document.activeElement))return;
  inspect(name);
 }
 document.addEventListener("pointerover",target);
 document.addEventListener("focus",target,true);
 document.addEventListener("focusin",target);
 document.addEventListener("click",target);
 $("hud-inspect-history").addEventListener("click",()=>{selectTab("timeline");compare()});
 for(const id of ["hud-from","hud-to"])$(id).addEventListener("input",()=>{const a=$("hud-from"),b=$("hud-to");if(Number(a.value)>Number(b.value)){if(id==="hud-from")b.value=a.value;else a.value=b.value}put("hud-from-label",a.value);put("hud-to-label",b.value);clearDiff("Verify selected range.")});$("hud-diff").addEventListener("click",compare);$("hud-gpu").addEventListener("hud-graph-lost",()=>{if(evidence)renderGraph()});
 function cancelSimulation(){job++;worker?.terminate();worker=null;clearTimeout(deadline);$("hud-run").disabled=false}
 function stopVoice(){clearTimeout(voiceDeadline);voiceGeneration++;try{recognition?.abort()}catch{}recognition=null;$("hud-voice").disabled=false}
 function draw(result){
  const c=$("hud-chart"),ctx=c.getContext("2d");if(!ctx)return;const a=result.baseline.series,b=result.candidate.series,w=c.width,h=c.height,max=Math.max(...a.map(x=>x.p95),...b.map(x=>x.p95),1),xx=i=>42+i/(b.length-1)*(w-58),yy=v=>h-28-v/max*(h-46);ctx.clearRect(0,0,w,h);
  ctx.font="11px system-ui";ctx.fillStyle="#a3a7b0";ctx.strokeStyle="#30343a";
  for(let i=0;i<=4;i++){const y=yy(max*i/4);ctx.beginPath();ctx.moveTo(42,y);ctx.lineTo(w-16,y);ctx.stroke();ctx.fillText(Math.round(max*i/4000)+"k",4,y+4)}
  ctx.beginPath();b.forEach((v,i)=>i?ctx.lineTo(xx(i),yy(v.p95)):ctx.moveTo(xx(i),yy(v.p95)));for(let i=b.length-1;i>=0;i--)ctx.lineTo(xx(i),yy(b[i].p05));ctx.closePath();ctx.fillStyle="#d9ad5528";ctx.fill();
  for(const [series,color] of [[a,"#a3a7b0"],[b,"#d9ad55"]]){ctx.beginPath();series.forEach((v,i)=>i?ctx.lineTo(xx(i),yy(v.p50)):ctx.moveTo(xx(i),yy(v.p50)));ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke()}
 }
 function renderBranch(index){current=branches[index]??null;if(!current)return;currentIndex=index;$("hud-sim-result").hidden=false;const a=current.baseline.summary,b=current.candidate.summary;draw(current);
  const root=$("hud-sim-values");root.replaceChildren(row("Median · reference → candidate",money(a.p50)+" → "+money(b.p50)),row("Candidate percentile band",money(b.p05)+" – "+money(b.p95)),row("Candidate modeled loss frequency",pct(b.lossFrequency),b.paths+" seeded paths"));
  const assumptions=$("hud-assumptions");assumptions.replaceChildren(row("Scenario assumptions",current.candidate.name.toUpperCase(),"Shock "+(current.candidate.input.shockBps/100).toFixed(1)+"% · probability "+(current.candidate.input.probabilityBps/100).toFixed(1)+"% per period"),row("Seed / horizon",String(current.candidate.input.seed)+" / "+current.candidate.input.periods+" periods","Initial hypothetical value "+money(current.candidate.input.initial)));const findings=$("hud-challenges");findings.replaceChildren();for(const f of current.findings)findings.append(row(f.domain,f.finding,f.value===null?"Review required":f.value.toFixed(2)));
  const seal=journal[index];put("hud-branch-status","Branch "+(index+1)+" / "+branches.length+" · "+current.candidate.name+" · local draft only");put("hud-branch-digest",seal.hash);put("hud-branch-parent",seal.parent===null?"Reference root":"Branch "+seal.parent);const range=$("hud-branch-range");range.max=String(branches.length);range.value=String(index+1);put("hud-branch-position",String(index+1));const parent=seal.parent===null?null:journal[seal.parent-1];if(parent){const d=model.branchDiff(parent.artifact,seal.artifact);put("hud-branch-delta","From parent: median "+money(d.median)+" · P05 "+money(d.p05)+" · loss frequency "+d.lossPercentagePoints.toFixed(2)+" pp")}else put("hud-branch-delta","Reference root: no preceding local branch.");put("hud-draft-title",current.candidate.name.toUpperCase()+" SCENARIO");$("hud-branch").value=String(index);
 }
 function run(){
  const scenario=model.parseCommand($("hud-command").value);cancelSimulation();if(!scenario){put("hud-simulation-status","Unsupported command. Try stress test or severe stress.");return}
  if(branches.length>=8){put("hud-simulation-status","Session branch limit reached. Close canvas to reset.");return}
  const id=job,parent=currentIndex<0?null:currentIndex+1;const progress=$("hud-compute-trace");progress.replaceChildren();put("hud-simulation-status","Running 4,096-path local preview…");$("hud-run").disabled=true;
  try{worker=new Worker("/hud/worker.js");deadline=setTimeout(()=>{cancelSimulation();put("hud-simulation-status","Simulation deadline; no new result.")},5000);
   worker.onmessage=async e=>{const v=e.data;if(id!==job||!dialog.open)return;if(v.id===id&&v.productionAuthority===false&&["REFERENCE_COMPUTED","CANDIDATE_COMPUTED"].includes(v.stage)&&v.paths===4096){progress.append(row(v.stage.replaceAll("_"," "),v.paths+" paths"));return}if(v.id!==id||v.error||v.productionAuthority!==false||v.candidate?.name!==scenario||v.baseline?.name!=="base"){cancelSimulation();put("hud-simulation-status","Simulation unavailable.");return}
    try{
     const seal=await model.appendBranch(journal,v,parent);
     if(id!==job||!dialog.open)return;
     await model.verifyJournal([...journal,seal]);
     if(id!==job||!dialog.open)return;
     journal.push(seal);progress.append(row("BRANCH VERIFIED","Local SHA-256 link verified"));
    }catch{if(id===job){cancelSimulation();put("hud-simulation-status","Branch integrity verification failed.")}return}
    cancelSimulation();branches.push(v);const option=el("option","Branch "+branches.length+" / "+scenario);option.value=String(branches.length-1);$("hud-branch").append(option);renderBranch(branches.length-1);put("hud-simulation-status","PREVIEW COMPLETE · deterministic synthetic assumptions")};
   worker.onerror=()=>{if(id===job){cancelSimulation();put("hud-simulation-status","Simulation unavailable.")}};worker.postMessage({id,scenario});
  }catch{cancelSimulation();put("hud-simulation-status","Local worker unavailable.")}
 }
 async function voice(){
  stopVoice();const generation=voiceGeneration,Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition||typeof Recognition.available!=="function"){put("hud-simulation-status","On-device speech unavailable. Type a command.");return}
  $("hud-voice").disabled=true;
  try{const r=new Recognition();if(!("processLocally" in r)||await Recognition.available({langs:["en-US"],processLocally:true})!=="available")throw Error("local unavailable");if(generation!==voiceGeneration||!dialog.open)return;
   r.processLocally=true;r.lang="en-US";r.continuous=false;r.interimResults=false;recognition=r;
   r.onresult=e=>{if(generation!==voiceGeneration||!dialog.open)return;$("hud-command").value=String(e.results[0][0].transcript).slice(0,240);put("hud-simulation-status","Transcript ready. Confirm with Run preview.")};
   r.onerror=()=>{if(generation===voiceGeneration)put("hud-simulation-status","Local speech unavailable; type a command.")};r.onend=()=>{if(generation===voiceGeneration){clearTimeout(voiceDeadline);recognition=null;$("hud-voice").disabled=false}};r.start();voiceDeadline=setTimeout(()=>{if(generation===voiceGeneration){stopVoice();put("hud-simulation-status","Local listening window ended. Type or retry.")}},12000);put("hud-simulation-status","Listening on-device · no automatic execution.");
  }catch{if(generation===voiceGeneration){stopVoice();put("hud-simulation-status","On-device speech unavailable. Type a command.")}}
 }
 async function replayImport(){
  cancelSimulation();const id=job,file=$("hud-import").files?.[0];if(!file)return;
  if(file.size<1||file.size>512*1024){put("hud-import-status","Draft exceeds local file budget.");return}
  put("hud-import-status","Verifying local draft…");$("hud-run").disabled=true;
  try{const text=await file.text();if(id!==job||!dialog.open)return;const imported=JSON.parse(text);worker=new Worker("/hud/worker.js");deadline=setTimeout(()=>{cancelSimulation();put("hud-import-status","Replay deadline exceeded.")},8000);
   worker.onmessage=e=>{if(id!==job||!dialog.open)return;const v=e.data;if(v.id!==id||v.productionAuthority!==false||v.replay?.verified!==true){cancelSimulation();put("hud-import-status","Draft rejected.");return}cancelSimulation();put("hud-import-status","VERIFIED · "+v.replay.branches+" branch(es) · "+v.replay.scenario+" · "+v.replay.head)};
   worker.onerror=()=>{if(id===job){cancelSimulation();put("hud-import-status","Draft rejected.")}};worker.postMessage({id,mode:"verify-draft",draft:imported});
  }catch{if(id===job){cancelSimulation();put("hud-import-status","Draft rejected.")}}
 }
 function add(){if(!current||!journal[currentIndex])return;draft=structuredClone({selected:journal[currentIndex].hash,sequence:currentIndex+1,journal:journal.slice(0,currentIndex+1)});put("hud-drop-status","Draft added · "+current.candidate.name+" · digest bound · no Mav writes.");$("hud-export").disabled=false}
 $("hud-canvas-open").addEventListener("click",()=>dialog.showModal());$("hud-canvas-close").addEventListener("click",()=>dialog.close());
 dialog.addEventListener("close",()=>{cancelSimulation();stopVoice();branches=[];journal=[];current=null;currentIndex=-1;draft=null;dragToken=null;$("hud-branch").replaceChildren();$("hud-sim-result").hidden=true;$("hud-export").disabled=true;put("hud-drop-status","Empty · no Mav writes.");put("hud-simulation-status","Awaiting explicit command.");$("hud-command").value="";$("hud-import").value="";$("hud-compute-trace").replaceChildren();put("hud-import-status","No local draft selected.")});
 $("hud-import").addEventListener("change",replayImport);$("hud-run").addEventListener("click",run);$("hud-voice").addEventListener("click",voice);$("hud-branch").addEventListener("change",()=>renderBranch(Number($("hud-branch").value)));$("hud-branch-range").addEventListener("input",()=>renderBranch(Number($("hud-branch-range").value)-1));$("hud-add").addEventListener("click",add);
 $("hud-draft-card").addEventListener("dragstart",e=>{if(!current)return;dragToken=String(current.id);e.dataTransfer.setData("text/plain",dragToken);e.dataTransfer.effectAllowed="copy"});$("hud-draft-card").addEventListener("dragend",()=>{dragToken=null});$("hud-drop").addEventListener("dragover",e=>{if(dragToken!==null)e.preventDefault()});$("hud-drop").addEventListener("drop",e=>{e.preventDefault();if(dragToken!==null&&e.dataTransfer.getData("text/plain")===dragToken)add();dragToken=null});
 $("hud-export").addEventListener("click",()=>{if(!draft)return;const url=URL.createObjectURL(new Blob([JSON.stringify({format:1,mode:"synthetic-local-draft",productionAuthority:false,selected:draft.selected,sequence:draft.sequence,journal:draft.journal},null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download="mav-synthetic-scenario.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
})();
