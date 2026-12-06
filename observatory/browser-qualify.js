"use strict";
const {spawn}=require("node:child_process"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),{setTimeout:delay}=require("node:timers/promises");
const {start}=require("./server");
async function until(fn,label,ms=10000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const value=await fn();if(value)return value}catch(e){last=e}await delay(50)}throw Error("Timed out: "+label+(last?": "+last.message:""))}
async function boundedFetch(url){return fetch(url,{signal:AbortSignal.timeout(1500)})}
class CDP{
 constructor(ws){this.ws=ws;this.id=0;this.pending=new Map();this.exceptions=[];ws.addEventListener("message",e=>{let m;try{m=JSON.parse(e.data)}catch{return}if(m.id){const p=this.pending.get(m.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}else if(m.method==="Runtime.exceptionThrown")this.exceptions.push(m.params?.exceptionDetails?.text??"Runtime exception")});ws.addEventListener("close",()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error("CDP disconnected"))}this.pending.clear()})}
 call(method,params={}){return new Promise((resolve,reject)=>{const id=++this.id,timer=setTimeout(()=>{this.pending.delete(id);reject(Error("CDP timeout "+method))},5000);this.pending.set(id,{resolve,reject,timer});try{this.ws.send(JSON.stringify({id,method,params}))}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e)}})}
 async evaluate(expression){const r=await this.call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error("Browser evaluation failed");return r.result.value}
}
async function main(){
 const binary=process.env.CHROME_BIN;if(!binary)throw Error("CHROME_BIN must point to the installed CI Chromium/Chrome");
 let profile,app,child,ws,exit,chromeLog="";
 const stopChrome=async()=>{if(child?.pid){const group=-child.pid,signal=s=>{try{process.kill(group,s)}catch(e){if(e.code!=="ESRCH")throw e}};signal("SIGTERM");await Promise.race([exit,delay(2000)]);signal("SIGKILL");if(child.exitCode===null&&child.signalCode===null)await Promise.race([exit,delay(2000)]);if(child.exitCode===null&&child.signalCode===null)throw Error("browser termination not confirmed")}if(profile)fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});child=null;profile=null};
 try{
  app=await start({port:0,backend:"thread",cognitive:true});
  let port=null;
  // Retry startup only, never browser assertions. Each attempt owns its own profile/group.
  for(let attempt=1;attempt<=2;attempt++){
   profile=fs.mkdtempSync(path.join(os.tmpdir(),"aegis-browser-"));chromeLog="";
   child=spawn(binary,["--headless=new","--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage","--disable-background-networking","--disable-extensions","--no-first-run","--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:["ignore","ignore","pipe"],detached:true});
   child.stderr.on("data",b=>{chromeLog=(chromeLog+b.toString()).slice(-8192)});
   exit=new Promise(resolve=>{child.once("exit",resolve);child.once("error",resolve)});
   try{port=await until(()=>{if(child.exitCode!==null||child.signalCode!==null)throw Error("Chrome exited");const lines=fs.readFileSync(path.join(profile,"DevToolsActivePort"),"utf8").split("\n");return /^[0-9]+$/.test(lines[0])?Number(lines[0]):null},"Chrome debugging port",20000);break}
   catch(e){console.error("Chrome startup attempt "+attempt+" failed: "+e.message+"\n"+chromeLog);await stopChrome();if(attempt===2)throw e}
  }
  const target=await until(async()=>{const r=await boundedFetch("http://127.0.0.1:"+port+"/json/list");return (await r.json()).find(t=>t.type==="page"&&t.webSocketDebuggerUrl)},"Chrome page");
  const debuggerUrl=new URL(target.webSocketDebuggerUrl);assert.equal(debuggerUrl.protocol,"ws:");assert.equal(debuggerUrl.hostname,"127.0.0.1");assert.equal(Number(debuggerUrl.port),port);
  ws=new WebSocket(debuggerUrl.href);await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error("CDP connection timeout")),5000);ws.addEventListener("open",()=>{clearTimeout(t);resolve()},{once:true});ws.addEventListener("error",()=>{clearTimeout(t);reject(Error("CDP connection failed"))},{once:true})});
  const c=new CDP(ws);await c.call("Runtime.enable");await c.call("Page.enable");
  await c.call("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  // Create current synthetic observations only after Chrome startup. The runtime
  // retains its actual 10-second freshness window, independent of startup time.
  for(let i=1;i<=3;i++){const r=await app.runtime.observe({type:"observe",service:"MAPS",sourceVersion:i,observedAt:Date.now(),status:i===1?"degraded":"available",evidence:"synthetic:browser-"+i});assert.equal(r.status,"COMMITTED");await app.runtime.drain()}
  await c.call("Page.navigate",{url:app.origin+"/observatory/"});
  await until(()=>c.evaluate('document.getElementById("connection")?.textContent==="LOCAL KERNEL CONNECTED"&&document.getElementById("sequence")?.textContent==="3"'),"live observation");
  assert.equal(await c.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  // Real overlay interaction on the same underlying Observatory page.
  assert.equal(await c.evaluate('document.getElementById("hud-shell").hidden'),true);
  await c.evaluate('document.getElementById("hud-launch").click()');
  await c.evaluate('document.querySelector("#services [data-hud-service=MAPS]").dispatchEvent(new PointerEvent("pointerover",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("hud-xray-data").textContent.includes("synthetic:browser-3")'));
  assert.ok(await c.evaluate('document.getElementById("hud-xray-data").textContent.includes("Observation only")'));
  await c.evaluate('document.querySelector("[data-hud-tab=telemetry]").click()');
  assert.ok(await c.evaluate('document.getElementById("hud-graph-count").textContent.includes("ready voters")'));
  assert.ok(await c.evaluate('document.getElementById("hud-graph-status").textContent.includes("WEBGL")||document.getElementById("hud-graph-status").textContent.includes("FALLBACK")'));
  const hudRenderer=await c.evaluate('document.getElementById("hud-graph-status").textContent');
  console.error("HUD RENDERER: "+hudRenderer+" (CI software path only)");
  fs.writeFileSync("hud-telemetry.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.querySelector("[data-hud-tab=timeline]").click();document.getElementById("hud-from").value="1";document.getElementById("hud-from").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("hud-to").value="3";document.getElementById("hud-to").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("hud-diff").click()');
  await until(()=>c.evaluate('document.getElementById("hud-diff-status").textContent.includes("1 changed services")'),"HUD historical diff");
  assert.ok(await c.evaluate('document.getElementById("hud-diff-results").textContent.includes("DEGRADED → AVAILABLE")'));
  assert.equal(await c.evaluate('document.getElementById("sequence").textContent'),"3");
  await c.evaluate('document.getElementById("hud-canvas-open").click();document.getElementById("hud-command").value="send email";document.getElementById("hud-run").click()');
  assert.ok(await c.evaluate('document.getElementById("hud-simulation-status").textContent.includes("Unsupported command")'));
  await c.evaluate('document.getElementById("hud-command").value="stress test";document.getElementById("hud-run").click()');
  await until(()=>c.evaluate('document.getElementById("hud-simulation-status").textContent.includes("PREVIEW COMPLETE")'),"HUD worker simulation");
  assert.ok(await c.evaluate('document.getElementById("hud-sim-values").textContent.includes("4,096")||document.getElementById("hud-sim-values").textContent.includes("4096")'));
  assert.equal(await c.evaluate('document.getElementById("hud-branch").options.length'),1);
  await c.evaluate('document.getElementById("hud-add").click()');
  assert.equal(await c.evaluate('document.getElementById("hud-export").disabled'),false);
  assert.equal(await c.evaluate('document.getElementById("hud-compute-trace").children.length'),3);
  // Capture the exact Blob produced by the actual export handler, without
  // depending on a platform-specific browser download folder.
  const draft=await c.evaluate('(async()=>{const original=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;let bytes;try{URL.createObjectURL=b=>{bytes=b.text();return original.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};document.getElementById("hud-export").click();return await bytes}finally{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=click}})()');
  assert.equal(JSON.parse(draft).mode,"synthetic-local-draft");fs.writeFileSync("hud-draft.json",draft);
  await c.evaluate('(()=>{const file=new File([' + JSON.stringify(draft) + '], "draft.json",{type:"application/json"}),dt=new DataTransfer();dt.items.add(file);const input=document.getElementById("hud-import");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await until(()=>c.evaluate('document.getElementById("hud-import-status").textContent.startsWith("VERIFIED")'),"HUD portable draft replay");
  await c.evaluate('document.getElementById("hud-command").value="severe stress";document.getElementById("hud-run").click()');
  await until(()=>c.evaluate('document.getElementById("hud-branch").options.length===2'),"HUD counterfactual branch");
  await c.evaluate('document.getElementById("hud-branch").value="0";document.getElementById("hud-branch").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("hud-branch-status").textContent.includes("adverse")'));
  assert.ok(await c.evaluate('/^[a-f0-9]{64}$/.test(document.getElementById("hud-branch-digest").textContent)'));
  await c.evaluate('document.getElementById("hud-branch-range").value="2";document.getElementById("hud-branch-range").dispatchEvent(new Event("input",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("hud-branch-status").textContent.includes("severe")'));
  assert.equal(await c.evaluate('document.getElementById("hud-branch-parent").textContent'),"Branch 1");
  assert.ok(await c.evaluate('document.getElementById("hud-branch-delta").textContent.includes("From parent")'));
  await c.evaluate('document.getElementById("hud-branch-range").value="1";document.getElementById("hud-branch-range").dispatchEvent(new Event("input",{bubbles:true}))');
  fs.writeFileSync("hud-canvas.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("hud-canvas-close").click()');
  await until(()=>c.evaluate('!document.getElementById("hud-canvas").open&&document.getElementById("hud-branch").options.length===0'),"HUD canvas cleanup");
  await c.evaluate('document.getElementById("hud-close").click()');
  assert.equal(await c.evaluate('document.getElementById("hud-shell").hidden'),true);
  await c.evaluate('(()=>{const e=document.getElementById("history-sequence");e.value="1";e.dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("history-inspect").click();return true})()');
  await until(()=>c.evaluate('document.getElementById("history-status")?.textContent.includes("HISTORICAL")&&document.getElementById("history-state")?.textContent.includes("DEGRADED")'),"historical replay");
  assert.equal(await c.evaluate('document.getElementById("sequence").textContent'),"3");
  assert.equal(await c.evaluate('document.getElementById("history-state").children.length'),8);
  await c.evaluate('document.getElementById("history-title").scrollIntoView({block:"center"})');
  fs.writeFileSync("browser-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.call("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until(()=>c.evaluate('innerWidth===390&&document.documentElement.scrollWidth<=innerWidth'),"mobile layout");
  fs.writeFileSync("browser-mobile.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("hud-launch").click();document.querySelector("[data-hud-tab=xray]").click();document.getElementById("hud-service").value="MAPS";document.getElementById("hud-service").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.equal(await c.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.ok(await c.evaluate('document.getElementById("hud-shell").getBoundingClientRect().right<=innerWidth'));
  fs.writeFileSync("hud-mobile.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("hud-close").click()');
  await c.evaluate('document.getElementById("pause").click()');
  assert.equal(await c.evaluate('document.getElementById("connection").textContent'),"PAUSED");
  assert.equal(await c.evaluate('document.getElementById("history-state").children.length'),0);
  assert.equal(await c.evaluate('document.getElementById("history-inspect").disabled'),true);
  await c.evaluate('document.getElementById("pause").click()');
  await until(()=>c.evaluate('document.getElementById("connection")?.textContent==="LOCAL KERNEL CONNECTED"'),"resume updates");
  await c.call("Page.navigate",{url:app.origin+"/cognition/"});
  await until(()=>c.evaluate('document.getElementById("cog-status")?.textContent==="COMPLETE"&&!document.getElementById("cog-report")?.hidden'),"cognitive report",20000);
  assert.equal(await c.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.equal(await c.evaluate('document.getElementById("hits").textContent'),"80");
  assert.equal(await c.evaluate('document.getElementById("skill-list").children.length'),3);
  assert.equal(await c.evaluate('document.getElementById("horizons").children.length'),3);
  assert.equal(await c.evaluate('document.getElementById("capital-cases").textContent'),"1024");
  assert.equal(await c.evaluate('document.getElementById("capital-regimes").children.length'),7);
  assert.equal(await c.evaluate('document.getElementById("capital-assets").children.length'),2);
  assert.equal(await c.evaluate('document.getElementById("canonical-cases").textContent'),"1024");
  assert.equal(await c.evaluate('document.getElementById("canonical-groups").textContent'),"32");
  assert.equal(await c.evaluate('document.getElementById("canonical-vault").textContent'),"VERIFIED");
  assert.equal(await c.evaluate('document.getElementById("canonical-unsigned").textContent'),"DENIED");
  assert.equal(await c.evaluate('document.getElementById("apex-capabilities").textContent'),"8");
  assert.equal(await c.evaluate('document.getElementById("apex-domains").children.length'),5);
  assert.equal(await c.evaluate('document.getElementById("apex-checks").textContent'),"4000");
  assert.equal(await c.evaluate('document.getElementById("apex-release").textContent'),"VERIFIED");
  await c.evaluate('document.getElementById("hud-launch").click();document.querySelector("[data-hud-context=context-risk]").dispatchEvent(new PointerEvent("pointerover",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("hud-xray-data").textContent.includes("MIDAS")&&document.getElementById("hud-xray-data").textContent.includes("4096")'));
  assert.ok(await c.evaluate('Array.from(document.getElementById("hud-service").options).some(o=>o.value==="context-legal")'),"Legal context must be registered");
  await c.evaluate('document.querySelector("button[data-hud-context=context-legal]").focus({preventScroll:true})');
  // Native keyboard activation is an explicit, independently testable context action.
  await c.call("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await c.call("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  try{await until(()=>c.evaluate('document.getElementById("hud-xray-data").textContent.includes("Human review required")&&document.getElementById("hud-service").value==="context-legal"'),"keyboard legal context")}
  catch(e){console.error("HUD context diagnostic: "+await c.evaluate('JSON.stringify({active:document.activeElement?.outerHTML?.slice(0,300),selected:document.getElementById("hud-service").value,context:document.getElementById("hud-xray-data").textContent})'));throw e}
  await c.evaluate('document.querySelector("[data-hud-context=context-risk]").dispatchEvent(new PointerEvent("pointerover",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("hud-xray-data").textContent.includes("Human review required")'));
  assert.equal(await c.evaluate('document.getElementById("hud-inspect-history").disabled'),true);
  assert.ok(await c.evaluate('document.getElementById("hud-xray-data").textContent.includes("Historical qualification")'));
  fs.writeFileSync("hud-context.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("hud-close").click()');
  assert.equal(await c.evaluate('document.getElementById("conv-events").textContent'),"24");
  assert.equal(await c.evaluate('document.getElementById("conv-revoke").textContent'),"ABSTAIN");
  assert.equal(await c.evaluate('document.getElementById("continuity-reuse").textContent'),"6");
  assert.equal(await c.evaluate('document.getElementById("continuity-compute").textContent'),"0");
  assert.equal(await c.evaluate('document.getElementById("continuity-states").textContent'),"18");
  assert.equal(await c.evaluate('document.getElementById("continuity-recall").textContent'),"DENIED");
  assert.equal(await c.evaluate('document.getElementById("recovery-signal").textContent'),"SIGKILL");
  assert.equal(await c.evaluate('document.getElementById("recovery-gate").textContent'),"VERIFIED");
  assert.equal(await c.evaluate('document.getElementById("assurance-claims").children.length'),6);
  assert.equal(await c.evaluate('document.getElementById("assurance-replayed").textContent'),"3");
  assert.equal(await c.evaluate('document.getElementById("assurance-blocked").children.length'),5);
  await c.evaluate('document.getElementById("assurance-filter").value="REPLAY_VERIFIED";document.getElementById("assurance-filter").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.equal(await c.evaluate('document.getElementById("assurance-claims").children.length'),3);
  await c.evaluate('document.getElementById("assurance-filter").value="all";document.getElementById("assurance-filter").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.equal(await c.evaluate('document.getElementById("decision-worlds").textContent'),"10000");
  assert.equal(await c.evaluate('document.getElementById("decision-evals").textContent'),"30000");
  assert.equal(await c.evaluate('document.getElementById("decision-candidate").textContent'),"staged");
  await c.evaluate('document.getElementById("decision-select").value="accelerated";document.getElementById("decision-select").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.ok(await c.evaluate('document.getElementById("decision-objections").textContent.includes("EVIDENCE_MISSING")'));
  assert.ok(await c.evaluate('document.getElementById("decision-sensitivity").textContent.includes("HOLD")'));
  await c.evaluate('document.getElementById("decision-select").value="staged";document.getElementById("decision-select").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.equal(await c.evaluate('document.getElementById("recovery-publications").textContent'),"4");
  assert.equal(await c.evaluate('document.getElementById("single-flight-cold").textContent'),"10");
  assert.equal(await c.evaluate('document.getElementById("single-flight-total").textContent'),"30");
  assert.equal(await c.evaluate('document.getElementById("single-flight-bursts").children.length'),10);
  await c.evaluate('document.querySelector(".recovery-details").open=true');
  assert.equal(await c.evaluate('document.getElementById("recovery-anchors").children.length'),3);
  assert.equal(await c.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  await c.evaluate('document.querySelector(".recovery-details").open=false');
  assert.equal(await c.evaluate('document.getElementById("conv-missions").children.length'),3);
  assert.ok(await c.evaluate('document.getElementById("conv-detail").textContent.includes("IDENTITY_UNRESOLVED")'));
  await c.evaluate('(()=>{const s=document.getElementById("conv-select");s.value="1";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  assert.ok(await c.evaluate('document.getElementById("conv-detail").textContent.includes("REVIEW_READY")'));
  await c.evaluate('document.getElementById("layout-toggle").click()');
  assert.equal(await c.evaluate('document.getElementById("cognition-panels").firstElementChild.id'),"panel-phantom");
  await c.evaluate('document.getElementById("layout-toggle").click()');
  assert.equal(await c.evaluate('document.getElementById("cognition-panels").firstElementChild.id'),"panel-neshama");
  await c.call("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await until(()=>c.evaluate('innerWidth===1440&&document.documentElement.scrollWidth<=innerWidth'),"cognition desktop");
  fs.writeFileSync("cognition-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("canonical-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("canonical-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("apex-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("apex-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("convergence-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("convergence-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("resilience-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("resilience-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("assurance-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("assurance-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.evaluate('document.getElementById("decision-panel").scrollIntoView({block:"start"})');
  fs.writeFileSync("decision-desktop.png",Buffer.from((await c.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  await c.call("Page.navigate",{url:app.origin+"/observatory/"});
  await until(()=>c.evaluate('document.getElementById("connection")?.textContent==="LOCAL KERNEL CONNECTED"'),"return to observatory");
  await app.close();app=null;
  await until(()=>c.evaluate('document.getElementById("connection")?.textContent==="CONNECTION LOST"'),"disconnect handling");
  assert.equal(await c.evaluate('document.getElementById("sequence").textContent'),"—");
  assert.equal(await c.evaluate('document.getElementById("history-inspect").disabled'),true);
  assert.equal(c.exceptions.length,0);
  const report={mode:"synthetic-local-real-chrome",productionAuthority:false,hudRenderer,desktop:{width:1440,height:1000,overflow:false},mobile:{width:390,height:844,overflow:false},checks:["live verified sequence","historical replay without mutation","pause clears history","resume refreshes","disconnect clears live evidence","no uncaught page exception","actual cognition report desktop/mobile","explicit adaptive layout preview and restore","three calibrated sequence horizons","actual capital ledger and seven twin regimes","canonical vault and signed transfer results","five-domain Apex matrix and signed release results","Convergence mission selection and findings","actual recovery and single-flight report with journal details","HUD registered X-ray, observed telemetry, time diff, worker canvas, draft tray, branch selection and cleanup","HUD mobile bounds","exact exported Blob and local worker import replay","registered quantitative and legal context on cognition page","assurance evidence classification and unresolved prerequisites","paired multiverse decision cone, objections, sensitivity and routing"],hudDraft:"hud-draft.json",screenshots:["browser-desktop.png","browser-mobile.png","cognition-desktop.png","canonical-desktop.png","apex-desktop.png","convergence-desktop.png","resilience-desktop.png","hud-telemetry.png","hud-canvas.png","hud-mobile.png","hud-context.png","assurance-desktop.png","decision-desktop.png"],notes:"Targeted functional/browser layout checks, not complete accessibility or visual regression certification."};
  console.error("OBSERVATORY: real Chrome desktop/mobile, historical replay, pause/resume and disconnect checks passed");
  console.log(JSON.stringify(report,null,2));
 }finally{
  ws?.close();
  try{if(app)await app.close()}finally{await stopChrome()}
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
