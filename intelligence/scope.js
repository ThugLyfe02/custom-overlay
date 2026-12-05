"use strict";
const {createHash}=require("node:crypto");
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const strict=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
function scope(raw){
 if(!strict(raw,["tenant","actor","session","permissionEpoch","optIn"])||!id(raw.tenant)||!id(raw.actor)||!id(raw.session)||!integer(raw.permissionEpoch)||typeof raw.optIn!=="boolean")throw Error("invalid trusted synthetic scope");
 return {tenant:raw.tenant,actor:raw.actor,session:raw.session,permissionEpoch:raw.permissionEpoch,optIn:raw.optIn};
}
const scopeKey=s=>digest(scope(s));
module.exports={id,integer,strict,digest,scope,scopeKey};
