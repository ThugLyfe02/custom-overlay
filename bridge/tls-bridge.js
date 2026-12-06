"use strict";
const tls=require("node:tls"),{randomBytes}=require("node:crypto"),{strict,scope,scopeKey,id}=require("../intelligence/scope"),{dispatch,route}=require("../strategy/router");
const {spawnSync}=require("node:child_process"),path=require("node:path");
const MAX=262144,hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function pythonRoutes(policies){
 if(!Array.isArray(policies)||policies.length<1||policies.length>64)throw Error("route budget");
 policies.forEach(route);
 const r=spawnSync("python3",["-I",path.join(__dirname,"routing.py")],{input:JSON.stringify(policies),encoding:"utf8",timeout:3000,maxBuffer:32768,env:{PATH:process.env.PATH||"/usr/bin:/bin"}});
 if(r.error||r.status!==0)throw Error("routing sidecar unavailable");
 const result=JSON.parse(r.stdout),expected=policies.map(route);
 require("node:assert/strict").deepEqual(result,expected,"routing implementation disagreement");
 return result;
}
function send(s,x){const b=Buffer.from(JSON.stringify(x)+"\n");if(b.length>MAX)throw Error("bridge output budget");s.write(b)}
function lines(s,onLine,onFailure){
 let pending=Buffer.alloc(0),failed=false;
 s.on("data",b=>{
  if(failed)return;
  if(pending.length+b.length>MAX){failed=true;onFailure();return}
  pending=Buffer.concat([pending,b]);
  const i=pending.indexOf(10);
  if(i<0)return;
  if(i!==pending.length-1){failed=true;onFailure();return}
  const bytes=pending.subarray(0,i);pending=Buffer.alloc(0);
  try{onLine(JSON.parse(bytes.toString("utf8")))}catch{failed=true;onFailure()}
 });
}
async function serve({key,cert,ca,clientFingerprint,authorize}){
 if(!hex(clientFingerprint)||typeof authorize!=="function")throw Error("invalid bridge pins");
 let active=0,completed=0,denied=0;
 const server=tls.createServer({key,cert,ca,requestCert:true,rejectUnauthorized:true,minVersion:"TLSv1.3",handshakeTimeout:3000},socket=>{
  const reject=()=>{denied++;socket.destroy()};
  if(!socket.authorized||socket.getPeerCertificate().fingerprint256?.replaceAll(":","").toLowerCase()!==clientFingerprint||active>=4){reject();return}
  active++;socket.once("close",()=>active--);socket.on("error",()=>{});socket.setTimeout(5000,reject);
  const nonce=randomBytes(32).toString("hex");let consumed=false;send(socket,{type:"challenge",nonce,productionAuthority:false});
  lines(socket,request=>{
   if(consumed||!strict(request,["type","nonce","scope","policy","input"])||request.type!=="request"||request.nonce!==nonce){reject();return}
   consumed=true;const requested=scope(request.scope),actual=scope(authorize(requested.session,"bridge-read"));
   if(!requested.optIn||scopeKey(requested)!==scopeKey(actual)||request.policy.classification!=="synthetic"){reject();return}
   const policy=pythonRoutes([request.policy])[0],result=dispatch(request.policy,request.input);
   if(result.decision.route!==policy.route)throw Error("route discrepancy");
   if(scopeKey(scope(authorize(requested.session,"bridge-read")))!==scopeKey(requested)){reject();return}
   completed++;send(socket,{type:"result",nonce,...result});socket.end();
  },reject);
 });
 server.maxConnections=8;server.on("tlsClientError",()=>denied++);
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve)});
 return {port:server.address().port,metrics:()=>({active,completed,denied}),close:()=>new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))};
}
function request({port,key,cert,ca,serverFingerprint,scope:requested,policy,input,nonceOverride=null}){
 if(!Number.isInteger(port)||port<1||port>65535||!hex(serverFingerprint))throw Error("invalid loopback endpoint");
 return new Promise((resolve,reject)=>{
  let nonce=null,settled=false;
  const s=tls.connect({host:"127.0.0.1",port,servername:"localhost",key,cert,ca,rejectUnauthorized:true,minVersion:"TLSv1.3"});
  const fail=()=>{if(!settled){settled=true;reject(Error("bridge request denied"));s.destroy()}};
  s.on("error",fail);s.setTimeout(6000,fail);s.once("close",()=>{if(!settled)fail()});
  s.once("secureConnect",()=>{
   if(!s.authorized||s.getPeerCertificate().fingerprint256?.replaceAll(":","").toLowerCase()!==serverFingerprint){fail();return}
   lines(s,v=>{
    if(nonce===null){
     if(!strict(v,["type","nonce","productionAuthority"])||v.type!=="challenge"||!hex(v.nonce)||v.productionAuthority!==false){fail();return}
     nonce=v.nonce;send(s,{type:"request",nonce:nonceOverride??nonce,scope:requested,policy,input});
    }else{
     if(v.type!=="result"||v.nonce!==nonce||v.productionAuthority!==false){fail();return}
     settled=true;resolve(v);s.end();
    }
   },fail);
  });
 });
}
module.exports={serve,request,pythonRoutes};
