"use strict";
importScripts("/hud/model.js");
self.onmessage=async({data})=>{
 try{
  if(!data||!Number.isSafeInteger(data.id))throw Error("invalid request");
  if(data.mode==="verify-draft"){const result=await MavHudModel.verifyDraft(data.draft);self.postMessage({id:data.id,replay:result,productionAuthority:false});return}
  if(!["adverse","severe"].includes(data.scenario))throw Error("unsupported simulation");
  const baseline=MavHudModel.scenario("base");self.postMessage({id:data.id,stage:"REFERENCE_COMPUTED",paths:baseline.summary.paths,productionAuthority:false});
  const candidate=MavHudModel.scenario(data.scenario);self.postMessage({id:data.id,stage:"CANDIDATE_COMPUTED",paths:candidate.summary.paths,productionAuthority:false});
  self.postMessage({id:data.id,baseline,candidate,findings:MavHudModel.challenge(baseline,candidate),productionAuthority:false});
 }catch{self.postMessage({id:data?.id,error:"Local computation or verification unavailable"})}
};
