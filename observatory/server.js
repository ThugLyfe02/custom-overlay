"use strict";
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),{setTimeout:delay}=require("node:timers/promises");
const {Phoenix}=require("../kernel/phoenix"),{SERVICES}=require("../kernel/model");
const {reconstructAt}=require("../kernel/ledger"),{runCognition}=require("./cognitive-process");
const {diff}=require("./hud-model");
const ROOT=path.resolve(__dirname,".."),MAX_AGE=10000;
const assets=new Map([
 ["/",["index.html","text/html; charset=utf-8"]],
 ["/index.html",["index.html","text/html; charset=utf-8"]],
 ["/styles.css",["styles.css","text/css; charset=utf-8"]],
 ["/engine.js",["engine.js","text/javascript; charset=utf-8"]],
 ["/app.js",["app.js","text/javascript; charset=utf-8"]],
 ["/observatory/",["observatory/index.html","text/html; charset=utf-8"]],
 ["/observatory/index.html",["observatory/index.html","text/html; charset=utf-8"]],
 ["/observatory/console.css",["observatory/console.css","text/css; charset=utf-8"]],
 ["/observatory/console.js",["observatory/console.js","text/javascript; charset=utf-8"]],
 ["/cognition/",["observatory/cognition.html","text/html; charset=utf-8"]],
 ["/cognition/cognition.js",["observatory/cognition.js","text/javascript; charset=utf-8"]],
 ["/cognition/cognition.css",["observatory/cognition.css","text/css; charset=utf-8"]],
 ["/hud/context.js",["observatory/hud-context.js","text/javascript; charset=utf-8"]],
 ["/hud/model.js",["observatory/hud-model.js","text/javascript; charset=utf-8"]],
 ["/hud/worker.js",["observatory/hud-worker.js","text/javascript; charset=utf-8"]],
 ["/hud/gpu.js",["observatory/hud-gpu.js","text/javascript; charset=utf-8"]],
 ["/hud/interface.js",["observatory/hud.js","text/javascript; charset=utf-8"]],
 ["/hud/style.css",["observatory/hud.css","text/css; charset=utf-8"]]
]);
const SECURITY=Object.freeze({
 "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
 "Permissions-Policy":"camera=(), display-capture=(), geolocation=(), microphone=(self)",
 "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Cross-Origin-Resource-Policy":"same-origin","Cross-Origin-Opener-Policy":"same-origin","Cache-Control":"no-store"
});
function send(req,res,code,type,body,extra={}){
 const data=Buffer.isBuffer(body)?body:Buffer.from(body);
 res.writeHead(code,{...SECURITY,...extra,"Content-Type":type,"Content-Length":data.length});res.end(req.method==="HEAD"?undefined:data);
}
async function start({port=8765,backend="process",demo=false,cognitive=false}={}){
 if(!Number.isInteger(port)||port<0||port>65535||typeof demo!=="boolean"||typeof cognitive!=="boolean")throw Error("invalid observatory options");
 const hud=fs.readFileSync(path.join(ROOT,"observatory/hud-shell.html"),"utf8");
 const files=new Map([...assets].map(([url,[file,type]])=>{const raw=fs.readFileSync(path.join(ROOT,file));return [url,{type,data:type.startsWith("text/html")?Buffer.from(raw.toString("utf8").replace("<!-- MAV-HUD -->",hud)):raw}]}));
 const runtime=await new Phoenix({backend}).start();
 let cognitiveReport=null,cognitiveStatus=cognitive?"RUNNING":"DISABLED";
 const cognitiveJob=cognitive?runCognition():null;
 const cognitiveTask=cognitiveJob?cognitiveJob.promise.then(report=>{cognitiveReport=report;cognitiveStatus="COMPLETE"},()=>{cognitiveStatus="FAILED"}):Promise.resolve();
 let origin=null,closing=false,demoStatus=demo?"queued":"disabled",demoTask=null,closeTask=null;
 const view=()=>{
  const health=runtime.health(),asOf=Date.now(),audit=runtime.audit().slice(-48);
  if(!health.ready)return {format:1,mode:"synthetic-local",productionAuthority:false,asOf,demoStatus,health,projection:null,integrity:null,audit};
  const packet=runtime.evidence(),projection=runtime.posture({asOf,maxAgeMs:MAX_AGE});
  return {format:1,mode:"synthetic-local",productionAuthority:false,asOf,demoStatus,health,projection,integrity:{sequence:packet.sequence,checkpointSequence:packet.checkpoint.sequence,head:packet.head,retainedRecords:packet.records.length},audit};
 };
 const srv=http.createServer({maxHeaderSize:8192},(req,res)=>{
  const plain=(code,msg,headers)=>send(req,res,code,"text/plain; charset=utf-8",msg+"\n",headers);
  if(!origin||req.headers.host!==new URL(origin).host)return plain(421,"Unexpected authority");
  if(req.headers.origin&&req.headers.origin!==origin||req.headers["sec-fetch-site"]==="cross-site")return plain(403,"Cross-origin request denied");
  if(req.method!=="GET"&&req.method!=="HEAD")return plain(405,"Read-only observatory",{Allow:"GET, HEAD"});
  if(req.url==="/api/observatory/v1"){
   try{return send(req,res,200,"application/json; charset=utf-8",JSON.stringify(view()))}
   catch{return plain(503,"Observation unavailable")}
  }
  if(req.url==="/api/observatory/v1/cognition"){
   return send(req,res,200,"application/json; charset=utf-8",JSON.stringify({format:1,mode:"synthetic-cognition",status:cognitiveStatus,report:cognitiveReport,productionAuthority:false}));
  }
  const diffMatch=/^\/api\/observatory\/v1\/diff\/(0|[1-9][0-9]{0,15})\/(0|[1-9][0-9]{0,15})$/.exec(req.url);
  if(diffMatch){
   const from=Number(diffMatch[1]),to=Number(diffMatch[2]);
   if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>to)return plain(400,"Invalid comparison range");
   try{const packet=runtime.evidence();if(from<packet.checkpoint.sequence||to>packet.sequence)return plain(416,"Sequence outside retained history");const a=reconstructAt(packet,from),b=reconstructAt(packet,to);
    return send(req,res,200,"application/json; charset=utf-8",JSON.stringify({format:1,mode:"synthetic-historical-diff",productionAuthority:false,from,to,latestSequence:packet.sequence,checkpointSequence:packet.checkpoint.sequence,fromHead:a.head,toHead:b.head,fromHash:a.stateHash,toHash:b.stateHash,changes:diff(a,b),warning:"Historical comparison only; never current authority."}));
   }catch{return plain(503,"Comparison unavailable")}
  }
  const historyMatch=/^\/api\/observatory\/v1\/history\/(0|[1-9][0-9]{0,15})$/.exec(req.url);
  if(historyMatch){
   const sequence=Number(historyMatch[1]);
   if(!Number.isSafeInteger(sequence))return plain(400,"Invalid history sequence");
   try{
    const packet=runtime.evidence();
    if(sequence<packet.checkpoint.sequence||sequence>packet.sequence)return plain(416,"Sequence outside retained history");
    const reconstructed=reconstructAt(packet,sequence);
    return send(req,res,200,"application/json; charset=utf-8",JSON.stringify({format:1,mode:"synthetic-historical",productionAuthority:false,sequence,latestSequence:packet.sequence,firstRetainedSequence:packet.checkpoint.sequence,state:reconstructed.state,head:reconstructed.head,stateHash:reconstructed.stateHash,warning:"Historical reconstruction; not current health or authorization."}));
   }catch{return plain(503,"Historical evidence unavailable")}
  }
  const f=files.get(req.url);
  if(!f)return plain(404,"Not found");
  return send(req,res,200,f.type,f.data);
 });
 srv.maxConnections=16;srv.requestTimeout=5000;srv.headersTimeout=5000;srv.keepAliveTimeout=1000;
 srv.on("clientError",(_err,socket)=>socket.destroy());
 try{await new Promise((resolve,reject)=>{srv.once("error",reject);srv.listen(port,"127.0.0.1",()=>{srv.off("error",reject);resolve()})})}
 catch(e){cognitiveJob?.cancel();await cognitiveTask;await runtime.close();throw e}
 origin="http://127.0.0.1:"+srv.address().port;
 const observation=(service,status,label)=>({type:"observe",service,sourceVersion:runtime.snapshot().services[service].sourceVersion+1,observedAt:Date.now(),status,evidence:"synthetic:"+label});
 async function play(){
  demoStatus="running";
  try{
   for(const service of SERVICES){if(closing)break;const r=await runtime.observe(observation(service,"available","initial-"+service));if(r.status!=="COMMITTED")throw Error("initial observation rejected");await runtime.drain();await delay(350)}
   const plan=[["MAPS","degraded",["hang","none","none"]],["MAVAI","degraded",["none","throw","none"]],["TELEMETRY","unavailable",["none","none","malformed"]],["MAPS","available",["diverge","malformed","none"]],["MAPS","available",["none","none","none"]],["MAVAI","available",["none","none","none"]],["TELEMETRY","available",["none","none","none"]]];
   for(let i=0;i<plan.length&&!closing;i++){
    const [service,status,faults]=plan[i],r=await runtime.observe(observation(service,status,"scenario-"+i),{faults});
    if(r.status!==(i===3?"NO_QUORUM":"COMMITTED"))throw Error("unexpected synthetic outcome");
    await runtime.drain();await delay(1100)
   }
   demoStatus=closing?"stopped":"completed";
  }catch{demoStatus="failed"}
 }
 if(demo)demoTask=play();
 const close=()=>closeTask??=(async()=>{closing=true;await new Promise(resolve=>{srv.close(resolve);srv.closeAllConnections?.()});await demoTask;cognitiveJob?.cancel();await cognitiveTask;await runtime.close()})();
 return {origin,runtime,close};
}
if(require.main===module){
 const args=new Set(process.argv.slice(2));if([...args].some(x=>!["--demo","--thread","--cognitive"].includes(x))){console.error("usage: node observatory/server.js [--demo] [--thread] [--cognitive]");process.exitCode=64}
 else start({backend:args.has("--thread")?"thread":"process",demo:args.has("--demo"),cognitive:args.has("--cognitive")}).then(app=>{
  console.log("Mav Sovereign Overlay | SYNTHETIC ONLY | "+app.origin+"/observatory/");
  const stop=()=>app.close().catch(e=>{console.error(e);process.exitCode=1});
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
 }).catch(e=>{console.error(e);process.exitCode=1});
}
module.exports={start};
