"use strict";
const {id,integer,strict}=require("./scope");
// Exact bounded 0/1 knapsack. No job can be selected twice. Work units
// are the maximum local dispatch count, not measured CPU time.
function allocateBatch(jobs,budget){
 if(!Array.isArray(jobs)||jobs.length>32||!integer(budget)||budget>10000)throw Error("invalid allocation budget");
 const seen=new Set(),eligible=[],rejected=[];
 for(const j of jobs){
  if(!strict(j,["id","units","benefitMicros","eligible"])||!id(j.id)||seen.has(j.id)||!integer(j.units)||j.units<1||j.units>10000||!integer(j.benefitMicros)||j.benefitMicros>1000000||typeof j.eligible!=="boolean")throw Error("invalid allocation job");
  seen.add(j.id);
  if(!j.eligible||j.benefitMicros===0){rejected.push({id:j.id,reason:"NO_PROVEN_BENEFIT"});continue}
  eligible.push(j);
 }
 eligible.sort((a,b)=>a.id.localeCompare(b.id));
 const dp=Array(budget+1).fill(null);dp[0]={benefit:0,ids:[]};
 for(const j of eligible)for(let b=budget;b>=j.units;b--){
  const p=dp[b-j.units];if(!p)continue;
  const candidate={benefit:p.benefit+j.benefitMicros,ids:[...p.ids,j.id]};
  if(!dp[b]||candidate.benefit>dp[b].benefit)dp[b]=candidate;
 }
 let best=dp[0],spent=0;
 for(let b=1;b<=budget;b++)if(dp[b]&&dp[b].benefit>best.benefit){best=dp[b];spent=b}
 const chosen=new Set(best.ids);
 for(const j of eligible)if(!chosen.has(j.id))rejected.push({id:j.id,reason:"OPPORTUNITY_COST"});
 return {selected:best.ids,rejected,spent,remaining:budget-spent,projectedBenefitMicros:best.benefit,productionAuthority:false};
}
module.exports={allocateBatch};
