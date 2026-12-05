"use strict";
const {Hypergraph}=require("./hypergraph");
const {fit,fitSequence}=require("./phantom");
const scope={tenant:"synthetic-alpha",actor:"synthetic-operator",session:"demo-session",permissionEpoch:1,optIn:true};
const input={sourceVersion:1,observedAt:100,asOf:110,maxAgeMs:10,ndaProof:true,visibilityProof:true,requiredFields:3,presentFields:3,sourceCount:2};
function populate(g,s=scope){
 const nodes=[["deal","real-estate","deal-readiness"],["redundancy","civil-engineering","independent-load-paths"],["least-authority","cybersecurity","least-authority"],["game","game-theory","adversarial-incentives"],["risk","finance","scenario-stress"],["law","law","disclosure-review"],["ui","ui","explicit-uncertainty"]];
 for(const [id,domain,concept] of nodes)g.append(s,{kind:"node",id,revision:1,knownAt:10,validFrom:0,validTo:null,evidence:"synthetic:"+id,domain,concept});
 for(const [id,relation,members] of [["resilience-analogy","analogy",["deal","redundancy","least-authority"]],["risk-analogy","analogy",["risk","game","redundancy"]],["disclosure-dependency","depends-on",["deal","law","least-authority"]],["uncertainty-analogy","analogy",["law","ui"]]])g.append(s,{kind:"edge",id,revision:1,knownAt:10,validFrom:0,validTo:null,evidence:"synthetic:"+id,relation,members});
 return g;
}
function calibration(){
 const make=(prefix,n,context,intent,errors)=>Array.from({length:n},(_,i)=>({id:prefix+"-"+i,context,intent:i<errors?(intent==="freshness"?"readiness":"freshness"):intent}));
 return fit([...make("train-deal",240,"deal-opened","readiness",3),...make("train-review",120,"review-opened","evidence-gaps",3),...make("train-map",100,"map-opened","freshness",45)],[...make("hold-deal",240,"deal-opened","readiness",3),...make("hold-review",120,"review-opened","evidence-gaps",3),...make("hold-map",100,"map-opened","freshness",45)]);
}
function sequenceCalibration(){
 const make=(prefix,n,errors)=>Array.from({length:n},(_,i)=>({id:prefix+"-"+i,context:"deal-opened",intents:i<errors?["readiness","freshness","evidence-gaps"]:["readiness","evidence-gaps","freshness"]}));
 return fitSequence(make("sequence-train",240,3),make("sequence-hold",240,4));
}
module.exports={scope,input,populate,calibration,sequenceCalibration};
