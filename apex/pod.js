"use strict";
const fs=require("node:fs"),path=require("node:path"),{spawn}=require("node:child_process");
const {describe}=require("./capabilities"),{digest}=require("../intelligence/scope"),{encode}=require("../intelligence/scientific-vault");
const MAX=256*1024,KNOWN=new Map(describe().map(x=>[x.capability,x.domain]));
function runPod(capability,input,{deadlineMs=4000}={}){
 if(!KNOWN.has(capability)||!Number.isSafeInteger(deadlineMs)||deadlineMs<50||deadlineMs>10000)throw Error("invalid pod request");
 const bytes=Buffer.from(JSON.stringify({capability,input}));
 if(bytes.length>65536+1024)throw Error("pod input budget");
 const limited=process.platform==="linux"&&fs.existsSync("/usr/bin/prlimit");
 const entry=path.join(__dirname,"worker.js"),nodeArgs=["--max-old-space-size=128",entry];
 const command=limited?"/usr/bin/prlimit":process.execPath,args=limited?["--cpu=2:3","--nofile=128:128","--fsize=1048576:1048576","--",process.execPath,...nodeArgs]:nodeArgs;
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{cwd:__dirname,env:{NODE_ENV:"test"},stdio:["pipe","pipe","ignore"]});
  let size=0,chunks=[],failure=null,finished=false;
  const finish=(err,value)=>{if(finished)return;finished=true;clearTimeout(timer);err?reject(err):resolve(value)};
  const kill=reason=>{failure??=Error(reason);child.kill("SIGKILL")};
  const timer=setTimeout(()=>kill("pod wall deadline"),deadlineMs);
  child.stdout.on("data",b=>{size+=b.length;if(size>MAX){kill("pod output budget");return}if(!failure)chunks.push(b)});
  child.stdin.on("error",()=>kill("pod input failure"));
  child.once("error",()=>finish(Error("pod spawn failure")));
  child.once("close",(code,signal)=>{
   if(failure||code!==0||signal)return finish(failure??Error("pod failed"));
   try{const result=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(result?.format!==1||result.mode!=="synthetic-apex"||result.capability!==capability||result.domain!==KNOWN.get(capability)||result.inputDigest!==digest(JSON.parse(encode(input)))||result.productionAuthority!==false)throw Error("pod result binding mismatch");
    finish(null,{result,resources:{backend:limited?"linux-prlimit":"node-process",cpuLimitSeconds:limited?3:null,heapLimitMiB:128,deadlineMs,hardMemoryLimit:false,securitySandbox:false}});
   }catch(e){finish(e)}
  });
  child.stdin.end(bytes);
 });
}
module.exports={runPod};
