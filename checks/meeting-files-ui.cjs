"use strict";
/* UI-only fixture. No live office, runtime data directory or backend is opened. */
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),ui=path.join(root,"ui"),out=path.join(root,"verification");
fs.mkdirSync(out,{recursive:true});
const bundled="C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1205-1369-0_26.1205.1369.0_x64__3k8sg7r9htsxt\\dependencies\\node\\node_modules\\playwright";
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||(fs.existsSync(bundled)?bundled:"playwright"));
const executablePath=[process.env.BROWSER_EXECUTABLE,"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe","C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].filter(Boolean).find(fs.existsSync);
const owner={id:"owner-fixture",name:"مدیر دفتر آزمون",role:"OWNER",financeAccess:true,active:true,capacityHours:8,login:"fixture-owner"};
const project=(id,name)=>({id,name,code:id.toUpperCase(),clientId:"client-fixture",managerId:owner.id,startDate:"2026-12-01",dueDate:"2027-02-01",currency:"IRR",budget:"100000000",status:"ACTIVE",version:1});
const meeting=(id,projectId,title)=>({id,projectId,title,date:"2026-12-10",time:"10:00",endTime:"11:00",location:"دفتر",participantIds:[owner.id],status:"PLANNED",version:1});
const file=(id,projectId,meetingId,name,description,extra={})=>({id,projectId,meetingId,name,description,scope:"PROJECT",size:80,createdAt:"2026-12-07T10:00:00Z",createdBy:owner.id,version:1,...extra});
const injectedName='minutes <img src="x" onerror="alert(1)"> & "approved".txt';
const injectedDescription='شرح کوتاه <svg onload="alert(1)"> & نام "جلسه"';
const data={office:{name:"دفتر آزمون اسناد جلسه",defaultLanguage:"fa",calendar:"persian",timezone:"Asia/Tehran",currency:"IRR",workdayHours:8,workdays:[6,0,1,2,3]},employees:[owner],clients:[{id:"client-fixture",name:"مشتری آزمون"}],contacts:[],projects:[project("p1","پروژه یک"),project("p2","پروژه دو")],tasks:[{id:"t1",projectId:"p1",title:"وظیفه نمونه",phase:"custom",durationDays:1,assigneeId:owner.id,status:"TODO",version:1}],timeEntries:[],meetings:[meeting("m1","p1","جلسه اول"),meeting("m2","p1","جلسه دوم"),meeting("m3","p2","جلسه پروژه دو")],files:[file("m1-text","p1","m1",injectedName,injectedDescription),file("m1-pdf","p1","m1","plan.pdf","نقشه تأییدشده"),file("m1-dwg","p1","m1","drawing.dwg","فایل ترسیم اجرایی"),file("m2-text","p1","m2","other-meeting.txt","فقط جلسه دوم"),file("m3-text","p2","m3","other-project.txt","فقط پروژه دیگر"),file("wrong-project","p2","m1","wrong-project-link.txt","پیوست با ارتباط نامعتبر"),file("finance-only","p1","m1","private-finance.txt","محرمانه مالی",{scope:"FINANCE",financeType:"receipts",financeId:"r1"}),file("project-only","p1","","general-project.txt","سند عمومی پروژه"),file("task-only","p1","","task-only.txt","سند وظیفه",{taskId:"t1"}),file("delete-me","p1","","delete-in-documents.txt","فقط حذف در اسناد")],invoices:[],receipts:[{id:"r1",projectId:"p1",date:"2026-12-07",amount:"1000",currency:"IRR",method:"CASH",settlementStatus:"CLEARED",description:"دریافت نمونه",version:1}],expenses:[],paymentStages:[],bankAccounts:[],audit:[]};
const report={startedAt:new Date().toISOString(),mode:"isolated in-memory HTTP UI fixture with 2 projects and 3 meetings",checks:[],pageErrors:[],consoleErrors:[],externalRequests:[],screenshots:[],limitations:["UI fixture only; backend authorization is not tested here.","No live runtime office data was opened or changed."]};
const visualOnly=process.argv.includes("--visual-only");
const deletes=[],sseClients=new Set();
let server,browser,page,base;
const json=(res,value,status=200)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
async function check(name,fn){if(visualOnly&&!name.startsWith("Compact meeting lists support"))return;await fn();report.checks.push({name,passed:true});console.log("PASS "+name);}
async function closeDialog(){if(await page.locator("#editor").evaluate(el=>el.open))await page.locator('#editor [data-action="close-dialog"]').first().click();}
async function view(name){await closeDialog();await page.evaluate(name=>AO.navigate(name),name);}
async function projectTab(tab){await closeDialog();await page.evaluate(tab=>{AO.actions["open-project"]("p1");AO.actions["project-tab"](tab);},tab);}
async function shot(name){await page.screenshot({path:path.join(out,name),fullPage:true});report.screenshots.push(name);}
async function noOverflow(){const sizes=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}));assert.ok(sizes.document<=sizes.width+1,JSON.stringify(sizes));}
function outerMeetingRow(id){return page.locator("#main tbody > tr").filter({has:page.locator(`[data-action="edit-meeting"][data-id="${id}"]`)});}
(async()=>{try{
  server=http.createServer((req,res)=>{
    const url=new URL(req.url,"http://127.0.0.1");
    if(url.pathname==="/api/session")return json(res,{setupRequired:false,officeName:data.office.name,user:owner,csrfToken:"fixture-csrf"});
    if(url.pathname==="/api/data")return json(res,data);
    if(url.pathname==="/api/account/security")return json(res,{login:owner.login,recoveryCodesRemaining:0,hasEmergencyKey:false});
    if(url.pathname==="/api/chat/bootstrap")return json(res,{enabled:false,allowed:false,unread:0});
    if(url.pathname==="/api/chat/events"){res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache"});res.write("event: ready\ndata: {\"enabled\":false,\"allowed\":false}\n\n");sseClients.add(res);req.on("close",()=>sseClients.delete(res));return;}
    if(url.pathname==="/api/work-orders/bootstrap")return json(res,{unreadAssignments:0,unreadReports:0});
    const revMatch=url.pathname.match(/^\/api\/files\/([^/]+)\/revisions$/);
    if(revMatch){const found=data.files.find(f=>f.id===decodeURIComponent(revMatch[1]));return found?json(res,{revisions:[found]}):json(res,{error:"Not found"},404);}
    const match=url.pathname.match(/^\/api\/files\/([^/]+)(?:\/(preview|download))?$/);
    if(match){const id=decodeURIComponent(match[1]),found=data.files.find(f=>f.id===id);if(!found)return json(res,{error:"Not found"},404);if(req.method==="DELETE"){deletes.push(id);data.files=data.files.filter(f=>f.id!==id);return json(res,{ok:true});}res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Content-Disposition":`${match[2]==="download"?"attachment":"inline"}; filename*=UTF-8''${encodeURIComponent(found.name)}`});return res.end("Preview of "+id+" — محتوای همین سند");}
    if(url.pathname.startsWith("/api/"))return json(res,{items:[],orders:[],issues:[],indexes:[],capabilities:{}});
    if(url.pathname==="/favicon.ico"){res.writeHead(204);return res.end();}
    const relative=url.pathname==="/"?"workspace.html":decodeURIComponent(url.pathname).slice(1),filename=path.resolve(ui,relative);
    if(!filename.startsWith(ui+path.sep)||!fs.existsSync(filename)||!fs.statSync(filename).isFile()){res.writeHead(404);return res.end("Not found");}
    res.writeHead(200,{"Content-Type":({".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8"})[path.extname(filename)]||"application/octet-stream"});res.end(fs.readFileSync(filename));
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});base="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch({headless:true,executablePath,args:["--no-first-run","--disable-background-networking"]});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"en-GB",reducedMotion:"reduce"});
  await context.addInitScript(()=>{window.__confirmCount=0;window.confirm=()=>{window.__confirmCount++;return true;};});
  page=await context.newPage();page.on("pageerror",err=>report.pageErrors.push(err.message));page.on("console",message=>{if(message.type()==="error")report.consoleErrors.push(message.text());});page.on("request",req=>{if(!req.url().startsWith(base)&&!req.url().startsWith("data:")&&!req.url().startsWith("blob:"))report.externalRequests.push(req.url());});
  await page.goto(base);await page.waitForFunction(()=>!!window.AO?.user&&AO.data.meetings?.length===3);
  await check("Meeting rows use a compact list with no nested table or metadata columns",async()=>{
    await view("meetings");assert.equal(await page.locator("#main table").count(),1);assert.equal(await page.locator("#main table table").count(),0);const row=outerMeetingRow("m1");assert.equal(await row.locator(".meeting-file-item").count(),3);assert.equal(await row.locator(".meeting-file-description").count(),3);assert.equal(await row.locator(".files-block,thead table,.file-size").count(),0);assert.doesNotMatch(await row.locator(".meeting-file-list").innerText(),/KB|محل افزودن|بخش مربوطه|File \/ date|Related section/);assert.equal(await page.locator('#main [data-action="delete-file"]').count(),0);
  });
  await check("Every meeting is scoped by its own project and meeting ID",async()=>{
    const one=await outerMeetingRow("m1").innerText(),two=await outerMeetingRow("m2").innerText(),three=await outerMeetingRow("m3").innerText();assert.ok(one.includes(injectedName));for(const name of ["other-meeting.txt","other-project.txt","wrong-project-link.txt","private-finance.txt","general-project.txt","task-only.txt"])assert.ok(!one.includes(name),name);assert.match(two,/other-meeting\.txt/);assert.doesNotMatch(two,/drawing\.dwg|other-project\.txt/);assert.match(three,/other-project\.txt/);assert.doesNotMatch(three,/other-meeting\.txt|drawing\.dwg/);
  });
  await check("File names and descriptions are text escaped",async()=>{
    const item=page.locator('[data-meeting-file="m1-text"]');assert.equal(await item.locator(".meeting-file-name").innerText(),injectedName);assert.equal(await item.locator(".meeting-file-description").innerText(),injectedDescription);assert.equal(await item.locator("img,svg,script,[onerror],[onload]").count(),0);assert.ok((await item.innerHTML()).includes("&lt;img"));
  });
  await check("Each file has its own preview and download IDs; unsupported files only download",async()=>{
    const supported=await page.evaluate(()=>["pdf","png","jpg","jpeg","webp","txt","dwg","docx"].map(extension=>AO.fileCanPreview({name:"sample."+extension})));assert.deepEqual(supported,[true,true,true,true,true,true,false,false]);const row=outerMeetingRow("m1");for(const id of ["m1-text","m1-pdf","m1-dwg"]){const item=row.locator(`[data-meeting-file="${id}"]`);assert.equal(await item.locator("a[download]").getAttribute("href"),`/api/files/${id}/download`);assert.equal(await item.locator('[data-action="preview-file"]').count(),id==="m1-dwg"?0:1);if(id!=="m1-dwg")assert.equal(await item.locator('[data-action="preview-file"]').getAttribute("data-id"),id);}await page.locator('[data-meeting-file="m1-text"] [data-action="preview-file"]').click();assert.equal(await page.locator("#editor iframe").getAttribute("src"),"/api/files/m1-text/preview");assert.match(await page.frameLocator("#editor iframe").locator("body").innerText(),/Preview of m1-text/);assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);await closeDialog();await page.evaluate(()=>AO.actions["preview-file"]("m1-dwg"));assert.equal(await page.locator("#editor").evaluate(el=>el.open),false);const [download]=await Promise.all([page.waitForEvent("download"),page.locator('[data-meeting-file="m1-dwg"] a[download]').click()]);assert.equal(download.suggestedFilename(),"drawing.dwg");
  });
  await check("Meeting dialog also contains only its compact files and no Delete",async()=>{
    await page.locator('[data-action="edit-meeting"][data-id="m1"]').click();assert.equal(await page.locator("#editor .meeting-file-item").count(),3);assert.equal(await page.locator("#editor table").count(),0);assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);assert.match(await page.locator("#editor .meeting-files-section").innerText(),/اسناد همین جلسه/);await closeDialog();
  });
  await check("Project meetings filter retains compact files for that project only",async()=>{
    await projectTab("meetings");assert.equal(await page.locator('#main [data-action="edit-meeting"]').count(),2);assert.equal(await page.locator("#main .meeting-file-item").count(),4);assert.doesNotMatch(await page.locator("#main").innerText(),/other-project\.txt|wrong-project-link\.txt|private-finance\.txt/);await noOverflow();await shot("meeting-files-desktop-fa.png");
  });
  await check("Central and project Documents retain aggregate files and permitted Delete",async()=>{
    await projectTab("documents");for(const id of ["m1-text","m1-pdf","m1-dwg","m2-text","project-only","task-only"]){assert.equal(await page.locator(`#main [data-file-row="${id}"]`).count(),1);assert.equal(await page.locator(`#main [data-action="delete-file"][data-id="${id}"]`).count(),1);}await view("documents");await page.locator("#documentProject").selectOption("p1");assert.ok(await page.locator('#main [data-action="delete-file"]').count());assert.equal(await page.locator('#main [data-file-row="m3-text"]').count(),0);const unscoped=await page.evaluate(()=>AO.filesList({projectId:"p1"}));assert.ok(!unscoped.includes('data-action="delete-file"'));
  });
  await check("Upload, task, finance and settings contexts cannot render file deletion",async()=>{
    await page.evaluate(()=>AO.actions["upload-project"]("p1"));assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);await closeDialog();await page.evaluate(()=>AO.actions["task-files"]("t1"));assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);await closeDialog();await page.evaluate(()=>AO.finance.openForm("receipts","r1"));assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);await closeDialog();await view("settings");const html=await page.evaluate(()=>AO.filesList({projectId:"p1"},{deletionContext:"documents"}));assert.ok(!html.includes('data-action="delete-file"'));assert.equal(await page.locator('#main [data-action="delete-file"]').count(),0);
  });
  await check("Delete action refuses contextual calls even with a known file ID",async()=>{
    await view("meetings");await page.evaluate(()=>AO.actions["delete-file"]("m1-text"));assert.deepEqual(deletes,[]);await view("documents");await page.evaluate(()=>AO.actions["upload-project"]("p1"));await page.evaluate(()=>AO.actions["delete-file"]("m1-text"));assert.deepEqual(deletes,[]);await closeDialog();await page.evaluate(()=>AO.actions["preview-file"]("m1-text"));await page.evaluate(()=>AO.actions["delete-file"]("m1-text"));assert.deepEqual(deletes,[]);assert.equal(await page.evaluate(()=>window.__confirmCount),0);await closeDialog();
  });
  await check("Permission checks remain in addition to dedicated deletion context",async()=>{
    const result=await page.evaluate(()=>{const old=AO.user;AO.user={id:"unrelated-staff",name:"Member",role:"MEMBER",financeAccess:false};try{return AO.filesList({scope:"PROJECT",projectId:"p1"},{deletionContext:"documents"});}finally{AO.user=old;}});assert.ok(!result.includes('data-action="delete-file"'));
  });
  await check("Dedicated Documents delete remains confirmed and calls the matching ID",async()=>{
    await page.locator('#main [data-action="delete-file"][data-id="delete-me"]').click();await page.waitForFunction(()=>!AO.data.files.some(f=>f.id==="delete-me"));assert.deepEqual(deletes,["delete-me"]);assert.equal(await page.evaluate(()=>window.__confirmCount),1);assert.equal(await page.locator('#main [data-file-row="delete-me"]').count(),0);
  });
  await check("Compact meeting lists support English and readable mobile layout",async()=>{
    await view("meetings");await page.locator("#languageSelect").selectOption("en");assert.equal(await page.locator("html").getAttribute("dir"),"ltr");assert.match(await page.locator("main").innerText(),/This meeting’s files/);assert.equal(await page.locator("#main table table").count(),0);await noOverflow();await page.locator("#languageSelect").selectOption("fa");await page.setViewportSize({width:360,height:800});await noOverflow();const fonts=await page.locator('[data-meeting-file="m1-text"]').evaluate(el=>({name:getComputedStyle(el.querySelector('.meeting-file-name')).fontSize,description:getComputedStyle(el.querySelector('.meeting-file-description')).fontSize,button:getComputedStyle(el.querySelector('button')).fontSize}));assert.deepEqual(fonts,{name:"14px",description:"13px",button:"13px"});await page.evaluate(()=>{document.getElementById("toast").hidden=true;AO.actions["edit-meeting"]("m1");});assert.equal(await page.locator('#editor [data-action="delete-file"]').count(),0);await page.locator("#editor .meeting-files-section").scrollIntoViewIfNeeded();await noOverflow();await page.screenshot({path:path.join(out,"meeting-files-mobile-fa.png"),fullPage:false});report.screenshots.push("meeting-files-mobile-fa.png");await closeDialog();
  });
  assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.externalRequests,[]);report.passed=true;
}catch(error){report.passed=false;report.failure={message:error.message,stack:error.stack};process.exitCode=1;if(page)try{await shot("meeting-files-ui-failure.png");}catch{}}
finally{for(const res of sseClients)try{res.end();}catch{}if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));report.finishedAt=new Date().toISOString();report.deletedFixtureFileIds=deletes;report.visualOnly=visualOnly;fs.writeFileSync(path.join(out,visualOnly?"meeting-files-visual.json":"meeting-files-ui.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,failure:report.failure,pageErrors:report.pageErrors,consoleErrors:report.consoleErrors,screenshots:report.screenshots},null,2));}})();
