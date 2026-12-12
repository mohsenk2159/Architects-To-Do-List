"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {spawn}=require("node:child_process");
const {issueSetupToken}=require("./setup-fixture.cjs");
const createReliability=require("../reliability.cjs");
const work=path.resolve(__dirname,"..","work","trash-permanent-"+crypto.randomUUID()),fileDir=path.join(work,"files"),dataDir=path.join(work,"data");
const uid=()=>crypto.randomUUID();
function fixture({shared=false,closed=false}={}){
  fs.mkdirSync(fileDir,{recursive:true});fs.mkdirSync(dataDir,{recursive:true});
  const fileId=uid(),trashId=uid(),projectId=uid(),bytes=Buffer.from("isolated document bytes"),record={id:fileId,name:"plan.pdf",mime:"application/pdf",size:bytes.length,scope:"PROJECT",projectId,version:2},trashRecord=closed?{id:uid(),projectId,date:"2026-01-15",amount:"100"}:record;
  fs.writeFileSync(path.join(fileDir,fileId+".bin"),bytes);
  const entry={id:trashId,collection:closed?"expenses":"files",recordId:trashRecord.id,name:record.name,deletedAt:new Date().toISOString(),deletedBy:"Owner",deletedById:uid(),version:4,record:trashRecord,removed:closed?[{collection:"files",record}]:[],links:[]};
  let db={files:shared?[{...record,id:uid()}]:[],reliability:{version:1,trash:[entry,...(shared?[{id:uid(),collection:"files",recordId:fileId,record,removed:[]}]:[])],periods:closed?[{id:uid(),projectId,throughDate:"2026-01-31",status:"CLOSED"}]:[],financialAudit:[]}};
  const after=[],rollback=[],audits=[];const assertFn=(ok,message,status)=>{if(!ok){const error=new Error(message);error.status=status||400;throw error;}};
  const api=createReliability({getDb:()=>db,setDb:next=>{db=next;},dataDir,fileDir,collections:["files","expenses","receipts","paymentStages","projects","bankAccounts"],assert:assertFn,id:uid,now:()=>new Date().toISOString(),audit:(...args)=>audits.push(args),date:()=>{},isOwner:()=>true,canFinance:()=>true,projectFinance:()=>true,find:()=>undefined,validateFinancialChange:()=>{},validate:()=>{},requireCurrentPassword:()=>{},afterCommit:fn=>after.push(fn),onRollback:fn=>rollback.push(fn),sessions:new Map()});
  return{api,db:()=>db,setDb:value=>{db=value;},entry,fileId,trashId,bytes,after,rollback,audits};
}
try{
  const committed=fixture();
  const result=committed.api.permanentlyDeleteTrash({id:uid(),name:"Owner"},committed.trashId,{version:4});
  assert.equal(result.deleted,true);assert.equal(result.files,1);assert.equal(committed.db().reliability.trash.length,0);
  const stage=fs.readdirSync(fileDir).find(name=>name.startsWith(committed.fileId+".bin.deleted-"));assert.ok(stage,"blob stays staged until transaction commit");assert.ok(fs.existsSync(path.join(fileDir,stage)));
  committed.after.forEach(fn=>fn());assert.equal(fs.existsSync(path.join(fileDir,stage)),false,"commit permanently removes the staged blob");assert.equal(committed.audits.length,1);

  const rolledBack=fixture();rolledBack.api.permanentlyDeleteTrash({id:uid(),name:"Owner"},rolledBack.trashId,{version:4});
  rolledBack.rollback.forEach(fn=>fn());assert.deepEqual(fs.readFileSync(path.join(fileDir,rolledBack.fileId+".bin")),rolledBack.bytes,"rollback restores original bytes");

  const shared=fixture({shared:true});const sharedResult=shared.api.permanentlyDeleteTrash({id:uid(),name:"Owner"},shared.trashId,{version:4});assert.equal(sharedResult.files,0);assert.ok(fs.existsSync(path.join(fileDir,shared.fileId+".bin")),"shared bytes remain while another reference exists");

  const locked=fixture({closed:true}),before=locked.db().reliability.trash.length;assert.throws(()=>locked.api.permanentlyDeleteTrash({id:uid(),name:"Owner"},locked.trashId,{version:4}),/دوره مالی بسته/);assert.equal(locked.db().reliability.trash.length,before,"closed-period rejection preserves recycle entry");assert.ok(fs.existsSync(path.join(fileDir,locked.fileId+".bin")));
  console.log("Permanent recycle deletion unit checks passed (commit, rollback, shared references, and closed periods).");
}finally{fs.rmSync(work,{recursive:true,force:true});}

