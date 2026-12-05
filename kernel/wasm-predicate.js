"use strict";
const {createHash}=require("node:crypto");
const {candidates,compile,oracle,dataset}=require("./genesis");
const FIELDS=Object.freeze(["sourceVersion","observedAt","asOf","maxAgeMs"]);
const LIMIT=BigInt(Number.MAX_SAFE_INTEGER),MAX_NODES=64,MAX_DEPTH=12;
const OPCODES=Object.freeze({and:[0x71,"bool","bool"],or:[0x72,"bool","bool"],lt:[0x53,"int","bool"],le:[0x57,"int","bool"],eq:[0x51,"int","bool"],sub:[0x7d,"int","int"]});
function uleb(n){const out=[];do{let b=n&127;n>>>=7;if(n)b|=128;out.push(b)}while(n);return out}
function sleb(n){const out=[];for(;;){let b=Number(n&127n);n>>=7n;const last=n===0n&&(b&64)===0||n===-1n&&(b&64)!==0;if(!last)b|=128;out.push(b);if(last)return out}}
const section=(id,bytes)=>[id,...uleb(bytes.length),...bytes];
const strict=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function build(raw){
 let nodes=0;
 function emit(x,depth){
  if(++nodes>MAX_NODES||depth>MAX_DEPTH)throw Error("Wasm AST budget exceeded");
  if(strict(x,["op","name"])&&x.op==="field"){
   const index=FIELDS.indexOf(x.name);if(index<0)throw Error("forbidden field");
   return {type:"int",min:0n,max:LIMIT,bytes:[0x20,index]};
  }
  if(strict(x,["op","value"])&&x.op==="const"){
   if(!Number.isSafeInteger(x.value)||x.value<0)throw Error("invalid integer constant");
   const n=BigInt(x.value);return {type:"int",min:n,max:n,bytes:[0x42,...sleb(n)]};
  }
  if(!strict(x,["op","left","right"])||!Object.hasOwn(OPCODES,x.op))throw Error("forbidden Wasm AST operation");
  const [opcode,input,output]=OPCODES[x.op],l=emit(x.left,depth+1),r=emit(x.right,depth+1);
  if(l.type!==input||r.type!==input)throw Error("Wasm AST type mismatch");
  const bytes=[...l.bytes,...r.bytes,opcode];
  if(output==="int"){
   const min=l.min-r.max,max=l.max-r.min;
   if(min < -LIMIT||max>LIMIT)throw Error("subtraction range not proven safe");
   return {type:output,min,max,bytes};
  }
  return {type:output,bytes};
 }
 const e=emit(raw,0);
 if(e.type!=="bool")throw Error("predicate must return Boolean");
 // Exactly one function (four i64 parameters, one i32 result); no memory, imports,
 // tables, loops, calls, WASI, start function, globals, or externally supplied bytecode.
 const fn=[0,...e.bytes,0x0b],name=Array.from(Buffer.from("evaluate"));
 const bytes=Uint8Array.from([0,97,115,109,1,0,0,0,
  ...section(1,[1,0x60,4,0x7e,0x7e,0x7e,0x7e,1,0x7f]),
  ...section(3,[1,0]),...section(7,[1,...uleb(name.length),...name,0,0]),
  ...section(10,[1,...uleb(fn.length),...fn])]);
 if(bytes.length>2048)throw Error("Wasm binary budget exceeded");
 return {bytes,nodes};
}
function compileWasm(raw){
 const {bytes,nodes}=build(raw),module=new WebAssembly.Module(bytes);
 if(WebAssembly.Module.imports(module).length!==0||JSON.stringify(WebAssembly.Module.exports(module))!==JSON.stringify([{name:"evaluate",kind:"function"}]))throw Error("unexpected capability surface");
 const instance=new WebAssembly.Instance(module,Object.create(null));
 const hash=createHash("sha256").update(bytes).digest("hex");
 return Object.freeze({hash,nodes,byteLength:bytes.length,imports:0,productionPromotion:false,evaluate(input){
  if(!strict(input,FIELDS)||FIELDS.some(k=>!Number.isSafeInteger(input[k])||input[k]<0))throw Error("invalid Wasm predicate inputs");
  const r=instance.exports.evaluate(...FIELDS.map(k=>BigInt(input[k])));
  if(r!==0&&r!==1)throw Error("invalid Wasm result");
  return r===1;
 }});
}
function qualify(){
 const rows=dataset(),reports=candidates().map(({id,ast})=>{
  const candidate=compileWasm(ast),reference=compile(ast);let interpreterDisagreements=0,oracleDisagreements=0;
  for(const row of rows){const actual=candidate.evaluate(row);if(actual!==reference.evaluate(row))interpreterDisagreements++;if(actual!==oracle(row))oracleDisagreements++}
  return {id,byteLength:candidate.byteLength,hash:candidate.hash,imports:candidate.imports,nodes:candidate.nodes,cases:rows.length,interpreterDisagreements,oracleDisagreements,eligibleForHumanReview:interpreterDisagreements===0&&oracleDisagreements===0,productionPromotion:false};
 });
 return {format:1,mode:"synthetic-closed-wasm-predicate",casesPerCandidate:rows.length,candidateEvaluations:rows.length*reports.length,reports,productionPromotion:false};
}
if(require.main===module){
 const r=qualify();require("node:assert/strict").equal(r.reports.filter(x=>x.eligibleForHumanReview).length,3);
 require("node:assert/strict").ok(r.reports.every(x=>x.interpreterDisagreements===0&&x.imports===0));
 console.error("WASM: "+r.candidateEvaluations+" differential evaluations; zero interpreter disagreements; 3 review-eligible; 4 rejected by oracle");
 console.log(JSON.stringify(r,null,2));
}
module.exports={compileWasm,qualify};
