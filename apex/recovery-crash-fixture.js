"use strict";
// Dedicated child fixture, not a general process-management interface.
const fs=require("node:fs"),{createPrivateKey,createPublicKey}=require("node:crypto"),{setup,scope}=require("./mission-fixture"),{canonicalDigest}=require("./proof"),{scopeKey}=require("../intelligence/scope"),{compile}=require("./mission");
const p=JSON.parse(fs.readFileSync(0,"utf8"));
const pair=p.keys.map(pem=>{const privateKey=createPrivateKey(pem);return {privateKey,publicKey:createPublicKey(privateKey)}});
const keys={proof:pair[0],provider:pair[1],reviewers:pair.slice(2)};
const x=setup(process.argv[2],{...p.anchors,keys,durable:true});
const plan=compile(x.mission("interrupted",{clean:true})),mission=canonicalDigest([scopeKey(scope),plan.id]),ref=x.vault.put("experiment",{plan,scopeDigest:scopeKey(scope)});
x.recorder.append({type:"START",mission,at:100,scopeDigest:scopeKey(scope),plan:ref,budget:6});
if(!x.control.charge(canonicalDigest(["interrupted",mission])))throw Error("fixture budget exhausted");
// Send the exact durable tips through a synchronous pipe before abrupt death.
// The parent independently observes process exit; no lock is removed here.
fs.writeSync(1,JSON.stringify({mission,anchor:x.recorder.anchor(),releaseAnchor:x.release.anchor(),controlAnchor:x.control.anchor()})+"\n");
process.kill(process.pid,"SIGKILL");
