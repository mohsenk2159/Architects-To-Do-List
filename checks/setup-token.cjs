"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const os=require("node:os");
const {spawn}=require("node:child_process");
const {issueSetupToken, readTestState, updateTestState, persistedSnapshot, rawStorageText}=require("./setup-fixture.cjs");

const root=path.resolve(__dirname,"..");
const work=path.resolve(root,"../../work");
const scratch=fs.mkdtempSync(path.join(work,"setup-token-"));
const report={synthetic:true,startedAt:new Date().toISOString(),checks:[],limitations:["Disposable local JSON runtime; no installer UI automation or multi-process shared database claim."]};
let child,base,stderr="";
function state(dir){return readTestState(dir)||{security:{setupToken:null,setupCompletedAt:null},employees:[]};}
async function start(dir,bind="loopback"){
  child=spawn(process.execPath,[path.join(root,"server.cjs")],{cwd:root,env:{...process.env,PORT:"0",ARCHOFFICE_BIND:bind,ARCHOFFICE_DATA_DIR:dir},windowsHide:true,stdio:["ignore","pipe","pipe"]});
  stderr="";child.stderr.on("data",bytes=>stderr+=bytes);let output="";
  base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Server startup timed out: "+stderr)),15000);child.once("error",reject);child.once("exit",code=>{clearTimeout(timer);reject(Error("Server exited "+code+": "+stderr));});child.stdout.on("data",bytes=>{output+=bytes;for(const line of output.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);return;}}catch{}});});
}
async function stop(){if(child&&child.exitCode===null)await new Promise(resolve=>{child.once("exit",resolve);child.kill("SIGTERM");});child=null;}
async function request(route,method="GET",body,baseOverride=base){const headers={};if(body!==undefined)headers["content-type"]="application/json";const response=await fetch(baseOverride+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}return{status:response.status,data,text,headers:response.headers};}
async function check(name,fn){await fn();report.checks.push({name,passed:true});console.log("PASS "+name);}
const ownerBody=(token,login="setup-race-owner")=>({token,officeName:"Synthetic setup test office",name:"Synthetic owner",login,password:"Setup-token-owner-2026!"});

