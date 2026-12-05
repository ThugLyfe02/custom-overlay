"use strict";
const {integer}=require("../intelligence/scope");
class AirTraffic{
 #critical=[];#normal=[];#active=0;#limit;#reserve;#concurrency;#closed=false;#streak=0;#waiters=[];
 #metrics={admitted:0,rejected:0,completed:0,peakActive:0,peakQueued:0};
 constructor({maxQueued=16,reserve=4,concurrency=3}={}){
  if(!integer(maxQueued)||maxQueued<2||maxQueued>64||!integer(reserve)||reserve<1||reserve>=maxQueued||!integer(concurrency)||concurrency<1||concurrency>3)throw Error("invalid traffic budget");this.#limit=maxQueued;this.#reserve=reserve;this.#concurrency=concurrency;
 }
 submit(run,{critical=false}={}){
  if(typeof run!=="function"||typeof critical!=="boolean")throw Error("invalid traffic request");
  const queued=this.#critical.length+this.#normal.length;
  if(this.#closed||queued>=this.#limit||!critical&&this.#normal.length>=this.#limit-this.#reserve){this.#metrics.rejected++;return Promise.resolve({status:"CAPACITY"})}
  this.#metrics.admitted++;
  const p=new Promise((resolve,reject)=>(critical?this.#critical:this.#normal).push({run,resolve,reject}));
  this.#metrics.peakQueued=Math.max(this.#metrics.peakQueued,queued+1);this.#pump();return p;
 }
 #pump(){
  while(this.#active<this.#concurrency&&(this.#critical.length||this.#normal.length)){
   const high=this.#critical.length&&(this.#streak<3||!this.#normal.length),job=high?this.#critical.shift():this.#normal.shift();
   this.#streak=high?Math.min(3,this.#streak+1):0;this.#active++;this.#metrics.peakActive=Math.max(this.#metrics.peakActive,this.#active);
   Promise.resolve().then(job.run).then(job.resolve,job.reject).finally(()=>{this.#active--;this.#metrics.completed++;this.#pump()});
  }
  if(!this.#active&&!this.#critical.length&&!this.#normal.length)for(const r of this.#waiters.splice(0))r();
 }
 drain(){return !this.#active&&!this.#critical.length&&!this.#normal.length?Promise.resolve():new Promise(r=>this.#waiters.push(r))}
 async close(){this.#closed=true;await this.drain()}
 metrics(){return {...this.#metrics,active:this.#active,queued:this.#normal.length+this.#critical.length}}
}
module.exports={AirTraffic};
