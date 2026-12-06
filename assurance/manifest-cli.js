"use strict";
const fs=require("node:fs"),path=require("node:path"),{generateKeyPairSync}=require("node:crypto"),{createManifest,verifyManifest}=require("./manifest");
const [mode,root,commit,run,keyPath]=process.argv.slice(2);
try{
 if(!["demo","sign","verify"].includes(mode)||!root||!commit||!run||mode!=="demo"&&!keyPath||mode==="demo"&&keyPath)throw Error("usage: node assurance/manifest-cli.js demo|sign|verify root commit run [key.pem]");
 const output=path.join(root,"qualification-manifest.json");
 if(mode==="demo"){
  const pair=generateKeyPairSync("ed25519"),envelope=createManifest(root,{commit,run,privateKey:pair.privateKey});
  fs.writeFileSync(output,JSON.stringify(envelope,null,2)+"\n",{mode:0o600,flag:"wx"});
  fs.writeFileSync(path.join(root,"ci-ephemeral-public-key.pem"),pair.publicKey.export({type:"spki",format:"pem"}),{flag:"wx"});
  const r=verifyManifest(root,envelope,{commit,run,publicKey:pair.publicKey});
  console.log("MANIFEST: "+r.files+" files verified; ephemeral CI key only; not an independent release signature");
 }else if(mode==="sign"){
  const envelope=createManifest(root,{commit,run,privateKey:fs.readFileSync(keyPath)});
  fs.writeFileSync(output,JSON.stringify(envelope,null,2)+"\n",{mode:0o600,flag:"wx"});
 }else{
  const envelope=JSON.parse(fs.readFileSync(output,"utf8"));console.log(JSON.stringify(verifyManifest(root,envelope,{commit,run,publicKey:fs.readFileSync(keyPath)})));
 }
}catch(e){console.error(e.message);process.exitCode=1}
