"use strict";
const fs=require("node:fs"),{createHash}=require("node:crypto"),{FILES,readFile,verifyManifestEntries}=require("./manifest"),{inspectCapsule}=require("./review-evidence");
const MAX=64*1024*1024,MAX_FILE=16*1024*1024;
const strict=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function loadBounded(file,limit=MAX){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.size<1||s.size>limit)throw Error("capsule file budget");
  const b=Buffer.alloc(s.size);let off=0;while(off<b.length){const n=fs.readSync(fd,b,off,b.length-off,off);if(n<=0)throw Error("truncated capsule");off+=n}if(fs.fstatSync(fd).size!==s.size)throw Error("capsule changed during read");return b;
 }finally{fs.closeSync(fd)}
}
function pack(root,manifest,policy){
 const entries=FILES.map(name=>({name,data:readFile(root,name)}));verifyManifestEntries(entries,manifest,policy);
 if(entries.reduce((n,e)=>n+e.data.length,0)>MAX/2)throw Error("capsule aggregate budget");
 return {format:1,mode:"synthetic-offline-review",manifest,entries:entries.map(e=>({name:e.name,base64:e.data.toString("base64")})),productionAuthority:false};
}
function verifyBytes(capsule,policy){
 if(!strict(capsule,["format","mode","manifest","entries","productionAuthority"])||capsule.format!==1||capsule.mode!=="synthetic-offline-review"||capsule.productionAuthority!==false||!Array.isArray(capsule.entries)||capsule.entries.length!==FILES.length)throw Error("invalid capsule envelope");
 let total=0;const entries=capsule.entries.map((e,i)=>{
  if(!strict(e,["name","base64"])||e.name!==FILES[i]||typeof e.base64!=="string"||e.base64.length<4||e.base64.length>Math.ceil(MAX_FILE/3)*4||e.base64.length%4!==0)throw Error("invalid capsule entry");
  const data=Buffer.from(e.base64,"base64");if(data.toString("base64")!==e.base64||data.length<1||data.length>MAX_FILE)throw Error("invalid capsule encoding");
  total+=data.length;if(total>MAX/2)throw Error("capsule aggregate budget");return {name:e.name,data};
 });
 const integrity=verifyManifestEntries(entries,capsule.manifest,policy);
 // Exact authenticated bytes are retained and parsed, never reopened from disk.
 return {integrity,entries:new Map(entries.map(e=>[e.name,e.data])),totalBytes:total};
}
async function verifyCapsule(capsule,policy,{pins=null,sourceRoot=null}={}){
 const v=verifyBytes(capsule,policy),json=name=>JSON.parse(v.entries.get(name).toString("utf8")),provenance=json("provenance.json");
 if(provenance.commit!==policy.commit||provenance.run!==policy.run||provenance.mode!=="synthetic-only")throw Error("build provenance mismatch");
 const source=require("./source-inventory").validate(json("source-inventory.json"),policy.commit);
 const convergence=json("convergence.json"),recovery=json("recovery.json");
 const pinResult=pins===null?null:require("./trust-pins").checkPins(pins,{convergence,recovery,source,manifestKey:policy.publicKey});
 const checkedSource=sourceRoot===null?false:require("./source-inventory").verifySource(sourceRoot,json("source-inventory.json"),policy.commit).verified;
 const missionPins=pins===null?null:{publicKeys:convergence.publicKeys,flightAnchor:pins.missionAnchors.flight,releaseAnchor:pins.missionAnchors.release,controlAnchor:pins.missionAnchors.control,restartFlightAnchor:pins.missionAnchors.restartFlight,restartControlAnchor:pins.missionAnchors.restartControl};
 const assessment=await inspectCapsule({convergence,recovery,disclosure:json("disclosure.json"),singleFlight:json("single-flight.json"),canonical:json("capital-v2.json"),hudDraft:json("hud-draft.json"),browser:json("browser.json")},{missionPins});
 const decisionLab=require("../strategy/qualify").verifyEvidence(json("multiverse.json"));
 const nativeBridge=json("native-bridge.json");if(nativeBridge.mode!=="synthetic-native-bridge"||nativeBridge.productionAuthority!==false||nativeBridge.worlds!==decisionLab.worlds||nativeBridge.alternativeEvaluations!==decisionLab.alternativeEvaluations||nativeBridge.rejectedRequests!==5||nativeBridge.routeParity!==4||nativeBridge.geometry.disjointDenied!==true)throw Error("native bridge report mismatch");
 return {...assessment,decisionLab,nativeBridge:{classification:"REPORTED_INTEGRATION_TEST",...nativeBridge},source:{...source,checkedAgainstLocalCheckout:checkedSource},integrity:v.integrity,totalBytes:v.totalBytes,trustPins:pinResult,manifestDigest:createHash("sha256").update(JSON.stringify(capsule.manifest)).digest("hex"),trust:"Supplied manifest key; CI fixture keys do not establish independent institutional trust."};
}
async function main(){
 const [mode,source,commit,run,keyPath,dest,sourceRoot]=process.argv.slice(2);
 if(!["pack","verify","strict-verify"].includes(mode)||!source||!commit||!run||!keyPath||mode==="pack"&&!dest||mode==="verify"&&dest||mode==="strict-verify"&&(!dest||!sourceRoot))throw Error("usage: review-capsule.js pack root commit run public-key.pem destination.json | verify capsule.json commit run public-key.pem | strict-verify capsule.json commit run public-key.pem pins.json checkout");
 const policy={commit,run,publicKey:loadBounded(keyPath,65536)};
 if(mode==="pack"){
  const path=require("node:path"),envelope=JSON.parse(readFile(source,"qualification-manifest.json").toString("utf8")),c=pack(source,envelope,policy),bytes=Buffer.from(JSON.stringify(c));
  if(bytes.length>MAX)throw Error("encoded capsule budget");fs.writeFileSync(dest,bytes,{flag:"wx",mode:0o600});console.error("CAPSULE PACK: "+c.entries.length+" signed evidence files");
 }else{const report=await verifyCapsule(JSON.parse(loadBounded(source).toString("utf8")),policy,mode==="strict-verify"?{pins:JSON.parse(loadBounded(dest,65536).toString("utf8")),sourceRoot}:{});console.error("CAPSULE VERIFY: "+report.integrity.files+" authenticated files; "+report.claims.length+" scoped claims; "+report.blocked.length+" blocked categories");console.log(JSON.stringify(report,null,2))}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={pack,verifyBytes,verifyCapsule,loadBounded};
