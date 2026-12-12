"use strict";
// Audit runner. Every HTTP suite starts its own disposable data directory.
const fs=require("node:fs"),path=require("node:path"),{spawn}=require("node:child_process");
const root=path.resolve(__dirname,".."),work=path.resolve(root,"../../work"),out=path.join(root,"verification/audit-20261211");
fs.mkdirSync(out,{recursive:true});
const env={...process.env,TEMP:work,TMP:work,DATABASE_URL:"postgresql://validation:validation@127.0.0.1:5432/unused",ARCHOFFICE_BIND:"loopback"};
const cases=[
  ["api-contract",["checks/api.cjs"]],["schedule",["checks/schedule.cjs"]],["locale",["checks/locale.cjs"]],
  ["runtime-api",["checks/runtime-api.cjs"]],["revision-api",["checks/revision-api.cjs"]],["v14-api",["checks/v14-api.cjs"]],
  ["v15-api",["checks/v15-api.cjs"]],["access-v16-api",["checks/access-v16-api.cjs"]],["scoped-access-v17-api",["checks/scoped-access-v17-api.cjs"]],
  ["operations-v18-api",["checks/operations-v18-api.cjs"]],["design-review-v18-api",["checks/design-review-v18-api.cjs"]],
  ["expense-debt-api",["checks/expense-debt-api.cjs"]],["receipt-balance-api",["checks/receipt-balance-api.cjs"]],
  ["document-versions-api",["checks/document-versions-api.cjs"]],["recovery-api",["checks/recovery-api.cjs"]],["reliability-api",["checks/reliability-api.cjs"]],
  ["chat-api",["checks/chat-api.cjs"]],["chat-retention",["checks/chat-retention.cjs"]],["chat-message-actions",["checks/chat-message-actions.cjs"]],
  ["work-orders-api",["checks/work-orders-api.cjs"]],["prisma-validate",["node_modules/prisma/build/index.js","validate"]],
  ["database",["checks/database.cjs"]]
];
const report={startedAt:new Date().toISOString(),synthetic:true,concurrency:2,cases:[]};
function save(){fs.writeFileSync(path.join(out,"regression.json"),JSON.stringify(report,null,2)+"\n");}
async function run([name,args]){const start=performance.now(),result={name,args,startedAt:new Date().toISOString()};let stdout="",stderr="";
  const child=spawn(process.execPath,args,{cwd:root,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  child.stdout.on("data",bytes=>stdout+=bytes);child.stderr.on("data",bytes=>stderr+=bytes);
  const status=await new Promise(resolve=>{child.once("error",error=>resolve({error:error.message}));child.once("exit",(code,signal)=>resolve({code,signal}));});
  Object.assign(result,status,{durationMs:Math.round(performance.now()-start),finishedAt:new Date().toISOString(),passed:status.code===0});
  fs.writeFileSync(path.join(out,name+".stdout.log"),stdout);fs.writeFileSync(path.join(out,name+".stderr.log"),stderr);
  result.stdoutFile=name+".stdout.log";result.stderrFile=name+".stderr.log";
  try{const match=stdout.match(/\{[\s\S]*\}\s*$/);if(match)result.result=JSON.parse(match[0]);}catch{}
  report.cases.push(result);save();console.log(JSON.stringify({name,passed:result.passed,durationMs:result.durationMs,stderr:stderr.slice(-800)}));
}
(async()=>{let index=0;await Promise.all(Array.from({length:2},async()=>{while(index<cases.length)await run(cases[index++]);}));
 const pkg=require(path.join(root,"package.json"));const syntax=pkg.scripts["check:ui"].split(" && ").map(command=>command.replace(/^node --check /,""));
 const syntaxResults=[];for(const target of syntax){const result=await new Promise(resolve=>{let stderr="";const child=spawn(process.execPath,["--check",target],{cwd:root,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});child.stderr.on("data",b=>stderr+=b);child.once("exit",code=>resolve({file:target,passed:code===0,stderr}));});syntaxResults.push(result);}
 report.syntax=syntaxResults;report.finishedAt=new Date().toISOString();report.passed=report.cases.every(c=>c.passed)&&syntaxResults.every(c=>c.passed);save();console.log(JSON.stringify({finished:true,passed:report.passed,suites:report.cases.length,passedSuites:report.cases.filter(c=>c.passed).length,syntaxFiles:syntaxResults.length}));
})().catch(error=>{report.error={message:error.message,stack:error.stack};save();console.error(error);process.exitCode=1;});