(async()=>{
  const httpDir=fs.mkdtempSync(path.join(__dirname,"..","..","..","work","trash-permanent-http-"));
  let child;
  try{
    const token=issueSetupToken(httpDir),pw="Trash-http-owner-123!";
    child=spawn(process.execPath,[path.join(__dirname,"..","server.cjs")],{cwd:path.join(__dirname,".."),env:{...process.env,PORT:"0",ARCHOFFICE_DATA_DIR:httpDir},windowsHide:true,stdio:["ignore","pipe","pipe"]});
    let stderr="";child.stderr.on("data",b=>stderr+=b);
    const base=await new Promise((resolve,reject)=>{let out="";const t=setTimeout(()=>reject(Error("Startup "+stderr)),15000);child.once("exit",c=>reject(Error("Exit "+c+": "+stderr)));child.stdout.on("data",b=>{out+=b;const line=out.split(/\r?\n/).find(x=>x.startsWith('{"url"'));if(line){clearTimeout(t);resolve(JSON.parse(line).url);}});});
    async function api(route,method="GET",body,who){const h={};if(who){h.cookie=who.cookie;h["x-csrf-token"]=who.csrf;}if(body!==undefined)h["content-type"]="application/json";const r=await fetch(base+route,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,data:await r.json(),headers:r.headers};}
    const ses=r=>({cookie:r.headers.get("set-cookie").split(";")[0],csrf:r.data.csrfToken,user:r.data.user});
    const setup=await api("/api/setup","POST",{token,officeName:"دفتر حذف بازیافت",name:"مدیر",login:"trash-owner",password:pw},null);assert.equal(setup.status,201);const owner=ses(setup);
    const emp=(await api("/api/employees","POST",{name:"همکار",role:"MEMBER",login:"trash-staff",password:pw,active:true,financeAccess:false,capacityHours:8},owner));assert.equal(emp.status,201);
    const staff=ses(await api("/api/login","POST",{login:"trash-staff",password:pw},null));
    const client=(await api("/api/clients","POST",{name:"مشتری",type:"PERSON"},owner)).data;
    const project=(await api("/api/projects","POST",{name:"پروژه",code:"TRASH-1",clientId:client.id,managerId:owner.user.id,startDate:"2026-12-06",dueDate:"2027-01-06",currency:"IRR",budget:"1000"},owner)).data;
    const doc=(await api("/api/files","POST",{scope:"PROJECT",projectId:project.id,name:"trash.pdf",description:"Recycle E2E",base64:Buffer.from("%PDF-1.4\n%%EOF").toString("base64")},owner)).data;
    assert.equal((await api("/api/files/"+doc.id,"DELETE",{version:doc.version},owner)).status,200);
    const list=(await api("/api/trash","GET",undefined,owner)).data.items;assert.equal(list.length,1);const item=list[0];
    assert.equal((await api("/api/trash/"+item.id,"DELETE",{version:item.version},staff)).status,403);
    assert.equal((await api("/api/trash/"+item.id,"DELETE",{version:item.version+1},owner)).status,409);
    const del=await api("/api/trash/"+item.id,"DELETE",{version:item.version},owner);assert.equal(del.status,200);assert.equal(del.data.deleted,true);
    assert.equal((await api("/api/trash","GET",undefined,owner)).data.items.length,0);
    assert.equal(fs.existsSync(path.join(httpDir,"files",doc.id+".bin")),false);
    assert.equal(stderr,"");
    console.log("Permanent recycle deletion HTTP E2E checks passed.");
  }finally{
    if(child&&child.exitCode===null)await new Promise(resolve=>{child.once("exit",resolve);child.kill("SIGTERM");});
    fs.rmSync(httpDir,{recursive:true,force:true});
  }
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
