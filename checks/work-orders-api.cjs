"use strict";
// All accounts, office data and backup files in this check are synthetic.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), {spawn} = require("node:child_process");
const root = path.resolve(__dirname, ".."), work = path.resolve(root, "../../work"), out = path.join(root, "verification");
fs.mkdirSync(work, {recursive:true}); fs.mkdirSync(out, {recursive:true});
const scratch = fs.mkdtempSync(path.join(work, "work-orders-api-")), password = "WorkOrders-synthetic-123!";
const {issueSetupToken, readTestState, persistedSnapshot, withDbWriteLock}=require("./setup-fixture.cjs");
const setupToken=issueSetupToken(scratch);
const report = {synthetic:true, scratch, startedAt:new Date().toISOString(), checks:[]};
let child, base, owner, stderr = "";
const persisted = () => persistedSnapshot(scratch);
const current = () => readTestState(scratch);
async function api(route, method="GET", body, who=owner) {
  const headers={Accept:"application/json"}; if(who){headers.cookie=who.cookie;headers["x-csrf-token"]=who.csrf;} if(body!==undefined)headers["content-type"]="application/json";
  const response=await fetch(base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}), bytes=Buffer.from(await response.arrayBuffer());
  let data;try{data=JSON.parse(bytes.toString());}catch{}return{status:response.status,data,bytes,headers:response.headers};
}
function session(r){assert.ok([200,201].includes(r.status),JSON.stringify(r.data));return{cookie:r.headers.get("set-cookie").split(";")[0],csrf:r.data.csrfToken,user:r.data.user};}
async function ok(route,method="GET",body,who=owner){const r=await api(route,method,body,who);assert.ok([200,201].includes(r.status),route+": "+r.status+" "+JSON.stringify(r.data));return r.data;}
async function denied(route,method,body,who,codes=[403]){const before=persisted(),r=await api(route,method,body,who);assert.ok(codes.includes(r.status),route+": "+r.status+" "+JSON.stringify(r.data));assert.equal(persisted(),before,"Rejected request changed durable state");return r;}
async function check(name,fn){await fn();report.checks.push({name,passed:true});console.log("PASS "+name);}
async function start(){stderr="";child=spawn(process.execPath,[path.join(root,"server.cjs")],{cwd:root,env:{...process.env,PORT:"0",ARCHOFFICE_BIND:"loopback",ARCHOFFICE_DATA_DIR:scratch},windowsHide:true,stdio:["ignore","pipe","pipe"]});child.stderr.on("data",b=>stderr+=b);base=await new Promise((resolve,reject)=>{let output="";const timer=setTimeout(()=>reject(Error("Startup timeout: "+stderr)),15000);child.once("error",reject);child.once("exit",code=>{clearTimeout(timer);reject(Error("Startup exit "+code+": "+stderr));});child.stdout.on("data",b=>{output+=b;for(const line of output.split(/\r?\n/))try{const info=JSON.parse(line);if(info.url){clearTimeout(timer);resolve(info.url);return;}}catch{}});});}
async function stop(){if(child&&child.exitCode===null)await new Promise(resolve=>{child.once("exit",resolve);child.kill("SIGTERM");});}
async function login(loginName){return session(await api("/api/login","POST",{login:loginName,password},null));}
const makeInput=(assignees,title="بررسی کارهای دفتر")=>({title,assigneeIds:assignees,items:[{text:"بازبینی نقشه طبقه اول"},{text:"آماده‌سازی گزارش کارفرما"}],clientId:crypto.randomUUID()});
const route=id=>"/api/work-orders/"+id;
const answers=(order,note="اطلاعات کارفرما هنوز نرسیده است")=>({version:order.version,revision:order.revision,items:order.items.map((item,i)=>({id:item.id,status:i?"NOT_DONE":"DONE",note:i?note:"بازبینی انجام شد"}))});
(async()=>{try{
  await start();owner=session(await api("/api/setup","POST",{officeName:"شرکت آزمون دستور کار",name:"مدیر آزمایشی",login:"workorder-owner",password,token:setupToken},null));
  const person=async(name,loginName,role="MEMBER",active=true)=>ok("/api/employees","POST",{name,englishName:loginName,title:"معمار",role,login:loginName,password,active,financeAccess:false,capacityHours:8});
  const alice=await person("آرزو کریمی","workorder.alice"),bob=await person("بهرام احمدی","workorder.bob"),other=await person("همکار دیگر","workorder.other","ADMIN"),inactive=await person("کارمند غیرفعال","workorder.inactive","MEMBER",false);
  let a=await login(alice.login),b=await login(bob.login),outsider=await login(other.login),first,second,createInput;
  await check("Work orders are independent of disabled chat and expose no employee directory to staff",async()=>{
    assert.equal((await ok("/api/chat/bootstrap")).enabled,false);
    const manager=await ok("/api/work-orders/bootstrap"),employee=await ok("/api/work-orders/bootstrap","GET",undefined,a);
    assert.equal(manager.enabled,true);assert.equal(manager.canManage,true);assert.equal(employee.canManage,false);assert.equal(employee.unreadTotal,0);assert.ok(!employee.employees||employee.employees.length===0);
    assert.ok(manager.employees.some(e=>e.id===alice.id));assert.ok(!manager.employees.some(e=>e.id===inactive.id));
    for(const forbidden of ["passwordHash","nationalId","recoveryCodes","address","login"])assert.ok(!JSON.stringify(manager.employees).includes('"'+forbidden+'"'),forbidden+" leaked");
    await denied("/api/work-orders/bootstrap","GET",undefined,null,[401]);
  });
  await check("Only office owner can create company checklist and CSRF is required",async()=>{
    for(const actor of [a,outsider])await denied("/api/work-orders","POST",makeInput([alice.id]),actor);
    await denied("/api/work-orders","POST",makeInput([alice.id]),{...owner,csrf:"invalid"});
    await denied("/api/work-orders","POST",makeInput([alice.id]),null,[401]);
  });
  await check("Creation validates recipients, individual checklist items and allowed fields atomically",async()=>{
    const valid=makeInput([alice.id]);for(const bad of [
      {...valid,title:" "},{...valid,title:"x".repeat(161)},{...valid,assigneeIds:[]},{...valid,assigneeIds:[alice.id,alice.id]},
      {...valid,assigneeIds:[alice.id,inactive.id]},{...valid,assigneeIds:[alice.id,crypto.randomUUID()]},{...valid,items:[]},
      {...valid,items:[{text:" "}]},{...valid,items:[{text:"x".repeat(1001)}]},{...valid,items:Array.from({length:51},()=>({text:"کار"}))},
      {...valid,items:[{text:"تلاش برای ارسال نتیجه",status:"DONE"}]},{...valid,senderId:alice.id},{...valid,companyName:"شرکت جعلی"}
    ])await denied("/api/work-orders","POST",bad,owner,[400,403,404,409]);
    assert.equal((await ok("/api/work-orders")).orders.length,0);
  });
  await check("One send fans out independent checklists with company identity and safe idempotency",async()=>{
    createInput=makeInput([alice.id,bob.id]);const sent=await ok("/api/work-orders","POST",createInput);assert.equal(sent.orders.length,2);
    first=sent.orders.find(o=>o.assigneeId===alice.id);second=sent.orders.find(o=>o.assigneeId===bob.id);
    assert.ok(first&&second);assert.notEqual(first.id,second.id);assert.equal(first.companyName,"شرکت آزمون دستور کار");assert.equal(first.senderId,owner.user.id);assert.equal(first.senderName,"مدیر آزمایشی");
    assert.ok(first.items.every(i=>i.status==="PENDING"&&i.note===""));assert.equal(first.reports.length,0);assert.equal(first.status,"ASSIGNED");
    const again=await ok("/api/work-orders","POST",createInput);assert.deepEqual(again.orders.map(o=>o.id).sort(),sent.orders.map(o=>o.id).sort());assert.equal((await ok("/api/work-orders")).orders.length,2);
    await denied("/api/work-orders","POST",{...createInput,title:"Changed retry"},owner,[409]);
  });
  await check("Staff only read own checklists and unrelated administrators gain no extra access",async()=>{
    assert.deepEqual((await ok("/api/work-orders","GET",undefined,a)).orders.map(o=>o.id),[first.id]);assert.deepEqual((await ok("/api/work-orders","GET",undefined,b)).orders.map(o=>o.id),[second.id]);assert.deepEqual((await ok("/api/work-orders","GET",undefined,outsider)).orders,[]);
    assert.equal((await ok(route(first.id),"GET",undefined,a)).id,first.id);
    for(const actor of [b,outsider]){await denied(route(first.id),"GET",undefined,actor,[403,404]);await denied(route(first.id)+"/seen","POST",{},actor,[403,404]);await denied(route(first.id)+"/report","POST",answers(first),actor,[403,404]);}
    assert.ok(!JSON.stringify(await ok("/api/data","GET",undefined,outsider)).includes(first.title));
  });
  await check("Unseen assignment alerts survive restart and only explicit recipient acknowledgement clears them",async()=>{
    const info=await ok("/api/work-orders/bootstrap","GET",undefined,a);assert.equal(info.unreadAssignments,1);assert.equal(info.unreadTotal,1);assert.ok(info.notifications.some(n=>n.id===first.id&&n.kind==="ASSIGNMENT"));
    await ok(route(first.id),"GET",undefined,a);assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,a)).unreadAssignments,1);
    await stop();await start();owner=await login("workorder-owner");a=await login(alice.login);b=await login(bob.login);outsider=await login(other.login);
    assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,a)).unreadAssignments,1);
    first=await ok(route(first.id)+"/seen","POST",{},a);assert.ok(first.seenAt);assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,a)).unreadAssignments,0);assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,b)).unreadAssignments,1);
    await check("Only the original sending owner can edit a checklist or soft-delete it",async()=>{
      const oldIds=first.items.map(item=>item.id),oldRevision=first.revision,oldVersion=first.version,before=persisted();
      for(const actor of [a,outsider]){
        await denied(route(first.id),"PATCH",{revision:oldRevision,title:"Unauthorized",items:first.items.map(item=>({text:item.text}))},actor,[403,404]);
        await denied(route(first.id),"DELETE",{revision:oldRevision},actor,[403,404]);
      }
      await denied(route(first.id),"PATCH",{revision:oldRevision,title:"No CSRF",items:first.items.map(item=>({text:item.text}))},{...owner,csrf:""},[403]);
      await denied(route(first.id),"PATCH",{revision:oldRevision+1,title:"Stale",items:first.items.map(item=>({text:item.text}))},owner,[409]);
      assert.equal(persisted(),before);
      const items=[{text:"نقشه‌های تاسیسات را تطبیق بده"},{text:"گزارش جدید را آماده کن"},{text:"نسخه نهایی را بایگانی کن"}];
      first=await ok(route(first.id),"PATCH",{revision:oldRevision,title:"بازبینی اصلاح‌شده",items});
      assert.equal(first.title,"بازبینی اصلاح‌شده");assert.equal(first.version,oldVersion);assert.equal(first.revision,oldRevision+1);assert.equal(first.seenAt,null);
      assert.deepEqual(first.items.map(item=>item.text),items.map(item=>item.text));assert.ok(first.items.every(item=>item.status==="PENDING"&&item.note===""));assert.ok(first.items.every(item=>!oldIds.includes(item.id)));
      assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,a)).unreadAssignments,1);
      await denied(route(first.id),"PATCH",{revision:first.revision,title:first.title,items:[{text:" "}]},owner,[400]);
      const deleted=await ok(route(second.id),"DELETE",{revision:second.revision});assert.equal(deleted.deleted,true);assert.ok(deleted.deletedAt);
      const diskOrder=current().workOrders.orders.find(order=>order.id===second.id);assert.equal(diskOrder.deletedAt,deleted.deletedAt,"soft delete must retain the complete row as a tombstone");
      assert.ok(!(await ok("/api/work-orders")).orders.some(order=>order.id===second.id));assert.ok(!(await ok("/api/work-orders","GET",undefined,b)).orders.some(order=>order.id===second.id));
      assert.equal((await ok("/api/work-orders/bootstrap","GET",undefined,b)).unreadAssignments,0);
      for(const suffix of ["","/seen","/report"])await denied(route(second.id)+suffix,suffix?"POST":"GET",suffix?{}:undefined,owner,[403,404]);
      await denied(route(second.id),"DELETE",{revision:second.revision},owner,[404]);
    });
  });
  await check("Reports require all real checklist items and an explanation for each unfinished item",async()=>{
    first=await ok(route(first.id),"GET",undefined,a);const valid=answers(first);
    for(const bad of [
      {...valid,items:valid.items.slice(0,1)},{...valid,items:[valid.items[0],valid.items[0]]},{...valid,items:[...valid.items,{id:crypto.randomUUID(),status:"DONE",note:""}]},
      {...valid,items:valid.items.map((i,n)=>n?{...i,note:" "}:i)},{...valid,items:valid.items.map((i,n)=>n?{...i,status:"PENDING"}:i)},
      {...valid,items:valid.items.map((i,n)=>n?{...i,note:"x".repeat(2001)}:i)},{...valid,items:valid.items.map((i,n)=>n?{...i,text:"Injected task"}:i)},
      {...valid,assigneeId:bob.id}
    ])await denied(route(first.id)+"/report","POST",bad,a,[400,403,409]);
    await denied(route(first.id)+"/report","POST",valid,owner,[403]);await denied(route(first.id)+"/report","POST",valid,{...a,csrf:""},[403]);
    assert.equal((await ok(route(first.id),"GET",undefined,a)).reports.length,0);
  });
  await check("Submitting report notifies manager, retains notes, and does not change other employee checklist",async()=>{
    first=await ok(route(first.id)+"/report","POST",answers(first),a);assert.equal(first.status,"REPORTED");assert.ok(first.reportedAt);assert.equal(first.reports.length,1);assert.equal(first.items[1].status,"NOT_DONE");assert.match(first.items[1].note,/کارفرما/);assert.equal(first.version,2);assert.equal(first.revision,3);
    await denied(route(second.id),"GET",undefined,b,[404]);const info=await ok("/api/work-orders/bootstrap");assert.equal(info.unreadReports,1);assert.ok(info.notifications.some(n=>n.id===first.id&&n.kind==="REPORT"&&n.employeeName===alice.name));
    await ok(route(first.id));assert.equal((await ok("/api/work-orders/bootstrap")).unreadReports,1);
    first=await ok(route(first.id)+"/seen","POST",{});assert.ok(first.reportSeenAt);assert.equal((await ok("/api/work-orders/bootstrap")).unreadReports,0);
  });
  await check("Optimistic report revisions preserve previous reports and notify manager again",async()=>{
    const prior=structuredClone(first.reports[0]),beforeVersion=first.version,beforeRevision=first.revision;
    first=await ok(route(first.id)+"/report","POST",{version:first.version,revision:first.revision,items:first.items.map(i=>({id:i.id,status:"DONE",note:"همه موارد تکمیل شد"}))},a);
    assert.ok(first.version>beforeVersion);assert.ok(first.revision>beforeRevision);assert.equal(first.reports.length,2);assert.deepEqual(first.reports[0],prior);assert.ok(first.items.every(i=>i.status==="DONE"));assert.equal((await ok("/api/work-orders/bootstrap")).unreadReports,1);
    await denied(route(first.id)+"/report","POST",{...answers(first),version:beforeVersion},a,[409]);
    const reportedItems=structuredClone(first.items),revisionBeforeTitleEdit=first.revision,versionBeforeTitleEdit=first.version;
    await denied(route(first.id),"PATCH",{revision:first.revision,title:"Change locked items",items:[...first.items.map(i=>({text:i.text})),{text:"Added after report"}]},owner,[400,409]);
    first=await ok(route(first.id),"PATCH",{revision:first.revision,title:"عنوان جديد بعد التقرير",items:first.items.map(i=>({text:i.text}))},owner);
    assert.equal(first.title,"عنوان جديد بعد التقرير");assert.equal(first.revision,revisionBeforeTitleEdit+1);assert.equal(first.version,versionBeforeTitleEdit);assert.deepEqual(first.items,reportedItems);assert.deepEqual(first.reports[0],prior);
    await denied(route(first.id),"PATCH",{revision:revisionBeforeTitleEdit,title:"Stale edit",items:first.items.map(i=>({text:i.text}))},owner,[409]);
  });
  await check("Write failures roll back report state and notifications together",async()=>{
    const before=await ok(route(first.id),"GET",undefined,a),disk=persisted();await withDbWriteLock(scratch,async()=>{const r=await api(route(first.id)+"/report","POST",answers(first),a);assert.equal(r.status,500,JSON.stringify(r.data));assert.equal(persisted(),disk);assert.deepEqual(await ok(route(first.id),"GET",undefined,a),before);});
  });
  await check("Encrypted backup verifies complete work-order history and restart keeps reports and unread state",async()=>{
    const backup=await ok("/api/backups","POST",{password});const verified=await ok("/api/backups/verify","POST",{id:backup.id,password});assert.ok(verified);
    const expected=await ok(route(first.id)),unread=(await ok("/api/work-orders/bootstrap")).unreadReports;
    await stop();await start();owner=await login("workorder-owner");a=await login(alice.login);assert.deepEqual(await ok(route(first.id)),expected);assert.equal((await ok("/api/work-orders/bootstrap")).unreadReports,unread);
  });
  await check("Employee removal preserves company checklist history and revokes employee sign-in",async()=>{
    const original=await ok(route(first.id));const latest=(await ok("/api/employees")).find(e=>e.id===alice.id);await ok("/api/employees/"+alice.id,"DELETE",{version:latest.version});const retained=await ok(route(first.id));assert.equal(retained.assigneeName,alice.name);assert.deepEqual(retained.items,original.items);assert.deepEqual(retained.reports,original.reports);
    assert.equal((await api("/api/login","POST",{login:alice.login,password},null)).status,401);assert.equal((await api("/api/work-orders","GET",undefined,a)).status,401);
  });
  report.passed=true;
}catch(error){report.passed=false;report.failure={message:error.message,stack:error.stack,stderr};console.error(error.stack);process.exitCode=1;}finally{await stop();report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(out,"work-orders-api.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,scratch,failure:report.failure},null,2));}})();
