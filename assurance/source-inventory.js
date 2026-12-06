"use strict";
const fs=require("node:fs"),path=require("node:path"),{execFileSync}=require("node:child_process"),{createHash}=require("node:crypto");
const {readFile}=require("./manifest");
const hex=(v,n)=>typeof v==="string"&&v.length===n&&/^[a-f0-9]+$/.test(v);
const hash=(algorithm,b)=>createHash(algorithm).update(b).digest("hex");
const strict=(x,k)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const safeName=x=>typeof x==="string"&&x.length<=240&&/^[A-Za-z0-9_.\/-]+$/.test(x)&&!x.startsWith("/")&&x.split("/").every(p=>p!==""&&p!=="."&&p!=="..");
const git=(root,args)=>execFileSync("git",["-C",root,...args],{maxBuffer:4*1024*1024,timeout:10000,encoding:"utf8"});
function validate(r,commit){
 if(!strict(r,["format","mode","commit","tree","files","totalBytes","inventoryDigest","productionAuthority"])||r.format!==1||r.mode!=="synthetic-source-inventory"||r.commit!==commit||!hex(commit,40)||!hex(r.tree,40)||r.productionAuthority!==false||!Array.isArray(r.files)||r.files.length<1||r.files.length>4096)throw Error("invalid source inventory");
 let total=0,prior="";
 for(const f of r.files){
  if(!strict(f,["name","mode","blob","bytes","sha256"])||!safeName(f.name)||f.name<=prior||!["100644","100755"].includes(f.mode)||!hex(f.blob,40)||!hex(f.sha256,64)||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>16*1024*1024)throw Error("invalid source entry");
  prior=f.name;total+=f.bytes;if(total>32*1024*1024)throw Error("source inventory budget");
 }
 if(total!==r.totalBytes||hash("sha256",JSON.stringify(r.files))!==r.inventoryDigest)throw Error("source inventory digest mismatch");
 return {commit:r.commit,tree:r.tree,files:r.files.length,totalBytes:total,inventoryDigest:r.inventoryDigest,productionAuthority:false};
}
function collect(root,commit){
 if(!hex(commit,40))throw Error("invalid commit");
 root=fs.realpathSync(root);if(fs.realpathSync(git(root,["rev-parse","--show-toplevel"]).trim())!==root)throw Error("source root must be repository root");
 if(git(root,["rev-parse","HEAD"]).trim()!==commit)throw Error("checked-out commit mismatch");
 const tree=git(root,["rev-parse",commit+"^{tree}"]).trim(),rows=git(root,["ls-tree","-r","-z",commit]).split("\0").filter(Boolean);
 if(rows.length<1||rows.length>4096)throw Error("source file budget");
 let totalBytes=0;
 const files=rows.map(row=>{
  const m=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(row);
  if(!m||!safeName(m[3]))throw Error("unsupported tracked file type or name");
  const b=readFile(root,m[3]),blob=hash("sha1",Buffer.concat([Buffer.from("blob "+b.length+"\0"),b]));
  if(blob!==m[2])throw Error("tracked source bytes differ: "+m[3]);
  totalBytes+=b.length;if(totalBytes>32*1024*1024)throw Error("source inventory budget");
  return {name:m[3],mode:m[1],blob,bytes:b.length,sha256:hash("sha256",b)};
 }).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 const result={format:1,mode:"synthetic-source-inventory",commit,tree,files,totalBytes,inventoryDigest:hash("sha256",JSON.stringify(files)),productionAuthority:false};validate(result,commit);return result;
}
function verifySource(root,expected,commit){validate(expected,commit);const actual=collect(root,commit);if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("source inventory mismatch");return {...validate(actual,commit),verified:true}}
function main(){
 const [mode,root,commit,file]=process.argv.slice(2);
 if(mode==="collect"&&root&&commit&&!file)console.log(JSON.stringify(collect(root,commit),null,2));
 else if(mode==="verify"&&root&&commit&&file){const expected=JSON.parse(require("./review-capsule").loadBounded(file,4*1024*1024).toString("utf8"));console.log(JSON.stringify(verifySource(root,expected,commit),null,2))}
 else throw Error("usage: source-inventory.js collect root commit | verify root commit inventory.json");
}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
module.exports={collect,validate,verifySource};
