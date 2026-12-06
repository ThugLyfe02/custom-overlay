"use strict";
const fs=require("node:fs"),path=require("node:path"),{createHash,createPrivateKey,createPublicKey,sign,verify}=require("node:crypto");
const DOMAIN="mav-sovereign/qualification-manifest/v1\n",MAX=16*1024*1024;
const FILES=Object.freeze(["apex-desktop.png","apex.json","arena.json","assurance-desktop.png","browser-desktop.png","browser-mobile.png","browser.json","capital.json","capital-v2.json","canonical-desktop.png","cognition-desktop.png","compounding.json","convergence-desktop.png","convergence-replay.json","convergence.json","decision-desktop.png","disclosure.json","docs/ENGINEERING_LOG.md","genesis.json","hud-telemetry.png","hud-canvas.png","hud-mobile.png","hud-context.png","hud-draft.json","hud-replay.json","kernel-summary.md","kernel.json","multiverse.json","native-bridge.json","phoenix-summary.md","phoenix.json","process-qualification.json","provenance.json","qualification.json","recovery.json","resilience-desktop.png","rsi.json","scheduler.json","single-flight.json","source-inventory.json","transfer-v2.json","wal.json","wasm.json"].sort());
const strict=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function identity(commit,run){if(typeof commit!=="string"||!/^[a-f0-9]{40}$/.test(commit)||typeof run!=="string"||!/^[1-9][0-9]{0,19}$/.test(run))throw Error("invalid qualification identity")}
function readFile(root,name){
 const parent=fs.realpathSync(root),file=path.resolve(parent,name);
 if(!file.startsWith(parent+path.sep)||fs.realpathSync(file)!==file)throw Error("evidence path must remain inside root without symlinks");
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size<1||stat.size>MAX)throw Error("invalid evidence file size or type");const b=Buffer.alloc(stat.size);let off=0;while(off<b.length){const n=fs.readSync(fd,b,off,b.length-off,off);if(n<=0)throw Error("evidence changed during read");off+=n}if(fs.fstatSync(fd).size!==stat.size)throw Error("evidence changed during read");return b}finally{fs.closeSync(fd)}
}
function collect(root){return FILES.map(name=>{const b=readFile(root,name);return {name,bytes:b.length,sha256:createHash("sha256").update(b).digest("hex")}})}
function canonical(p){
 if(!strict(p,["format","mode","commit","run","files"])||p.format!==1||p.mode!=="synthetic-only"||!Array.isArray(p.files)||p.files.length!==FILES.length)throw Error("invalid manifest shape");
 identity(p.commit,p.run);
 const files=p.files.map((f,i)=>{if(!strict(f,["name","bytes","sha256"])||f.name!==FILES[i]||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>MAX||typeof f.sha256!=="string"||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error("invalid manifest entry");return {name:f.name,bytes:f.bytes,sha256:f.sha256}});
 return {format:1,mode:"synthetic-only",commit:p.commit,run:p.run,files};
}
function key(value,kind){const k=value?.type===kind?value:kind==="private"?createPrivateKey(value):createPublicKey(value);if(k.type!==kind||k.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");return k}
const bytes=p=>Buffer.from(DOMAIN+JSON.stringify(canonical(p)));
function createManifest(root,{commit,run,privateKey}){
 identity(commit,run);const payload=canonical({format:1,mode:"synthetic-only",commit,run,files:collect(root)});
 return {payload,signature:sign(null,bytes(payload),key(privateKey,"private")).toString("base64")};
}
function verifyManifestEntries(entries,envelope,{commit,run,publicKey}){
 identity(commit,run);
 if(!strict(envelope,["payload","signature"])||typeof envelope.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))throw Error("invalid manifest envelope");
 const p=canonical(envelope.payload),s=Buffer.from(envelope.signature,"base64");
 if(s.length!==64||s.toString("base64")!==envelope.signature||!verify(null,bytes(p),key(publicKey,"public"),s))throw Error("manifest signature invalid");
 if(p.commit!==commit||p.run!==run)throw Error("qualification identity mismatch");
 if(!Array.isArray(entries)||entries.length!==FILES.length)throw Error("evidence file inventory mismatch");
 const measured=entries.map((entry,i)=>{if(!strict(entry,["name","data"])||entry.name!==FILES[i]||!Buffer.isBuffer(entry.data)||entry.data.length<1||entry.data.length>MAX)throw Error("invalid evidence entry");return {name:entry.name,bytes:entry.data.length,sha256:createHash("sha256").update(entry.data).digest("hex")}});
 if(JSON.stringify(measured)!==JSON.stringify(p.files))throw Error("evidence digest mismatch");
 return {verified:true,commit,run,files:p.files.length,productionAuthority:false};
}
function verifyManifest(root,envelope,policy){return verifyManifestEntries(FILES.map(name=>({name,data:readFile(root,name)})),envelope,policy)}
module.exports={FILES,createManifest,verifyManifest,verifyManifestEntries,readFile};
