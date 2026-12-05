"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{fixture,evaluate,tournament}=require("./arena");
test("seeded comparison reproducible",()=>assert.deepEqual(tournament(),tournament()));
test("outcome not exposed to prediction",()=>{evaluate(fixture(1,10),x=>{assert.equal("outcome" in x,false);return .5})});
test("abstention carries cost and no artificial perfect Brier score",()=>{const r=evaluate(fixture(1,10),()=>null);assert.equal(r.brier,null);assert.equal(r.coverage,0);assert.ok(Math.abs(r.decisionLoss-.2)<1e-9)});
test("invalid probability rejected",()=>assert.throws(()=>evaluate(fixture(1,1),()=>2)));
test("synthetic tournament cannot promote production",()=>assert.equal(tournament().productionPromotion,false));
