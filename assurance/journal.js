"use strict";
const fs=require("node:fs");const {Projection,normalize,digest}=require("./projection");
class Journal{
 constructor(path){this.path=path;this.poisoned=false;this.projection=new Projection();this.events=[];this.fd=fs.openSync(path,"ax+",0o600)}
 static recover(path){const j=Object.create(Journal.prototype);j.path=path;j.poisoned=false;j.projection=new Projection();j.events=[];const raw=fs.readFileSync(path,"utf8");if(raw&&!raw.endsWith("\n"))throw Error("incomplete journal; operator reconciliation required");for(const line of raw.split("\n").filter(Boolean)){const record=JSON.parse(line);const event=normalize(record.event);if(record.previous!==j.projection.head||record.checksum!==digest([record.previous,event]))throw Error("journal integrity mismatch");if(j.projection.apply(event)!=="accepted")throw Error("duplicate journal record");j.events.push(event)}j.fd=fs.openSync(path,"a",0o600);return j}
 append(raw){if(this.poisoned||this.fd===null)throw Error("journal unavailable");const event=normalize(raw),next=new Projection();for(const e of this.events)next.apply(e);const result=next.apply(event);if(result==="duplicate")return result;const previous=this.projection.head,line=Buffer.from(JSON.stringify({previous,event,checksum:digest([previous,event])})+"\n");try{let n=0;while(n<line.length){const written=fs.writeSync(this.fd,line,n,line.length-n);if(written<=0)throw Error("short write");n+=written}fs.fsyncSync(this.fd)}catch(err){this.poisoned=true;throw err}this.events.push(event);this.projection=next;return result}
 close(){if(this.fd!==null){fs.closeSync(this.fd);this.fd=null}}
}
module.exports={Journal};
