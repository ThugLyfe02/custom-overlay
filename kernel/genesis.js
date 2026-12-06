"use strict";
const {digest}=require("./model");
const fields=new Set(["sourceVersion","observedAt","asOf","maxAgeMs"]);
const operators=Object.freeze({and:["bool","bool","bool"],or:["bool","bool","bool"],lt:["int","int","bool"],le:["int","int","bool"],eq:["int","int","bool"],sub:["int","int","int"]});
function compile(raw){
 let nodes=0;const visit=(x,depth)=>{
  if(++nodes>64||depth>12||!x||typeof x!=="object"||Array.isArray(x))throw Error("AST budget or shape violation");
  if(x.op==="field"){if(Object.keys(x).length!==2||!Object.hasOwn(x,"name")||!fields.has(x.name))throw Error("unknown field");return {type:"int",run:s=>s[x.name]}}
  if(x.op==="const"){if(Object.keys(x).length!==2||!Object.hasOwn(x,"value")||!Number.isSafeInteger(x.value)||x.value<0)throw Error("invalid constant");return {type:"int",run:()=>x.value}}
  if(!Object.hasOwn(operators,x.op)||Object.keys(x).length!==3||!Object.hasOwn(x,"left")||!Object.hasOwn(x,"right"))throw Error("operator forbidden");
  const [a,b,out]=operators[x.op],l=visit(x.left,depth+1),r=visit(x.right,depth+1);
  if(l.type!==a||r.type!==b)throw Error("AST type mismatch");
  const f=(u,v)=>{switch(x.op){case"and":return u&&v;case"or":return u||v;case"lt":return u<v;case"le":return u<=v;case"eq":return u===v;case"sub":{const n=u-v;if(!Number.isSafeInteger(n))throw Error("unsafe arithmetic");return n}}};
  return {type:out,run:s=>f(l.run(s),r.run(s))}
 };
 // Immutable clone prevents caller mutation from changing compiled meaning.
 const ast=structuredClone(raw),compiled=visit(ast,0);
 if(compiled.type!=="bool")throw Error("predicate must be Boolean");
 return {digest:digest(ast),nodes,evaluate(input){
  if(!input||Object.keys(input).length!==fields.size||[...fields].some(k=>!Object.hasOwn(input,k)||!Number.isSafeInteger(input[k])||input[k]<0))throw Error("invalid predicate input");
  return compiled.run(input)
 }};
}
const field=name=>({op:"field",name}),constant=value=>({op:"const",value}),op=(name,left,right)=>({op:name,left,right});
const v=()=>field("sourceVersion"),obs=()=>field("observedAt"),now=()=>field("asOf"),age=()=>field("maxAgeMs");
const positive=()=>op("lt",constant(0),v()),notFuture=()=>op("le",obs(),now()),fresh=()=>op("le",op("sub",now(),obs()),age());
const canonical=()=>op("and",positive(),op("and",notFuture(),fresh()));
function candidates(){return [
 {id:"canonical",ast:canonical()},
 {id:"reassociated",ast:op("and",op("and",positive(),notFuture()),fresh())},
 {id:"threshold-rewrite",ast:op("and",positive(),op("and",notFuture(),op("le",op("sub",now(),age()),obs())))},
 {id:"omit-revocation-of-unknown",ast:op("and",notFuture(),fresh())},
 {id:"omit-future-check",ast:op("and",positive(),fresh())},
 {id:"off-by-one",ast:op("and",positive(),op("and",notFuture(),op("lt",op("sub",now(),obs()),age())))},
 {id:"overbroad-or",ast:op("or",positive(),op("and",notFuture(),fresh()))}
 ]}
function oracle(x){if(x.sourceVersion===0)return false;if(x.observedAt>x.asOf)return false;return x.observedAt>=x.asOf-x.maxAgeMs}
function dataset(seed=20261204,count=4096){
 let r=seed>>>0;const next=n=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return r%n};
 const rows=[];for(const sourceVersion of [0,1,2])for(const observedAt of [0,1,10,11,Number.MAX_SAFE_INTEGER])for(const asOf of [0,1,10,11,Number.MAX_SAFE_INTEGER])for(const maxAgeMs of [0,1,10,Number.MAX_SAFE_INTEGER])rows.push({sourceVersion,observedAt,asOf,maxAgeMs});
 for(let i=0;i<count;i++)rows.push({sourceVersion:next(4),observedAt:next(10000),asOf:next(10000),maxAgeMs:next(10000)});
 return rows;
}
function qualify(){
 const rows=dataset(),reports=candidates().map(({id,ast})=>{
  const p=compile(ast);let mismatches=0;const examples=[];
  for(const row of rows){const expected=oracle(row),actual=p.evaluate(row);if(expected!==actual){mismatches++;if(examples.length<3)examples.push({row,expected,actual})}}
  return {id,astDigest:p.digest,nodes:p.nodes,cases:rows.length,mismatches,examples,eligibleForHumanReview:mismatches===0,productionPromotion:false}
 });
 return {format:1,mode:"synthetic-restricted-ast",seed:20261204,fixtureDigest:digest(rows),cases:rows.length,reports,productionPromotion:false,notes:"A closed typed AST interpreter, not arbitrary generated JavaScript. The independent oracle covers one freshness predicate, not general program equivalence."}
}
if(require.main===module)console.log(JSON.stringify(qualify(),null,2));
module.exports={compile,candidates,oracle,dataset,qualify};
