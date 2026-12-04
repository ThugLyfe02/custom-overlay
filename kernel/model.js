"use strict";
const {createHash}=require("node:crypto");
const SERVICES=Object.freeze(["ACCESS","DEALS","DISCLOSURE","INGESTION","MAPS","MAVAI","PERSISTENCE","TELEMETRY"]);
const STATUSES=Object.freeze(["available","degraded","unavailable","unknown"]);
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const keys=(value,expected)=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k));
function normalize(raw){
 if(!keys(raw,["type","service","sourceVersion","observedAt","status","evidence"])||raw.type!=="observe"||!SERVICES.includes(raw.service)||!STATUSES.includes(raw.status)||!Number.isSafeInteger(raw.sourceVersion)||raw.sourceVersion<1||!Number.isSafeInteger(raw.observedAt)||raw.observedAt<0||typeof raw.evidence!=="string"||!/^synthetic:[A-Za-z0-9_-]{1,80}$/.test(raw.evidence))throw Error("invalid synthetic observation");
 return {type:"observe",service:raw.service,sourceVersion:raw.sourceVersion,observedAt:raw.observedAt,status:raw.status,evidence:raw.evidence};
}
function initial(){return {sequence:0,services:Object.fromEntries(SERVICES.map(s=>[s,{sourceVersion:0,observedAt:0,status:"unknown",evidence:null}]))}}
function assertState(s){
 if(!keys(s,["sequence","services"])||!Number.isSafeInteger(s.sequence)||s.sequence<0||!keys(s.services,SERVICES))throw Error("invalid state");
 let total=0;
 for(const name of SERVICES){const x=s.services[name];if(!keys(x,["sourceVersion","observedAt","status","evidence"])||!Number.isSafeInteger(x.sourceVersion)||x.sourceVersion<0||!Number.isSafeInteger(x.observedAt)||x.observedAt<0||!STATUSES.includes(x.status))throw Error("invalid service state");
 if(x.sourceVersion===0){if(x.observedAt!==0||x.status!=="unknown"||x.evidence!==null)throw Error("invalid genesis")}else if(typeof x.evidence!=="string"||!/^synthetic:[A-Za-z0-9_-]{1,80}$/.test(x.evidence))throw Error("invalid evidence reference");total+=x.sourceVersion}
 if(total!==s.sequence)throw Error("state sequence mismatch");
 return s;
}
function reduce(state,raw){
 assertState(state);const e=normalize(raw),previous=state.services[e.service];
 if(e.sourceVersion!==previous.sourceVersion+1)throw Error("source version gap or stale observation");
 if(e.observedAt<previous.observedAt)throw Error("observation time regressed");
 if(state.sequence>=Number.MAX_SAFE_INTEGER)throw Error("sequence exhausted");
 return {sequence:state.sequence+1,services:{...state.services,[e.service]:{sourceVersion:e.sourceVersion,observedAt:e.observedAt,status:e.status,evidence:e.evidence}}};
}
module.exports={SERVICES,STATUSES,digest,normalize,initial,assertState,reduce};
