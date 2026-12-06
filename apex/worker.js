"use strict";
const {run}=require("./capabilities");
const MAX=65536+1024;let chunks=[],size=0;
process.stdin.on("data",b=>{size+=b.length;if(size>MAX){process.exitCode=64;process.stdin.destroy();return}chunks.push(b)});
process.stdin.on("end",()=>{
 try{
  const request=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!request||Object.keys(request).length!==2||typeof request.capability!=="string"||!Object.hasOwn(request,"input"))throw Error("invalid request");
  const result=run(request.capability,request.input);
  process.stdout.write(JSON.stringify(result)+"\n");
 }catch{process.exitCode=65}
});
