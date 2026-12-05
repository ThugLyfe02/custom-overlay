"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{qualify}=require("./mission-qualify"),{verifyPackage}=require("./mission-verify");
test("complete mission package is independently replayed and tamper evidence fails closed",async()=>{
 const report=await qualify(),r=verifyPackage(report);assert.equal(r.dossiers,3);assert.equal(r.receipts,18);assert.equal(r.snapshots,15);assert.equal(r.flightEvents,24);
 const changed=structuredClone(report);changed.evidence[0].steps[0].receipt.data.result.productionAuthority=true;assert.throws(()=>verifyPackage(changed));
 const missing=structuredClone(report);missing.flightLog.pop();assert.throws(()=>verifyPackage(missing));
 const altered=structuredClone(report);altered.evidence[0].dossier.findings=[];assert.throws(()=>verifyPackage(altered));
});
