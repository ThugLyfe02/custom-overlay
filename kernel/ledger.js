"use strict";
const {digest,normalize,initial,assertState,reduce}=require("./model");
const GENESIS="0".repeat(64);
const clone=structuredClone;
const recordHash=(previous,event,stateHash,sequence)=>digest({previous,event,stateHash,sequence});
function replayPacket(packet){
 if(!packet||packet.format!==1||!Number.isSafeInteger(packet.capacity)||packet.capacity<1||packet.capacity>10000||!Array.isArray(packet.records)||packet.records.length>packet.capacity)throw Error("invalid replay packet");
 const cp=packet.checkpoint;
 if(!cp||typeof cp.head!=="string"||!/^[a-f0-9]{64}$/.test(cp.head)||!Number.isSafeInteger(cp.sequence)||cp.sequence<0)throw Error("invalid checkpoint");
 let state=clone(assertState(cp.state)),head=cp.head;
 if(state.sequence!==cp.sequence||digest(state)!==cp.stateHash)throw Error("checkpoint integrity mismatch");
 if(cp.sequence===0&&(head!==GENESIS||digest(state)!==digest(initial())))throw Error("genesis integrity mismatch");
 for(const rec of packet.records){const e=normalize(rec.event);state=reduce(state,e);const sh=digest(state);if(rec.sequence!==state.sequence||rec.previous!==head||rec.stateHash!==sh||rec.hash!==recordHash(head,e,sh,state.sequence))throw Error("record integrity mismatch");head=rec.hash}
 if(head!==packet.head||digest(state)!==packet.stateHash||state.sequence!==packet.sequence)throw Error("tip integrity mismatch");
 return state;
}
class RingLedger{
 #capacity;#state;#head=GENESIS;#records=[];#checkpoint;
 constructor(capacity=256){if(!Number.isSafeInteger(capacity)||capacity<1||capacity>10000)throw Error("invalid capacity");this.#capacity=capacity;this.#state=initial();this.#checkpoint={sequence:0,head:GENESIS,state:initial(),stateHash:digest(initial())}}
 static restore(packet){
  const verified=replayPacket(packet),l=new RingLedger(packet.capacity);
  l.#state=clone(verified);l.#head=packet.head;l.#records=clone(packet.records);l.#checkpoint=clone(packet.checkpoint);
  return l;
 }
 snapshot(){return clone(this.#state)}
 preview(raw,verifiedHash){
  const e=normalize(raw),next=reduce(this.#state,e),stateHash=digest(next);
  if(verifiedHash!==stateHash)throw Error("candidate hash mismatch");
  return {sequence:next.sequence,previous:this.#head,event:e,stateHash,hash:recordHash(this.#head,e,stateHash,next.sequence)};
 }
 append(raw,verifiedHash){const rec=this.preview(raw,verifiedHash),next=reduce(this.#state,rec.event);
 if(this.#records.length===this.#capacity){const oldest=this.#records[0],state=reduce(this.#checkpoint.state,oldest.event);if(digest(state)!==oldest.stateHash||oldest.previous!==this.#checkpoint.head||oldest.hash!==recordHash(oldest.previous,oldest.event,oldest.stateHash,oldest.sequence))throw Error("checkpoint advance integrity mismatch");this.#checkpoint={sequence:oldest.sequence,head:oldest.hash,state,stateHash:oldest.stateHash};this.#records.shift()}
 this.#records.push(rec);this.#head=rec.hash;this.#state=next;return clone(rec)}
 export(){return clone({format:1,capacity:this.#capacity,checkpoint:this.#checkpoint,records:this.#records,head:this.#head,stateHash:digest(this.#state),sequence:this.#state.sequence})}
 verify(){return replayPacket(this.export())}
 stateAt(sequence){return reconstructAt(this.export(),sequence)}
}
function reconstructAt(packet,sequence){
 replayPacket(packet);
 if(!Number.isSafeInteger(sequence)||sequence<packet.checkpoint.sequence||sequence>packet.sequence)throw Error("sequence outside retained history");
 let state=clone(packet.checkpoint.state),head=packet.checkpoint.head;
 for(const rec of packet.records){if(rec.sequence>sequence)break;state=reduce(state,rec.event);head=rec.hash}
 return {sequence,state,head,stateHash:digest(state),historical:sequence!==packet.sequence};
}
module.exports={RingLedger,replayPacket,reconstructAt};
