"use strict";
/* Local V1 working implementation. One office per data directory, one writer process.
 * Persisted JSON is deliberately separate from the production Prisma/PostgreSQL design.
 * Bind to loopback by default. The desktop installer can explicitly select LAN mode.
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const os = require("node:os");
const fileSecurity=require("./file-policy.cjs");
const aboutIntegrity=require("./about-integrity.cjs");
const createAuthEventLog=require("./auth-events.cjs");
const createStorage=require("./storage.cjs");

const BIND = process.env.ARCHOFFICE_BIND === "lan" ? "lan" : "loopback";
const HOST = BIND === "lan" ? "0.0.0.0" : "127.0.0.1";
const PORT = Number(process.env.PORT || 4174);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error("Invalid PORT");
const TRUST_PROXY = process.env.ARCHOFFICE_TRUST_PROXY === "1";
const PUBLIC_ORIGINS = (() => {
  const raw = String(process.env.ARCHOFFICE_PUBLIC_ORIGINS || "").trim();
  const set = new Set();
  if (!raw) return set;
  for (const token of raw.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    let parsed;
    try { parsed = new URL(trimmed); } catch { throw new Error("Invalid ARCHOFFICE_PUBLIC_ORIGINS entry"); }
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error("Invalid ARCHOFFICE_PUBLIC_ORIGINS entry");
    }
    set.add(parsed.origin);
  }
  return set;
})();
const dataDir = path.resolve(process.env.ARCHOFFICE_DATA_DIR || path.join(__dirname, "../../work/archoffice-runtime"));
const fileDir = path.join(dataDir, "files");
const setupStatusPath = path.join(dataDir, "setup-status.json");
fs.mkdirSync(fileDir, { recursive: true });
const collections = ["employees", "clients", "contacts", "projects", "tasks", "timeEntries", "meetings", "files", "invoices", "receipts", "expenses", "paymentStages", "bankAccounts"];
const financial = new Set(["invoices", "receipts", "expenses", "paymentStages", "bankAccounts"]);
const roles = ["OWNER", "PM", "ARCHITECT", "DRAFTER", "ENGINEER", "SUPERVISOR", "FINANCE", "ADMIN", "MEMBER"];
const fields = {
  office: "name legalName registrationNo taxId email phone mobile website address city province country postalCode logoFileId letterheadFileId defaultLanguage timezone calendar currency workdayHours workdays loginMotion".split(" "),
  employees: "name englishName title role financeAccess projectIds email phone mobile employeeCode nationalId address city province country postalCode emergencyContactName emergencyContactPhone skills employmentType startDate capacityHours active login".split(" "),
  clients: "type name englishName companyName nationalId registrationNo taxId email phone mobile website address city postalCode notes".split(" "),
  contacts: "name englishName company title email phone mobile address clientId notes".split(" "),
  projects: "code name englishName clientId managerId description startDate dueDate currency budget sourceAccountId status".split(" "),
  tasks: "projectId title englishName phase description durationDays assigneeId predecessorId status statusReason dueDate".split(" "),
  timeEntries: "taskId projectId employeeId date hours description rework".split(" "),
  meetings: "title englishName projectId date time endTime location participantIds externalParticipants agenda minutes decisions actionItems status visibility".split(" "),
  invoices: "projectId number title description date dueDate currency amount subtotal tax discount total status notes clientId paymentStageId items".split(" "),
  receipts: "projectId invoiceId paymentStageId date currency amount method reference fromAccountId toAccountId payerName payeeName chequeNumber chequeDate description settlementStatus".split(" "),
  expenses: "projectId title description date currency amount category method reference fromAccountId toAccountId payerName payeeName chequeNumber chequeDate settlementStatus".split(" "),
  paymentStages: "projectId taskId title description amount currency dueDate percentage percent method paymentMethod status notes".split(" "),
  bankAccounts: "label bank accountNumber iban cardNumber holder notes kind projectId clientId".split(" ")
};
const motionCopyKeys="location tagline kicker headline description stepPlan stepModel stepBuild projectTitle projectCaption stageDraft stage3d stageFoundation stageRobotic stageFacade stageRoof stageComplete".split(" ");
const motionSizeRanges={location:[8,16],tagline:[8,18],kicker:[10,22],headline:[22,52],description:[10,22],process:[8,16],projectTitle:[8,18],projectCaption:[8,16],stage:[9,20]};
const motionSizeDefaults={location:10,tagline:10,kicker:11,headline:42,description:12,process:10,projectTitle:11,projectCaption:10,stage:11};
const motionLayoutDefaults={location:{visible:true,x:14,y:9},tagline:{visible:true,x:86,y:9},kicker:{visible:true,x:76,y:25},headline:{visible:true,x:76,y:41},description:{visible:true,x:75,y:58},stepPlan:{visible:true,x:16,y:50},stepModel:{visible:true,x:50,y:50},stepBuild:{visible:true,x:84,y:50},process:{visible:true,x:50,y:75},projectTitle:{visible:true,x:18,y:83},projectCaption:{visible:true,x:20,y:91},stage:{visible:true,x:66,y:90}};
const motionCopyDefaults={
  fa:{location:"HAMBURG · 53.5413° N",tagline:"طراحی. ساخت. آینده.",kicker:"معماری، یک قدم جلوتر",headline:"ایده‌ها را\nبه واقعیت بسازیم.",description:"از نقشه هوشمند تا مدل سه‌بعدی؛ آینده را با هم می‌سازیم.",stepPlan:"نقشه هوشمند",stepModel:"مدل حجمی",stepBuild:"ساخت رباتیک",projectTitle:"ELBPHILHARMONIE HAMBURG",projectCaption:"از نقشه تا ساخت · برداشت هنری و پویانمایی محلی",stageDraft:"طراحی نقشه دوبعدی با هوش مصنوعی",stage3d:"تبدیل نقشه به مدل سه‌بعدی",stageFoundation:"پی‌سازی و آماده‌سازی ساخت",stageRobotic:"ساخت سازه با ربات‌ها و تاورکرین‌ها",stageFacade:"اجرای نمای شیشه‌ای",stageRoof:"تکمیل حجم و سقف موج‌دار",stageComplete:"از نقشه دیجیتال تا معماری ساخته‌شده"},
  en:{location:"HAMBURG · 53.5413° N",tagline:"DESIGN. BUILD. TOMORROW.",kicker:"ARCHITECTURE, ONE STEP AHEAD",headline:"Bring ideas\nto life.",description:"From an intelligent floor plan to a 3D model. Building the future together.",stepPlan:"AI FLOOR PLAN",stepModel:"DIGITAL TWIN",stepBuild:"ROBOTIC BUILD",projectTitle:"ELBPHILHARMONIE HAMBURG",projectCaption:"From plan to construction · An original local animation",stageDraft:"AI robots draft the 2D floor plan",stage3d:"The floor plan rises into a 3D model",stageFoundation:"Foundation & site preparation",stageRobotic:"Robots & tower cranes assemble the structure",stageFacade:"Installing the glass facade",stageRoof:"Completing the volume & undulating roof",stageComplete:"From a digital plan to built architecture"}
};
const defaultLoginMotion=()=>({fileId:"",fontFamily:"vazir",fontSizes:{...motionSizeDefaults},copy:{fa:{...motionCopyDefaults.fa},en:{...motionCopyDefaults.en}},layout:Object.fromEntries(Object.entries(motionLayoutDefaults).map(([key,value])=>[key,{...value}])),textTransparency:20,mediaTransparency:0});
function normalizeLoginMotion(value){
  const base=defaultLoginMotion();if(!value||typeof value!=="object"||Array.isArray(value))return base;
  const out={fileId:typeof value.fileId==="string"?value.fileId:"",fontFamily:["vazir","tahoma","arial","system"].includes(value.fontFamily)?value.fontFamily:base.fontFamily,fontSizes:{...base.fontSizes},copy:{fa:{...base.copy.fa},en:{...base.copy.en}},layout:Object.fromEntries(Object.entries(base.layout).map(([key,defaults])=>{const item=value.layout?.[key];return[key,{visible:typeof item?.visible==="boolean"?item.visible:defaults.visible,x:Number.isInteger(item?.x)&&item.x>=0&&item.x<=100?item.x:defaults.x,y:Number.isInteger(item?.y)&&item.y>=0&&item.y<=100?item.y:defaults.y}]})),textTransparency:Number.isInteger(value.textTransparency)&&value.textTransparency>=0&&value.textTransparency<=80?value.textTransparency:base.textTransparency,mediaTransparency:Number.isInteger(value.mediaTransparency)&&value.mediaTransparency>=0&&value.mediaTransparency<=70?value.mediaTransparency:base.mediaTransparency};
  if(value.fontSizes&&typeof value.fontSizes==="object")for(const [key,[min,max]] of Object.entries(motionSizeRanges)){const number=value.fontSizes[key];if(Number.isInteger(number)&&number>=min&&number<=max)out.fontSizes[key]=number;}
  if(value.copy&&typeof value.copy==="object")for(const lang of ["fa","en"])if(value.copy[lang]&&typeof value.copy[lang]==="object")for(const key of motionCopyKeys){const text=value.copy[lang][key];if(typeof text==="string"&&text.length<=120&&!text.includes("\0"))out.copy[lang][key]=text;}
  return out;
}
// Expenses add project debt only. Legacy payment metadata is retained on old rows,
// but cannot be written through expense creation or ordinary expense updates.
const expenseDebtFields = "projectId title description date currency amount category".split(" ");
const blank = () => ({ schemaVersion: 1, office: { name: "", defaultLanguage: "fa", timezone: "Asia/Tehran", calendar: "persian", currency: "IRR", workdayHours: 8, workdays: [6,0,1,2,3], loginMotion:defaultLoginMotion(), version: 1 }, ...Object.fromEntries(collections.map(c => [c, []])), audit: [] });
let lockHandle;
const lockPath = path.join(dataDir, "writer.lock");
try { lockHandle = fs.openSync(lockPath, "wx"); fs.writeFileSync(lockHandle, String(process.pid)); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(fs.readFileSync(lockPath, "utf8"));
  let alive = false;
  if (Number.isSafeInteger(pid) && pid > 0) { try { process.kill(pid, 0); alive = true; } catch (err) { if (err.code === "EPERM") alive = true; } }
  if (alive) throw new Error("Another ArchOffice writer is using this data directory.");
  fs.unlinkSync(lockPath); lockHandle = fs.openSync(lockPath, "wx"); fs.writeFileSync(lockHandle, String(process.pid));
}
let chat = null;
const storage = createStorage({ dataDir });
function releaseLock() { try { chat?.closeEvents?.(); } catch {} try { storage?.close?.(); } catch {} try { fs.closeSync(lockHandle); fs.unlinkSync(lockPath); } catch {} }
process.on("exit", releaseLock);
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
function hydrateDb(raw) {
  const current = raw || blank();
  if (current.schemaVersion !== 1 || !collections.every(c => Array.isArray(current[c])) || !Array.isArray(current.audit) || !current.office) throw new Error("Unsupported or damaged state database; restore a verified backup.");
  current.office.calendar ||= "persian";
  current.office.loginMotion = normalizeLoginMotion(current.office.loginMotion);
  if (!current.security) current.security = { version: 1, officeId: crypto.createHash("sha256").update("office-workspace-office-v1\u0000" + dataDir).digest("hex").slice(0, 32), users: {}, emergencyKey: null };
  if (current.security.version !== 1 || typeof current.security.officeId !== "string" || !current.security.officeId || !current.security.users || typeof current.security.users !== "object" || Array.isArray(current.security.users)) throw new Error("Unsupported account security state; restore a verified backup.");
  current.security.setupToken ??= null;
  current.security.setupCompletedAt ??= null;
  if (!current.history) current.history = { projects: [], clients: [], employees: [] };
  if (!["projects", "clients", "employees"].every(c => Array.isArray(current.history[c]))) throw new Error("Unsupported historical reference state; restore a verified backup.");
  for (const account of current.bankAccounts) {
    if (account.kind) continue;
    const from = [...current.receipts, ...current.expenses].filter(r => r.fromAccountId === account.id), to = [...current.receipts, ...current.expenses].filter(r => r.toAccountId === account.id), projects = new Set(from.map(r => r.projectId));
    if (account.projectId || [...current.projects].some(p => p.sourceAccountId === account.id)) { account.kind = "SOURCE"; account.projectId ||= current.projects.find(p => p.sourceAccountId === account.id)?.id; }
    else if (from.length && !to.length && projects.size === 1) { account.kind = "SOURCE"; account.projectId = [...projects][0]; }
    else if (to.length && !from.length) { account.kind = "DESTINATION"; account.projectId = ""; }
    else { account.kind = "LEGACY"; account.projectId = ""; }
  }
  for (const f of current.files) { f.description ||= String(f.name || "سند قدیمی").slice(0, 120); f.origin ||= f.scope === "FINANCE" ? "FINANCE" : f.scope === "BRAND" ? "BRAND" : f.taskId ? "TASK" : f.meetingId ? "MEETING" : "PROJECT"; }
  return current;
}
let db = hydrateDb(storage.load());
const authEventLog=createAuthEventLog({filePath:path.join(dataDir,"security-events.jsonl"),officeId:db.security.officeId});
// Session cookies are scoped to this office's durable identity and data
// directory. This prevents two local installations (or two selected ports)
// from replacing each other's browser session.
const SESSION_COOKIE_NAME="archoffice_session_"+crypto.createHash("sha256").update("office-workspace-session-v1\u0000"+db.security.officeId+"\u0000"+dataDir).digest("hex").slice(0,24);
function setupStatusPayload(state = db) {
  return JSON.stringify({
    format: "office-workspace-setup-status",
    version: 1,
    ownerExists: state.employees.some(e => e.role === "OWNER" && !!e.passwordHash) || !!state.security?.setupCompletedAt,
    setupCompletedAt: state.security?.setupCompletedAt || null,
    setupToken: state.security?.setupToken || null
  });
}
let lastSetupStatus = "";
function syncSetupStatusFileSync(state = db) {
  const bytes = setupStatusPayload(state);
  if (bytes === lastSetupStatus) return;
  const tmp = setupStatusPath + ".tmp";
  fs.writeFileSync(tmp, bytes, { mode: 0o600 });
  fs.renameSync(tmp, setupStatusPath);
  lastSetupStatus = bytes;
}
async function syncSetupStatusFile(state = db) {
  const bytes = setupStatusPayload(state);
  if (bytes === lastSetupStatus && fs.existsSync(setupStatusPath)) return;
  const tmp = setupStatusPath + ".tmp";
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await fs.promises.writeFile(tmp, bytes, { mode: 0o600 });
      await fs.promises.rename(tmp, setupStatusPath);
      lastSetupStatus = bytes;
      return;
    } catch (error) {
      if (attempt === 9 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
}
const setupSeedPath=path.join(dataDir,"setup-token.json");
function readInstallerSetupSeed(){
  try{
    const stat=fs.lstatSync(setupSeedPath);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)return null;
    const seed=JSON.parse(fs.readFileSync(setupSeedPath,"utf8"));
    if(seed?.format!=="office-workspace-setup-token"||seed.version!==1||!/^[a-f0-9]{64}$/.test(seed.hash||"")||typeof seed.expiresAt!=="string")return null;
    const expiry=Date.parse(seed.expiresAt);if(!Number.isFinite(expiry)||expiry<=Date.now()||expiry-Date.now()>30*60e3)return null;
    return{hash:seed.hash,expiresAt:new Date(expiry).toISOString()};
  }catch{return null;}
}
if(fs.existsSync(setupSeedPath)){
  try{
    const seed=readInstallerSetupSeed();
    if(seed&&!db.security.setupCompletedAt&&!db.employees.some(e=>e.role==="OWNER"&&e.passwordHash)){
      const expiry=Date.parse(seed.expiresAt),previousExpiry=Date.parse(db.security.setupToken?.expiresAt||"");
      const canReplace=!db.security.setupToken?.hash||!/^[a-f0-9]{64}$/.test(db.security.setupToken.hash)||!Number.isFinite(previousExpiry)||previousExpiry<=Date.now();
      if(canReplace){db.security.setupToken=seed;storage.commitSync(db);syncSetupStatusFileSync(db);}
    }
    // A consumed/expired/invalid seed must not be re-imported on a later boot.
    fs.unlinkSync(setupSeedPath);
  }catch(error){if(error.code!=="ENOENT")console.error("Could not process installer setup seed:",error.message);}
}
// Resolve interrupted staged removals only after acquiring the writer lock.
for(const name of fs.readdirSync(fileDir))if(/^[a-f0-9-]{36}\.bin\.deleted-[a-f0-9-]{36}$/.test(name)){
  const original=name.split(".deleted-")[0],fid=original.slice(0,-4),stage=path.join(fileDir,name),destination=path.join(fileDir,original);
  const recoverable=db.files.some(f=>f.id===fid)||(db.reliability?.trash||[]).some(e=>(e.collection==="files"&&e.recordId===fid)||(e.removed||[]).some(r=>r.collection==="files"&&r.record?.id===fid));
  if(recoverable&&!fs.existsSync(destination))fs.renameSync(stage,destination);else fs.unlinkSync(stage);
}
async function save() {
  await storage.commit(db);
  await syncSetupStatusFile(db);
}
function fail(status, message, code) { const e = new Error(message); e.status = status; e.code = code || "VALIDATION"; throw e; }
function assert(condition, message, status = 400) { if (!condition) fail(status, message); }
function id() { return crypto.randomUUID(); }
function now() { return new Date().toISOString(); }
function pick(obj, keys) { return Object.fromEntries(keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]])); }
function safeEmployee(e, owner = false, self = false) {
  const keys = owner || self ? [...fields.employees, "id", "version", "createdAt", "updatedAt", "photoFileId"] : "id name englishName title capacityHours active".split(" ");
  const result=pick(e, keys);
  result.photoUrl=e.photoFileId?self?`/api/account/profile/photo?v=${e.version}`:`/api/employees/${encodeURIComponent(e.id)}/photo?v=${e.version}`:"";
  return result;
}
function publicRecord(c,r,u) {
  if(c==="employees")return safeEmployee(r,isOwner(u),r.id===u.id);
  if(c==="tasks"&&r.sourceMeetingId&&!meetingAllowed(u,find("meetings",r.sourceMeetingId)))return Object.fromEntries(Object.entries(r).filter(([k])=>!["sourceMeetingId","sourceDecisionId"].includes(k)));
  if(c==="bankAccounts"&&r.kind==="SOURCE"&&!r.clientId&&accountClientId(r))return{...r,clientId:accountClientId(r),legacyProjectId:r.projectId};
  if(c==="projects"&&!projectFinance(u,r))return Object.fromEntries(Object.entries(r).filter(([k])=>!["budget","sourceAccountId"].includes(k)));
  if(c==="clients"&&!clientDetails(u,r.id))return pick(r,"id version name englishName companyName type city deletedAt".split(" "));
  if(c==="contacts"&&!clientDetails(u,r.clientId))return pick(r,"id version name englishName company title clientId".split(" "));
  return r;
}
function isOwner(u) { return u?.role === "OWNER"; }
function liveUser(u) { const current=find("employees",u.id);assert(current?.active===true,"حساب شما غیرفعال شده است.",401);return current; }
function canFinance(u) { return isOwner(u) || u?.financeAccess === true; }
function accountClientId(account){return account?.kind==="SOURCE"?(account.clientId||find("projects",account.projectId)?.clientId||""):"";}
function sourceMatchesProject(account,project){return account?.kind==="SOURCE"&&!!project&&accountClientId(account)===project.clientId;}
function sameClientAdoption(old,record){return !!old&&old.kind==="SOURCE"&&!old.clientId&&!!old.projectId&&record.kind==="SOURCE"&&!record.projectId&&!!record.clientId&&accountClientId(old)===record.clientId;}
async function adoptSourceAccount(account,project,u){if(isOwner(u)&&account?.kind==="SOURCE"&&!account.clientId&&account.projectId&&sourceMatchesProject(account,project))await changeRecord("bankAccounts",{version:account.version,clientId:project.clientId,projectId:""},u,account);}
function projectManager(u,p){return !!p&&(isOwner(u)||p.managerId===u.id);}
function projectMember(u,p){return !!p&&(projectManager(u,p)||(u.projectIds||[]).includes(p.id)||db.tasks.some(t=>t.projectId===p.id&&t.assigneeId===u.id));}
function projectFinance(u,p){return canFinance(u)&&projectMember(u,p);}
function clientEditable(u,rid){return isOwner(u)||!!rid&&db.projects.some(p=>p.clientId===rid&&(projectManager(u,p)||u.role==="ADMIN"&&projectMember(u,p)));}
function clientDetails(u,rid){return clientEditable(u,rid)||!!rid&&[...db.projects,...db.history.projects].some(p=>p.clientId===rid&&projectFinance(u,p));}
function meetingAllowed(u,m){return !!m&&projectMember(u,find("projects",m.projectId))&&((m.visibility||"PROJECT")==="PROJECT"||projectManager(u,find("projects",m.projectId))||(m.participantIds||[]).includes(u.id));}
function meetingEditable(u,m){return meetingAllowed(u,m)&&(projectManager(u,find("projects",m.projectId))||(m.participantIds||[]).includes(u.id));}
function accountAllowed(u,a){
  if(isOwner(u))return true;
  if(!canFinance(u))return false;
  if(a.kind==="SOURCE")return [...db.projects,...db.history.projects].some(p=>p.clientId===accountClientId(a)&&projectFinance(u,p));
  if(a.kind==="DESTINATION")return [...db.projects,...db.history.projects].some(p=>projectFinance(u,p));
  return ["receipts","expenses"].some(c=>db[c].some(r=>(r.fromAccountId===a.id||r.toAccountId===a.id)&&projectFinance(u,find("projects",r.projectId))));
}
function colleagueIds(u,projectIds,meetings){
  if(isOwner(u))return new Set(db.employees.map(e=>e.id));
  const ids=new Set([u.id]);
  for(const p of [...db.projects,...db.history.projects])if(projectIds.has(p.id)&&p.managerId)ids.add(p.managerId);
  for(const t of db.tasks)if(projectIds.has(t.projectId)&&t.assigneeId)ids.add(t.assigneeId);
  for(const e of db.employees)if((e.projectIds||[]).some(pid=>projectIds.has(pid)))ids.add(e.id);
  for(const m of meetings)for(const eid of m.participantIds||[])ids.add(eid);
  return ids;
}
function find(c, rid) { return db[c].find(x => x.id === rid)||db.history[c]?.find(x=>x.id===rid); }
function requireRef(c, rid, required = true) { if (!rid && !required) return null; const r = find(c, rid); assert(r, `ارجاع معتبر به ${c} لازم است.`); return r; }
function currentRef(c,rid,oldRid,required=true){const row=requireRef(c,rid,required);assert(!row?.deletedAt||rid===oldRid,"رکورد حذف‌شده را نمی‌توان دوباره انتخاب کرد.");return row;}
function money(v, currency, allowZero = false) {
  assert(typeof v === "string" && /^(0|[1-9]\d{0,17})(\.\d{1,2})?$/.test(v), "مبلغ را به صورت عدد معتبر و بدون جداکننده وارد کنید.");
  assert(allowZero || /[1-9]/.test(v), "مبلغ باید بیشتر از صفر باشد.");
  if (currency === "IRR") assert(!v.includes(".") || /^\d+\.0{1,2}$/.test(v), "ریال بخش اعشاری ندارد.");
}
function minor(v) { const [whole,fraction=""] = v.split(".");return BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0")); }
function receiptTotal(key,rid,excludeId) {return db.receipts.filter(x=>x[key]===rid&&x.id!==excludeId&&x.settlementStatus!=="CANCELLED").reduce((sum,x)=>sum+minor(x.amount),0n);}
function financialState(projectId,source=db){
  const project=source.projects.find(p=>p.id===projectId)||source.history.projects.find(p=>p.id===projectId);if(!project)return null;
  const receipts=source.receipts.filter(r=>r.projectId===projectId&&r.currency===project.currency&&r.settlementStatus!=="CANCELLED"),expenses=source.expenses.filter(r=>r.projectId===projectId&&r.currency===project.currency&&r.settlementStatus!=="CANCELLED"),stages=source.paymentStages.filter(r=>r.projectId===projectId&&r.currency===project.currency);
  const sum=rows=>rows.reduce((n,r)=>n+minor(r.amount),0n),obligation=minor(project.budget||"0")+sum(expenses),received=sum(receipts),reserved=stages.reduce((n,s)=>{const remaining=minor(s.amount)-sum(receipts.filter(r=>r.paymentStageId===s.id));return n+(remaining>0n?remaining:0n);},0n);
  return{obligation,allocated:received+reserved};
}
function exactReceiptMoney(value,currency){
  const negative=value<0n,absolute=negative?-value:value,whole=(absolute/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,"٬"),fraction=(absolute%100n).toString().padStart(2,"0");
  const digits=((negative?"−":"")+whole+((currency!=="IRR"||fraction!=="00")?"٫"+fraction:"")).replace(/[0-9]/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d]);
  return digits+" "+({IRR:"ریال",EUR:"یورو",USD:"دلار"}[currency]||currency);
}
function receiptAllocationMessage(projectId,record,old){
  const project=db.projects.find(p=>p.id===projectId)||db.history.projects.find(p=>p.id===projectId),before=financialState(projectId);if(!project||!before)return "مبلغ دریافت از سقف مجاز بدهی مشتری بیشتر است.";
  const sum=rows=>rows.reduce((total,row)=>total+minor(row.amount),0n),positive=value=>value>0n?value:0n;
  // Exclude the edited row from every component; a linked stage's released
  // reservation offsets its receipt once rather than being charged twice.
  const settlement=row=>row.settlementStatus||(row.method==="CHEQUE"?"PENDING":"CLEARED");
  const others=db.receipts.filter(r=>r.id!==old?.id&&r.projectId===projectId&&r.currency===project.currency&&r.settlementStatus!=="CANCELLED"),pending=sum(others.filter(r=>settlement(r)==="PENDING")),cleared=sum(others.filter(r=>settlement(r)!=="PENDING"));
  const reservations=db.paymentStages.filter(s=>s.projectId===projectId&&s.currency===project.currency).map(stage=>({id:stage.id,amount:positive(minor(stage.amount)-sum(others.filter(r=>r.paymentStageId===stage.id)))}));
  const reserved=reservations.reduce((total,r)=>total+r.amount,0n),selectedReservation=reservations.find(r=>r.id===record?.paymentStageId)?.amount||0n,legacyAllowance=positive(before.allocated-before.obligation),headroom=positive(before.obligation+legacyAllowance-cleared-pending-reserved);
  let maximum=headroom+selectedReservation,stageCap=null,invoiceCap=null;
  if(record?.paymentStageId){const stage=find("paymentStages",record.paymentStageId);if(stage){stageCap=positive(minor(stage.amount)-receiptTotal("paymentStageId",stage.id,old?.id));if(stageCap<maximum)maximum=stageCap;}}
  if(record?.invoiceId){const invoice=find("invoices",record.invoiceId);if(invoice){invoiceCap=positive(minor(invoice.amount)-receiptTotal("invoiceId",invoice.id,old?.id));if(invoiceCap<maximum)maximum=invoiceCap;}}
  const money=value=>exactReceiptMoney(value,project.currency),debt=before.obligation-cleared;
  const parts=["مبلغ این دریافت از سقف مجاز بیشتر است.","کل بدهی مشتری: "+money(before.obligation),"دریافت‌های وصول‌شده دیگر: "+money(cleared),"دریافت‌های در انتظار وصول دیگر: "+money(pending),"مانده بدهی مالی پس از وصول‌ها (بدون این ثبت): "+money(positive(debt))];
  if(debt<0n)parts.push("مازاد وصول نسبت به بدهی: "+money(-debt));
  if(reserved>0n)parts.push("مانده رزروشده مراحل پرداخت: "+money(reserved));
  if(selectedReservation>0n)parts.push("از رزرو بالا، سهم مرحله انتخابی که دوباره کسر نمی‌شود: "+money(selectedReservation));
  if(stageCap!==null)parts.push("سقف مانده مرحله انتخابی: "+money(stageCap));
  if(invoiceCap!==null)parts.push("سقف مانده فاکتور مرتبط: "+money(invoiceCap));
  if(legacyAllowance>0n)parts.push("مازاد تاریخی لحاظ‌شده برای اصلاح بدون افزایش: "+money(legacyAllowance));
  parts.push("حداکثر مبلغ مجاز برای این ثبت: "+money(maximum));return parts.join("؛ ")+".";
}
function validateFinancialChange(c,record,old){
  if(!["projects","expenses","receipts","paymentStages"].includes(c))return;
  const projected={...db,[c]:[...db[c].filter(r=>r.id!==old?.id),...(record?[record]:[])]};
  for(const projectId of new Set([c==="projects"?old?.id:old?.projectId,c==="projects"?record?.id:record?.projectId].filter(Boolean))){
    const before=financialState(projectId),after=financialState(projectId,projected);if(!after)continue;
    const excess=state=>state&&state.allocated>state.obligation?state.allocated-state.obligation:0n;
    if(excess(after)>excess(before))fail(400,c==="receipts"?receiptAllocationMessage(projectId,record,old):"جمع دریافت‌ها و مانده تعهد مراحل پرداخت از کل بدهی مشتری (مبلغ قرارداد و هزینه‌های ثبت‌شده) بیشتر می‌شود.","FINANCE_ALLOCATION_EXCEEDED");
  }
}
function date(v, required = false) {
  if (!v && !required) return;
  assert(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v), "تاریخ میلادی معتبر لازم است.");
  const d = new Date(v + "T12:00:00Z");
  assert(!Number.isNaN(+d) && d.toISOString().slice(0,10) === v, "تاریخ نامعتبر است.");
}
function str(v, label, required = false, max = 4000) { assert((!required && (v == null || v === "")) || (typeof v === "string" && (!required || v.trim().length > 0) && v.length <= max), `${label} معتبر نیست.`); }
function currency(c) { assert(["IRR", "EUR", "USD"].includes(c), "ارز پشتیبانی‌شده را انتخاب کنید."); }
// Google-like username convention: one Latin token, no whitespace, using
// letters, digits and safe separators only. Keep this shared by setup,
// employee management, sign-in and offline recovery.
const LOGIN_PATTERN = /^[a-zA-Z0-9._-]{3,100}$/;
function validLogin(value) { return typeof value === "string" && LOGIN_PATTERN.test(value); }
function loginName(value) { assert(validLogin(value), "نام کاربری باید ۳ تا ۱۰۰ نویسه انگلیسی بدون فاصله (حروف، عدد، نقطه، زیرخط یا خط تیره) داشته باشد."); return value.toLowerCase(); }
function validPassword(p){return typeof p==="string"&&/^[\x21-\x7e]{10,256}$/.test(p);}
function scryptAsync(value,salt,length,options={}) {return new Promise((resolve,reject)=>crypto.scrypt(value,salt,length,options,(error,key)=>error?reject(error):resolve(key)));}
function passwordHashSync(p) {const salt=crypto.randomBytes(16).toString("hex");return salt+":"+crypto.scryptSync(p,salt,64).toString("hex");}
async function passwordHash(p) { assert(validPassword(p), "رمز عبور باید ۱۰ تا ۲۵۶ نویسه لاتین و بدون فاصله داشته باشد."); const salt = crypto.randomBytes(16).toString("hex"); return salt + ":" + (await scryptAsync(p,salt,64)).toString("hex"); }
async function passwordMatches(p, stored) { if (typeof p !== "string" || p.length > 256 || typeof stored !== "string") return false; const [salt, hash] = stored.split(":"); if(!/^[a-f0-9]{32}$/.test(salt||"")||!/^[a-f0-9]{128}$/.test(hash||""))return false;const a = await scryptAsync(p, salt, 64), b = Buffer.from(hash, "hex"); return a.length === b.length && crypto.timingSafeEqual(a,b); }
const DUMMY_LOGIN_HASH=passwordHashSync(crypto.randomBytes(32).toString("hex"));
const LOGIN_RESPONSE_MIN_MS=350;
const monotonicMs=()=>Number(process.hrtime.bigint()/1000000n);
async function finishLoginResponse(startedAt){const remaining=LOGIN_RESPONSE_MIN_MS-(monotonicMs()-startedAt);if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));}
const sessions = new Map();
const loginRate=require("./login-rate.cjs")();
const securityAttempts=new Map(),SECURITY_WINDOW=15*60e3;
let commitEffects=null,rollbackEffects=null;
function onRollback(fn){assert(rollbackEffects,"Rollback hook requires a transaction.",500);rollbackEffects.push(fn);}
function afterCommit(fn){if(commitEffects)commitEffects.push(fn);else fn();}
function revokeSessions(userId,preserveToken){afterCommit(()=>{for(const [token,session]of sessions)if(session.userId===userId&&token!==preserveToken){chat?.disconnectSession?.(token);sessions.delete(token);}});}
function userSecurity(userId,create=false){let security=db.security.users[userId];if(!security&&create)security=db.security.users[userId]={recoveryCodes:[],recoveryCodesGeneratedAt:null,credentialVersion:0,temporaryReset:null};return security;}
function invalidateTemporary(userId){const security=userSecurity(userId);if(security){security.temporaryReset=null;security.credentialVersion=(Number(security.credentialVersion)||0)+1;}}
function accountStatus(user){const security=userSecurity(user.id),key=db.security.emergencyKey;return{login:user.login||"",recoveryCodesRemaining:(security?.recoveryCodes||[]).filter(code=>!code.usedAt).length,recoveryCodesGeneratedAt:security?.recoveryCodesGeneratedAt||null,...(isOwner(user)?{hasEmergencyKey:!!(key?.hash&&!key.usedAt&&key.ownerId===user.id),emergencyKeyGeneratedAt:key?.generatedAt||null}:{})};}
function isRawLoopbackAddress(address){const normalized=String(address||"").toLowerCase();return normalized==="::1"||normalized.startsWith("127.")||normalized.startsWith("::ffff:127.");}
function forwardedIp(req){const raw=typeof req.headers["x-forwarded-for"]==="string"?req.headers["x-forwarded-for"]:"";const candidates=raw.split(",").map(item=>item.trim()).filter(Boolean);const candidate=candidates.length?candidates[candidates.length-1]:"";return candidate&&net.isIP(candidate)?candidate:"";}
function peer(req){const raw=req.socket.remoteAddress||"unknown";if(TRUST_PROXY&&isRawLoopbackAddress(raw)){const proxied=forwardedIp(req);if(proxied)return proxied;}return raw;}
function isLoopbackPeer(req){if(!isRawLoopbackAddress(req.socket.remoteAddress))return false;if(TRUST_PROXY&&typeof req.headers["x-forwarded-for"]==="string"&&req.headers["x-forwarded-for"].trim()){const proxied=forwardedIp(req);return !!proxied&&isRawLoopbackAddress(proxied);}return true;}
function isHttpsProxyRequest(req){return TRUST_PROXY&&isRawLoopbackAddress(req.socket.remoteAddress)&&String(req.headers["x-forwarded-proto"]||"").split(",")[0].trim().toLowerCase()==="https";}
function sessionCookieAttributes(req){return "HttpOnly; SameSite=Strict; Path=/"+(isHttpsProxyRequest(req)?"; Secure":"");}
function securityRateKeys(kind,account,req){return[`${kind}:account:${account}`,`${kind}:ip:${peer(req)}`];}
function checkSecurityRate(keys){const stamp=Date.now();for(let i=0;i<keys.length;i++){const record=securityAttempts.get(keys[i]);if(record&&record.startedAt>stamp-SECURITY_WINDOW&&record.failures>=(i===0?8:40))fail(429,"تلاش‌های ناموفق زیاد است؛ ۱۵ دقیقه بعد دوباره امتحان کنید.","SECURITY_RATE_LIMIT");}}
function failSecurityRate(keys){const stamp=Date.now();if(securityAttempts.size>10000)for(const [key,entry]of securityAttempts)if(entry.startedAt<=stamp-SECURITY_WINDOW)securityAttempts.delete(key);for(const key of keys){const entry=securityAttempts.get(key);if(entry&&entry.startedAt>stamp-SECURITY_WINDOW)entry.failures++;else securityAttempts.set(key,{startedAt:stamp,failures:1});}}
async function requireCurrentPassword(req,user,password){const keys=securityRateKeys("reauth",user.id,req);checkSecurityRate(keys);let matches=false;if(validPassword(password))try{matches=await passwordMatches(password,user.passwordHash);}catch{}if(!matches){failSecurityRate(keys);fail(403,"تأیید هویت انجام نشد؛ رمز فعلی را بررسی کنید.","SECURITY_REAUTH_FAILED");}afterCommit(()=>securityAttempts.delete(keys[0]));}
function normalizeRecoveryCode(code){if(typeof code!=="string"||code.length<20||code.length>200||!/^[A-Za-z0-9 -]+$/.test(code))return null;return code.replace(/[ -]/g,"").toUpperCase();}
function generateRecoverySecret(prefix,bytes=16){return prefix+"-"+crypto.randomBytes(bytes).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");}
function recoveryHash(secret,method,userId,salt){return crypto.createHash("sha256").update(["office-account-recovery-v1",db.security.officeId,method,userId,salt,normalizeRecoveryCode(secret)].join("\u0000")).digest("hex");}
function storeRecoverySecret(secret,method,userId){const salt=crypto.randomBytes(16).toString("hex");return{salt,hash:recoveryHash(secret,method,userId,salt)};}
function matchesRecoverySecret(record,code,method,userId){if(!record?.salt||typeof record.hash!=="string"||!/^[a-f0-9]{64}$/.test(record.hash)||!normalizeRecoveryCode(code))return false;const expected=Buffer.from(record.hash,"hex"),actual=Buffer.from(recoveryHash(code,method,userId,record.salt),"hex");return expected.length===actual.length&&crypto.timingSafeEqual(expected,actual);}
function securityAudit(actor,event,target){const summaries={RECOVERY_CODES_GENERATED:"تولید کدهای یک‌بارمصرف بازیابی حساب",PASSWORD_CHANGED:"تغییر رمز عبور حساب",EMERGENCY_KEY_GENERATED:"تولید کلید اضطراری مدیر دفتر",TEMPORARY_CODE_ISSUED:"صدور کد موقت بازیابی حساب",PASSWORD_RECOVERED:"بازیابی رمز عبور حساب"};db.audit.push({id:id(),at:now(),userId:actor?.id||target.id,actor:actor?.name||target.name||"صاحب حساب",action:event,collection:"accountSecurity",recordId:target.id,changedFields:event.includes("PASSWORD")?["password"]:["recoverySettings"],summary:summaries[event]||"تغییر تنظیمات بازیابی حساب"});}
async function generateUserCodes(req,user,input){await requireCurrentPassword(req,user,input.currentPassword);const codes=Array.from({length:8},()=>generateRecoverySecret("RC")),generatedAt=now(),security=userSecurity(user.id,true);security.recoveryCodes=codes.map(code=>({...storeRecoverySecret(code,"RECOVERY_CODE",user.id),usedAt:null}));security.recoveryCodesGeneratedAt=generatedAt;securityAudit(user,"RECOVERY_CODES_GENERATED",user);return{login:user.login,codes,generatedAt};}
async function updateOwnPassword(req,user,input){await requireCurrentPassword(req,user,input.currentPassword);const next=await passwordHash(input.newPassword);user.passwordHash=next;user.version++;user.updatedAt=now();invalidateTemporary(user.id);securityAudit(user,"PASSWORD_CHANGED",user);revokeSessions(user.id);return{ok:true};}
async function generateEmergencyKey(req,user,input){assert(isOwner(user),"فقط مدیر دفتر به این عملیات دسترسی دارد.",403);await requireCurrentPassword(req,user,input.currentPassword);const emergencyKey=generateRecoverySecret("EMERGENCY",24),generatedAt=now();db.security.emergencyKey={...storeRecoverySecret(emergencyKey,"EMERGENCY_KEY",user.id),ownerId:user.id,generatedAt,usedAt:null};securityAudit(user,"EMERGENCY_KEY_GENERATED",user);return{emergencyKey,generatedAt};}
async function issueTemporaryCode(req,user,input){assert(isOwner(user),"فقط مدیر دفتر به این عملیات دسترسی دارد.",403);await requireCurrentPassword(req,user,input.currentPassword);const target=typeof input.userId==="string"&&find("employees",input.userId);assert(target?.active===true&&target.login&&target.passwordHash,"صدور کد بازیابی برای این حساب ممکن نیست.");const resetCode=generateRecoverySecret("TEMP"),generatedAt=now(),expiresAt=new Date(Date.now()+SECURITY_WINDOW).toISOString(),security=userSecurity(target.id,true);security.temporaryReset={...storeRecoverySecret(resetCode,"TEMPORARY_CODE",target.id),generatedAt,expiresAt,login:target.login,credentialVersion:Number(security.credentialVersion)||0};securityAudit(user,"TEMPORARY_CODE_ISSUED",target);return{login:target.login,resetCode,expiresAt};}
async function resetRecoveredPassword(req,input){
  const account=typeof input.login==="string"?input.login.toLowerCase().slice(0,100):"<invalid>",keys=securityRateKeys("reset",account,req);checkSecurityRate(keys);
  const reject=()=>{failSecurityRate(keys);fail(400,"بازیابی انجام نشد؛ اطلاعات یا کد بازیابی معتبر نیست.","RECOVERY_FAILED");};
  if(!validLogin(input.login)||!validPassword(input.newPassword)||!normalizeRecoveryCode(input.code)||!["RECOVERY_CODE","TEMPORARY_CODE","EMERGENCY_KEY"].includes(input.method))return reject();
  // Validate/hash the replacement password before touching any one-use token.
  const next=await passwordHash(input.newPassword),target=db.employees.find(user=>user.active===true&&user.login===account&&user.passwordHash),security=target&&userSecurity(target.id);
  let selected;
  if(target&&input.method==="RECOVERY_CODE")selected=(security?.recoveryCodes||[]).find(code=>!code.usedAt&&matchesRecoverySecret(code,input.code,input.method,target.id));
  if(target&&input.method==="TEMPORARY_CODE"){const token=security?.temporaryReset;if(token&&token.login===target.login&&token.credentialVersion===(Number(security.credentialVersion)||0)&&Date.parse(token.expiresAt)>Date.now()&&matchesRecoverySecret(token,input.code,input.method,target.id))selected=token;}
  if(target&&input.method==="EMERGENCY_KEY"){const token=db.security.emergencyKey;if(isOwner(target)&&token?.ownerId===target.id&&!token.usedAt&&matchesRecoverySecret(token,input.code,input.method,target.id))selected=token;}
  if(!selected)return reject();
  selected.usedAt=now();target.passwordHash=next;target.version++;target.updatedAt=now();invalidateTemporary(target.id);securityAudit(null,"PASSWORD_RECOVERED",target);revokeSessions(target.id);afterCommit(()=>securityAttempts.delete(keys[0]));return{ok:true};
}
const MAX_SESSIONS=2000,MAX_SESSIONS_PER_USER=8;
function pruneSessions(stamp=Date.now()){for(const[token,row]of sessions)if(row.expiresAt<=stamp)sessions.delete(token);}
const sessionCleanupTimer=setInterval(()=>pruneSessions(),60_000);sessionCleanupTimer.unref();
function newSession(user, req, res) {
  pruneSessions();
  const active=[...sessions].filter(([,row])=>row.userId===user.id);
  while(active.length>=MAX_SESSIONS_PER_USER){const[oldest]=active.shift();sessions.delete(oldest);}
  while(sessions.size>=MAX_SESSIONS){const oldest=sessions.keys().next();if(oldest.done)break;sessions.delete(oldest.value);}
  const token = crypto.randomBytes(32).toString("hex"), csrf = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId: user.id, csrf, expiresAt: Date.now() + 12 * 3600e3 });
  res.setHeader("Set-Cookie", `${SESSION_COOKIE_NAME}=${token}; ${sessionCookieAttributes(req)}; Max-Age=43200`);
  return { setupRequired: false, officeName:db.office.name, user: safeEmployee(user, false, true), csrfToken: csrf };
}
function cookieToken(req) { const prefix=SESSION_COOKIE_NAME+"="; return (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith(prefix))?.slice(prefix.length) || ""; }
function auth(req) {
  const token = cookieToken(req), s = sessions.get(token), u = s && find("employees", s.userId);
  if (!s || s.expiresAt < Date.now() || !u || u.active !== true || !u.passwordHash) { sessions.delete(token); fail(401, "لطفاً وارد حساب خود شوید.", "UNAUTHENTICATED"); }
  return { u, s };
}
function csrf(req, session) { assert(typeof req.headers["x-csrf-token"] === "string" && req.headers["x-csrf-token"] === session.csrf, "درخواست معتبر نیست؛ صفحه را دوباره بارگیری کنید.", 403); }
function audit(u, action, collection, recordId, before, after) {
  // Field values are intentionally not copied into the audit stream (bank/staff privacy).
  const names={office:"مشخصات دفتر",employees:"کارمند",clients:"مشتری",contacts:"مخاطب",projects:"پروژه",tasks:"وظیفه",timeEntries:"زمان کار",meetings:"جلسه",files:"سند",invoices:"فاکتور",receipts:"دریافت",expenses:"هزینه",paymentStages:"مرحله پرداخت",bankAccounts:"حساب بانکی",workOrders:"دستور کار"};
  const verbs={setup:"راه‌اندازی",create:"ایجاد",update:"ویرایش",upload:"بارگذاری",delete:"انتقال به بازیافت",restore:"بازگردانی",backup:"ساخت پشتیبان",'close-period':"بستن دوره مالی",'reopen-period':"بازگشایی دوره مالی",unlink:"حذف ارتباط"};
  const labels={name:"نام",title:"عنوان",description:"شرح",status:"وضعیت",durationDays:"مدت",assigneeId:"مسئول",predecessorId:"پیش‌نیاز",amount:"مبلغ",budget:"مبلغ قرارداد",currency:"ارز",dueDate:"مهلت",startDate:"تاریخ شروع",sourceAccountId:"حساب مبدأ پروژه",fromAccountId:"حساب پرداخت‌کننده",toAccountId:"حساب دریافت‌کننده",method:"روش پرداخت",settlementStatus:"وصول",role:"نقش",financeAccess:"مجوز مالی",active:"فعال بودن",login:"نام ورود",email:"ایمیل",phone:"تلفن",mobile:"همراه",address:"آدرس",calendar:"تقویم",workdays:"روزهای کاری",workdayHours:"ساعت کاری",logoFileId:"نشان دفتر",letterheadFileId:"سربرگ",loginMotion:"پویانمایی و متن صفحه ورود",date:"تاریخ",time:"ساعت شروع",endTime:"ساعت پایان",participantIds:"حاضران",agenda:"دستور جلسه",minutes:"صورت‌جلسه",decisions:"مصوبات",kind:"نوع حساب",holder:"صاحب حساب",bank:"بانک",accountNumber:"شماره حساب",iban:"شبا",cardNumber:"شماره کارت",notes:"یادداشت",reference:"شناسه پرداخت",chequeNumber:"شماره چک",chequeDate:"تاریخ چک",passwordHash:"رمز عبور",items:"موارد چک‌لیست",reports:"گزارش کار"};
  const changed=Object.keys(after||before||{}).filter(k=>!["id","version","createdAt","updatedAt","password","base64"].includes(k)&&(!before||!after||JSON.stringify(before[k])!==JSON.stringify(after[k])));
  const status={TODO:"برای انجام",IN_PROGRESS:"در حال انجام",IN_REVIEW:"در بازبینی",DONE:"انجام‌شده"};
  const transition=collection==="tasks"&&before&&after&&before.status!==after.status?`؛ از «${status[before.status]||before.status}» به «${status[after.status]||after.status}»`:"";
  const changedLabel=action==="update"&&changed.length?`؛ ${changed.map(k=>labels[k]||"مشخصات").filter((v,i,a)=>a.indexOf(v)===i).slice(0,6).join("، ")}`:"";
  db.audit.push({ id: id(), at: now(), userId: u?.id || null, actor: u?.name || "مدیر دفتر", action, collection, recordId, projectId:after?.projectId||before?.projectId||(collection==="projects"?recordId:undefined), changedFields:changed.filter(k=>k!=="passwordHash"), summary:`${verbs[action]||"تغییر"} ${names[collection]||"اطلاعات"}${transition}${changedLabel}`, fromStatus: before?.status, toStatus: after?.status });
  reliability.finAudit(u,action,collection,recordId,before,after);
}
let writeTail = Promise.resolve();
function writeTransaction(fn) {
  const next = writeTail.then(async () => {
    const effects=[],rollbacks=[];let result;
    try {commitEffects=effects;rollbackEffects=rollbacks;result=await fn();await save();}catch(e){for(const rollback of rollbacks.reverse())try{rollback();}catch(error){console.error("Transaction rollback failed",error.message);}db=hydrateDb(storage.load());reliability.ensure();throw e;}finally{commitEffects=null;rollbackEffects=null;}
    // Effects that cannot be rolled back (session revocation) follow the durable commit.
    for(const effect of effects)effect();return result;
  });
  writeTail = next.catch(() => {}); return next;
}
function authenticatedWrite(req,fn) {return writeTransaction(()=>{const {u,s}=auth(req);csrf(req,s);return fn(u);});}
function changed(old,r,key){return !old||JSON.stringify(old[key])!==JSON.stringify(r[key]);}
function ascii(v,label){assert(typeof v==="string"&&/^[\x20-\x7e]+$/.test(v),`${label} باید با نویسه‌های لاتین وارد شود.`);}
function validDomain(host){return net.isIP(host)!==0||host==="localhost"||(/\./.test(host)&&host.length<=253&&host.split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))&&/^[a-z]{2,63}$/i.test(host.split(".").at(-1)));}
function englishFields(r,old){
  if(r.englishName&&changed(old,r,"englishName")){str(r.englishName,"نام انگلیسی",false,160);ascii(r.englishName,"نام انگلیسی");}
  for(const k of ["login","employeeCode","code","number","reference","iban","timezone","currency"]){if(r[k]&&changed(old,r,k))ascii(r[k],k);}
  for(const k of ["nationalId","registrationNo","taxId","postalCode","accountNumber","cardNumber","chequeNumber"]){if(r[k]&&changed(old,r,k))assert(typeof r[k]==="string"&&/^[0-9]+$/.test(r[k]),`${k} باید فقط با ارقام انگلیسی وارد شود.`);}
  for(const k of ["phone","mobile","emergencyContactPhone"]){if(r[k]&&changed(old,r,k))assert(typeof r[k]==="string"&&/^\+?[0-9]{5,20}$/.test(r[k]),"تلفن و همراه باید ۵ تا ۲۰ رقم انگلیسی با + اختیاری باشند.");}
  if(r.email&&changed(old,r,"email")){ascii(r.email,"ایمیل");const pair=r.email.split("@");assert(r.email.length<=254&&pair.length===2&&pair[0].length<=64&&/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(pair[0])&&validDomain(pair[1])&&pair[1].includes("."),"ایمیل لاتین معتبر وارد کنید.");}
  if(r.website&&changed(old,r,"website")){ascii(r.website,"وب‌سایت");let parsed;try{parsed=new URL(r.website);}catch{}assert(/^https?:\/\//.test(r.website)&&!/[\s\\]/.test(r.website)&&!/%(?![A-Fa-f0-9]{2})/.test(r.website)&&parsed&&["http:","https:"].includes(parsed.protocol)&&!parsed.username&&!parsed.password&&validDomain(parsed.hostname),"نشانی وب لاتین معتبر با http یا https وارد کنید.");}
}
function validateStrings(r, c, old) {
  for (const [k, v] of Object.entries(r)) {
    if (["version", "durationDays", "hours", "capacityHours", "workdayHours", "percentage", "percent", "financeAccess", "projectIds", "active", "workdays", "participantIds", "items", "rework", "loginMotion"].includes(k)) continue;
    if (k === "actionItems" && Array.isArray(v)) { assert(v.length <= 100, "تعداد اقدام‌ها بیش از حد است."); continue; }
    str(v, k, false, ["description","notes","minutes","agenda","decisions"].includes(k) ? 20000 : 1000);
  }
  englishFields(r,old);
  for (const k of ["date", "dueDate", "startDate", "checkDueDate", "chequeDate"]) if (r[k]) date(r[k]);
}
function validate(c, r, old, u) {
  validateStrings(r,c,old);
  if(old&&old.projectId!==r.projectId){
    const attached=c==="meetings"?db.files.some(f=>f.scope==="PROJECT"&&f.meetingId===old.id):financial.has(c)&&db.files.some(f=>f.scope==="FINANCE"&&f.financeType===c&&f.financeId===old.id);
    assert(!attached,"رکورد دارای پیوست را نمی‌توان به پروژه دیگری منتقل کرد؛ ارتباط اسناد باید حفظ شود.");
  }
  if (c === "employees") {
    str(r.name,"نام",true,160); assert(roles.includes(r.role),"نقش نامعتبر است.");
    assert(typeof r.active === "boolean" && typeof r.financeAccess === "boolean", "وضعیت کارمند نامعتبر است.");
    if(r.projectIds!==undefined){assert(Array.isArray(r.projectIds)&&r.projectIds.length<=25000&&r.projectIds.every(pid=>typeof pid==="string")&&new Set(r.projectIds).size===r.projectIds.length,"فهرست پروژه‌های مجاز کارمند معتبر نیست.");for(const pid of r.projectIds)currentRef("projects",pid,old?.projectIds?.includes(pid)?pid:undefined);}
    assert(Number.isFinite(r.capacityHours) && r.capacityHours >= 1 && r.capacityHours <= 24, "ظرفیت روزانه باید ۱ تا ۲۴ ساعت باشد.");
    if (r.login) { r.login = loginName(r.login); assert(!db.employees.some(e => e.id !== old?.id && e.login === r.login), "نام ورود قبلاً استفاده شده است.",409); }
    if (r.employeeCode) assert(!db.employees.some(e => e.id !== old?.id && e.employeeCode === r.employeeCode), "کد پرسنلی تکراری است.",409);
    if(r.role==="OWNER"){assert(old?.role==="OWNER"&&old.id===u.id,"در این نصب فقط مدیر دفتر اولیه نقش مالک دارد.",403);r.financeAccess=true;}
    if (old?.id === u.id) assert(r.active && r.role === "OWNER", "مدیر نمی‌تواند حساب جاری خود را غیرفعال یا تنزل دهد.");
    if (old?.role === "OWNER" && (!r.active || r.role !== "OWNER")) assert(db.employees.some(e => e.id !== old.id && e.active && e.role === "OWNER"), "حداقل یک مدیر فعال لازم است.");
  }
  if (c === "clients") { str(r.name,"نام مشتری",true,160); assert(["PERSON","COMPANY"].includes(r.type),"نوع مشتری نامعتبر است."); }
  if (c === "contacts") { str(r.name,"نام مخاطب",true,160); currentRef("clients",r.clientId,old?.clientId,false); }
  if (c === "projects") {
    str(r.name,"نام پروژه",true,160); assert(typeof r.code === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,39}$/.test(r.code),"کد پروژه معتبر وارد کنید.");
    assert(!db.projects.some(p => p.id !== old?.id && p.code.toLowerCase() === r.code.toLowerCase()),"کد پروژه تکراری است.",409);
    currentRef("clients",r.clientId,old?.clientId);const manager=currentRef("employees",r.managerId,old?.managerId);assert(manager.active||old?.managerId===r.managerId,"مدیر پروژه باید فعال باشد.");
    if(find("clients",r.clientId)?.deletedAt)assert(r.status==="COMPLETED","پروژه مشتری حذف‌شده نباید دوباره در حال اجرا شود.");
    date(r.startDate,true); date(r.dueDate,true); assert(r.dueDate >= r.startDate,"تحویل نباید قبل از شروع باشد.");
    currency(r.currency);if(changed(old,r,"budget"))assert(typeof r.budget==="string"&&/^(0|[1-9][0-9]{0,17})$/.test(r.budget),"مبلغ قرارداد الزامی است و باید عدد صحیح با ارقام انگلیسی و بدون اعشار باشد."); assert(["ACTIVE","ON_HOLD","COMPLETED"].includes(r.status),"وضعیت پروژه نامعتبر است.");
    if(r.sourceAccountId){const source=requireRef("bankAccounts",r.sourceAccountId);assert(sourceMatchesProject(source,r),"حساب مبدأ باید متعلق به کارفرما یا همین پروژه باشد.");}
    if(old&&old.currency!==r.currency)assert(!["invoices","receipts","expenses","paymentStages"].some(c=>db[c].some(x=>x.projectId===old.id)),"پس از ثبت مالی، ارز پروژه قابل تغییر نیست.");
  }
  if (c === "tasks") {
    currentRef("projects",r.projectId,old?.projectId); str(r.title,"عنوان وظیفه",true,200);
    str(r.statusReason,"علت تغییر وضعیت",false,500);
    assert(["TODO","IN_PROGRESS","IN_REVIEW","DONE"].includes(r.status),"وضعیت وظیفه نامعتبر است.");
    assert(Number.isInteger(r.durationDays) && r.durationDays >= 1 && r.durationDays <= 3650,"مدت وظیفه باید ۱ تا ۳۶۵۰ روز کاری باشد.");
    const assignee=currentRef("employees",r.assigneeId,old?.assigneeId);assert(assignee.active||old?.assigneeId===r.assigneeId,"مسئول وظیفه باید فعال باشد.");
    if (r.predecessorId) { const pred = requireRef("tasks",r.predecessorId); assert(pred.projectId === r.projectId && pred.id !== r.id,"پیش‌نیاز باید وظیفه دیگری از همین پروژه باشد."); const seen = new Set([r.id]); let cursor = pred; while (cursor) { assert(!seen.has(cursor.id),"چرخه در پیش‌نیازها مجاز نیست."); seen.add(cursor.id); cursor = cursor.predecessorId ? find("tasks",cursor.predecessorId) : null; } }
    if (old) assert(old.projectId === r.projectId,"انتقال وظیفه به پروژه دیگر مجاز نیست.");
  }
  if (c === "timeEntries") {
    assert(r.rework===undefined||typeof r.rework==="boolean","وضعیت دوباره‌کاری معتبر نیست.");
    const task = requireRef("tasks",r.taskId); assert(task.projectId === r.projectId,"وظیفه به پروژه تعلق ندارد."); currentRef("employees",r.employeeId,old?.employeeId);
    assert(projectManager(u,find("projects",r.projectId)) || r.employeeId === u.id,"فقط زمان خود را می‌توانید ثبت کنید.",403);
    assert(Number.isFinite(r.hours) && r.hours > 0 && r.hours <= 24,"ساعت باید بیشتر از صفر و حداکثر ۲۴ باشد."); date(r.date,true);
    const total = db.timeEntries.filter(e => e.id !== old?.id && e.employeeId === r.employeeId && e.date === r.date).reduce((sum,e) => sum + Number(e.hours),0) + r.hours;
    assert(total <= 24,"مجموع زمان روزانه نمی‌تواند بیشتر از ۲۴ ساعت باشد.");
  }
  if (c === "meetings") {
    assert(r.visibility===undefined||["PROJECT","PARTICIPANTS"].includes(r.visibility),"محدوده دسترسی جلسه معتبر نیست.");
    str(r.title,"عنوان جلسه",true,200); currentRef("projects",r.projectId,old?.projectId); date(r.date,true);
    for (const k of ["time","endTime"]) assert(typeof r[k] === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r[k]),"زمان جلسه معتبر نیست.");
    assert(r.endTime > r.time,"پایان جلسه باید بعد از شروع باشد."); assert(["PLANNED","HELD","CANCELLED"].includes(r.status),"وضعیت جلسه نامعتبر است.");
    assert(Array.isArray(r.participantIds) && r.participantIds.length <= 100,"شرکت‌کنندگان نامعتبرند.");
    r.participantIds.forEach(e => currentRef("employees",e,old?.participantIds?.includes(e)?e:undefined));
  }
  if (financial.has(c)) {
    const p = c==="bankAccounts"?requireRef("projects",r.projectId,false):currentRef("projects",r.projectId,old?.projectId);
    if (c !== "bankAccounts") { currency(r.currency); assert(r.currency === p.currency,"ارز سند باید با پروژه یکسان باشد."); money(r.amount,r.currency); }
    if (r.invoiceId) { const invoice = requireRef("invoices",r.invoiceId); assert(invoice.projectId === r.projectId,"فاکتور متعلق به پروژه دیگری است.");if(r.settlementStatus!=="CANCELLED"){assert(invoice.status==="ISSUED","دریافت فقط به فاکتور صادرشده متصل می‌شود.");assert(receiptTotal("invoiceId",invoice.id,old?.id)+minor(r.amount)<=minor(invoice.amount),"دریافت از مانده فاکتور بیشتر است.");} }
    if (r.paymentStageId) {const stage=requireRef("paymentStages",r.paymentStageId);assert(stage.projectId === r.projectId,"مرحله پرداخت متعلق به پروژه دیگری است.");if(r.settlementStatus!=="CANCELLED")assert(receiptTotal("paymentStageId",stage.id,old?.id)+minor(r.amount)<=minor(stage.amount),"دریافت از مانده مرحله پرداخت بیشتر است.");}
    if (r.taskId) assert(requireRef("tasks",r.taskId).projectId === r.projectId,"وظیفه متعلق به پروژه دیگری است.");
    if(c!=="expenses")for (const k of ["fromAccountId","toAccountId"]) if (r[k]) {const account=requireRef("bankAccounts",r[k]);const source=k==="fromAccountId";const sameLegacy=old&&old[k]===r[k]&&old.projectId===r.projectId&&account.kind==="LEGACY";if(!sameLegacy){assert(account.kind===(source?"SOURCE":"DESTINATION"),"نوع حساب مبدأ و مقصد با جهت پرداخت سازگار نیست.");if(source)assert(sourceMatchesProject(account,p),"حساب مبدأ باید متعلق به کارفرما یا همین پروژه باشد.");}}
    if (r.clientId) requireRef("clients",r.clientId);
    for(const key of ["percentage","percent"])if(r[key]!=null&&r[key]!==""){
      const value=r[key],decimal=typeof value==="number"||(typeof value==="string"&&/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value));
      assert(decimal&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=100,"درصد باید عدد ده‌دهی با ارقام انگلیسی و بین ۰ تا ۱۰۰ باشد.");
    }
    if (c === "invoices") { str(r.number,"شماره فاکتور",true,80);str(r.title,"عنوان فاکتور",true,200);assert(["DRAFT","ISSUED","CANCELLED"].includes(r.status),"وضعیت فاکتور نامعتبر است."); assert(!db.invoices.some(x => x.id !== old?.id && x.number === r.number),"شماره فاکتور تکراری است.",409); date(r.date,true); date(r.dueDate,true); assert(r.dueDate >= r.date,"سررسید فاکتور نامعتبر است.");if(old){const received=receiptTotal("invoiceId",old.id);assert(minor(r.amount)>=received,"مبلغ فاکتور از دریافت ثبت‌شده کمتر است.");assert(!received||(r.status==="ISSUED"&&r.projectId===old.projectId&&r.currency===old.currency),"فاکتور دارای دریافت را نمی‌توان لغو یا به پروژه دیگری منتقل کرد.");} }
    if (c === "receipts") {date(r.date,true);assert(["CASH","TRANSFER","CARD","CHEQUE"].includes(r.method),"روش پرداخت نامعتبر است.");assert(["PENDING","CLEARED","CANCELLED"].includes(r.settlementStatus),"وضعیت وصول نامعتبر است.");if(r.method!=="CASH"){requireRef("bankAccounts",r.fromAccountId);requireRef("bankAccounts",r.toAccountId);assert(r.fromAccountId!==r.toAccountId,"حساب مبدأ و مقصد باید متفاوت باشند.");}if(r.method==="CHEQUE"){str(r.chequeNumber,"شماره چک",true,100);date(r.chequeDate,true);}}
    if (c === "expenses") {date(r.date,true);str(r.title,"عنوان هزینه",true,200);str(r.category,"دسته هزینه",false,160);if(r.method==="TRANSFER"){const from=requireRef("bankAccounts",r.fromAccountId),to=requireRef("bankAccounts",r.toAccountId);assert(from.kind==="DESTINATION"&&to.kind==="SOURCE","برای هزینه انتقالی، حساب دفتر باید مبدأ و حساب کارفرما مقصد باشد.");assert(from.id!==to.id,"حساب مبدأ و مقصد باید متفاوت باشند.");}}
    if(c==="paymentStages"){str(r.title,"عنوان مرحله پرداخت",true,200);date(r.dueDate,true);assert(["PLANNED","DUE","PAID"].includes(r.status),"وضعیت مرحله پرداخت نامعتبر است.");if(old){const received=receiptTotal("paymentStageId",old.id);assert(minor(r.amount)>=received,"مبلغ مرحله از دریافت ثبت‌شده کمتر است.");assert(!received||(r.projectId===old.projectId&&r.currency===old.currency),"مرحله دارای دریافت به پروژه دیگری منتقل نمی‌شود.");}}
    if (c === "bankAccounts") {
      str(r.label,"عنوان حساب",true,160);str(r.holder,"صاحب حساب",true,160);str(r.bank,"بانک",true,160);str(r.accountNumber || r.iban || r.cardNumber,"شماره حساب، شبا یا کارت",true,100);
      if(r.iban&&changed(old,r,"iban"))assert(/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(r.iban),"قالب شبا باید لاتین و بدون فاصله باشد.");
      if(r.cardNumber&&changed(old,r,"cardNumber"))assert(/^[0-9]{12,19}$/.test(r.cardNumber),"شماره کارت باید ۱۲ تا ۱۹ رقم انگلیسی باشد.");
      assert(["SOURCE","DESTINATION"].includes(r.kind)||(old?.kind==="LEGACY"&&r.kind==="LEGACY"),"نوع حساب مبدأ یا مقصد را تعیین کنید.");
      if(r.kind==="SOURCE"){
        assert(!(r.clientId&&r.projectId),"حساب باید به مشتری یا پروژه قدیمی متصل باشد، نه هر دو.");
        if(r.clientId){requireRef("clients",r.clientId);const existing=db.bankAccounts.filter(a=>a.id!==old?.id&&accountClientId(a)===r.clientId).length;assert(existing<5||(old&&accountClientId(old)===r.clientId),"برای هر مشتری حداکثر ۵ حساب بانکی مجاز است.");}
        else {const ownerProject=requireRef("projects",r.projectId),existing=db.bankAccounts.filter(a=>a.id!==old?.id&&accountClientId(a)===ownerProject.clientId).length;assert(existing<5||(old&&accountClientId(old)===ownerProject.clientId),"برای هر مشتری حداکثر ۵ حساب بانکی مجاز است.");}
      }else assert(!r.projectId&&!r.clientId,"حساب مقصد متعلق به کل دفتر است و نباید به پروژه یا مشتری محدود شود.");
      if(old&&!sameClientAdoption(old,r)&&(old.kind!==r.kind||(old.projectId||"")!==(r.projectId||"")||(old.clientId||"")!==(r.clientId||"")))assert(![...db.receipts,...db.expenses].some(x=>x.fromAccountId===old.id||x.toAccountId===old.id)&&!db.projects.some(x=>x.sourceAccountId===old.id),"مالک یا نوع حساب استفاده‌شده قابل تغییر نیست؛ حساب جدید بسازید.");
    }
  }
}
function authorizeWrite(c, u, record, old) {
  if (c === "employees") { assert(isOwner(u),"فقط مدیر دفتر می‌تواند کارکنان و دسترسی‌ها را تغییر دهد.",403); return; }
  if(c==="bankAccounts"){assert(isOwner(u),"مدیریت حساب‌های بانکی فقط در اختیار مدیر دفتر است.",403);return;}
  if (financial.has(c)) {
    assert(projectFinance(u,find("projects",record.projectId))&&(!old||projectFinance(u,find("projects",old.projectId))),"به امور مالی این پروژه دسترسی ندارید.",403);
    assert(!old||old.projectId===record.projectId,"رکورد مالی را نمی‌توان به پروژه دیگری منتقل کرد؛ رکورد صحیح را جداگانه ثبت کنید.",403);return;
  }
  if (c === "projects") {
    assert(old?projectManager(u,old):isOwner(u),"فقط مدیر دفتر یا مدیر همین پروژه مجاز است.",403);
    // Planning and financial access do not grant authority to amend a contract.
    // Approved addenda reach this same boundary with the authenticated owner.
    if(old&&!isOwner(u))assert(["budget","currency","dueDate"].every(key=>record[key]===old[key]),"تغییر مبلغ، ارز یا مهلت قرارداد فقط با مدیر دفتر است؛ درخواست تغییر را از بخش کنترل پروژه برای تأیید ارسال کنید.",403);
    if(!isOwner(u))assert(["managerId","clientId","code"].every(key=>record[key]===old[key]),"تغییر کارفرما، کد یا مدیر پروژه فقط در اختیار مدیر دفتر است.",403);return;
  }
  if (["clients","contacts"].includes(c)) {
    const permitted=old&&(c==="clients"?clientEditable(u,old.id):clientEditable(u,old.clientId)&&clientEditable(u,record.clientId));
    assert(isOwner(u)||permitted,"ایجاد پرونده و دسترسی به مشتری یا مخاطب به مجوز مدیر دفتر نیاز دارد.",403);return;
  }
  const p = requireRef("projects",record.projectId);
  assert(projectMember(u,p),"به این پروژه دسترسی ندارید.",403);
  if(old?.projectId)assert(projectMember(u,requireRef("projects",old.projectId)),"به پروژه قبلی این رکورد دسترسی ندارید.",403);
  if (c === "tasks" && !projectManager(u,p)) {
    assert(old&&old.assigneeId===u.id&&record.assigneeId===u.id,"فقط پیشرفت وظیفه واگذارشده خود را می‌توانید تغییر دهید.",403);
    assert(fields.tasks.filter(k=>!["status","description","statusReason"].includes(k)).every(k=>JSON.stringify(record[k]??"")===JSON.stringify(old[k]??"")),"تغییر برنامه، عنوان و مسئول وظیفه به مدیر همین پروژه نیاز دارد.",403);
    assert(old.status!=="DONE"&&record.status!=="DONE","ویرایش، تأیید نهایی و بازگشایی وظیفه انجام‌شده به مدیر همین پروژه نیاز دارد.",403);
    const flow=["TODO","IN_PROGRESS","IN_REVIEW","DONE"];
    if(flow.indexOf(record.status)<flow.indexOf(old.status))str(record.statusReason,"علت بازگشت وظیفه",true,500);
  }
  if (c === "timeEntries") {
    assert(projectManager(u,p)||record.employeeId===u.id&&(!old||old.employeeId===u.id),"فقط زمان خود را می‌توانید ویرایش کنید.",403);
    if(old)assert(projectManager(u,find("projects",old.projectId))||old.employeeId===u.id,"به زمان ثبت‌شده دسترسی ندارید.",403);
  }
  if(c==="meetings"){
    if(old)assert(meetingEditable(u,old),"ویرایش جلسه فقط برای مدیر پروژه یا شرکت‌کنندگان مجاز است.",403);
    if(!projectManager(u,p)){
      assert((record.visibility||"PROJECT")===(old?.visibility||"PROJECT"),"تغییر محرمانگی جلسه فقط با مدیر همین پروژه است.",403);
      if(old)assert(record.projectId===old.projectId&&JSON.stringify(record.participantIds)===JSON.stringify(old.participantIds),"تغییر پروژه و شرکت‌کنندگان جلسه به مدیر پروژه نیاز دارد.",403);
      else assert((record.participantIds||[]).includes(u.id),"برای ایجاد جلسه باید خودتان شرکت‌کننده باشید.",403);
    }
    if(old&&old.projectId!==record.projectId)assert(projectManager(u,find("projects",old.projectId))&&projectManager(u,p),"انتقال جلسه به مدیریت هر دو پروژه نیاز دارد.",403);
  }
}
function sanitizeInput(c, input, old) {
  assert(input && typeof input === "object" && !Array.isArray(input),"ساختار داده معتبر نیست.");
  const r = { ...(old || {}), ...pick(input,c==="expenses"?expenseDebtFields:fields[c]) };
  if (!old) {
    r.id = id(); r.version = 1; r.createdAt = now();
    if (c === "employees") { r.role ||= "MEMBER"; r.active ??= true; r.financeAccess ??= false; r.capacityHours ??= 8; }
    if (c === "projects") { r.status ||= "ACTIVE"; r.budget ??= "0"; }
    if (c === "tasks") { r.status ||= "TODO"; r.durationDays ??= 1; }
    if (c === "clients") r.type ||= "PERSON";
    if (c === "meetings") { r.status ||= "PLANNED"; r.participantIds ||= []; }
    if (c==="receipts")r.settlementStatus ||= r.method==="CHEQUE"?"PENDING":"CLEARED";
    if (c==="expenses")r.settlementStatus="CLEARED";
  }
  r.updatedAt = now(); return r;
}
async function changeRecord(c,input,u,old,preserveToken) {
  u=liveUser(u);
  if(c==="employees"&&old?.id===u.id){
    assert(!input.password,"رمز حساب خود را فقط از بخش امنیت حساب و با تأیید رمز فعلی تغییر دهید.",403);
    if(Object.hasOwn(input,"login"))assert(typeof input.login==="string"&&input.login.toLowerCase()===old.login,"نام کاربری حساب خود را نمی‌توانید از بخش کارکنان تغییر دهید.",403);
  }
  if(c==="projects"&&!old&&canFinance(u))assert(Object.hasOwn(input,"budget")&&input.budget!=="","مبلغ قرارداد را وارد کنید.");
  if(c==="projects"&&!projectFinance(u,old)&&Object.hasOwn(input,"budget"))assert(isOwner(u),"تغییر مبلغ قرارداد به دسترسی مالی همین پروژه نیاز دارد.",403);
  if(c==="projects"&&!isOwner(u)&&Object.hasOwn(input,"sourceAccountId"))assert(projectFinance(u,old),"تعیین حساب مبدأ به مجوز مالی همین پروژه نیاز دارد.",403);
  const record = sanitizeInput(c,input,old);
  if(c==="receipts"){
    if(record.method==="CASH"){record.settlementStatus="CLEARED";for(const key of ["reference","fromAccountId","toAccountId","chequeNumber","chequeDate"])record[key]="";}
    if(record.method==="CARD"){record.payeeName="";record.chequeNumber="";record.chequeDate="";}
    if(record.method==="CHEQUE")record.reference="";
    if(record.method==="TRANSFER"){record.chequeNumber="";record.chequeDate="";}
  }
  assert(!old?.deletedAt,"رکورد حذف‌شده قابل ویرایش نیست.",404);
  authorizeWrite(c,u,record,old);
  if(old)versionMatches(input,old);
  if(c==="tasks"&&old&&record.status!==old.status){if(!projectManager(u,find("projects",record.projectId))&&["TODO","IN_PROGRESS","IN_REVIEW"].indexOf(record.status)<["TODO","IN_PROGRESS","IN_REVIEW"].indexOf(old.status))str(input.statusReason,"علت بازگشت وظیفه",true,500);record.statusReason=typeof input.statusReason==="string"?input.statusReason.trim():"";}
  reliability.guardFinance(c,record,old);if(c==="projects")operations.guardProjectChange(record,old);validate(c,record,old,u);validateFinancialChange(c,record,old);
  if (c === "employees") {
    if (input.password) { record.passwordHash = await passwordHash(input.password); assert(record.login,"برای حساب دارای رمز، نام ورود لازم است."); }
    if (record.login && !record.passwordHash) fail(400,"برای فعال‌سازی ورود کارمند، رمز عبور تعیین کنید.");
    if (!record.login) delete record.passwordHash;
    if(old&&(input.password||old.login!==record.login||old.active!==record.active))invalidateTemporary(record.id);
  }
  if (old) { record.version = old.version + 1; db[c][db[c].findIndex(x => x.id === old.id)] = record; }
  else { assert(db[c].length < 25000,"ظرفیت نسخه محلی این بخش تکمیل شده است."); db[c].push(record); }
  if(c==="timeEntries")operations.snapshotTime(record,old,u);
  audit(u,old?"update":"create",c,record.id,old,record);
  if(c==="tasks"&&old&&old.status!==record.status&&record.statusReason)db.audit.at(-1).reason=record.statusReason;
  if(c==="projects"&&record.sourceAccountId)await adoptSourceAccount(find("bankAccounts",record.sourceAccountId),record,u);
  if(c==="receipts")await adoptSourceAccount(find("bankAccounts",record.fromAccountId),find("projects",record.projectId),u);
  if(c==="clients"&&Object.hasOwn(input,"bankAccounts"))await saveClientAccounts(record,input.bankAccounts,u);
  if (c === "employees" && old && (input.password || old.active !== record.active || old.role !== record.role || old.financeAccess !== record.financeAccess || old.login !== record.login||JSON.stringify(old.projectIds||[])!==JSON.stringify(record.projectIds||[])))revokeSessions(record.id,preserveToken);
  return publicRecord(c,record,u);
}
function fileAllowed(u,f) {
  if(!f)return false;
  if(isOwner(u)&&["PROJECT","FINANCE","BRAND","MOTION"].includes(f.scope))return true;
  if(f.scope==="MOTION")return false;
  if(f.scope==="BRAND")return isOwner(u)||f.id===db.office.logoFileId;
  const p=find("projects",f.projectId);
  if(!["PROJECT","FINANCE"].includes(f.scope)||!projectMember(u,p))return false;
  if(f.scope==="FINANCE"&&!projectFinance(u,p))return false;
  if(f.meetingId&&!meetingAllowed(u,find("meetings",f.meetingId)))return false;
  const visibility=f.visibility||"PROJECT";
  return projectManager(u,p)||visibility==="PROJECT"||visibility==="SELECTED"&&(f.allowedUserIds||[]).includes(u.id);
}
function filePolicy(input,u,p,old){
  const visibility=input.visibility||"PROJECT",allowedUserIds=input.allowedUserIds??[];
  assert(["PROJECT","MANAGERS","SELECTED"].includes(visibility),"محدوده دسترسی سند معتبر نیست.");
  assert(Array.isArray(allowedUserIds)&&allowedUserIds.length<=100&&allowedUserIds.every(uid=>typeof uid==="string")&&new Set(allowedUserIds).size===allowedUserIds.length,"افراد مجاز سند معتبر نیستند.");
  assert(projectManager(u,p)||visibility==="PROJECT"&&allowedUserIds.length===0,"تعیین محرمانگی سند فقط برای مدیر همین پروژه مجاز است.",403);
  if(visibility==="SELECTED"){
    assert(allowedUserIds.length>0,"حداقل یک فرد مجاز برای سند انتخاب کنید.");
    for(const uid of allowedUserIds){const employee=requireRef("employees",uid);assert(employee.active===true&&projectMember(employee,p)||(old?.allowedUserIds||[]).includes(uid),"فرد مجاز باید عضو فعال همین پروژه باشد.");}
  }
  return{visibility,allowedUserIds:visibility==="SELECTED"?[...allowedUserIds]:[]};
}
function setFileAccess(rid,input,u){
  u=liveUser(u);const file=requireRef("files",rid),p=find("projects",file.projectId);
  assert(["PROJECT","FINANCE"].includes(file.scope)&&fileAllowed(u,file)&&projectManager(u,p),"تغییر دسترسی سند فقط برای مدیر همین پروژه مجاز است.",403);
  assert(Object.keys(input).every(key=>["version","visibility","allowedUserIds"].includes(key)),"فقط محدوده و افراد مجاز سند قابل تغییرند.");versionMatches(input,file);
  const policy=filePolicy(input,u,p,file),groupId=file.versionGroupId||file.id,rows=db.files.filter(f=>(f.versionGroupId||f.id)===groupId);
  for(const row of rows){assert(["scope","projectId","taskId","meetingId","financeType","financeId"].every(key=>(row[key]||"")===(file[key]||"")),"ارتباط نسخه‌های سند ناسازگار است.",409);reliability.guardFile(row);}
  for(const row of rows){const before={...row};Object.assign(row,policy,{allowedUserIds:[...policy.allowedUserIds],version:row.version+1,updatedAt:now()});audit(u,"access","files",row.id,before,row);db.audit.at(-1).summary="تغییر محدوده دسترسی سند";}
  return documentVersions.project(file);
}
function versionMatches(input,record){assert(Number.isInteger(input.version)&&input.version===record.version,"رکورد هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.",409);}
function deleteAccountRecord(input,u,rid){
  assert(isOwner(u),"فقط ادمین دفتر مجاز به حذف است.",403);const account=requireRef("bankAccounts",rid);versionMatches(input,account);
  reliability.guardFinance("bankAccounts",null,account);const trashEntry=reliability.captureTrash(u,"bankAccounts",account);
  db.bankAccounts=db.bankAccounts.filter(a=>a.id!==rid);
  for(const project of db.projects)if(project.sourceAccountId===rid){const before={...project};project.sourceAccountId="";project.version++;project.updatedAt=now();reliability.captureLink(trashEntry,"projects",before,project,["sourceAccountId"]);audit(u,"unlink","projects",project.id,before,project);}
  let unlinked=0;
  for(const c of ["receipts","expenses"])for(const record of db[c])if(record.fromAccountId===rid||record.toAccountId===rid){const before={...record},keys=["fromAccountId","toAccountId"].filter(k=>record[k]===rid);if(record.fromAccountId===rid)record.fromAccountId="";if(record.toAccountId===rid)record.toAccountId="";record.version++;record.updatedAt=now();reliability.captureLink(trashEntry,c,before,record,keys);unlinked++;audit(u,"unlink",c,record.id,before,record);}
  audit(u,"delete","bankAccounts",rid,account,null);return{deleted:true,id:rid,unlinkedRecords:unlinked};
}
function deleteFileRecord(input,u,rid,staged){
  assert(isOwner(u),"فقط ادمین دفتر مجاز به حذف است.",403);
  const file=requireRef("files",rid);versionMatches(input,file);assert(fileAllowed(u,file),"به این سند دسترسی ندارید.",403);
  reliability.guardFile(file);const trashEntry=reliability.captureTrash(u,"files",file);
  assert(/^[a-f0-9-]{36}$/.test(file.id),"شناسه فایل معتبر نیست.");
  staged.original=path.join(fileDir,file.id+".bin");staged.path=staged.original+".deleted-"+id();if(fs.existsSync(staged.original))fs.renameSync(staged.original,staged.path);
  db.files=db.files.filter(f=>f.id!==rid);
  if(["logoFileId","letterheadFileId"].some(k=>db.office[k]===rid)){const before={...db.office};for(const k of ["logoFileId","letterheadFileId"])if(db.office[k]===rid)db.office[k]="";db.office.version++;db.office.updatedAt=now();audit(u,"unlink","office","office",before,db.office);}
  audit(u,"delete","files",rid,file,null);return{deleted:true,id:rid};
}
async function saveClientAccounts(client,entries,u){
  const existing=db.bankAccounts.filter(a=>accountClientId(a)===client.id),seen=new Set();
  assert(Array.isArray(entries)&&entries.length<=Math.max(5,existing.length)&&(entries.every(entry=>entry?.id)||entries.length<=5),"برای هر مشتری حداکثر ۵ حساب بانکی مجاز است.");
  for(const entry of entries){assert(entry&&typeof entry==="object"&&!Array.isArray(entry),"اطلاعات حساب بانکی معتبر نیست.");if(entry.id){assert(!seen.has(entry.id),"حساب بانکی تکراری است.");seen.add(entry.id);assert(existing.some(a=>a.id===entry.id),"حساب بانکی متعلق به این مشتری نیست.",403);}}
  for(const account of existing)if(!seen.has(account.id))deleteAccountRecord({version:account.version},u,account.id);
  for(const entry of entries){const old=entry.id?find("bankAccounts",entry.id):null;await changeRecord("bankAccounts",{...entry,kind:"SOURCE",clientId:client.id,projectId:""},u,old);}
}
function touchLinked(u,c,row,changes,trashEntry){reliability.guardFinance(c,{...row,...changes},row);if(c==="files")reliability.guardFile(row);const before={...row};Object.assign(row,changes);row.version++;row.updatedAt=now();if(trashEntry)reliability.captureLink(trashEntry,c,before,row,Object.keys(changes));audit(u,"unlink",c,row.id,before,row);}
function stageRemoval(file,stages){assert(/^[a-f0-9-]{36}$/.test(file.id),"شناسه فایل معتبر نیست.");const original=path.join(fileDir,file.id+".bin"),stage=original+".deleted-"+id();if(fs.existsSync(original)){fs.renameSync(original,stage);stages.push({original,path:stage});}}
function restoreStages(stages){for(const stage of stages.reverse())if(fs.existsSync(stage.path)&&!fs.existsSync(stage.original))fs.renameSync(stage.path,stage.original);}
function cleanupStages(stages){let pendingCleanup=false;for(const stage of stages)if(fs.existsSync(stage.path))try{const fid=path.basename(stage.original).slice(0,-4);if(reliability.fileReferenced(fid)&&!fs.existsSync(stage.original))fs.renameSync(stage.path,stage.original);else fs.unlinkSync(stage.path);}catch{pendingCleanup=true;}return pendingCleanup;}
function deleteEntity(c,rid,input,u,stages){
  assert(isOwner(u),"فقط ادمین دفتر مجاز به حذف است.",403);
  assert(["projects","employees","clients","contacts","tasks","expenses","receipts","paymentStages"].includes(c),"حذف این بخش پشتیبانی نمی‌شود.",405);
  const record=db[c].find(r=>r.id===rid);assert(record,"رکورد یافت نشد.",404);versionMatches(input,record);const removed={};
  reliability.guardFinance(c,null,record);if(c==="tasks")reliability.guardTaskDelete(record);
  operations.beforeDelete(c,record,u);
  const removedRows=[];const trashEntry=reliability.captureTrash(u,c,record,removedRows);
  const removeWhere=(collection,test)=>{const matching=db[collection].filter(test);removed[collection]=(removed[collection]||0)+matching.length;for(const row of matching){if(collection!==c||row.id!==rid)trashEntry.removed.push({collection,record:structuredClone(row)});if(collection==="files")stageRemoval(row,stages);audit(u,"delete",collection,row.id,row,null);}db[collection]=db[collection].filter(row=>!test(row));};
  if(c==="projects"){
    db.history.projects.push({...pick(record,"id name englishName code clientId managerId currency budget status startDate dueDate sourceAccountId version".split(" ")),deletedAt:now()});
  }
  if(c==="employees"){
    assert(record.id!==u.id&&record.role!=="OWNER","حساب ادمین دفتر یا حساب جاری قابل حذف نیست.",409);
    db.history.employees.push({...pick(record,"id name englishName title version".split(" ")),active:false,deletedAt:now()});
    if(record.photoFileId)removeWhere("files",file=>file.id===record.photoFileId&&file.scope==="PROFILE");
    delete db.security.users[rid];revokeSessions(rid);
  }
  if(c==="clients"){
    assert(!db.projects.some(p=>p.clientId===rid&&p.status!=="COMPLETED"),"تا زمانی که مشتری پروژه در حال اجرا یا متوقف‌شده دارد، حذف مشتری ممکن نیست.",409);
    db.history.clients.push({...pick(record,"id name englishName companyName type version".split(" ")),deletedAt:now()});
  }
  if(c==="tasks"){
    removeWhere("timeEntries",row=>row.taskId===rid);
    for(const task of db.tasks)if(task.predecessorId===rid)touchLinked(u,"tasks",task,{predecessorId:record.predecessorId||""},trashEntry);
    for(const stage of db.paymentStages)if(stage.taskId===rid)touchLinked(u,"paymentStages",stage,{taskId:""},trashEntry);
    for(const file of db.files)if(file.taskId===rid)touchLinked(u,"files",file,{taskId:"",sourceNameSnapshot:record.title},trashEntry);
  }
  validateFinancialChange(c,null,record);
  if(c==="paymentStages")for(const collection of ["receipts","invoices"])for(const row of db[collection])if(row.paymentStageId===rid)touchLinked(u,collection,row,{paymentStageId:""},trashEntry);
  if(["expenses","receipts","paymentStages"].includes(c))for(const file of db.files)if(file.financeType===c&&file.financeId===rid)touchLinked(u,"files",file,{financeType:"",financeId:"",sourceNameSnapshot:record.title||record.reference||"سند مالی حذف‌شده"},trashEntry);
  removeWhere(c,row=>row.id===rid);return{deleted:true,id:rid,removed};
}
const personalFields="name englishName email phone mobile address city province country postalCode emergencyContactName emergencyContactPhone".split(" ");
function profileFor(u){return safeEmployee(u,false,true);}
function updateProfile(u,input){
  assert(Object.keys(input).every(key=>key==="version"||personalFields.includes(key)),"تغییر نام کاربری، نقش یا دسترسی‌ها از پروفایل مجاز نیست.",403);versionMatches(input,u);
  const before={...u},next={...u,...pick(input,personalFields)};validateStrings(next,"employees",u);str(next.name,"نام و نام خانوادگی",true,160);
  Object.assign(u,pick(next,personalFields));u.version++;u.updatedAt=now();audit(u,"update","employees",u.id,before,u);return profileFor(u);
}
function updatePhoto(u,input,stages,created){
  versionMatches(input,u);str(input.name,"نام تصویر",true,240);
  assert(typeof input.base64==="string"&&input.base64.length<=Math.ceil(5*1024*1024/3)*4&&/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64)&&input.base64.length%4===0,"حجم تصویر حداکثر ۵ مگابایت است و داده معتبر لازم است.",413);
  const bytes=Buffer.from(input.base64,"base64"),mime=input.mime;assert(bytes.length>0&&bytes.length<=5*1024*1024,"حجم تصویر حداکثر ۵ مگابایت است.",413);
  const valid=mime==="image/png"?bytes.length>=24&&bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a":mime==="image/jpeg"?bytes.length>=4&&bytes.subarray(0,3).toString("hex")==="ffd8ff":mime==="image/webp"?bytes.length>=12&&bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":false;
  assert(valid,"تصویر معتبر PNG، JPEG یا WebP انتخاب کنید.",415);
  const file={id:id(),name:path.basename(input.name),description:"تصویر پروفایل",scope:"PROFILE",origin:"PROFILE",mime,size:bytes.length,ownerId:u.id,createdBy:u.id,createdAt:now(),version:1};
  fileSecurity.validateFile(file,bytes,assert);fileSecurity.assertUploadCapacity(db,fileDir,bytes.length,assert);
  const destination=path.join(fileDir,file.id+".bin");fs.writeFileSync(destination,bytes,{flag:"wx",mode:0o600});created.push(destination);
  removePhoto(u,stages,false);db.files.push(file);const before={...u};u.photoFileId=file.id;u.version++;u.updatedAt=now();audit(u,"update","employees",u.id,before,u);return profileFor(u);
}
function removePhoto(u,stages,bump=true){const file=db.files.find(f=>f.id===u.photoFileId&&f.scope==="PROFILE"&&f.ownerId===u.id);if(file){stageRemoval(file,stages);db.files=db.files.filter(f=>f.id!==file.id);}const before={...u};u.photoFileId="";if(bump){u.version++;u.updatedAt=now();audit(u,"update","employees",u.id,before,u);}return profileFor(u);}
function dataFor(u) {
  const allProjects=[...db.projects,...db.history.projects];
  const projectIds = new Set(allProjects.filter(p => projectMember(u,p)).map(p => p.id));
  const listedProjects = db.projects.filter(p => projectIds.has(p.id));
  const listedHistory=db.history.projects.filter(p=>projectIds.has(p.id));
  const clientIds = new Set([...listedProjects,...listedHistory].map(p => p.clientId));
  const meetings=db.meetings.filter(m=>meetingAllowed(u,m)),colleagues=colleagueIds(u,projectIds,meetings);
  const files=db.files.filter(f=>fileAllowed(u,f)),fileIds=new Set(files.map(f=>f.id)),meetingIds=new Set(meetings.map(m=>m.id));
  const allowedAudit=entry=>{
    if(isOwner(u))return true;
    if(!entry.projectId||!projectIds.has(entry.projectId))return false;
    if(financial.has(entry.collection))return projectFinance(u,find("projects",entry.projectId));
    if(entry.collection==="files")return fileIds.has(entry.recordId);
    if(entry.collection==="meetings")return meetingIds.has(entry.recordId);
    return ["projects","tasks","timeEntries"].includes(entry.collection)&&(entry.collection!=="timeEntries"||projectManager(u,find("projects",entry.projectId))||db.timeEntries.some(t=>t.id===entry.recordId&&t.employeeId===u.id));
  };
  const result = {
    office: isOwner(u)?structuredClone(db.office):pick(db.office,"name logoFileId defaultLanguage timezone calendar currency workdayHours workdays version".split(" ")),
    employees: db.employees.filter(e=>colleagues.has(e.id)).map(e => safeEmployee(e,isOwner(u),e.id===u.id)),
    clients: db.clients.filter(c => isOwner(u) || clientIds.has(c.id)).map(c=>publicRecord("clients",c,u)),
    contacts: db.contacts.filter(c => isOwner(u) || c.clientId && clientIds.has(c.clientId)).map(c=>publicRecord("contacts",c,u)),
    projects: listedProjects.map(p => publicRecord("projects",p,u)),
    history:{projects:listedHistory.map(p=>publicRecord("projects",p,u)),clients:db.history.clients.filter(c=>isOwner(u)||clientIds.has(c.id)).map(c=>publicRecord("clients",c,u)),employees:db.history.employees.filter(e=>isOwner(u)||colleagues.has(e.id)).map(e=>pick(e,"id name englishName title deletedAt".split(" ")))},
    tasks: db.tasks.filter(t => projectIds.has(t.projectId)).map(t=>publicRecord("tasks",t,u)),
    timeEntries: db.timeEntries.filter(t => projectIds.has(t.projectId) && (projectManager(u,find("projects",t.projectId)) || t.employeeId === u.id)),
    meetings,
    files: files.map(f=>documentVersions.project(f)),
    audit: db.audit.filter(allowedAudit).slice(-500).reverse(),
    permissions:{projectMembers:Object.fromEntries(listedProjects.map(p=>[p.id,db.employees.filter(e=>e.active!==false&&projectMember(e,p)).map(e=>e.id)])),projectIds:[...projectIds],managedProjectIds:listedProjects.filter(p=>projectManager(u,p)).map(p=>p.id),financeProjectIds:allProjects.filter(p=>projectFinance(u,p)).map(p=>p.id),editableClientIds:db.clients.filter(c=>clientEditable(u,c.id)).map(c=>c.id),canCreateProject:isOwner(u),canCreateClient:isOwner(u),canManageAccounts:isOwner(u)}
  };
  if(canFinance(u))for(const c of financial)result[c]=db[c].filter(r=>c==="bankAccounts"?accountAllowed(u,r):projectFinance(u,find("projects",r.projectId))).map(r=>publicRecord(c,r,u));
  return result;
}
async function readBody(req,maxBytes=12*1024*1024) {
  assert((req.headers["content-type"] || "").split(";")[0] === "application/json","بدنه باید JSON باشد.",415);
  const chunks = []; let size=0;
  for await (const chunk of req) { size += chunk.length; assert(size <= maxBytes,"حجم درخواست بیش از حد مجاز است.",413); chunks.push(chunk); }
  let body; try { body=JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail(400,"JSON معتبر نیست."); }
  assert(body && typeof body === "object" && !Array.isArray(body),"بدنه باید یک شیء JSON باشد."); return body;
}
const fileTypes = fileSecurity.FILE_TYPES;
function upload(input,u,inheritedFile) {
  u=liveUser(u);
  str(input.description,"توضیح سند",true,120);
  str(input.name,"نام فایل",true,240); assert(!/[\x00-\x1f\\/]/.test(input.name),"نام فایل نامعتبر است.");
  const ext=path.extname(input.name).toLowerCase(), mime=fileTypes[ext]; assert(mime,"این نوع فایل پشتیبانی نمی‌شود.",415);
  assert(["PROJECT","FINANCE","BRAND"].includes(input.scope),"محدوده فایل نامعتبر است.");
  assert(typeof input.base64 === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(input.base64) && input.base64.length % 4 === 0,"داده فایل معتبر نیست.");
  const bytes = Buffer.from(input.base64,"base64"); assert(bytes.length>0 && bytes.length<=8*1024*1024,"حجم هر فایل باید ۱ بایت تا ۸ مگابایت باشد.",413);
  const starts=s=>bytes.subarray(0,s.length).equals(Buffer.from(s,"binary"));
  if(ext===".pdf") assert(starts("%PDF-"),"ساختار PDF معتبر نیست.",415);
  if(ext===".png") assert(starts("\x89PNG\r\n\x1a\n"),"ساختار PNG معتبر نیست.",415);
  if([".jpg",".jpeg"].includes(ext)) assert(starts("\xff\xd8\xff"),"ساختار JPEG معتبر نیست.",415);
  if(ext===".webp") assert(starts("RIFF")&&bytes.subarray(8,12).toString()==="WEBP","ساختار WebP معتبر نیست.",415);
  if([".docx",".xlsx"].includes(ext)) assert(starts("PK\x03\x04"),"ساختار سند Office معتبر نیست.",415);
  if(ext===".dwg") assert(/^AC\d{4}/.test(bytes.subarray(0,6).toString()),"ساختار DWG معتبر نیست.",415);
  const f={id:id(),name:input.name,description:input.description.trim(),mime,size:bytes.length,scope:input.scope,origin:input.scope==="FINANCE"?"FINANCE":input.scope==="BRAND"?"BRAND":input.taskId?"TASK":input.meetingId?"MEETING":"PROJECT",version:1,createdAt:now(),createdBy:u.id};
  if(f.scope==="BRAND") { assert(isOwner(u),"فقط مدیر دفتر می‌تواند نشان و سربرگ را بارگذاری کند.",403); assert([".png",".jpg",".jpeg",".webp",".pdf"].includes(ext),"نشان یا سربرگ باید تصویر یا PDF باشد."); }
  else {
    const p=requireRef("projects",input.projectId); f.projectId=p.id;
    if(f.scope==="FINANCE") {
      assert(projectFinance(u,p),"به امور مالی این پروژه دسترسی ندارید.",403); assert(financial.has(input.financeType)&&input.financeType!=="bankAccounts","نوع سند مالی معتبر نیست.");
      const record=requireRef(input.financeType,input.financeId); assert(record.projectId===p.id,"سند مالی متعلق به پروژه دیگری است."); f.financeType=input.financeType; f.financeId=record.id;
      assert(!input.taskId&&!input.meetingId,"سند مالی وارد اسناد عمومی پروژه نمی‌شود.");
    } else {
      assert(projectMember(u,p),"به این پروژه دسترسی ندارید.",403); assert(!input.financeId&&!input.financeType,"اسناد مالی باید در بخش مالی بارگذاری شوند.");
      assert(!input.taskId||!input.meetingId,"سند عمومی فقط به یک وظیفه یا یک جلسه متصل می‌شود.");
      if(input.taskId) { assert(requireRef("tasks",input.taskId).projectId===p.id,"وظیفه متعلق به پروژه دیگری است.");f.taskId=input.taskId; }
      if(input.meetingId) { const meeting=requireRef("meetings",input.meetingId);assert(meeting.projectId===p.id,"جلسه متعلق به پروژه دیگری است.");assert(meetingAllowed(u,meeting),"به این جلسه دسترسی ندارید.",403);f.meetingId=input.meetingId; }
    }
    if(inheritedFile){assert(db.files.includes(inheritedFile)&&fileAllowed(u,inheritedFile)&&["scope","projectId","taskId","meetingId","financeType","financeId"].every(key=>(f[key]||"")===(inheritedFile[key]||"")),"وراثت دسترسی سند معتبر نیست.",403);Object.assign(f,{visibility:inheritedFile.visibility||"PROJECT",allowedUserIds:[...(inheritedFile.allowedUserIds||[])]});}
    else Object.assign(f,filePolicy(input,u,p));
  }
  reliability.guardFile(f);
  fileSecurity.validateFile(f,bytes,assert);fileSecurity.assertUploadCapacity(db,fileDir,bytes.length,assert);
  const destination=path.join(fileDir,f.id+".bin"); fs.writeFileSync(destination,bytes,{flag:"wx",mode:0o600});
  onRollback(()=>{try{fs.unlinkSync(destination);}catch{}});
  documentVersions.decorate(f);db.files.push(f); audit(u,"upload","files",f.id,null,f); return f;
}
function validateLoginMotionConfig(value,previous){
  assert(value&&typeof value==="object"&&!Array.isArray(value),"تنظیمات پویا نمایی معتبر نیست.");
  assert(Object.keys(value).every(key=>["fileId","fontFamily","fontSizes","copy","layout","textTransparency","mediaTransparency"].includes(key)),"تنظیمات پویا نمایی نامعتبر است.");
  assert(["vazir","tahoma","arial","system"].includes(value.fontFamily),"فونت پویا نمایی معتبر نیست.");
  assert(value.fontSizes&&typeof value.fontSizes==="object"&&!Array.isArray(value.fontSizes)&&Object.keys(value.fontSizes).every(key=>Object.hasOwn(motionSizeRanges,key)),"اندازه نوشته‌های پویا نمایی معتبر نیست.");
  assert(value.copy&&typeof value.copy==="object"&&!Array.isArray(value.copy)&&Object.keys(value.copy).every(key=>["fa","en"].includes(key)),"متن‌های پویا نمایی معتبر نیستند.");
  const layoutInput=value.layout??previous?.layout??defaultLoginMotion().layout;assert(layoutInput&&typeof layoutInput==="object"&&!Array.isArray(layoutInput)&&Object.keys(layoutInput).every(key=>Object.hasOwn(motionLayoutDefaults,key)),"چیدمان متن‌های پویا نمایی معتبر نیست.");
  const config=defaultLoginMotion();config.fontFamily=value.fontFamily;config.fileId=typeof value.fileId==="string"?value.fileId:"";
  for(const [key,[minimum,maximum]] of Object.entries(motionSizeRanges)){const size=value.fontSizes[key];assert(Number.isInteger(size)&&size>=minimum&&size<=maximum,`اندازه «${key}» باید بین ${minimum} تا ${maximum} پیکسل باشد.`);config.fontSizes[key]=size;}
  for(const [key,maximum] of [["textTransparency",80],["mediaTransparency",70]]){const amount=value[key]??config[key];assert(Number.isInteger(amount)&&amount>=0&&amount<=maximum,`میزان شفافیت «${key}» باید بین ۰ تا ${maximum} درصد باشد.`);config[key]=amount;}
  for(const lang of ["fa","en"]){const row=value.copy[lang];assert(row&&typeof row==="object"&&!Array.isArray(row)&&Object.keys(row).every(key=>motionCopyKeys.includes(key)),"ساختار متن‌های پویا نمایی معتبر نیست.");for(const key of motionCopyKeys){const text=Object.hasOwn(row,key)?row[key]:config.copy[lang][key];str(text,`متن ${lang}.${key}`,false,120);config.copy[lang][key]=text;}}
  for(const [key,defaults] of Object.entries(config.layout)){const row=layoutInput[key]??defaults;assert(row&&typeof row==="object"&&!Array.isArray(row)&&Object.keys(row).every(name=>["visible","x","y"].includes(name)),"جایگاه یکی از متن‌های پویا نمایی معتبر نیست.");const visible=Object.hasOwn(row,"visible")?row.visible:defaults.visible,x=Object.hasOwn(row,"x")?row.x:defaults.x,y=Object.hasOwn(row,"y")?row.y:defaults.y;assert(typeof visible==="boolean","وضعیت نمایش متن معتبر نیست.");assert(Number.isInteger(x)&&x>=0&&x<=100,"جایگاه افقی متن باید بین ۰ تا ۱۰۰ باشد.");assert(Number.isInteger(y)&&y>=0&&y<=100,"جایگاه عمودی متن باید بین ۰ تا ۱۰۰ باشد.");config.layout[key]={visible,x,y};}
  assert(config.fileId===(previous?.fileId||""),"فایل پویا نمایی را فقط از قسمت بارگذاری رسانه تغییر دهید.");
  return config;
}
function replaceLoginMotionAsset(asset,u,oldId){
  assert(isOwner(u),"فقط مدیر دفتر می‌تواند رسانه صفحه ورود را تغییر دهد.",403);
  assert(asset&&typeof asset==="object"&&!Array.isArray(asset)&&Object.keys(asset).every(key=>["name","mime","base64"].includes(key)),"اطلاعات فایل پویا نمایی معتبر نیست.");
  str(asset.name,"نام فایل",true,240);assert(!/[\x00-\x1f\\/]/.test(asset.name),"نام فایل نامعتبر است.");
  const ext=path.extname(asset.name).toLowerCase(),mime=fileSecurity.MOTION_TYPES[ext];assert(mime&&asset.mime===mime,"فقط PNG، JPG، WebP، GIF، MP4 یا WebM پذیرفته می‌شود.",415);
  const maxBytes=fileSecurity.MAX_MOTION_FILE_BYTES,maxEncoded=Math.ceil(maxBytes/3)*4;
  assert(typeof asset.base64==="string"&&asset.base64.length>0&&asset.base64.length<=maxEncoded&&/^[A-Za-z0-9+/]*={0,2}$/.test(asset.base64)&&asset.base64.length%4===0,"حجم فایل باید حداکثر ۲۰ مگابایت باشد.",413);
  const bytes=Buffer.from(asset.base64,"base64");assert(bytes.length>0&&bytes.length<=maxBytes,"حجم فایل باید حداکثر ۲۰ مگابایت باشد.",413);
  assert(fileSecurity.validMotion(bytes,mime),"ساختار فایل تصویر یا پویانمایی معتبر نیست.",415);
  const previous=oldId?requireRef("files",oldId):null;assert(!previous||previous.scope==="MOTION","فایل فعلی پویانمایی معتبر نیست.",409);
  const stamp=now(),file=previous?{...previous,name:asset.name,description:"رسانه صفحه ورود",mime,size:bytes.length,version:previous.version+1,updatedAt:stamp}:{id:id(),name:asset.name,description:"رسانه صفحه ورود",scope:"MOTION",origin:"MOTION",mime,size:bytes.length,version:1,createdAt:stamp,createdBy:u.id};
  fileSecurity.validateFile(file,bytes,assert);fileSecurity.assertUploadCapacity(db,fileDir,bytes.length,assert,{maxFileBytes:maxBytes,creditFileId:previous?.id});
  const original=path.join(fileDir,file.id+".bin"),temp=original+".upload-"+id(),staged=original+".deleted-"+id();let oldStaged=false;
  try{fs.writeFileSync(temp,bytes,{flag:"wx",mode:0o600});if(fs.existsSync(original)){const stat=fs.lstatSync(original);assert(stat.isFile()&&!stat.isSymbolicLink(),"فایل قبلی پویانمایی معتبر نیست.",409);fs.renameSync(original,staged);oldStaged=true;}fs.renameSync(temp,original);}
  catch(error){try{fs.unlinkSync(temp);}catch{}if(oldStaged)try{fs.renameSync(staged,original);}catch{}throw error;}
  onRollback(()=>{try{fs.unlinkSync(original);}catch{}if(oldStaged)try{fs.renameSync(staged,original);}catch{}try{fs.unlinkSync(temp);}catch{}});
  if(oldStaged)afterCommit(()=>{try{fs.unlinkSync(staged);}catch{}});
  if(previous){db.files[db.files.findIndex(row=>row.id===previous.id)]=file;audit(u,"update","files",file.id,previous,file);}else{db.files.push(file);audit(u,"upload","files",file.id,null,file);}
  return file;
}
function removeLoginMotionAsset(fileId,u){
  if(!fileId)return;
  const file=requireRef("files",fileId);assert(file.scope==="MOTION","رسانه صفحه ورود معتبر نیست.",409);reliability.guardFile(file);
  const original=path.join(fileDir,file.id+".bin"),staged=original+".deleted-"+id();let moved=false;
  if(fs.existsSync(original)){fs.renameSync(original,staged);moved=true;}
  onRollback(()=>{if(moved&&fs.existsSync(staged)&&!fs.existsSync(original))fs.renameSync(staged,original);});
  if(moved)afterCommit(()=>{try{fs.unlinkSync(staged);}catch{}});
  db.files=db.files.filter(row=>row.id!==file.id);audit(u,"delete","files",file.id,file,null);
}
function validateOffice(input,u) {
  u=liveUser(u);
  assert(isOwner(u),"فقط مدیر دفتر می‌تواند مشخصات دفتر را تغییر دهد.",403);
  assert(input.version===db.office.version,"مشخصات دفتر هم‌زمان تغییر کرده است.",409);
  assert(Object.keys(input).every(key=>[...fields.office,"version","updatedAt","motionAsset","removeMotionAsset","resetLoginMotion"].includes(key)),"فیلد اضافی در تنظیمات دفتر وجود دارد.");
  const r={...db.office,...pick(input,fields.office)}; validateStrings(r,"office",db.office); str(r.name,"نام دفتر",true,160); currency(r.currency);
  assert(Number.isFinite(r.workdayHours)&&r.workdayHours>=1&&r.workdayHours<=24,"ساعت کاری روزانه باید ۱ تا ۲۴ باشد.");
  assert(Array.isArray(r.workdays)&&r.workdays.length>=1&&r.workdays.length<=7&&r.workdays.every(d=>Number.isInteger(d)&&d>=0&&d<=6)&&new Set(r.workdays).size===r.workdays.length,"روزهای کاری معتبر نیست.");
  assert(["fa","en"].includes(r.defaultLanguage),"زبان معتبر نیست."); try { new Intl.DateTimeFormat("en",{timeZone:r.timezone}).format(); } catch { fail(400,"منطقه زمانی معتبر نیست."); }
  assert(["persian","gregory"].includes(r.calendar),"تقویم شمسی یا میلادی را انتخاب کنید.");
  assert(input.resetLoginMotion===undefined||typeof input.resetLoginMotion==="boolean","درخواست بازگردانی تنظیمات صفحه ورود معتبر نیست.");
  const resetMotion=input.resetLoginMotion===true;
  assert(!(resetMotion&&(input.loginMotion!==undefined||input.motionAsset||input.removeMotionAsset)),"بازگردانی تنظیمات را جداگانه اجرا کنید.");
  let motionInput=resetMotion?{...defaultLoginMotion(),fileId:db.office.loginMotion?.fileId||""}:input.loginMotion??db.office.loginMotion;if(input.removeMotionAsset===true&&motionInput?.fileId==="")motionInput={...motionInput,fileId:db.office.loginMotion?.fileId||""};
  const motion=validateLoginMotionConfig(motionInput,db.office.loginMotion);
  assert(input.removeMotionAsset===undefined||typeof input.removeMotionAsset==="boolean","درخواست حذف رسانه معتبر نیست.");
  assert(!(input.removeMotionAsset&&input.motionAsset),"هم‌زمان نمی‌توان رسانه را حذف و بارگذاری کرد.");
  if(input.motionAsset){const asset=replaceLoginMotionAsset(input.motionAsset,u,db.office.loginMotion?.fileId||"");motion.fileId=asset.id;}
  else if(input.removeMotionAsset||resetMotion){removeLoginMotionAsset(db.office.loginMotion?.fileId||"",u);motion.fileId="";}
  if(motion.fileId){const file=requireRef("files",motion.fileId);assert(file.scope==="MOTION","فایل پویا نمایی دفتر معتبر نیست.");}
  r.loginMotion=motion;
  for(const key of ["logoFileId","letterheadFileId"]) if(r[key]) { const f=requireRef("files",r[key]);assert(f.scope==="BRAND","فایل باید متعلق به هویت دفتر باشد.");if(key==="logoFileId")assert(f.mime.startsWith("image/"),"نشان باید تصویر باشد."); }
  const old=db.office;r.version++;r.updatedAt=now();db.office=r;audit(u,"update","office","office",old,r);return r;
}
function json(res,status,value) { const bytes=Buffer.from(JSON.stringify(value));res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Content-Length":bytes.length});res.end(bytes); }
const mimeStatic={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".png":"image/png",".woff2":"font/woff2",".woff":"font/woff",".txt":"text/plain; charset=utf-8"};
const staticCache=new Map();
function staticBytes(target){const stat=fs.statSync(target),key=target+":"+stat.mtimeMs+":"+stat.size;const cached=staticCache.get(target);if(cached?.key===key)return cached;const bytes=fs.readFileSync(target),etag='"'+crypto.createHash("sha256").update(bytes).digest("hex")+'"',value={key,bytes,etag};staticCache.set(target,value);return value;}
const validRaster=fileSecurity.validRaster;
function streamBinaryFile(req,res,filePath,status,headers,range){
  res.writeHead(status,headers);
  if(req.method==="HEAD"||(range&&range.end<range.start))return res.end();
  const stream=fs.createReadStream(filePath,range?{start:range.start,end:range.end}:{});
  stream.on("error",()=>{if(!res.destroyed)res.destroy();});
  res.on("close",()=>{if(!stream.destroyed)stream.destroy();});
  return stream.pipe(res);
}
function publicLogo(){
  const file=db.files.find(f=>f.id===db.office.logoFileId&&f.scope==="BRAND"&&["image/png","image/jpeg","image/webp"].includes(f.mime));
  if(!file||!/^[a-f0-9-]{36}$/.test(file.id))return null;
  const filename=path.join(fileDir,file.id+".bin"),disk=fileSecurity.inspectDiskFile(filename);
  if(!disk)return null;
  return validRaster(disk.header,file.mime,disk.size)?{file,path:filename,size:disk.size}:null;
}
function publicMotion(verifyHeader=false){
  const idValue=db.office.loginMotion?.fileId,file=db.files.find(row=>row.id===idValue&&row.scope==="MOTION");
  if(!file||!/^[a-f0-9-]{36}$/.test(file.id))return null;
  const filename=path.join(fileDir,file.id+".bin"),disk=fileSecurity.inspectDiskFile(filename);
  if(!disk)return null;
  try{fileSecurity.validateFile(file,undefined,assert);}catch{return null;}
  if(disk.size!==file.size)return null;
  if(verifyHeader&&!fileSecurity.validMotion(disk.header,file.mime,disk.size))return null;
  return{file,path:filename,size:disk.size};
}
function allowedHosts(port){
  const hosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
  if(BIND==="lan") for(const entries of Object.values(os.networkInterfaces())) for(const entry of entries||[]) if(entry&&entry.address&&net.isIP(entry.address)===4) hosts.add(`${entry.address}:${port}`);
  for(const origin of PUBLIC_ORIGINS) hosts.add(new URL(origin).host);
  return hosts;
}
function isAllowedOrigin(allowed,origin){
  return PUBLIC_ORIGINS.has(origin)||[...allowed].some(h=>origin===`http://${h}`);
}
function isPrivateIPv4(address){
  const octets=address.split(".").map(Number);if(octets.length!==4||octets.some(value=>!Number.isInteger(value)||value<0||value>255))return false;
  const [a,b]=octets;return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);
}
function localNetworkAddresses(port){
  if(BIND!=="lan"||!Number.isInteger(port)||port<1||port>65535)return[];
  const allowed=allowedHosts(port),found=new Map();
  for(const [interfaceName,entries] of Object.entries(os.networkInterfaces()))for(const entry of entries||[]){
    const address=entry?.address,family=entry?.family;
    if(entry?.internal||!(family==="IPv4"||family===4)||net.isIP(address)!==4||!isPrivateIPv4(address)||!allowed.has(`${address}:${port}`))continue;
    if(!found.has(address))found.set(address,{address,interfaceName});
  }
  const rank=address=>address.startsWith("192.168.")?0:address.startsWith("10.")?1:2;
  return [...found.values()].sort((a,b)=>rank(a.address)-rank(b.address)||a.interfaceName.localeCompare(b.interfaceName)||a.address.localeCompare(b.address));
}
function shortcutArchive(address,port){
  const name=Buffer.from("Office-Workspace.url","ascii"),content=Buffer.from(`[InternetShortcut]\r\nURL=http://${address}:${port}/\r\n`,"utf8");let crc=0xffffffff;
  for(const byte of content){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^(crc&1?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
  const current=new Date(),dosTime=(current.getHours()<<11)|(current.getMinutes()<<5)|(current.getSeconds()>>1),dosDate=((Math.max(1980,current.getFullYear())-1980)<<9)|((current.getMonth()+1)<<5)|current.getDate();
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0,6);local.writeUInt16LE(0,8);local.writeUInt16LE(dosTime,10);local.writeUInt16LE(dosDate,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(content.length,18);local.writeUInt32LE(content.length,22);local.writeUInt16LE(name.length,26);local.writeUInt16LE(0,28);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0,8);central.writeUInt16LE(0,10);central.writeUInt16LE(dosTime,12);central.writeUInt16LE(dosDate,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(content.length,20);central.writeUInt32LE(content.length,24);central.writeUInt16LE(name.length,28);central.writeUInt16LE(0,30);central.writeUInt16LE(0,32);central.writeUInt16LE(0,34);central.writeUInt16LE(0,36);central.writeUInt32LE(0,38);central.writeUInt32LE(0,42);
  const centralOffset=local.length+name.length+content.length,end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(centralOffset,16);end.writeUInt16LE(0,20);
  return Buffer.concat([local,name,content,central,name,end]);
}
chat=require('./chat.cjs')({getDb:()=>db,dataDir,assert,id,now,isOwner,find,audit,afterCommit,onRollback,isSessionActive:(token,userId)=>{const session=sessions.get(token);return session?.userId===userId&&session.expiresAt>Date.now();}});
const workOrders=require('./work-orders.cjs')({getDb:()=>db,assert,id,now,isOwner,find,audit});
const reliability=require("./reliability.cjs")({getDb:()=>db,setDb:value=>{db=value;},dataDir,fileDir,collections,assert,id,now,audit,date,isOwner,canFinance,projectFinance,projectMember,find,financialState,validateFinancialChange,validate,requireCurrentPassword,afterCommit,onRollback,sessions,writeTransaction,validateExtensions:state=>{operations.validState(state);designReview.validState?.(state);chat.validState(state);workOrders.validState(state);}});
const documentVersions=require("./documents.cjs")({getDb:()=>db,upload,assert,audit,now,id,find,requireRef,liveUser,isOwner,projectMember,fileAllowed,versionMatches});
const operations=require("./operations.cjs")({getDb:()=>db,assert,id,now,audit,date,isOwner,projectMember,projectManager,projectFinance,find,fileAllowed,versionMatches,changeRecord,meetingAllowed,reliability});
const designReview=require('./design-review.cjs')({getDb:()=>db,assert,id,now,audit,find,liveUser,isOwner,projectManager,projectMember,fileAllowed,versionMatches,date,fileDir,writeTransaction,afterCommit});
function maintainChat(){if(chat.needsCleanup())writeTransaction(()=>chat.cleanup()).catch(error=>console.error('Chat cleanup failed:',error.message));}
const chatCleanupTimer=setInterval(maintainChat,60000);chatCleanupTimer.unref();
const server=http.createServer(async(req,res)=>{
  res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("X-Frame-Options","DENY");res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  let url;
  try {
    const host=req.headers.host||""; const address=server.address();const allowed=allowedHosts(address?.port);assert(allowed.has(host),"Host مجاز نیست.",403);
    if(req.headers.origin) assert(isAllowedOrigin(allowed,req.headers.origin),"مبدأ درخواست مجاز نیست.",403);
    if(!["GET","HEAD"].includes(req.method)&&req.headers["sec-fetch-site"]==="cross-site")fail(403,"مبدأ درخواست مجاز نیست.");
    url=new URL(req.url,`${isHttpsProxyRequest(req)?"https":"http"}://${host}`);const parts=url.pathname.split("/").filter(Boolean);
    if(url.pathname==="/favicon.ico") {res.writeHead(204);return res.end();}
    if(url.pathname==="/api/health"&&req.method==="GET") return json(res,200,{ok:true,application:db.office.name||"Office workspace",mode:"local-persistent",bind:BIND,version:require("./package.json").version});
    if(url.pathname==="/api/branding"&&req.method==="GET"){const logo=publicLogo(),motion=publicMotion(false);return json(res,200,{officeName:db.office.name||"",logoUrl:logo?`/api/branding/logo?v=${encodeURIComponent(logo.file.id+"-"+logo.file.version)}`:"",motionUrl:motion?`/api/branding/motion?v=${encodeURIComponent(motion.file.id+"-"+motion.file.version)}`:"",motionMime:motion?.file.mime||"",calendar:["persian","gregory"].includes(db.office.calendar)?db.office.calendar:"persian",timezone:typeof db.office.timezone==="string"?db.office.timezone:"Asia/Tehran",loginMotion:normalizeLoginMotion(db.office.loginMotion)});}
    if(url.pathname==="/api/branding/logo"&&req.method==="GET"){const logo=publicLogo();assert(logo,"نشان دفتر یافت نشد.",404);return streamBinaryFile(req,res,logo.path,200,{"Content-Type":logo.file.mime,"Content-Length":logo.size});}
    if(url.pathname==="/api/branding/motion"&&["GET","HEAD"].includes(req.method)){
      const motion=publicMotion(true);assert(motion,"رسانه صفحه ورود یافت نشد.",404);const range=req.headers.range,headers={"Content-Type":motion.file.mime,"X-Content-Type-Options":"nosniff","Content-Disposition":`inline; filename="login-motion${path.extname(motion.file.name)}"`,"Cache-Control":"no-store","Accept-Ranges":"bytes"};
      let start=0,end=motion.size-1,status=200;
      if(range){const match=/^bytes=(\d*)-(\d*)$/.exec(range);assert(match&&(match[1]||match[2]),"درخواست محدوده فایل معتبر نیست.",416);if(match[1]){start=Number(match[1]);end=match[2]?Number(match[2]):end;}else start=Math.max(0,motion.size-Number(match[2]));assert(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&start<motion.size,"درخواست محدوده فایل معتبر نیست.",416);end=Math.min(end,motion.size-1);status=206;headers["Content-Range"]=`bytes ${start}-${end}/${motion.size}`;}
      headers["Content-Length"]=end-start+1;return streamBinaryFile(req,res,motion.path,status,headers,range?{start,end}:null);
    }
    if(!url.pathname.startsWith("/api/")) {
      assert(["GET","HEAD"].includes(req.method),"روش مجاز نیست.",405);
      const rel=["/","/index.html"].includes(url.pathname)?"workspace.html":url.pathname.slice(1);
      // Windows paths are case-insensitive: alternate spellings must receive
      // the same verified bytes/fallback instead of bypassing this guard.
      const aboutPath=aboutIntegrity.PROTECTED_FILES.find(relative=>relative.toLowerCase()===("ui/"+rel).toLowerCase());
      if(aboutPath) {
        const verified=aboutIntegrity.verifyAbout(__dirname);
        const bytes=verified.valid?verified.files.get(aboutPath):aboutPath==="ui/modules/about.js"?aboutIntegrity.WARNING_SCRIPT:aboutPath==="ui/about.css"?Buffer.alloc(0):aboutIntegrity.PLACEHOLDER_LOGO;
        const contentType=!verified.valid&&aboutPath==="ui/assets/creator-logo.png"?"image/svg+xml":mimeStatic[path.extname(aboutPath)];
        res.writeHead(200,{"Content-Type":contentType,"Content-Length":bytes.length,"X-About-Integrity":verified.valid?"verified":"invalid"});
        return res.end(req.method==="HEAD"?undefined:bytes);
      }
      assert(/^(index\.html|workspace\.html|app\.js|core\.js|catalog\.js|experience\.js|login-motion\.js|login-motion\.css|styles\.css|upgrade\.css|enhancements\.css|security\.css|meeting-files\.css|profile\.css|document-versions\.css|operations\.css|chat\.css|work-orders\.css|assets\/creator-logo\.png|modules\/[a-zA-Z0-9_-]+\.js|fonts\/vazir\/(?:Vazir(?:-Medium|-Bold)?\.(?:woff2|woff)|LICENSE\.txt))$/.test(rel),"یافت نشد.",404);
      const target=path.join(__dirname,"ui",rel);assert(fs.existsSync(target)&&fs.statSync(target).isFile(),"یافت نشد.",404);
      const cached=staticBytes(target);res.setHeader("ETag",cached.etag);res.setHeader("Cache-Control","public, no-cache");if(req.headers["if-none-match"]===cached.etag){res.writeHead(304);return res.end();}res.writeHead(200,{"Content-Type":mimeStatic[path.extname(target)],"Content-Length":cached.bytes.length});return res.end(req.method==="HEAD"?undefined:cached.bytes);
    }
    if(url.pathname==="/api/session"&&req.method==="GET") {
      if(!db.employees.some(e=>e.role==="OWNER"&&e.passwordHash)){
        const storedToken=db.security.setupToken,storedExpiry=Date.parse(storedToken?.expiresAt||""),storedValid=!!(storedToken?.hash&&/^[a-f0-9]{64}$/.test(storedToken.hash)&&storedExpiry>Date.now());
        const renewalAvailable=!storedValid&&!!readInstallerSetupSeed();
        return json(res,200,{setupRequired:true,setupAvailable:!!(isLoopbackPeer(req)&&!db.security.setupCompletedAt&&(storedValid||renewalAvailable)),officeName:db.office.name||""});
      }
      try {const {u,s}=auth(req);return json(res,200,{setupRequired:false,officeName:db.office.name,user:safeEmployee(u,false,true),csrfToken:s.csrf});} catch(e) {if(e.status===401)return json(res,200,{setupRequired:false,officeName:db.office.name,user:null});throw e;}
    }
    if(url.pathname==="/api/setup"&&req.method==="POST") {
      assert(isLoopbackPeer(req),"راه‌اندازی اولیه فقط از همان رایانه‌ای که سرور روی آن نصب شده مجاز است.",403);
      const input=await readBody(req);
      const user=await writeTransaction(async()=>{
        assert(!db.security.setupCompletedAt&&!db.employees.some(e=>e.role==="OWNER"&&e.passwordHash),"راه‌اندازی دفتر قبلاً انجام شده است.",409);
        const storedToken=db.security.setupToken,storedExpiry=Date.parse(storedToken?.expiresAt||"");
        const sidecar=(!storedToken?.hash||!/^[a-f0-9]{64}$/.test(storedToken.hash)||!Number.isFinite(storedExpiry)||storedExpiry<=Date.now())?readInstallerSetupSeed():null;
        const setupToken=sidecar||storedToken,submitted=typeof input.token==="string"?input.token.trim().toLowerCase():"";
        const submittedHash=crypto.createHash("sha256").update(submitted,"utf8").digest();
        const expectedHash=typeof setupToken?.hash==="string"&&/^[a-f0-9]{64}$/.test(setupToken.hash)?Buffer.from(setupToken.hash,"hex"):Buffer.alloc(32);
        assert(!!setupToken&&Date.parse(setupToken.expiresAt)>Date.now()&&crypto.timingSafeEqual(submittedHash,expectedHash),"کد راه‌اندازی معتبر نیست یا مهلت آن پایان یافته است.",403);
        if(sidecar)db.security.setupToken=sidecar;
        str(input.officeName,"نام دفتر",true,160);str(input.name,"نام مدیر",true,160);
        const u={id:id(),name:input.name,title:"مدیر دفتر",role:"OWNER",financeAccess:true,login:loginName(input.login),passwordHash:await passwordHash(input.password),active:true,capacityHours:8,version:1,createdAt:now(),updatedAt:now()};
        db.office.name=input.officeName;db.employees.push(u);db.security.setupToken=null;db.security.setupCompletedAt=now();audit(u,"setup","office","office",null,{name:input.officeName});afterCommit(()=>{if(sidecar){try{const current=readInstallerSetupSeed();if(current?.hash===sidecar.hash&&current.expiresAt===sidecar.expiresAt)fs.unlinkSync(setupSeedPath);}catch{}}reliability.automatic();});return u;
      });return json(res,201,newSession(user,req,res));
    }
    if(url.pathname==="/api/login"&&req.method==="POST") {
      const startedAt=monotonicMs();
      let input;
      try{input=await readBody(req,4096);}catch(error){await finishLoginResponse(startedAt);throw error;}
      const key=validLogin(input.login)?input.login.toLowerCase():"<invalid>",remote=peer(req),genericFailure="نام کاربری یا رمز عبور نادرست است.";
      const u=validLogin(input.login)?db.employees.find(e=>e.login===key&&e.active===true&&e.passwordHash):null;
      if(!loginRate.check(key,remote,!!u)){
        if(loginRate.consumeLimitEvent(key,remote,!!u))authEventLog.append({kind:"login_rate_limited",account:key,peer:remote});
        await finishLoginResponse(startedAt);
        fail(429,genericFailure,"LOGIN_RATE_LIMIT");
      }
      const validInput=validPassword(input.password)&&validLogin(input.login);
      const passwordCandidate=validPassword(input.password)?input.password:"invalid-login-password";
      let passwordOk=false;
      try{passwordOk=await passwordMatches(passwordCandidate,u?.passwordHash||DUMMY_LOGIN_HASH);}catch{passwordOk=false;}
      if(!validInput||!u||!passwordOk){
        loginRate.failure(key,remote,!!u);
        authEventLog.append({kind:"login_failed",account:key,peer:remote});
        await finishLoginResponse(startedAt);
        fail(401,genericFailure,"UNAUTHENTICATED");
      }
      loginRate.success(key);
      const session=newSession(u,req,res);
      await finishLoginResponse(startedAt);
      return json(res,200,session);
    }
    if(url.pathname==="/api/recovery/reset"&&req.method==="POST"){const input=await readBody(req,4096);return json(res,200,await writeTransaction(()=>resetRecoveredPassword(req,input)));}
    const {u,s}=auth(req);
    if(!["GET","HEAD"].includes(req.method))csrf(req,s);
    if(parts[1]==="work-orders"){
      if(url.pathname==="/api/work-orders/bootstrap"&&req.method==="GET")return json(res,200,workOrders.bootstrap(u));
      if(parts.length===2&&req.method==="GET")return json(res,200,workOrders.list(u));
      if(parts.length===2&&req.method==="POST"){
        const input=await readBody(req,262144);return json(res,201,await authenticatedWrite(req,current=>workOrders.create(current,input)));
      }
      if(parts.length===3&&req.method==="GET")return json(res,200,workOrders.get(u,parts[2]));
      if(parts.length===3&&req.method==="PATCH"){
        const input=await readBody(req,65536);return json(res,200,await authenticatedWrite(req,current=>workOrders.edit(current,parts[2],input)));
      }
      if(parts.length===3&&req.method==="DELETE"){
        const input=await readBody(req,2048);return json(res,200,await authenticatedWrite(req,current=>workOrders.remove(current,parts[2],input)));
      }
      if(parts.length===4&&parts[3]==="seen"&&req.method==="POST"){
        const input=await readBody(req,2048);return json(res,200,await authenticatedWrite(req,current=>workOrders.seen(current,parts[2],input)));
      }
      if(parts.length===4&&parts[3]==="report"&&req.method==="POST"){
        const input=await readBody(req,524288);return json(res,200,await authenticatedWrite(req,current=>workOrders.report(current,parts[2],input)));
      }
      fail(404,"مسیر دستور کار یافت نشد.");
    }
    if(parts[1]==="chat"){
      if(url.pathname==="/api/chat/events"&&req.method==="GET"){chat.subscribe(u,cookieToken(req),req,res);return;}
      if(url.pathname==="/api/chat/bootstrap"&&req.method==="GET")return json(res,200,chat.bootstrap(u));
      if(url.pathname==="/api/chat/directory"&&req.method==="GET")return json(res,200,chat.directory(u,url.searchParams));
      if(url.pathname==="/api/chat/settings"&&req.method==="GET")return json(res,200,chat.settings(u));
      if(url.pathname==="/api/chat/settings"&&req.method==="PATCH"){
        const input=await readBody(req,65536);return json(res,200,await authenticatedWrite(req,current=>chat.updateSettings(current,input)));
      }
      if(url.pathname==="/api/chat/presence"&&req.method==="POST"){
        const input=await readBody(req,2048);
        return json(res,200,input.status===undefined?chat.heartbeat(u,input,cookieToken(req)):await authenticatedWrite(req,current=>chat.heartbeat(current,input,cookieToken(req))));
      }
      if(parts[2]==="messages"&&parts.length===4){
        if(req.method==="PATCH"){
          const input=await readBody(req,32768);return json(res,200,await authenticatedWrite(req,current=>chat.editMessage(current,parts[3],input)));
        }
        if(req.method==="DELETE")return json(res,200,await authenticatedWrite(req,current=>chat.deleteMessage(current,parts[3])));
      }
      if(parts[2]==="conversations"&&parts.length===5){
        const peerId=parts[3];
        if(parts[4]==="messages"&&req.method==="GET")return json(res,200,chat.messages(u,peerId,url.searchParams));
        if(parts[4]==="messages"&&req.method==="POST"){
          const input=await readBody(req,32768);return json(res,201,await authenticatedWrite(req,current=>chat.send(current,peerId,input)));
        }
        if(parts[4]==="read"&&req.method==="POST"){
          const input=await readBody(req,2048);return json(res,200,await authenticatedWrite(req,current=>chat.markRead(current,peerId,input)));
        }
        if(parts[4]==="attachments"&&req.method==="POST"){
          let staged;try{
            let uploadName=req.headers["x-chat-file-name"];try{if(typeof uploadName==="string")uploadName=decodeURIComponent(uploadName);}catch{uploadName="";}
            staged=await chat.stageUpload(req,u,peerId,{name:uploadName,mime:req.headers["x-chat-file-mime"]||req.headers["content-type"],kind:req.headers["x-chat-file-kind"]||"file"});
            const result=await authenticatedWrite(req,current=>chat.commitUpload(current,staged));return json(res,201,result);
          }catch(error){if(staged)chat.discardUpload(staged);throw error;}
        }
      }
      if(url.pathname==="/api/chat/attachments"&&req.method==="GET")return json(res,200,chat.adminAttachments(u,url.searchParams));
      if(url.pathname==="/api/chat/attachments/purge"&&req.method==="POST"){
        const input=await readBody(req,65536);return json(res,200,await authenticatedWrite(req,current=>chat.adminPurgeAttachments(current,input)));
      }
      if(parts[2]==="attachments"&&parts.length===4&&req.method==="DELETE")return json(res,200,await authenticatedWrite(req,current=>chat.adminDeleteAttachment(current,parts[3])));
      if(parts[2]==="attachments"&&parts.length===5&&parts[4]==="download"&&["GET","HEAD"].includes(req.method)){
        const file=chat.downloadMeta(u,parts[3]),inline=file.kind==="VOICE"||file.kind==="audio";
        res.setHeader("Content-Security-Policy","default-src 'none'; sandbox");
        return streamBinaryFile(req,res,file.path,200,{"Content-Type":inline?file.mime:"application/octet-stream","Content-Length":file.size,"Content-Disposition":`${inline?'inline':'attachment'}; filename="chat-file"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g,'%27')}`});
      }
      fail(404,"مسیر گفت‌وگو یافت نشد.");
    }
    if(designReview.isReadRoute(url)&&req.method==='GET')return json(res,200,await designReview.read(u,url));
    if(designReview.isWriteRoute(req.method,parts)){const input=await readBody(req,16384);return json(res,req.method==='POST'?201:200,await authenticatedWrite(req,current=>designReview.write(current,req.method,parts,input)));}
    if(url.pathname==="/api/admin/shortcut"&&req.method==="GET"){
      assert(isOwner(u),"فقط مدیر دفتر می‌تواند میانبر برنامه را بسازد.",403);
      const address=server.address(),port=address&&typeof address==="object"?address.port:null,addresses=localNetworkAddresses(port);
      return json(res,200,{available:addresses.length>0,bind:BIND,port,addresses:addresses.map(item=>({address:item.address,interfaceName:item.interfaceName})),reason:BIND!=="lan"?"دسترسی شبکه محلی هنگام نصب فعال نشده است.":addresses.length?"":"نشانی شبکه خصوصی پیدا نشد."});
    }
    if(url.pathname==="/api/admin/shortcut/download"&&req.method==="GET"){
      assert(isOwner(u),"فقط مدیر دفتر می‌تواند میانبر برنامه را بسازد.",403);assert(BIND==="lan","برای ساخت میانبر قابل ارسال، دسترسی شبکه محلی باید در نصب فعال باشد.",409);
      const address=server.address(),port=address&&typeof address==="object"?address.port:null,selected=url.searchParams.get("address"),addresses=localNetworkAddresses(port);
      assert(addresses.some(item=>item.address===selected),"نشانی باید از فهرست شبکه‌های محلی شناسایی‌شده انتخاب شود.");
      const bytes=shortcutArchive(selected,port);
      res.writeHead(200,{"Content-Type":"application/zip","Content-Length":bytes.length,"Content-Disposition":'attachment; filename="Office-Workspace.zip"',"X-Content-Type-Options":"nosniff"});return res.end(bytes);
    }
    if(url.pathname==="/api/admin/shortcut"&&req.method==="POST"){
      assert(isOwner(u),"فقط مدیر دفتر می‌تواند میانبر برنامه را بسازد.",403);
      assert(BIND==="lan","برای ساخت میانبر قابل ارسال، دسترسی شبکه محلی باید در نصب فعال باشد.",409);
      const input=await readBody(req,4096),address=server.address(),port=address&&typeof address==="object"?address.port:null,addresses=localNetworkAddresses(port);
      assert(addresses.some(item=>item.address===input.address),"نشانی باید از فهرست شبکه‌های محلی شناسایی‌شده انتخاب شود.");
      const bytes=shortcutArchive(input.address,port);
      res.writeHead(200,{"Content-Type":"application/zip","Content-Length":bytes.length,"Content-Disposition":'attachment; filename="Office-Workspace.zip"',"X-Content-Type-Options":"nosniff"});return res.end(bytes);
    }
    if(parts[1]==="operations"){
      if(req.method==="GET")return json(res,200,operations.read(u,parts,url));
      const input=await readBody(req,64*1024);return json(res,req.method==="POST"?201:200,await authenticatedWrite(req,current=>operations.write(current,req.method,parts,input)));
    }
    if(url.pathname==="/api/reliability/status"&&req.method==="GET")return json(res,200,reliability.status(u));
    if(url.pathname==="/api/backups"&&req.method==="GET")return json(res,200,reliability.backupList(u));
    if(url.pathname==="/api/backups"&&req.method==="POST"){const input=await readBody(req,4096);return json(res,201,await authenticatedWrite(req,current=>reliability.createBackup(req,current,input)));}
    if(parts[1]==="backups"&&parts.length===4&&parts[3]==="download"&&req.method==="GET"){const backupFile=reliability.downloadInfo(u,parts[2]);return streamBinaryFile(req,res,backupFile.path,200,{"Content-Type":"application/octet-stream","Content-Length":backupFile.size,"Content-Disposition":`attachment; filename="${backupFile.name}"`});}
    if(["/api/backups/verify","/api/backups/restore"].includes(url.pathname)&&req.method==="POST"){const input=await readBody(req,Math.ceil(reliability.MAX_ARCHIVE*4/3)+16384);return json(res,200,await authenticatedWrite(req,current=>url.pathname.endsWith("/verify")?reliability.verifyBackup(req,current,input):reliability.restoreBackup(req,current,input)));}
    if(url.pathname==="/api/trash"&&req.method==="GET")return json(res,200,reliability.trashList(u));
    if(parts[1]==="trash"&&parts.length===4&&parts[3]==="restore"&&req.method==="POST"){const input=await readBody(req,4096);return json(res,200,await authenticatedWrite(req,current=>reliability.restoreTrash(current,parts[2],input)));}
    if(parts[1]==="trash"&&parts.length===3&&req.method==="DELETE"){const input=await readBody(req,4096);return json(res,200,await authenticatedWrite(req,current=>reliability.permanentlyDeleteTrash(current,parts[2],input)));}
    if(url.pathname==="/api/finance/ledger"&&req.method==="GET")return json(res,200,reliability.ledger(u,url.searchParams.get("projectId")));
    if(url.pathname==="/api/finance/periods"&&req.method==="GET")return json(res,200,reliability.periodList(u));
    if(url.pathname==="/api/finance/periods"&&req.method==="POST"){const input=await readBody(req,4096);return json(res,201,await authenticatedWrite(req,current=>reliability.closePeriod(current,input)));}
    if(parts[1]==="finance"&&parts[2]==="periods"&&parts.length===5&&parts[4]==="reopen"&&req.method==="POST"){const input=await readBody(req,4096);return json(res,200,await authenticatedWrite(req,current=>reliability.reopenPeriod(current,parts[3],input)));}
    if(parts[1]==="files"&&parts.length===4&&parts[3]==="revisions"&&req.method==="GET")return json(res,200,documentVersions.history(parts[2],u));
    if(parts[1]==="files"&&parts.length===4&&parts[3]==="revisions"&&req.method==="POST"){const input=await readBody(req),created=[];let result;try{result=await authenticatedWrite(req,current=>documentVersions.newRevision(parts[2],input,current,created));}catch(error){for(const fid of created)try{fs.unlinkSync(path.join(fileDir,fid+".bin"));}catch{}throw error;}return json(res,201,result);}
    if(parts[1]==="files"&&parts.length===4&&parts[3]==="review"&&req.method==="PATCH"){const input=await readBody(req,4096);return json(res,200,await authenticatedWrite(req,current=>{const file=requireRef("files",parts[2]);reliability.guardFile(file);return documentVersions.review(parts[2],input,current);}));}
    if(parts[1]==="files"&&parts.length===4&&parts[3]==="access"&&req.method==="PATCH"){const input=await readBody(req,16384);return json(res,200,await authenticatedWrite(req,current=>setFileAccess(parts[2],input,current)));}
    if(parts[1]==="employees"&&parts.length===4&&parts[3]==="photo"&&req.method==="GET"){
      assert(dataFor(u).employees.some(e=>e.id===parts[2])||(chat.bootstrap(u).available&&chat.directory(u,new URLSearchParams()).employees.some(e=>e.id===parts[2])),"به تصویر این کارمند دسترسی ندارید.",403);
      const person=db.employees.find(e=>e.id===parts[2]),file=person&&db.files.find(f=>f.id===person.photoFileId&&f.scope==="PROFILE"&&f.ownerId===person.id);assert(file&&/^[a-f0-9-]{36}$/.test(file.id),"تصویر پروفایل یافت نشد.",404);const filename=path.join(fileDir,file.id+".bin");assert(fs.existsSync(filename),"تصویر روی دیسک موجود نیست.",404);const disk=fileSecurity.inspectDiskFile(filename);assert(disk,"فایل نگهداری‌شده روی دیسک معتبر نیست.",409);assert(validRaster(disk.header,file.mime,disk.size),"تصویر معتبر نیست.",415);return streamBinaryFile(req,res,filename,200,{"Content-Type":file.mime,"Content-Length":disk.size});
    }
    if(url.pathname==="/api/account/profile"&&req.method==="GET")return json(res,200,profileFor(u));
    if(url.pathname==="/api/account/profile"&&req.method==="PATCH"){const input=await readBody(req,16384);return json(res,200,await authenticatedWrite(req,current=>updateProfile(current,input)));}
    if(url.pathname==="/api/account/profile/photo"&&req.method==="GET"){
      const file=db.files.find(f=>f.id===u.photoFileId&&f.scope==="PROFILE"&&f.ownerId===u.id);assert(file&&/^[a-f0-9-]{36}$/.test(file.id),"تصویر پروفایل یافت نشد.",404);const filename=path.join(fileDir,file.id+".bin");assert(fs.existsSync(filename),"تصویر روی دیسک موجود نیست.",404);const disk=fileSecurity.inspectDiskFile(filename);assert(disk,"فایل نگهداری‌شده روی دیسک معتبر نیست.",409);fileSecurity.validateFileHeader(file,disk.header,disk.size,assert);assert(validRaster(disk.header,file.mime,disk.size),"تصویر معتبر نیست.",415);return streamBinaryFile(req,res,filename,200,{"Content-Type":file.mime,"Content-Length":disk.size});
    }
    if(url.pathname==="/api/account/profile/photo"&&["POST","DELETE"].includes(req.method)){
      const input=await readBody(req,8*1024*1024),stages=[],created=[];let result;
      try{result=await authenticatedWrite(req,current=>{versionMatches(input,current);return req.method==="POST"?updatePhoto(current,input,stages,created):removePhoto(current,stages);});}
      catch(error){restoreStages(stages);for(const filename of created)try{fs.unlinkSync(filename);}catch{}throw error;}
      const pendingCleanup=cleanupStages(stages);return json(res,pendingCleanup?202:200,result);
    }
    if(url.pathname==="/api/account/security"&&req.method==="GET")return json(res,200,accountStatus(u));
    const securityWrites={"/api/account/recovery-codes":generateUserCodes,"/api/account/password":updateOwnPassword,"/api/account/emergency-key":generateEmergencyKey,"/api/account/reset-tokens":issueTemporaryCode};
    if(Object.hasOwn(securityWrites,url.pathname)&&req.method==="POST"){const input=await readBody(req,4096);return json(res,200,await authenticatedWrite(req,current=>securityWrites[url.pathname](req,current,input)));}
    if(url.pathname==="/api/logout"&&req.method==="POST") {chat.disconnectSession(cookieToken(req));sessions.delete(cookieToken(req));res.setHeader("Set-Cookie",`${SESSION_COOKIE_NAME}=; ${sessionCookieAttributes(req)}; Max-Age=0`);return json(res,200,{ok:true});}
    if(url.pathname==="/api/data"&&req.method==="GET")return json(res,200,dataFor(u));
    if(url.pathname==="/api/office"&&req.method==="PATCH") {const input=await readBody(req,Math.ceil(fileSecurity.MAX_MOTION_FILE_BYTES*4/3)+1024*1024);return json(res,200,await authenticatedWrite(req,current=>validateOffice(input,current)));}
    if(url.pathname==="/api/projects-bundle"&&req.method==="POST") {
      const input=await readBody(req);const result=await authenticatedWrite(req,async u=>{
        assert(isOwner(u),"ایجاد پروژه فقط در اختیار مدیر دفتر است.",403);assert(Array.isArray(input.tasks)&&input.tasks.length<=300,"فهرست وظایف معتبر نیست.");
        let project=await changeRecord("projects",input.project,u);const keys=new Map();const created=[];let sourceAccount;
        if(input.sourceAccount){assert(canFinance(u),"ساخت حساب مبدأ به دسترسی مالی نیاز دارد.",403);sourceAccount=await changeRecord("bankAccounts",{...input.sourceAccount,kind:"SOURCE",projectId:project.id},u);const stored=find("projects",project.id),before={...stored};stored.sourceAccountId=sourceAccount.id;audit(u,"update","projects",stored.id,before,stored);project=publicRecord("projects",stored,u);}
        for(const entry of input.tasks) {assert(!entry.clientKey||!keys.has(entry.clientKey),"کلید وظیفه تکراری است.");const clean={...entry,projectId:project.id};delete clean.predecessorId;if(entry.predecessorKey){assert(keys.has(entry.predecessorKey),"پیش‌نیاز باید قبلاً در فهرست تعریف شده باشد.");clean.predecessorId=keys.get(entry.predecessorKey);}const t=await changeRecord("tasks",clean,u);created.push(t);if(entry.clientKey)keys.set(entry.clientKey,t.id);}
        return {project,tasks:created,...(sourceAccount?{sourceAccount}:{})};
      });return json(res,201,result);
    }
    if(parts[1]==="files"&&parts.length===4&&["download","preview"].includes(parts[3])&&req.method==="GET") {
      const f=find("files",parts[2]);assert(f,"فایل یافت نشد.",404);assert(fileAllowed(u,f),"به این سند دسترسی ندارید.",403);
      assert(/^[a-f0-9-]{36}$/.test(f.id),"شناسه فایل معتبر نیست.",415);const filename=path.join(fileDir,f.id+".bin");assert(fs.existsSync(filename),"فایل روی دیسک موجود نیست.",404);const disk=fileSecurity.inspectDiskFile(filename);assert(disk,"فایل نگهداری‌شده روی دیسک معتبر نیست.",409);fileSecurity.validateFileHeader(f,disk.header,disk.size,assert);
      const inline=parts[3]==="preview";if(inline){assert(["application/pdf","image/png","image/jpeg","image/webp","text/plain"].includes(f.mime),"پیش‌نمایش فقط برای PDF، تصویر یا متن موجود است.",415);res.setHeader("X-Frame-Options","SAMEORIGIN");res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-same-origin");}return streamBinaryFile(req,res,filename,200,{"Content-Type":f.mime==="text/plain"?"text/plain; charset=utf-8":f.mime,"Content-Length":disk.size,"Content-Disposition":`${inline?"inline":"attachment"}; filename="download${path.extname(f.name)}"; filename*=UTF-8''${encodeURIComponent(f.name)}`});
    }
    if(parts[1]==="files"&&parts.length===2&&req.method==="POST") {
      const input=await readBody(req);let uploaded;
      try {await authenticatedWrite(req,u=>{uploaded=upload(input,u);return uploaded;});return json(res,201,uploaded);}catch(e){if(uploaded)try{fs.unlinkSync(path.join(fileDir,uploaded.id+".bin"));}catch{}throw e;}
    }
    if(parts[1]==="files"&&parts.length===3&&req.method==="DELETE"){
      const input=await readBody(req),staged={};let result;
      try{result=await authenticatedWrite(req,u=>deleteFileRecord(input,u,parts[2],staged));}
      catch(error){if(staged.path&&fs.existsSync(staged.path)&&!fs.existsSync(staged.original))fs.renameSync(staged.path,staged.original);throw error;}
      const pendingCleanup=cleanupStages(staged.path?[staged]:[]);
      return json(res,pendingCleanup?202:200,{...result,pendingCleanup});
    }
    if(parts[1]==="files"&&req.method==="GET"&&parts.length<=3){const rows=dataFor(u).files;if(parts.length===2)return json(res,200,rows);const file=rows.find(f=>f.id===parts[2]);assert(file,"سند یافت نشد.",404);return json(res,200,file);}
    const c=parts[1];assert(collections.includes(c)&&c!=="files","مسیر یافت نشد.",404);
    if(financial.has(c))assert(canFinance(u),"دسترسی امور مالی لازم است.",403);
    if(c==="bankAccounts"&&parts.length===3&&req.method==="DELETE"){const input=await readBody(req);return json(res,200,await authenticatedWrite(req,u=>deleteAccountRecord(input,u,parts[2])));}
    if(parts.length===3&&req.method==="DELETE"){
      const input=await readBody(req),stages=[];let result;
      try{result=await authenticatedWrite(req,current=>deleteEntity(c,parts[2],input,current,stages));}catch(error){restoreStages(stages);throw error;}
      const pendingCleanup=cleanupStages(stages);return json(res,pendingCleanup?202:200,{...result,pendingCleanup});
    }
    if(req.method==="GET") {const rows=dataFor(u)[c]||[];if(parts.length===2)return json(res,200,rows);if(parts.length===3){const r=rows.find(x=>x.id===parts[2]);assert(r,"رکورد یافت نشد.",404);return json(res,200,r);}}
    if(req.method==="POST"&&parts.length===2) {const input=await readBody(req);return json(res,201,await authenticatedWrite(req,u=>changeRecord(c,input,u)));}
    if(req.method==="PATCH"&&parts.length===3) {const input=await readBody(req);return json(res,200,await authenticatedWrite(req,u=>{const old=find(c,parts[2]);assert(old,"رکورد یافت نشد.",404);return changeRecord(c,input,u,old,cookieToken(req));}));}
    fail(405,"روش مجاز نیست.");
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:"خطای ذخیره یا سرویس؛ داده‌ها را بررسی کرده و دوباره تلاش کنید.",code:e.code||"INTERNAL"});else res.end();if(!e.status)console.error(e.stack);}
});
server.requestTimeout=30000;server.headersTimeout=15000;server.keepAliveTimeout=5000;
server.on("error",e=>{console.error(e.message);process.exitCode=1;releaseLock();});
server.listen(PORT,HOST,()=>{reliability.automatic();maintainChat();const port=server.address().port;console.log(JSON.stringify({url:`http://127.0.0.1:${port}`,bind:BIND,lanUrls:BIND==="lan"?[...allowedHosts(port)].filter(h=>!h.startsWith("127.")&&!h.startsWith("localhost")&&!PUBLIC_ORIGINS.has("http://"+h)&&!PUBLIC_ORIGINS.has("https://"+h)).map(h=>`http://${h}`):[],...(PUBLIC_ORIGINS.size?{publicUrls:[...PUBLIC_ORIGINS]}:{}),pid:process.pid,dataDir,type:"local-persistent",setupRequired:!db.employees.some(e=>e.role==="OWNER"&&e.passwordHash),setupAvailable:!!(!db.security.setupCompletedAt&&db.security.setupToken?.hash&&Date.parse(db.security.setupToken.expiresAt)>Date.now())}));});
