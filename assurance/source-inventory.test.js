"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process"),{collect,verifySource,validate}=require("./source-inventory");
test("exact checked-out source bytes and commit match; edits and inventory substitution are rejected",t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"mav-source-inventory-"));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const git=(...args)=>execFileSync("git",["-C",d,...args],{stdio:["ignore","pipe","pipe"],encoding:"utf8"}).trim();
 git("init","-q");git("config","user.name","Fixture");git("config","user.email","fixture@example.invalid");
 fs.writeFileSync(path.join(d,"source.js"),"module.exports=1;\n");fs.mkdirSync(path.join(d,"docs"));fs.writeFileSync(path.join(d,"docs","note.md"),"Synthetic.\n");git("add",".");git("commit","-qm","fixture");const commit=git("rev-parse","HEAD"),r=collect(d,commit);assert.equal(r.files.length,2);assert.equal(verifySource(d,r,commit).verified,true);
 const changed=structuredClone(r);changed.files[0].sha256="a".repeat(64);assert.throws(()=>validate(changed,commit),/digest/);assert.throws(()=>collect(d,"a".repeat(40)),/commit mismatch/);
 fs.appendFileSync(path.join(d,"source.js"),"// changed");assert.throws(()=>verifySource(d,r,commit),/source bytes differ/);
});
