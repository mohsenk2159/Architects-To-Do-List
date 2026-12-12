"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{spawn}=require("node:child_process");
const root=path.resolve(__dirname,".."),temp=path.resolve(root,"../../work/runtime-api-"+crypto.randomUUID());
const {issueSetupToken,readTestState,persistedSnapshot,rawStorageText}=require("./setup-fixture.cjs");
const setupToken=crypto.randomBytes(32).toString("hex");
const report={startedAt:new Date().toISOString(),checks:[],limitations:["Local single-process JSON backend; production PostgreSQL/OIDC, malware scanning and multi-tenant deployment are not tested here."]};
let child,base,cookie="",csrf="",stderr="",ownerPassword="qa-owner-password-2026";
async function start(){
 child=spawn(process.execPath,[path.join(root,"server.cjs")],{env:{...process.env,PORT:"0",ARCHOFFICE_DATA_DIR:temp},stdio:["ignore","pipe","pipe"],windowsHide:true});
 stderr="";child.stderr.on("data",c=>stderr+=c);let stdout="";
 const info=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error("Server did not start: "+stderr)),15000);child.once("exit",code=>{clearTimeout(timer);reject(new Error("Server exited "+code+": "+stderr));});child.stdout.on("data",chunk=>{stdout+=chunk;const line=stdout.split(/\r?\n/).find(x=>x.startsWith('{"url"'));if(line){clearTimeout(timer);resolve(JSON.parse(line));}});});base=info.url;
}
async function stop(){if(!child||child.exitCode!==null)return;await new Promise(resolve=>{child.once("exit",resolve);child.kill("SIGTERM");});}
async function request(url,method="GET",body,options={}){
 const headers={};if(body!==undefined)headers["content-type"]="application/json";if(options.auth!==false&&cookie)headers.cookie=cookie;if(options.csrf!==false&&csrf)headers["x-csrf-token"]=csrf;if(options.origin)headers.origin=options.origin;
 const res=await fetch(base+url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const text=await res.text();let data;try{data=JSON.parse(text);}catch{data=text;}
 if(options.session&&res.ok){cookie=res.headers.get("set-cookie").split(";")[0];csrf=data.csrfToken;}
 return{status:res.status,data,headers:res.headers,text};
}
async function check(name,fn){await fn();report.checks.push({name,passed:true});}
async function create(c,body){const r=await request("/api/"+c,"POST",body);assert.equal(r.status,201,r.text);return r.data;}
async function patch(c,record,changes){const r=await request("/api/"+c+"/"+record.id,"PATCH",{version:record.version,...changes});assert.equal(r.status,200,r.text);return r.data;}
(async()=>{try{
 fs.mkdirSync(temp,{recursive:true});issueSetupToken(temp,{token:setupToken});await start();
 await check("fresh instance requires setup",async()=>assert.equal((await request("/api/session")).data.setupRequired,true));
 await check("installer token seed is consumed and only its digest is persisted",async()=>{assert.equal(fs.existsSync(path.join(temp,"setup-token.json")),false);const saved=rawStorageText(temp),state=readTestState(temp);assert.equal(state.security.setupToken.hash,crypto.createHash("sha256").update(setupToken,"utf8").digest("hex"));assert.ok(Date.parse(state.security.setupToken.expiresAt)>Date.now());assert.doesNotMatch(saved,new RegExp(setupToken));});
 await check("data requires login",async()=>assert.equal((await request("/api/data")).status,401));
 await check("current application scripts and styles are served",async()=>{for(const asset of ["/core.js","/catalog.js","/experience.js","/upgrade.css","/modules/work.js","/modules/people.js","/modules/finance.js"]){const r=await request(asset);assert.equal(r.status,200,asset);assert.ok(r.text.length>100);}});
 await check("cross-origin setup rejected",async()=>assert.equal((await request("/api/setup","POST",{},{origin:"https://attacker.example"})).status,403));
 await check("missing or incorrect setup token is rejected without changing durable state",async()=>{const before=persistedSnapshot(temp);for(const token of [undefined,"0".repeat(64)]){const body={officeName:"QA Office",name:"QA Manager",login:"qa-owner",password:"weak",...(token?{token}:{})};assert.equal((await request("/api/setup","POST",body)).status,403);}assert.equal(persistedSnapshot(temp),before);});
 await check("weak setup password rejected after valid token",async()=>assert.equal((await request("/api/setup","POST",{officeName:"QA Office",name:"QA Manager",login:"qa-owner",password:"weak",token:setupToken})).status,400));
 let owner;
 await check("first owner setup atomically consumes token and creates private session",async()=>{const r=await request("/api/setup","POST",{officeName:"QA Office",name:"QA Manager",login:"qa-owner",password:"qa-owner-password-2026",token:setupToken},{session:true});assert.equal(r.status,201,r.text);assert.match(r.headers.get("set-cookie"),/HttpOnly/);assert.match(r.headers.get("set-cookie"),/SameSite=Strict/);owner=r.data.user;assert.equal(owner.role,"OWNER");assert.ok(!("passwordHash"in owner));const state=readTestState(temp);assert.equal(state.security.setupToken,null);assert.ok(state.security.setupCompletedAt);assert.equal(state.employees.filter(e=>e.role==="OWNER").length,1);});
 await check("setup cannot run twice",async()=>assert.equal((await request("/api/setup","POST",{officeName:"Other",name:"Other",login:"qa-other",password:"other-password-long"})).status,409));
 await check("session restores identity",async()=>assert.equal((await request("/api/session")).data.user.id,owner.id));
 await check("writes require csrf",async()=>assert.equal((await request("/api/clients","POST",{name:"Client"},{csrf:false})).status,403));
 const client=await create("clients",{name:"QA Client",type:"PERSON",email:"qa@example.test",notes:"test",financeAccess:true,passwordHash:"injection"});
 await check("unknown privileges are not stored on client",async()=>{assert.ok(!("financeAccess"in client));assert.ok(!("passwordHash"in client));});
 const staff=await create("employees",{name:"QA Architect",title:"Architect",role:"ARCHITECT",login:"qa-staff",password:"qa-staff-password-2026",employeeCode:"QA-01",nationalId:"1234567890",address:"PRIVATE-ADDRESS",active:true,financeAccess:false,capacityHours:8});
 const outsider=await create("employees",{name:"QA Other",role:"MEMBER",login:"qa-other",password:"qa-other-password-2026",active:true,financeAccess:false,capacityHours:8});
 let financeUser=await create("employees",{name:"QA Finance",title:"Finance",role:"FINANCE",login:"qa-finance",password:"qa-finance-password-2026",active:true,financeAccess:true,capacityHours:8});
 const pm=await create("employees",{name:"QA PM",role:"PM",login:"qa-pm",password:"qa-pm-password-2026",active:true,financeAccess:false,capacityHours:8});
 await check("second owner creation and promotion blocked",async()=>{assert.equal((await request("/api/employees","POST",{name:"Second owner",role:"OWNER",active:true,financeAccess:true,capacityHours:8})).status,403);assert.equal((await request("/api/employees/"+outsider.id,"PATCH",{version:outsider.version,role:"OWNER"})).status,403);});
 await check("owner cannot disable or demote own account",async()=>{assert.equal((await request("/api/employees/"+owner.id,"PATCH",{version:owner.version,active:false})).status,400);assert.equal((await request("/api/employees/"+owner.id,"PATCH",{version:owner.version,role:"PM"})).status,400);});
 let project,task,task2;
 await check("project and chosen tasks create atomically",async()=>{const r=await request("/api/projects-bundle","POST",{project:{name:"QA Project",code:"QA-001",clientId:client.id,managerId:pm.id,startDate:"2026-12-06",dueDate:"2027-02-01",currency:"IRR",budget:"10000000",description:"Test project"},tasks:[{clientKey:"a",title:"Survey",phase:"Survey",durationDays:2,assigneeId:staff.id},{clientKey:"b",predecessorKey:"a",title:"Design",phase:"Design",durationDays:3,assigneeId:staff.id}]});assert.equal(r.status,201,r.text);project=r.data.project;[task,task2]=r.data.tasks;assert.equal(task2.predecessorId,task.id);});
 financeUser=await patch("employees",financeUser,{projectIds:[project.id]});
 await check("invalid bundle rolls back all records",async()=>{const r=await request("/api/projects-bundle","POST",{project:{...project,code:"QA-ROLLBACK"},tasks:[{title:"Bad",durationDays:0,assigneeId:staff.id}]});assert.equal(r.status,400,r.text);assert.equal((await request("/api/data")).data.projects.some(p=>p.code==="QA-ROLLBACK"),false);});
 await check("task can advance and return across all four states",async()=>{for(const status of ["IN_PROGRESS","IN_REVIEW","DONE","IN_REVIEW","IN_PROGRESS","TODO"]){task=await patch("tasks",task,{status});assert.equal(task.status,status);}});
 await check("optimistic conflict rejects stale edit",async()=>assert.equal((await request("/api/tasks/"+task.id,"PATCH",{version:1,title:"Stale"})).status,409));
 await check("cyclic task dependency rejected",async()=>assert.equal((await request("/api/tasks/"+task.id,"PATCH",{version:task.version,predecessorId:task2.id})).status,400));
 await check("invalid dates rejected",async()=>assert.equal((await request("/api/projects/"+project.id,"PATCH",{version:project.version,dueDate:"2027-02-30"})).status,400));
 const account1=await create("bankAccounts",{kind:"SOURCE",projectId:project.id,label:"Client bank",holder:"QA client",bank:"Example",accountNumber:"123456"});
 const account2=await create("bankAccounts",{kind:"DESTINATION",label:"Office bank",holder:"QA office",bank:"Example",accountNumber:"654321"});
 let invoice=await create("invoices",{projectId:project.id,number:"INV-QA1",title:"Design",date:"2026-12-06",dueDate:"2027-01-01",currency:"IRR",amount:"1000",status:"ISSUED"});
 const receipt=await create("receipts",{projectId:project.id,invoiceId:invoice.id,date:"2026-12-06",currency:"IRR",amount:"200",method:"TRANSFER",fromAccountId:account1.id,toAccountId:account2.id,payerName:"Client",payeeName:"Office"});
 await check("project currency cannot invalidate financial records",async()=>assert.equal((await request("/api/projects/"+project.id,"PATCH",{version:project.version,currency:"EUR"})).status,400));
 const secondProject=await create("projects",{name:"QA Other Project",code:"QA-002",clientId:client.id,managerId:owner.id,startDate:"2026-12-06",dueDate:"2027-02-01",currency:"IRR",budget:"0"});
 await check("allocated invoice cannot move to another project or currency",async()=>{assert.ok([400,403].includes((await request("/api/invoices/"+invoice.id,"PATCH",{version:invoice.version,projectId:secondProject.id})).status));assert.equal((await request("/api/invoices/"+invoice.id,"PATCH",{version:invoice.version,currency:"EUR"})).status,400);});
 await check("overpayment rejected using exact money",async()=>assert.equal((await request("/api/receipts","POST",{...receipt,amount:"900"})).status,400));
 await check("invoice cannot fall below receipts",async()=>assert.equal((await request("/api/invoices/"+invoice.id,"PATCH",{version:invoice.version,amount:"100"})).status,400));
 await check("invoice with receipts cannot cancel",async()=>assert.equal((await request("/api/invoices/"+invoice.id,"PATCH",{version:invoice.version,status:"CANCELLED"})).status,400));
 await check("fractional IRR rejected",async()=>assert.equal((await request("/api/receipts","POST",{...receipt,amount:"0.5"})).status,400));
 await check("receipt transfer requires both accounts",async()=>assert.equal((await request("/api/receipts","POST",{...receipt,method:"TRANSFER",fromAccountId:"",toAccountId:""})).status,400));
 await check("expenses stay debt-only while receipt transfers require source-to-destination direction",async()=>{const expense=await create("expenses",{projectId:project.id,title:"Consultant fee",date:"2026-12-06",currency:"IRR",amount:"50",method:"TRANSFER",fromAccountId:account2.id,toAccountId:account1.id});assert.equal(expense.method,undefined);assert.equal(expense.fromAccountId,undefined);assert.equal(expense.toAccountId,undefined);assert.equal((await request("/api/receipts","POST",{...receipt,method:"TRANSFER",fromAccountId:account2.id,toAccountId:account1.id})).status,400);});
 await check("cheque requires number and date",async()=>assert.equal((await request("/api/receipts","POST",{...receipt,method:"CHEQUE",amount:"1"})).status,400));
 let cheque;
 await check("cheques default pending and reserve allocation",async()=>{cheque=await create("receipts",{...receipt,method:"CHEQUE",amount:"700",chequeNumber:"71001000123456",chequeDate:"2026-12-20",settlementStatus:undefined});assert.equal(cheque.settlementStatus,"PENDING");assert.equal((await request("/api/receipts","POST",{...receipt,amount:"200"})).status,400);});
 await check("cancelled cheque releases allocation",async()=>{cheque=await patch("receipts",cheque,{settlementStatus:"CANCELLED"});const r=await request("/api/receipts","POST",{...receipt,amount:"300"});assert.equal(r.status,201,r.text);});
 const fileBody={name:"qa-project.pdf",description:"QA project survey and design documents",base64:Buffer.from("%PDF-1.4\nQA test\n%%EOF").toString("base64"),scope:"PROJECT",projectId:project.id,taskId:task.id};
 const projectFile=await create("files",fileBody);
 const financeFile=await create("files",{...fileBody,name:"qa-finance.pdf",scope:"FINANCE",taskId:undefined,financeType:"invoices",financeId:invoice.id});
 await check("meeting attachments prevent project reassignment",async()=>{const meeting=await create("meetings",{projectId:project.id,title:"QA Meeting",date:"2026-12-10",time:"10:00",endTime:"11:00",participantIds:[owner.id,staff.id],status:"PLANNED",agenda:"Review"});await create("files",{...fileBody,name:"meeting.pdf",taskId:undefined,meetingId:meeting.id});assert.equal((await request("/api/meetings/"+meeting.id,"PATCH",{version:meeting.version,projectId:secondProject.id})).status,400);});
 await check("financial attachments keep project scope on every financial record",async()=>{
   const records=[
    ["invoices",{projectId:project.id,number:"INV-ATTACHED",title:"Attached invoice",date:"2026-12-06",dueDate:"2027-01-01",currency:"IRR",amount:"1000",status:"DRAFT"}],
    ["receipts",{projectId:project.id,date:"2026-12-06",currency:"IRR",amount:"10",method:"CASH"}],
    ["expenses",{projectId:project.id,title:"Attached expense",date:"2026-12-06",currency:"IRR",amount:"10",method:"CASH"}],
    ["paymentStages",{projectId:project.id,title:"Attached stage",dueDate:"2027-01-01",currency:"IRR",amount:"1000",status:"PLANNED"}]
   ];
   for(const [collection,body]of records){const record=await create(collection,body);await create("files",{...fileBody,name:collection+".pdf",scope:"FINANCE",taskId:undefined,financeType:collection,financeId:record.id});const moved=await request("/api/"+collection+"/"+record.id,"PATCH",{version:record.version,projectId:secondProject.id});assert.ok([400,403].includes(moved.status),collection+": "+moved.text);if(moved.status===400)assert.match(moved.data.error,/پیوست/);}
 });
 await check("uploaded bytes download correctly",async()=>{const r=await request("/api/files/"+projectFile.id+"/download");assert.equal(r.status,200);assert.equal(r.text,"%PDF-1.4\nQA test\n%%EOF");assert.match(r.headers.get("content-disposition"),/^attachment/);});
 await check("SVG and disguised PDF refused",async()=>{assert.equal((await request("/api/files","POST",{...fileBody,name:"x.svg"})).status,415);assert.equal((await request("/api/files","POST",{...fileBody,base64:Buffer.from("<script>alert(1)</script>").toString("base64")})).status,415);});
 const png=await create("files",{name:"logo.png",description:"QA office logo",scope:"BRAND",base64:Buffer.from("89504e470d0a1a0a00000000","hex").toString("base64")});
 await check("brand has authenticated inline preview",async()=>{const r=await request("/api/files/"+png.id+"/preview");assert.equal(r.status,200);assert.match(r.headers.get("content-disposition"),/^inline/);assert.equal((await request("/api/files/"+png.id+"/preview","GET",undefined,{auth:false})).status,401);});
 await check("authorized project PDF has safe inline preview",async()=>{const r=await request("/api/files/"+projectFile.id+"/preview");assert.equal(r.status,200);assert.match(r.headers.get("content-disposition"),/^inline/);assert.match(r.headers.get("content-security-policy"),/script-src 'none'/);});
 await check("CAD files remain download-only",async()=>{const cad=await create("files",{...fileBody,name:"drawing.dwg",base64:Buffer.from("AC1032QA").toString("base64")});assert.equal((await request("/api/files/"+cad.id+"/preview")).status,415);assert.equal((await request("/api/files/"+cad.id+"/download")).status,200);});
 const office=(await request("/api/data")).data.office;
 await check("office details and logo persist",async()=>{const r=await request("/api/office","PATCH",{version:office.version,name:"QA Branded Office",address:"QA Office address",logoFileId:png.id,workdays:[1,2,3,4,5],workdayHours:7});assert.equal(r.status,200,r.text);assert.equal(r.data.name,"QA Branded Office");});
 await check("health and anonymous sign-in use the office name",async()=>{assert.equal((await request("/api/health")).data.application,"QA Branded Office");assert.equal((await request("/api/session","GET",undefined,{auth:false})).data.officeName,"QA Branded Office");});
 const ownerCookie=cookie,ownerCsrf=csrf;
 await request("/api/login","POST",{login:"qa-pm",password:"qa-pm-password-2026"},{session:true});
 await check("PM may edit a project without reading or overwriting its private budget",async()=>{assert.equal((await request("/api/projects/"+project.id,"PATCH",{version:project.version,budget:"0"})).status,403);const r=await request("/api/projects/"+project.id,"PATCH",{version:project.version,description:"PM description update"});assert.equal(r.status,200,r.text);assert.equal(r.data.budget,undefined);project=r.data;});
 await check("PM reads omit invoice money and project budgets",async()=>{const data=(await request("/api/data")).data;assert.ok(!("invoices"in data));assert.ok(data.projects.every(p=>!("budget"in p)));assert.ok(data.audit.every(a=>!["invoices","receipts","expenses","paymentStages","bankAccounts"].includes(a.collection)&&a.projectId===project.id));assert.ok(data.files.every(f=>f.scope!=="FINANCE"));});
 await request("/api/login","POST",{login:"qa-staff",password:"qa-staff-password-2026"},{session:true});
 await check("employee cannot read finance arrays or metadata",async()=>{const r=await request("/api/data");assert.equal(r.status,200);for(const key of ["invoices","receipts","expenses","paymentStages","bankAccounts"])assert.ok(!(key in r.data));assert.equal(r.data.files.some(f=>f.id===financeFile.id),false);assert.equal(r.data.employees.find(e=>e.id===outsider.id),undefined);assert.ok(r.data.employees.filter(e=>e.id!==staff.id).every(e=>e.login===undefined));assert.equal(r.data.projects[0].budget,undefined);assert.ok(r.data.audit.every(a=>!["invoices","receipts","expenses","paymentStages","bankAccounts"].includes(a.collection)&&a.projectId===project.id));});
 await check("finance endpoint and guessed file ID blocked",async()=>{assert.equal((await request("/api/invoices")).status,403);assert.equal((await request("/api/files/"+financeFile.id+"/download")).status,403);});
 await check("assigned project document remains accessible",async()=>assert.equal((await request("/api/files/"+projectFile.id+"/download")).status,200));
 await check("employee privilege escalation blocked",async()=>assert.equal((await request("/api/employees/"+staff.id,"PATCH",{version:staff.version,financeAccess:true})).status,403));
 await check("employee can correct own task status",async()=>{task=await patch("tasks",task,{status:"IN_PROGRESS"});task=await patch("tasks",task,{status:"TODO",statusReason:"اصلاح انتقال مرحله"});});
 await check("employee cannot change schedule assignment",async()=>assert.equal((await request("/api/tasks/"+task.id,"PATCH",{version:task.version,assigneeId:outsider.id})).status,403));
 const entry=await create("timeEntries",{projectId:project.id,taskId:task.id,employeeId:staff.id,date:"2026-12-06",hours:8,description:"Drawing"});
 await check("daily time cannot exceed 24 hours",async()=>assert.equal((await request("/api/timeEntries","POST",{...entry,hours:20})).status,400));
 await check("employee cannot write another person's time",async()=>assert.equal((await request("/api/timeEntries","POST",{...entry,employeeId:owner.id,hours:1})).status,403));
 await request("/api/login","POST",{login:"qa-other",password:"qa-other-password-2026"},{session:true});
 await check("outsider sees no project or client or project files",async()=>{const r=await request("/api/data");assert.equal(r.data.projects.length,0);assert.equal(r.data.clients.length,0);assert.equal(r.data.files.some(f=>f.scope!=="BRAND"),false);assert.equal((await request("/api/files/"+projectFile.id+"/download")).status,403);});
 await request("/api/login","POST",{login:"qa-finance",password:"qa-finance-password-2026"},{session:true});
 await check("explicit finance assignee can read finance and financial files",async()=>{assert.equal((await request("/api/invoices")).status,200);assert.equal((await request("/api/files/"+financeFile.id+"/download")).status,200);});
 const financeCookie=cookie,financeCsrf=csrf;cookie=ownerCookie;csrf=ownerCsrf;
 await patch("employees",financeUser,{financeAccess:false});cookie=financeCookie;csrf=financeCsrf;
 await check("removed financial assignment revokes active session",async()=>assert.equal((await request("/api/data")).status,401));
 await request("/api/login","POST",{login:"qa-finance",password:"qa-finance-password-2026"},{session:true});
 await check("finance title alone grants no financial access",async()=>assert.equal((await request("/api/invoices")).status,403));
 cookie=ownerCookie;csrf=ownerCsrf;await patch("employees",staff,{active:false});
 await check("disabled staff cannot log in",async()=>assert.equal((await request("/api/login","POST",{login:"qa-staff",password:"qa-staff-password-2026"})).status,401));
 await check("public path cannot disclose database",async()=>{assert.equal((await request("/state.json")).status,404);assert.equal((await request("/office.db")).status,404);});
 await check("credentials stored hashed and not plaintext",async()=>{const saved=rawStorageText(temp);assert.doesNotMatch(saved,/qa-owner-password-2026/);assert.match(saved,/passwordHash/);});
 await check("owner password edit via account security revokes old sessions",async()=>{const staleCookie=cookie,staleCsrf=csrf;const session=await request("/api/login","POST",{login:"qa-owner",password:ownerPassword},{session:true});assert.equal(session.status,200);assert.equal((await request("/api/employees/"+owner.id,"PATCH",{version:owner.version,password:"qa-owner-password-changed"})).status,403);owner=await patch("employees",owner,{financeAccess:false});assert.equal(owner.financeAccess,true);assert.equal((await request("/api/account/password","POST",{currentPassword:ownerPassword,newPassword:"qa-owner-password-changed"})).status,200);ownerPassword="qa-owner-password-changed";assert.equal((await request("/api/data")).status,401);cookie=staleCookie;csrf=staleCsrf;assert.equal((await request("/api/data")).status,401);const fresh=await request("/api/login","POST",{login:"qa-owner",password:ownerPassword},{session:true});assert.equal(fresh.status,200);assert.equal((await request("/api/data")).status,200);});
 await stop();await start();cookie="";csrf="";
 await request("/api/login","POST",{login:"qa-owner",password:ownerPassword},{session:true});
 await check("data and attachments survive process restart",async()=>{const r=await request("/api/data");assert.equal(r.data.office.name,"QA Branded Office");assert.equal(r.data.projects[0].id,project.id);assert.equal(r.data.tasks.find(t=>t.id===task.id).status,"TODO");assert.equal(r.data.invoices[0].amount,"1000");assert.equal((await request("/api/files/"+financeFile.id+"/download")).status,200);});
 await check("audit records both forward and backward corrections",async()=>{const audit=(await request("/api/data")).data.audit;assert.ok(audit.some(a=>a.recordId===task.id&&a.fromStatus==="IN_PROGRESS"&&a.toStatus==="TODO"));});
 await request("/api/logout","POST",{});
 await check("logout invalidates session",async()=>assert.equal((await request("/api/data")).status,401));
 assert.equal(stderr,"");report.passed=true;
 }catch(e){report.passed=false;report.failure={message:e.message,stack:e.stack,stderr};process.exitCode=1;}finally{await stop();report.finishedAt=new Date().toISOString();fs.mkdirSync(path.join(root,"verification"),{recursive:true});fs.writeFileSync(path.join(root,"verification/runtime-api.json"),JSON.stringify(report,null,2));if(temp.startsWith(path.resolve(root,"../../work")+path.sep))fs.rmSync(temp,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,failure:report.failure},null,2));}})();