(async()=>{try{
  const raceDir=path.join(scratch,"race");fs.mkdirSync(raceDir,{recursive:true});
  const token=issueSetupToken(raceDir),expectedHash=crypto.createHash("sha256").update(token,"utf8").digest("hex"),expiresAt=JSON.parse(fs.readFileSync(path.join(raceDir,"setup-token.json"),"utf8")).expiresAt;
  await start(raceDir);
  await check("32-byte random token seed is imported as a hash only and expires in 30 minutes",async()=>{
    assert.equal(/^[a-f0-9]{64}$/.test(token),true);assert.equal(Buffer.from(token,"hex").length,32);
    assert.equal(fs.existsSync(path.join(raceDir,"setup-token.json")),false);
    const saved=rawStorageText(raceDir),row=state(raceDir).security.setupToken;
    assert.deepEqual(Object.keys(row).sort(),["expiresAt","hash"]);assert.equal(row.hash,expectedHash);assert.doesNotMatch(saved,new RegExp(token));
    const remaining=Date.parse(row.expiresAt)-Date.now();assert.ok(remaining>29*60*1000&&remaining<=30*60*1000);assert.equal(row.expiresAt,expiresAt);
    const session=await request("/api/session");assert.equal(session.data.setupRequired,true);assert.equal(session.data.setupAvailable,true);
  });
  await check("missing and wrong tokens are rejected without changing state",async()=>{
    const before=persistedSnapshot(raceDir);
    assert.equal((await request("/api/setup","POST",{...ownerBody(undefined)})).status,403);
    assert.equal((await request("/api/setup","POST",{...ownerBody("0".repeat(64))})).status,403);
    assert.equal(persistedSnapshot(raceDir),before);
  });
  await check("rerunning the installer cannot rotate a still-valid setup token",async()=>{
    const replacement=issueSetupToken(raceDir);await stop();await start(raceDir);const row=state(raceDir).security.setupToken;
    assert.equal(row.hash,expectedHash);assert.notEqual(row.hash,crypto.createHash("sha256").update(replacement,"utf8").digest("hex"));assert.equal(fs.existsSync(path.join(raceDir,"setup-token.json")),false);assert.equal((await request("/api/session")).data.setupAvailable,true);
  });
  await check("concurrent bootstrap requests consume one token exactly once",async()=>{
    const results=await Promise.all([request("/api/setup","POST",ownerBody(token)),request("/api/setup","POST",ownerBody(token,"setup-race-owner-2"))]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    const saved=state(raceDir);assert.equal(saved.employees.filter(row=>row.role==="OWNER").length,1);assert.equal(saved.security.setupToken,null);assert.ok(saved.security.setupCompletedAt);
    assert.doesNotMatch(rawStorageText(raceDir),new RegExp(token));
  });
  await check("setup stays disabled after restart and token reuse remains rejected",async()=>{
    await stop();await start(raceDir);const session=await request("/api/session");assert.equal(session.data.setupRequired,false);assert.notEqual(session.data.setupAvailable,true);assert.equal((await request("/api/setup","POST",ownerBody(token,"setup-restart-owner"))).status,409);
  });
  await stop();

  const expiredDir=path.join(scratch,"expired");fs.mkdirSync(expiredDir,{recursive:true});const expired=crypto.randomBytes(32).toString("hex");issueSetupToken(expiredDir,{token:expired,expiresAt:new Date(Date.now()-1000).toISOString()});
  await start(expiredDir);
  await check("expired installer seed cannot enable setup",async()=>{assert.equal(fs.existsSync(path.join(expiredDir,"setup-token.json")),false);assert.equal(state(expiredDir).security.setupToken,null);const session=await request("/api/session");assert.equal(session.data.setupRequired,true);assert.equal(session.data.setupAvailable,false);assert.equal((await request("/api/setup","POST",ownerBody(expired))).status,403);});
  await stop();

  const farFutureDir=path.join(scratch,"far-future");fs.mkdirSync(farFutureDir,{recursive:true});issueSetupToken(farFutureDir,{expiresAt:new Date(Date.now()+31*60*1000).toISOString()});
  await start(farFutureDir);
  await check("installer seed with lifetime beyond the 30-minute limit is discarded",async()=>{assert.equal(fs.existsSync(path.join(farFutureDir,"setup-token.json")),false);assert.equal(state(farFutureDir).security.setupToken,null);assert.equal((await request("/api/session")).data.setupAvailable,false);});
  await stop();

  const retryDir=path.join(scratch,"expired-reissue");fs.mkdirSync(retryDir,{recursive:true});const oldToken=issueSetupToken(retryDir);await start(retryDir);await stop();
  updateTestState(retryDir,retryState=>{retryState.security.setupToken={hash:crypto.createHash("sha256").update(oldToken,"utf8").digest("hex"),expiresAt:new Date(Date.now()-1000).toISOString()};});
  const freshToken=issueSetupToken(retryDir);await start(retryDir);
  await check("rerunning installer can replace an expired stored token with a fresh 30-minute token",async()=>{assert.equal(state(retryDir).security.setupToken.hash,crypto.createHash("sha256").update(freshToken,"utf8").digest("hex"));assert.equal(fs.existsSync(path.join(retryDir,"setup-token.json")),false);assert.equal((await request("/api/session")).data.setupAvailable,true);});
  await stop();

  const lanDir=path.join(scratch,"lan-only-setup");fs.mkdirSync(lanDir,{recursive:true});const lanToken=issueSetupToken(lanDir);await start(lanDir,"lan");
  await check("setup token remains usable through loopback and cannot be submitted through a LAN address",async()=>{
    assert.equal((await request("/api/session")).data.setupAvailable,true);
    const ip=Object.values(os.networkInterfaces()).flat().find(row=>row&&!row.internal&&row.family==="IPv4"&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(row.address))?.address;
    if(!ip){report.limitations.push("No private IPv4 interface is available; LAN-specific setup denial was not exercised.");return;}
    const lanBase="http://"+ip+":"+new URL(base).port;
    const session=await request("/api/session","GET",undefined,lanBase);assert.equal(session.status,200);assert.equal(session.data.setupAvailable,false);
    const attempt=await request("/api/setup","POST",ownerBody(lanToken,"lan-setup-owner"),lanBase);assert.equal(attempt.status,403);
    assert.equal(state(lanDir).security.setupToken.hash,crypto.createHash("sha256").update(lanToken,"utf8").digest("hex"));
  });
  await stop();

  const sidecarDir=path.join(scratch,"expired-without-restart");fs.mkdirSync(sidecarDir,{recursive:true});const nearExpiry=crypto.randomBytes(32).toString("hex");issueSetupToken(sidecarDir,{token:nearExpiry,expiresAt:new Date(Date.now()+6000).toISOString()});await start(sidecarDir);
  await check("an expired token can be renewed from a fresh installer seed without restarting the server",async()=>{
    assert.equal((await request("/api/session")).data.setupAvailable,true);
    await new Promise(resolve=>setTimeout(resolve,6200));assert.equal((await request("/api/session")).data.setupAvailable,false);
    const renewed=issueSetupToken(sidecarDir);assert.equal((await request("/api/session")).data.setupAvailable,true);
    const rejected=await request("/api/setup","POST",ownerBody("f".repeat(64),"wrong-renewal"));assert.equal(rejected.status,403);assert.equal(fs.existsSync(path.join(sidecarDir,"setup-token.json")),true);
    const created=await request("/api/setup","POST",ownerBody(renewed,"renewed-owner"));assert.equal(created.status,201,created.text);assert.equal(fs.existsSync(path.join(sidecarDir,"setup-token.json")),false);assert.equal(state(sidecarDir).security.setupToken,null);assert.ok(state(sidecarDir).security.setupCompletedAt);
  });
  assert.equal(stderr,"");report.passed=true;
}catch(error){report.passed=false;report.failure={message:error.message,stack:error.stack,stderr};console.error(error.stack);process.exitCode=1;}
finally{await stop();report.finishedAt=new Date().toISOString();fs.mkdirSync(path.join(root,"verification"),{recursive:true});fs.writeFileSync(path.join(root,"verification/setup-token.json"),JSON.stringify(report,null,2)+"\n");if(scratch.startsWith(work+path.sep))fs.rmSync(scratch,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,failure:report.failure},null,2));}
})();
