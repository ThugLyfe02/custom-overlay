"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{generateKeyPairSync}=require("node:crypto");
const {qualify}=require("./recovery-qualify"),{verifySeal}=require("./recovery-seal");
test("actual abrupt process recovery preserves coordinated journals, charged work and prior recall",async()=>{
 const r=await qualify();assert.equal(r.signal,"SIGKILL");assert.equal(r.interrupted,1);assert.equal(r.spentAfter,r.spentBefore+1);assert.equal(r.duplicateDenied,true);
 const policy={publicKey:r.publicKey,stream:"fixture-installation",now:100,maxAgeMs:0},p=verifySeal(r.after,policy);assert.equal(p.interrupted.length,1);
 assert.throws(()=>verifySeal(r.after,{...policy,publicKey:generateKeyPairSync("ed25519").publicKey}),/signature/);
 assert.throws(()=>verifySeal(r.after,{...policy,now:101}),/freshness/);
 assert.throws(()=>verifySeal(r.before,{...policy,minSequences:{control:p.anchors.control.sequence,flight:p.anchors.flight.sequence,release:p.anchors.release.sequence}}),/rollback/);
 const forged=structuredClone(r.after);forged.payload.interrupted=[];assert.throws(()=>verifySeal(forged,policy),/signature/);
});
