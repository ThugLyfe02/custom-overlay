"use strict";
async function run(){
 const report=await require("../intelligence/qualify").qualify();
 const capital=require("../intelligence/capital-qualify").qualify();
 const v2=require("../intelligence/capital-v2-qualify").qualify(),transfer=require("../intelligence/transfer-qualify").qualify();
 // Never export complete corpora, signing keys or execution inputs to the UI.
 // Full synthetic evidence remains in the qualification package.
 const apex=await require("../apex/qualify").qualify();
 const apexSummary={mode:apex.mode,capabilities:apex.capabilities,metrics:apex.metrics,dependentRecomputation:apex.dependentRecomputation,twin:{checks:apex.twin.checks,scenarios:apex.twin.scenarios,denied:apex.twin.denied},isolation:apex.isolation,releaseVerified:apex.release.revocationVerified,science:apex.science,results:apex.jobs.map(j=>({job:j.job,capability:j.result.capability,result:j.result.result,receipt:j.receipt,resources:j.resources})),productionAuthority:false};
 const convergence=await require("../apex/mission-qualify").qualify();
 const convergenceSummary={mode:convergence.mode,missions:convergence.missions.map(m=>({mission:m.mission,status:m.status,findings:m.findings,receipts:m.receipts.length,signed:!!m.proof,dossier:m.dossier})),flightEvents:convergence.anchor.sequence,releaseEvents:convergence.releaseAnchor.sequence,flightRecovered:convergence.flightRecovered,releaseRecovered:convergence.releaseRecovered,revoked:convergence.revoked.status,repeatComputations:convergence.repeatComputations,continuity:{spent:convergence.controlBefore.spent,budget:convergence.controlBefore.budget,cachedReceipts:convergence.controlBefore.cachedReceipts,restartReuse:convergence.restartReuse,recall:convergence.recall,controlRecovered:convergence.controlRecovered,disclosure:require("../apex/disclosure-model").qualify()},allocation:convergence.allocation,productionAuthority:false};
 const canonical={mode:v2.mode,qualification:{cases:v2.qualification.cases,mismatches:v2.qualification.mismatches,observedNetMs:v2.qualification.observedNetMs,performance:v2.qualification.performance},eligible:v2.eligible,vaultRecovered:v2.vaultRecovered,unsignedExecutionBlocked:v2.unsignedExecutionBlocked,registrySequence:v2.registry.sequence,report:v2.report,metrics:v2.metrics,productionPromotion:false};
 return {...report,capital,canonical,apex:apexSummary,convergence:convergenceSummary,transfer:{mode:transfer.mode,transfer:transfer.transfer,allocation:transfer.allocation,productionPromotion:false}};
}
if(typeof process.send!=="function")throw Error("IPC-only cognition fixture");
run().then(report=>process.send({format:1,mode:"synthetic-cognition-worker",pid:process.pid,report},err=>{if(err)process.exitCode=1;process.disconnect()})).catch(()=>{process.exitCode=1;process.disconnect()});
