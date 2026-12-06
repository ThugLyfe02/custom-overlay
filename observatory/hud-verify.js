"use strict";
const fs=require("node:fs"),{verifyDraft}=require("./hud-model");
async function main(){const filename=process.argv[2];if(!filename)throw Error("usage: node observatory/hud-verify.js draft.json");const stat=fs.statSync(filename);if(!stat.isFile()||stat.size<1||stat.size>512*1024)throw Error("draft file budget");const result=await verifyDraft(JSON.parse(fs.readFileSync(filename,"utf8")));console.error("HUD REPLAY: "+result.branches+" local branch(es); exact numerical replay verified");console.log(JSON.stringify(result,null,2))}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
