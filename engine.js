/* AEGIS deterministic synthetic simulation. No network or production authority. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.Aegis=api})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const faults={
maps:{name:"Geospatial provider interruption",service:"MAPS",severity:"medium",description:"Live geocoding unavailable",effect:"Existing saved targets remain readable; coordinate creation is deferred.",action:"Isolate provider and use approved cached context"},
ai:{name:"Inference gateway interruption",service:"MAVAI",severity:"medium",description:"Intelligence enrichment temporarily unavailable",effect:"Manual deal intake continues; enrichment requests are queued.",action:"Trip inference circuit breaker"},
sms:{name:"Identity delivery failure",service:"ACCESS",severity:"high",description:"SMS verification cannot be delivered",effect:"Existing sessions remain policy-bound; new verifications are blocked.",action:"Pause new invitations and preserve verification requirements"},
nda:{name:"Disclosure verification outage",service:"DISCLOSURE",severity:"critical",description:"NDA proof temporarily unavailable",effect:"New restricted disclosures fail closed until authoritative proof returns.",action:"Freeze new disclosures and verify NDA evidence"},
events:{name:"Observability stream interruption",service:"TELEMETRY",severity:"medium",description:"Overlay events are no longer fresh",effect:"Maverick core continues; intelligence becomes stale.",action:"Isolate collector and replay checkpoint"},
duplicate:{name:"Repeated ingestion event",service:"INGESTION",severity:"medium",description:"Duplicate delivery detected",effect:"Duplicate suppressed in synthetic idempotency model.",action:"Quarantine repeated delivery and inspect source key"},
tenant:{name:"Cross-tenant disclosure attempt",service:"SECURITY",severity:"critical",description:"Unauthorized cross-scope data request",effect:"Request denied and sensitive document references withheld.",action:"Contain simulated session and preserve evidence"},
database:{name:"Primary persistence failure",service:"DATABASE",severity:"critical",description:"Core persistence unavailable",effect:"Writes pause rather than report false success; recovery requires reconciliation.",action:"Execute controlled restore plan and verify durable writes"}
};
const initial=()=>({faults:{},plans:{},events:[],revision:0,overlay:true,seq:0,learned:{},scenario:"standby"});
function append(s,e,result,detail){s.seq++;s.events.push({seq:s.seq,event:{...e},result,detail});return s}
function step(state,e){if(!e||typeof e.type!=="string")throw Error("invalid event");const s=JSON.parse(JSON.stringify(state)),deny=d=>append(s,e,"DENIED",d);
if(e.type==="overlay"){s.overlay=!!e.online;s.revision++;return append(s,e,"ACCEPTED",s.overlay?"AEGIS restarted; stale plans remain invalid":"AEGIS isolated; Maverick continues independently")}
if(e.type==="inject"){if(!faults[e.fault])return deny("Unknown incident");if(s.faults[e.fault]&&s.faults[e.fault].status!=="verified")return deny("Incident already unresolved");s.faults[e.fault]={status:"active",since:s.seq+1};s.revision++;return append(s,e,"DETECTED",faults[e.fault].effect)}
if(!s.overlay)return deny("Overlay offline: no control-plane operation is permitted");
if(e.type==="propose"){if(!s.faults[e.fault]||s.faults[e.fault].status!=="active")return deny("No matching active incident");const id="P"+(s.seq+1);s.plans[id]={fault:e.fault,revision:s.revision,approvals:[],status:"pending"};return append(s,e,"PROPOSED",id+": "+faults[e.fault].action)}
if(e.type==="approve"||e.type==="execute"){const p=s.plans[e.id];if(!p||p.status!=="pending")return deny("No pending plan");if(p.revision!==s.revision)return deny("Incident topology changed; stale plan rejected");
if(e.type==="approve"){if(!["operator","reviewer"].includes(e.actor))return deny("Actor lacks approval authority");if(p.approvals.includes(e.actor))return deny("Duplicate approval is not independent");p.approvals.push(e.actor);return append(s,e,"APPROVED",e.id+" by "+e.actor)}
if(e.actor!=="executor")return deny("Only dedicated executor may apply recovery");if(p.approvals.length!==2)return deny("Two independent approvals required");p.status="applied";s.faults[p.fault].status="contained";s.revision++;return append(s,e,"CONTAINED","Recovery action modeled; independent verification still required")}
if(e.type==="verify"){const f=s.faults[e.fault];if(!f||f.status!=="contained")return deny("Containment must precede verification");if(e.actor!=="verifier"||e.probe!==true)return deny("Independent successful synthetic probe required");f.status="verified";s.learned[e.fault]=(s.learned[e.fault]||0)+1;s.revision++;return append(s,e,"VERIFIED","Synthetic postcondition passed; regression candidate recorded")}
return deny("Unknown action")}
function replay(events){return events.reduce(step,initial())}
function health(s){const active=Object.keys(s.faults).filter(k=>s.faults[k].status!=="verified");return {core:active.includes("database")?"WRITES PAUSED":active.some(k=>["maps","ai","sms","nda"].includes(k))?"DEGRADED":"AVAILABLE",overlay:!s.overlay?"OFFLINE":active.includes("events")?"STALE":"OBSERVING",unresolved:active.length,critical:active.filter(k=>faults[k].severity==="critical").length,regressions:Object.values(s.learned).reduce((a,b)=>a+b,0),disclosure:active.includes("nda")?"RESTRICTED":"ENFORCED"}}
return {faults,initial,step,replay,health}
});