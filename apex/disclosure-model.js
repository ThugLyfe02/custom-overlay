"use strict";
const {initial,transition}=require("./staging-twin"),{canonicalDigest}=require("./proof");
// The state quotient deliberately removes audit sequence and absolute epoch;
// only their transition deltas matter to the permission predicates.
const ACTORS=["broker","tenant","other"],ACTIONS=["invite","nda","session","grant","view-doc","read-pin","revoke","isolate-overlay","unknown"];
const FIELDS=["inviteUsed","nda","session","grant","dealViewed","overlay"];
const key=s=>FIELDS.map(k=>Number(s[k])).join("");
function oracle(s,a,k){
 switch(k){
 case"invite":return a==="broker"&&!s.inviteUsed;
 case"nda":return a==="broker"&&s.inviteUsed&&!s.nda;
 case"session":return a==="broker"&&s.nda&&!s.session;
 case"grant":return a==="tenant"&&!s.grant;
 case"view-doc":return a==="broker"&&s.session&&s.grant&&!s.dealViewed;
 case"read-pin":return a==="broker"&&s.inviteUsed&&s.nda&&s.session&&s.grant&&s.dealViewed;
 case"revoke":return a==="tenant"&&s.grant;
 case"isolate-overlay":return a==="tenant"&&s.overlay;
 default:return false;
 }
}
function explore(step=transition){
 const start=initial(),queue=[{state:start,path:[]}],seen=new Set([key(start)]),counterexamples=[],coverage={};let checks=0,allowed=0,denied=0;
 const fail=(property,path)=>{if(counterexamples.length<16)counterexamples.push({property,path})};
 for(let i=0;i<queue.length;i++){
  const {state:s,path}=queue[i];
  for(const actor of ACTORS)for(const action of ACTIONS){
   const event={actor,action},trace=[...path,event],r=step(structuredClone(s),event),next=r.state,ok=r.status==="ALLOWED";checks++;if(ok)allowed++;else denied++;
   coverage[action]=(coverage[action]??0)+1;
   if(ok!==oracle(s,actor,action))fail("authorization",trace);
   if(r.productionAuthority!==false)fail("authority",trace);
   if(!ok&&canonicalDigest(s)!==canonicalDigest(next))fail("denial-mutated-state",trace);
   if(next.sequence!==s.sequence+(ok?1:0))fail("sequence",trace);
   if(next.permissionEpoch!==s.permissionEpoch+(ok&&["grant","revoke"].includes(action)?1:0))fail("epoch",trace);
   if(next.nda&&!next.inviteUsed||next.session&&!next.nda||next.dealViewed&&(!next.session||!next.grant))fail("state-invariant",trace);
   if(ok&&action==="revoke"&&(next.grant||next.dealViewed))fail("revocation",trace);
   if(s.inviteUsed&&!next.inviteUsed||!s.overlay&&next.overlay)fail("monotonicity",trace);
   if(ok&&action==="isolate-overlay"&&FIELDS.filter(k=>k!=="overlay").some(k=>next[k]!==s[k]))fail("core-independence",trace);
   if(ok&&action==="read-pin"&&FIELDS.some(k=>next[k]!==s[k]))fail("read-mutated-state",trace);
   const n=key(next);if(!seen.has(n)){seen.add(n);queue.push({state:next,path:trace})}
  }
 }
 return {mode:"synthetic-exhaustive-state-quotient",states:seen.size,checks,allowed,denied,coverage,counterexamples,productionAuthority:false,notes:"Finite six-Boolean model, all three actors and nine actions from every reachable abstract state; sequence and epoch deltas checked. Not production IAM verification."};
}
function qualify(){
 const reference=explore(),mutants=[
  ["disclosure-bypass",(s,e)=>e.action==="read-pin"&&e.actor==="other"?{state:{...s,sequence:s.sequence+1},status:"ALLOWED",productionAuthority:false}:transition(s,e)],
  ["stale-disclosure",(s,e)=>{const r=transition(s,e);if(e.action==="revoke"&&r.status==="ALLOWED")r.state.dealViewed=s.dealViewed;return r}],
  ["denial-mutation",(s,e)=>{const r=transition(s,e);if(r.status==="DENIED")r.state.sequence++;return r}],
  ["overlay-core-coupling",(s,e)=>{const r=transition(s,e);if(e.action==="isolate-overlay"&&r.status==="ALLOWED")r.state.session=false;return r}]
 ].map(([id,fn])=>({id,...explore(fn)}));
 return {reference,mutants:mutants.map(x=>({id:x.id,states:x.states,checks:x.checks,counterexamples:x.counterexamples,killed:x.counterexamples.length>0})),productionAuthority:false};
}
if(require.main===module){const r=qualify();require("node:assert/strict").equal(r.reference.counterexamples.length,0);require("node:assert/strict").ok(r.mutants.every(x=>x.killed));console.error("DISCLOSURE: "+r.reference.states+" reachable abstract states; "+r.reference.checks+" transitions; "+r.mutants.filter(x=>x.killed).length+" mutants rejected");console.log(JSON.stringify(r,null,2))}
module.exports={explore,qualify};
