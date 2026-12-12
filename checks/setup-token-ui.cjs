"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{spawn}=require("node:child_process");
const root=path.resolve(__dirname,".."),work=path.resolve(root,"../../work"),dataDir=fs.mkdtempSync(path.join(work,"setup-token-ui-"));
const {issueSetupToken}=require("./setup-fixture.cjs");
const bundled="C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1209-1414-0_26.1209.1414.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright";
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||bundled),browserPath=[process.env.BROWSER_EXECUTABLE,"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","C:/Program Files/Google/Chrome/Application/chrome.exe"].filter(Boolean).find(fs.existsSync);
let server,browser,base,log="";
async function start(){
  server=spawn(process.execPath,[path.join(root,"server.cjs")],{cwd:root,env:{...process.env,PORT:"0",ARCHOFFICE_BIND:"loopback",ARCHOFFICE_DATA_DIR:dataDir},windowsHide:true,stdio:["ignore","pipe","pipe"]});
  server.stdout.on("data",chunk=>log+=chunk);server.stderr.on("data",chunk=>log+=chunk);
  base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Server startup timeout: "+log)),15000);server.once("error",reject);server.once("exit",code=>{clearTimeout(timer);reject(Error("Server exited "+code+": "+log));});server.stdout.on("data",()=>{for(const line of log.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);return;}}catch{}});});
  browser=await chromium.launch({headless:true,...(browserPath?{executablePath:browserPath}:{}),args:["--no-first-run","--disable-background-networking"]});
}
async function stop(){if(browser)await browser.close().catch(()=>{});if(server&&server.exitCode===null)await new Promise(resolve=>{const timer=setTimeout(resolve,3000);server.once("exit",()=>{clearTimeout(timer);resolve();});server.kill("SIGTERM");});}
(async()=>{let result={synthetic:true,checks:[],passed:false};try{
  fs.mkdirSync(work,{recursive:true});await start();const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(15000);await page.goto(base);
  await page.waitForFunction(()=>{const text=document.getElementById("authScreen")?.innerText||"";return text.includes("کد راه‌اندازی در این نصب موجود نیست")||text.includes("No valid setup token is available");});
  assert.equal(await page.locator("#authForm").count(),0,"An installation without a valid code must not offer setup fields.");
  assert.equal(await page.locator('[name="token"]').count(),0);
  result.checks.push({name:"Unavailable setup code hides the setup form",passed:true});
  issueSetupToken(dataDir);
  await page.reload();await page.locator('#authForm [name="token"]').waitFor();
  assert.equal(await page.locator("#authForm").count(),1);
  result.checks.push({name:"Valid installer code reveals the setup form",passed:true});
  result.passed=true;
}catch(error){result.failure={message:error.message,stack:error.stack,log};process.exitCode=1;}finally{
  await stop();result.finishedAt=new Date().toISOString();fs.mkdirSync(path.join(root,"verification"),{recursive:true});fs.writeFileSync(path.join(root,"verification/setup-token-ui.json"),JSON.stringify(result,null,2)+"\n");if(dataDir.startsWith(work+path.sep))fs.rmSync(dataDir,{recursive:true,force:true});console.log(JSON.stringify(result,null,2));
}})();
