"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const report=JSON.parse(fs.readFileSync(process.argv[2]||"kernel.json","utf8"));
assert.equal(report.mode,"synthetic-local-worker-threads");
assert.equal(report.productionAuthority,false);
assert.equal(report.deadlineMs,150);
assert.equal(report.verifiedSequence,140);
assert.equal(report.checkpointSequence,108);
assert.equal(report.retainedRecords,32);
assert.match(report.head,/^[a-f0-9]{64}$/);
assert.equal(report.observations.length,25);
const groups=[["Warm verified commit",report.warm,100],["Single fault end-to-end",report.singleFaultEndToEnd,25],["Known-good worker replacement",report.workerReplacement,25],["No-quorum decision plus repair",report.noQuorumEndToEnd,5]];
for(const [label,metric,n] of groups){assert.equal(metric.n,n,label);for(const k of ["p50Ms","p95Ms","p99Ms","maxMs"])assert.ok(Number.isFinite(metric[k])&&metric[k]>=0,label+" "+k);assert.ok(metric.p50Ms<=metric.p95Ms&&metric.p95Ms<=metric.p99Ms&&metric.p99Ms<=metric.maxMs)}
for(const row of report.observations){assert.equal(row.votes.filter(v=>v.accepted).length,2);assert.equal(row.replacements.length,1);assert.equal(row.replacements[0].status,"replaced")}
const summary=["## Ouroboros kernel — measured CI qualification","","Synthetic local worker-thread execution; not production latency.","","| Path | Samples | p50 ms | p95 ms | p99 ms | Max ms |","|---|---:|---:|---:|---:|---:|",...groups.map(([label,m])=>"| "+label+" | "+m.n+" | "+m.p50Ms+" | "+m.p95Ms+" | "+m.p99Ms+" | "+m.maxMs+" |"),"","- Verified state transitions: "+report.verifiedSequence,"- Retained observations: "+report.retainedRecords+"; checkpoint: "+report.checkpointSequence,"- 12 ms replacement aspiration (measured p99): "+(report.workerReplacement.p99Ms<=12?"met on this run":"not met on this run"),"- 150 ms request deadline is configured, not a hard real-time guarantee.","- Production authority: none.","- Raw per-fault observations and provenance: synthetic-qualification artifact."].join("\n")+"\n";
process.stdout.write(summary);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
