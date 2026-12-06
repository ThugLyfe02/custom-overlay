"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{qualify}=require("./disclosure-model");
test("all reachable disclosure states satisfy the independent finite policy and reject four mutants",()=>{const r=qualify();assert.ok(r.reference.states>10);assert.equal(r.reference.checks,r.reference.states*27);assert.equal(r.reference.counterexamples.length,0);assert.ok(r.mutants.every(x=>x.killed));assert.deepEqual(r,qualify())});
