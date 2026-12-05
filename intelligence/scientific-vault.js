"use strict";
const fs=require("node:fs"),path=require("node:path"),{randomBytes,createHash}=require("node:crypto");
const {strict,integer}=require("./scope");
const HEX=/^[a-f0-9]{64}$/,MAX=4*1024*1024;
const hash=b=>createHash("sha256").update(b).digest("hex");
function canonical(x,depth=0){
 if(depth>24)throw Error("vault nesting budget");
 if(x===null||typeof x==="boolean"||typeof x==="string")return x;
 if(typeof x==="number"){if(!Number.isFinite(x))throw Error("invalid number");return x}
 if(Array.isArray(x))return x.map(v=>canonical(v,depth+1));
 if(!x||typeof x!=="object"||Object.getPrototypeOf(x)!==Object.prototype)throw Error("invalid vault value");
 return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k],depth+1)]));
}
const encode=x=>Buffer.from(JSON.stringify(canonical(x))+"\n");
function syncDir(d){const fd=fs.openSync(d,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
class ScientificVault{
 #dir;
 constructor(directory){this.#dir=fs.realpathSync(directory)}
 put(kind,data){
  if(!["experiment","corpus","receipt","counterexample"].includes(kind))throw Error("invalid evidence kind");
  const bytes=encode({format:1,mode:"synthetic-only",kind,data});if(bytes.length>MAX)throw Error("vault object budget");
  const digest=hash(bytes),file=path.join(this.#dir,digest+".json"),tmp=path.join(this.#dir,".tmp-"+randomBytes(16).toString("hex"));
  let fd=null;
  try{
   fd=fs.openSync(tmp,"wx",0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=null;
   try{fs.linkSync(tmp,file);syncDir(this.#dir)}catch(e){if(e.code!=="EEXIST")throw e;this.get(digest)}
   return digest;
  }finally{if(fd!==null)fs.closeSync(fd);try{fs.unlinkSync(tmp)}catch(e){if(e.code!=="ENOENT")throw e}}
 }
 get(digest){
  if(typeof digest!=="string"||!HEX.test(digest))throw Error("invalid vault digest");
  const file=path.join(this.#dir,digest+".json"),fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size<1||stat.size>MAX)throw Error("invalid vault file");
   const b=Buffer.alloc(stat.size);let n=0;while(n<b.length){const k=fs.readSync(fd,b,n,b.length-n,n);if(k<=0)throw Error("truncated vault object");n+=k}
   if(fs.fstatSync(fd).size!==stat.size||hash(b)!==digest)throw Error("vault integrity failure");
   const value=JSON.parse(b.toString("utf8"));if(!strict(value,["format","mode","kind","data"])||value.format!==1||value.mode!=="synthetic-only"||!["experiment","corpus","receipt","counterexample"].includes(value.kind)||!encode(value).equals(b))throw Error("invalid vault envelope");return value;
  }finally{fs.closeSync(fd)}
 }
}
module.exports={ScientificVault,encode};
