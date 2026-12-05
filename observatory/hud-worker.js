"use strict";
importScripts("/hud/model.js");
self.onmessage=({data})=>{try{if(!data||!Number.isSafeInteger(data.id)||!["adverse","severe"].includes(data.scenario))throw Error("unsupported simulation");const baseline=MavHudModel.scenario("base"),candidate=MavHudModel.scenario(data.scenario);self.postMessage({id:data.id,baseline,candidate,findings:MavHudModel.challenge(baseline,candidate),productionAuthority:false})}catch{self.postMessage({id:data?.id,error:"Simulation unavailable"})}};
