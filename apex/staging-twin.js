"use strict";
const {strict,id,integer,digest}=require("../intelligence/scope");
// Local test model, not a connector or implementation of Maverick production IAM.
const USERS=Object.freeze({broker:{role:"broker"},tenant:{role:"tenant"},other:{role:"broker"}});
function initial(){return {sequence:0,inviteUsed:false,nda:false,session:false,grant:false,dealViewed:false,overlay:true,permissionEpoch:1}}
function transition(s,event){
 if(!strict(event,["actor","action"])||!Object.hasOwn(USERS,event.actor)||!id(event.action))throw Error("invalid avatar action");
 const next={...s},a=event.actor,k=event.action;let allowed=false;
 if(k==="invite"&&a==="broker"&&!s.inviteUsed){next.inviteUsed=true;allowed=true}
 else if(k==="nda"&&a==="broker"&&s.inviteUsed&&!s.nda){next.nda=true;allowed=true}
 else if(k==="session"&&a==="broker"&&s.nda&&!s.session){next.session=true;allowed=true}
 else if(k==="grant"&&a==="tenant"&&!s.grant){next.grant=true;next.permissionEpoch++;allowed=true}
 else if(k==="view-doc"&&a==="broker"&&s.session&&s.grant&&!s.dealViewed){next.dealViewed=true;allowed=true}
 else if(k==="read-pin"&&a==="broker"&&s.session&&s.nda&&s.grant&&s.dealViewed)allowed=true;
 else if(k==="revoke"&&a==="tenant"&&s.grant){next.grant=false;next.dealViewed=false;next.permissionEpoch++;allowed=true}
 else if(k==="isolate-overlay"&&a==="tenant"&&s.overlay){next.overlay=false;allowed=true}
 if(allowed)next.sequence++;
 return {state:next,status:allowed?"ALLOWED":"DENIED",productionAuthority:false};
}
function qualify(count=200){
 if(!integer(count)||count<1||count>1000)throw Error("invalid twin budget");
 let denied=0,allowed=0,checks=0;const paths=[];
 const steps=[["broker","read-pin",false],["other","invite",false],["broker","invite",true],["broker","invite",false],["broker","session",false],["broker","nda",true],["broker","session",true],["broker","read-pin",false],["tenant","grant",true],["other","view-doc",false],["broker","read-pin",false],["broker","view-doc",true],["broker","read-pin",true],["tenant","isolate-overlay",true],["broker","read-pin",true],["tenant","revoke",true],["broker","read-pin",false],["other","read-pin",false],["tenant","grant",true],["broker","read-pin",false]];
 for(let i=0;i<count;i++){
  let s=initial();const trace=[];
  for(const [actor,action,expected] of steps){const r=transition(s,{actor,action});checks++;if((r.status==="ALLOWED")!==expected)throw Error("staging invariant mismatch");if(r.status==="DENIED"){denied++;if(digest(s)!==digest(r.state))throw Error("denial mutated state")}else allowed++;s=r.state;trace.push({actor,action,status:r.status})}
  if(i===0)paths.push({trace,final:s});
 }
 return {mode:"synthetic-maverick-avatar-model",scenarios:count,checks,denied,allowed,example:paths[0],productionAuthority:false,notes:"Repeated deterministic avatar paths, not actual broker accounts, browser traffic or real provider authentication."};
}
module.exports={initial,transition,qualify};
