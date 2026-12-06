"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process"),{X509Certificate}=require("node:crypto");
const {serve,request,pythonRoutes}=require("./tls-bridge"),{scope}=require("../intelligence/fixtures"),{fixture}=require("../strategy/lab"),{route}=require("../strategy/router");
function command(exe,args,opts={}){
 const r=spawnSync(exe,args,{encoding:"utf8",timeout:10000,maxBuffer:262144,...opts});if(r.error||r.status!==0)throw Error("fixture command failed: "+exe+" "+(r.stderr??"").slice(-300));return r.stdout;
}
function cert(d,name){
 const key=path.join(d,name+".key"),cert=path.join(d,name+".pem");
 command("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",key,"-out",cert,"-days","1","-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost"]);
 const pem=fs.readFileSync(cert);return {key:fs.readFileSync(key),cert:pem,fingerprint:new X509Certificate(pem).fingerprint256.replaceAll(":","").toLowerCase()};
}
async function qualify(){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"aegis-native-"));let host;
 try{
  const server=cert(d,"server"),client=cert(d,"client"),rogue=cert(d,"rogue");let current=scope;
  host=await serve({key:server.key,cert:server.cert,ca:client.cert,clientFingerprint:client.fingerprint,authorize:()=>current});
  const policy={task:"strategy.multiverse",classification:"synthetic",budgetMs:3000,consentExternal:false,providerApproved:false,zeroRetentionVerified:false},input=fixture();
  const base={port:host.port,key:client.key,cert:client.cert,ca:server.cert,serverFingerprint:server.fingerprint,scope,policy,input};
  const out=await request(base);assert.equal(out.result.worlds,10000);assert.equal(out.result.alternativeEvaluations,30000);
  await assert.rejects(request({...base,key:rogue.key,cert:rogue.cert}));await assert.rejects(request({...base,serverFingerprint:"a".repeat(64)}));await assert.rejects(request({...base,nonceOverride:"a".repeat(64)}));
  current={...scope,permissionEpoch:scope.permissionEpoch+1};await assert.rejects(request(base));current=scope;
  await assert.rejects(request({...base,policy:{...policy,classification:"confidential"}}));
  const policies=[policy,{...policy,task:"frontier.synthesis",budgetMs:50},{...policy,task:"frontier.synthesis",classification:"confidential",consentExternal:true,providerApproved:true,zeroRetentionVerified:true},{...policy,classification:"restricted"}];
  assert.deepEqual(pythonRoutes(policies),policies.map(route));
  const binary=path.join(d,"geometry");command("rustc",["--edition=2021","-D","warnings","-O",path.join(__dirname,"geometry.rs"),"-o",binary]);const geometry=command(binary,[],{input:"-1000 50 900 700 -1920 0 1920 1080 1000 10"}).trim().split(" ").map(Number);assert.deepEqual(geometry,[-520,60,410,680]);
  const invalid=spawnSync(binary,[],{input:"0 0 10 10 100 100 10 10 1000 0",encoding:"utf8",timeout:1000});assert.equal(invalid.status,65);
  return {mode:"synthetic-native-bridge",transport:"TLSv1.3 loopback framed JSON, mutual certificate pins",worlds:out.result.worlds,alternativeEvaluations:out.result.alternativeEvaluations,routeParity:policies.length,rejectedRequests:5,geometry:{rect:geometry,disjointDenied:true},productionAuthority:false,notes:"Actual local TLS fixture with ephemeral certs; not WebSocket, native compositor, window discovery, global hotkeys, FastAPI/Ray or deployed model service."};
 }finally{if(host)await host.close();fs.rmSync(d,{recursive:true,force:true})}
}
if(require.main===module)qualify().then(r=>{console.error("NATIVE BRIDGE: "+r.worlds+" paired worlds through TLS; "+r.rejectedRequests+" rejected requests; Python parity and Rust geometry verified");console.log(JSON.stringify(r,null,2))}).catch(e=>{console.error(e);process.exitCode=1});
module.exports={qualify};
