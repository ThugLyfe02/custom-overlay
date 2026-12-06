"use strict";
const {id,integer,strict,digest}=require("./scope");
const PANELS=Object.freeze(["neshama","omnis","phantom"]);
const FIXED=Object.freeze(["authority","evidence-status","navigation"]);
function rows(raw){
 if(!Array.isArray(raw)||raw.length<1||raw.length>10000)throw Error("invalid layout corpus");
 return raw.map(x=>{if(!strict(x,["id","target"])||!id(x.id)||!PANELS.includes(x.target))throw Error("invalid layout task");return {id:x.id,target:x.target}});
}
function evaluate(order,holdout){
 if(!Array.isArray(order)||order.length!==PANELS.length||new Set(order).size!==PANELS.length||order.some(x=>!PANELS.includes(x)))throw Error("forbidden layout mutation");
 const sum=holdout.reduce((a,x)=>a+order.indexOf(x.target)+1,0);
 return {logicalSteps:sum,meanLogicalSteps:sum/holdout.length};
}
function qualifyLayout(training,holdout){
 const train=rows(training),test=rows(holdout),ids=new Set();
 if(train.length<32||test.length<64)throw Error("insufficient layout evidence");
 for(const x of [...train,...test]){if(ids.has(x.id))throw Error("duplicate or leaked layout task");ids.add(x.id)}
 const counts=Object.fromEntries(PANELS.map(x=>[x,0]));for(const x of train)counts[x.target]++;
 const baseline=[...PANELS],candidate=[...PANELS].sort((a,b)=>counts[b]-counts[a]||PANELS.indexOf(a)-PANELS.indexOf(b));
 const a=evaluate(baseline,test),b=evaluate(candidate,test);
 const result={mode:"synthetic-layout-review",baselineOrder:baseline,candidateOrder:candidate,fixed:[...FIXED],trainingDigest:digest(train),holdoutDigest:digest(test),trainingSamples:train.length,holdoutSamples:test.length,baseline:a,candidate:b,eligibleForPreview:b.logicalSteps<a.logicalSteps,productionPromotion:false,notes:"Logical ordered-navigation steps in a synthetic fixture, not measured human clicks, satisfaction or time."};
 return {...result,reportDigest:digest(result)};
}
function fixture(){
 const make=(prefix,n)=>Array.from({length:n},(_,i)=>({id:prefix+"-"+i,target:i%10<7?"phantom":i%10<9?"omnis":"neshama"}));
 return qualifyLayout(make("layout-train",200),make("layout-hold",300));
}
module.exports={PANELS,FIXED,qualifyLayout,fixture};
