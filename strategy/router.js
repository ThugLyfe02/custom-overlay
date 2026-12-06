"use strict";
const {strict,integer,id}=require("../intelligence/scope");
const {simulate,solve}=require("./lab");
const LOCAL=new Set(["strategy.multiverse","strategy.nash","ui.syntax"]);
function route(x){
 if(!strict(x,["task","classification","budgetMs","consentExternal","providerApproved","zeroRetentionVerified"])||!id(x.task.replaceAll(".","-"))||!["synthetic","public","confidential","restricted"].includes(x.classification)||!integer(x.budgetMs)||x.budgetMs<1||x.budgetMs>60000||[x.consentExternal,x.providerApproved,x.zeroRetentionVerified].some(v=>typeof v!=="boolean"))throw Error("invalid route contract");
 if(x.classification==="restricted")return {route:"ABSTAIN",reason:"RESTRICTED_DATA",productionAuthority:false};
 if(LOCAL.has(x.task))return {route:"LOCAL_DETERMINISTIC",reason:"CLOSED_CAPABILITY",productionAuthority:false};
 if(x.budgetMs<100)return {route:"ABSTAIN",reason:"NO_QUALIFIED_FAST_MODEL",productionAuthority:false};
 if(x.classification==="confidential"||!x.consentExternal||!x.providerApproved||!x.zeroRetentionVerified)return {route:"ABSTAIN",reason:"EXTERNAL_POLICY_DENIED",productionAuthority:false};
 return {route:"FRONTIER_REVIEW_REQUIRED",reason:"NO_CONFIGURED_MODEL_ADAPTER",productionAuthority:false};
}
function dispatch(policy,input){
 const decision=route(policy);if(decision.route!=="LOCAL_DETERMINISTIC")return {decision,result:null,productionAuthority:false};
 // Existing pure closed capabilities only. No arbitrary syntax eval.
 const result=policy.task==="strategy.multiverse"?simulate(input):policy.task==="strategy.nash"?solve(input):(()=>{if(typeof input!=="string"||input.length>4096)throw Error("invalid JSON text");try{JSON.parse(input);return {valid:true}}catch{return {valid:false}}})();
 return {decision,result,productionAuthority:false};
}
module.exports={route,dispatch};
