"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {validateFile,fileRecords,storageUsage,RASTER_TYPES,MAX_FILE_BYTES,MAX_MOTION_FILE_BYTES,MAX_BACKUP_STATE_BYTES,MAX_BACKUP_RAW_BYTES}=require("./file-policy.cjs");
const MAX_ARCHIVE=96*1024*1024,MAX_PAYLOAD=128*1024*1024,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const LEDGER_COLLECTIONS=new Set(["projects","expenses","receipts","paymentStages","invoices","bankAccounts"]);
const FINANCE_FIELDS="name title description date dueDate startDate budget amount currency status settlementStatus method paymentStageId invoiceId projectId fromAccountId toAccountId reference chequeNumber chequeDate category".split(" ");
module.exports=function createReliability(ctx){
  const {getDb,setDb,dataDir,fileDir,collections,assert,id,now,audit,date,isOwner,canFinance,projectFinance,find,validateFinancialChange,validate,requireCurrentPassword,afterCommit,onRollback,sessions}=ctx;
  const backupDir=path.join(dataDir,"backups"),indexPath=path.join(backupDir,"index.json"),keyPath=path.join(backupDir,"local.key");
  fs.mkdirSync(backupDir,{recursive:true});
  const restoreJournal=path.join(dataDir,"restore-pending.json");
  if(fs.existsSync(restoreJournal)){
    const journal=JSON.parse(fs.readFileSync(restoreJournal,"utf8"));assert(journal?.version===1&&UUID.test(journal.generation)&&/^[a-f0-9]{64}$/.test(journal.stateDigest)&&Array.isArray(journal.changed)&&Array.isArray(journal.created)&&journal.changed.every(e=>UUID.test(e.id)&&UUID.test(e.token))&&journal.created.every(v=>UUID.test(v)),"گزارش بازگردانی ناتمام معتبر نیست؛ داده‌ها را دستی بررسی کنید.",500);
    const committed=getDb().reliability?.restoreGeneration===journal.generation;
    for(const e of journal.changed){const original=path.join(fileDir,e.id+".bin"),stage=original+".restore-"+e.token;if(!fs.existsSync(stage))continue;if(committed)fs.unlinkSync(stage);else{if(fs.existsSync(original))fs.unlinkSync(original);fs.renameSync(stage,original);}}
    if(!committed)for(const fid of journal.created){const filename=path.join(fileDir,fid+".bin");if(fs.existsSync(filename))fs.unlinkSync(filename);}
    fs.unlinkSync(restoreJournal);
  }
  let localKey=null,lastError="",lastAutomatic="";
  function ensure(){const db=getDb();db.reliability??={version:1,trash:[],periods:[],financialAudit:[]};assert(db.reliability.version===1&&["trash","periods","financialAudit"].every(k=>Array.isArray(db.reliability[k])),"ساختار بخش پشتیبان‌گیری معتبر نیست.",500);return db.reliability;}
  ensure();
  // A missing local key must never silently replace the key of existing archives.
  if(fs.existsSync(keyPath)){const bytes=fs.readFileSync(keyPath);if(bytes.length===32)localKey=bytes;else lastError="کلید پشتیبان محلی معتبر نیست؛ نسخه رمزدار قابل انتقال بسازید.";}
  else if(!fs.readdirSync(backupDir).some(n=>n.endsWith(".officebackup"))){localKey=crypto.randomBytes(32);fs.writeFileSync(keyPath,localKey,{flag:"wx",mode:0o600});}
  else lastError="کلید پشتیبان محلی پیدا نشد؛ برای نسخه‌های قبلی کلید اصلی لازم است.";
  function readIndex(){if(!fs.existsSync(indexPath))return[];const entries=JSON.parse(fs.readFileSync(indexPath,"utf8"));assert(Array.isArray(entries)&&entries.length<=10000,"فهرست پشتیبان خراب است.",500);return entries;}
  function writeIndex(items){const tmp=indexPath+".tmp";fs.writeFileSync(tmp,JSON.stringify(items,null,2),{mode:0o600});fs.renameSync(tmp,indexPath);}
  function owner(u){assert(isOwner(u),"این بخش فقط در دسترس مدیر دفتر است.",403);}
  function passphrase(value){assert(typeof value==="string"&&/^[\x21-\x7e]{12,256}$/.test(value),"رمز پشتیبان باید ۱۲ تا ۲۵۶ نویسه انگلیسی بدون فاصله باشد.");}
  function sha(bytes){return crypto.createHash("sha256").update(bytes).digest("hex");}
  function clean(row){return Object.fromEntries(FINANCE_FIELDS.filter(k=>Object.hasOwn(row||{},k)).map(k=>[k,row[k]]));}
  function fileAccessKey(file){const allowed=file.allowedUserIds??[];assert(Array.isArray(allowed),"افراد مجاز سند معتبر نیستند.",409);return JSON.stringify([file.visibility||"PROJECT",[...allowed].sort()]);}
  function finAudit(u,action,c,rid,before,after){if(!LEDGER_COLLECTIONS.has(c))return;const a=clean(before),b=clean(after);if(JSON.stringify(a)===JSON.stringify(b))return;ensure().financialAudit.push({id:id(),at:now(),userId:u?.id||null,actor:u?.name||"مدیر دفتر",action,collection:c,recordId:rid,projectId:after?.projectId||before?.projectId||(c==="projects"?rid:""),changes:[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(field=>({field,before:a[field]??null,after:b[field]??null}))});}
  function activePeriods(pid){return ensure().periods.filter(p=>p.status==="CLOSED"&&p.projectId===pid);}
  function closed(pid,d){return activePeriods(pid).some(p=>!d||d<=p.throughDate);}
  function guardFinance(c,record,old){
    if(!LEDGER_COLLECTIONS.has(c))return;
    if(c==="bankAccounts"){
      if(!old)return;
      for(const name of["expenses","receipts"])for(const r of getDb()[name])if(r.fromAccountId===old.id||r.toAccountId===old.id)assert(!closed(r.projectId,r.date),"حساب بانکی در دوره مالی بسته استفاده شده است؛ ابتدا دوره را باز کنید.",409);
      return;
    }
    if(c==="projects"){
      if(!old)return;
      if(record&&["budget","currency","startDate","clientId"].every(k=>JSON.stringify(record[k])===JSON.stringify(old[k])))return;
      assert(!activePeriods(old.id).length,"قرارداد این پروژه دوره مالی بسته دارد؛ ابتدا دوره را باز کنید.",409);return;
    }
    for(const row of[old,record].filter(Boolean))assert(!closed(row.projectId,row.date||row.dueDate||""),"این تاریخ در دوره مالی بسته است؛ ابتدا مدیر دفتر دوره را باز کند.",409);
  }
  function guardTaskDelete(task){for(const s of getDb().paymentStages.filter(s=>s.taskId===task.id))guardFinance("paymentStages",null,s);}
  function guardFile(file){if(file.scope==="FINANCE"){const record=file.financeType&&find(file.financeType,file.financeId);assert(!closed(file.projectId,record?.date||record?.dueDate||""),"اسناد دوره مالی بسته قابل تغییر یا حذف نیستند.",409);}}
  function captureTrash(u,c,record,removed=[]){
    const safe=structuredClone(record);if(c==="employees"){delete safe.passwordHash;delete safe.login;safe.active=false;safe.financeAccess=false;safe.projectIds=[];}
    const entry={id:id(),collection:c,recordId:record.id,name:record.name||record.title||record.reference||record.id,deletedAt:now(),deletedBy:u.name,deletedById:u.id,version:1,record:safe,removed:structuredClone(removed),links:[]};
    ensure().trash.push(entry);return entry;
  }
  function trashList(u){owner(u);return{items:ensure().trash.map(e=>({id:e.id,collection:e.collection,recordId:e.recordId,name:e.name,deletedAt:e.deletedAt,deletedBy:e.deletedBy,version:e.version,recordCount:1+e.removed.length})).reverse()};}
  function fileReferenced(fid){const db=getDb();return db.files.some(f=>f.id===fid)||ensure().trash.some(e=>(e.collection==="files"&&e.recordId===fid)||e.removed.some(r=>r.collection==="files"&&r.record.id===fid));}
  function permanentlyDeleteTrash(u,rid,input){
    owner(u);const db=getDb(),r=ensure(),entry=r.trash.find(e=>e.id===rid);assert(entry,"رکورد بازیافت یافت نشد.",404);assert(input?.version===entry.version,"فهرست بازیافت تغییر کرده است؛ دوباره بارگیری کنید.",409);
    const rows=[{collection:entry.collection,record:entry.record},...(entry.removed||[])],files=new Map();
    for(const item of rows){
      assert(collections.includes(item.collection)&&item.record&&UUID.test(item.record.id),"رکورد بازیافت معتبر نیست.",409);
      guardFinance(item.collection,null,item.record);if(item.collection==="files"){guardFile(item.record);files.set(item.record.id,item.record);}
    }
    // Remove this entry before checking references. Other live/recycled records
    // keep shared bytes, while a uniquely owned blob is staged transactionally.
    r.trash=r.trash.filter(e=>e.id!==rid);const staged=[];
    onRollback(()=>{for(const item of staged.reverse())if(fs.existsSync(item.temporary)&&!fs.existsSync(item.original))fs.renameSync(item.temporary,item.original);});
    afterCommit(()=>{for(const item of staged)try{fs.unlinkSync(item.temporary);}catch{}});
    for(const fid of files.keys()){
      if(fileReferenced(fid))continue;
      const original=path.join(fileDir,fid+".bin");if(!fs.existsSync(original))continue;
      const stat=fs.lstatSync(original);assert(stat.isFile()&&!stat.isSymbolicLink(),"فایل بازیافت روی دیسک معتبر نیست.",409);
      const temporary=original+".deleted-"+id();fs.renameSync(original,temporary);staged.push({original,temporary});
    }
    audit(u,"delete-permanent",entry.collection,entry.recordId,entry.record,null);
    return{deleted:true,id:rid,collection:entry.collection,recordId:entry.recordId,files:staged.length,version:entry.version};
  }
  function captureLink(entry,c,before,after,fields){entry.links??=[];entry.links.push({collection:c,recordId:before.id,before:structuredClone(before),afterVersion:after.version,afterFields:Object.fromEntries(fields.map(k=>[k,after[k]??null])),fields});}
  function restoreTrash(u,rid,input){
    owner(u);const db=getDb(),r=ensure(),entry=r.trash.find(e=>e.id===rid);assert(entry,"رکورد بازیافت یافت نشد.",404);assert(input.version===entry.version,"فهرست بازیافت تغییر کرده است.",409);
    const rows=[{collection:entry.collection,record:entry.record},...entry.removed];
    for(const item of rows){assert(collections.includes(item.collection),"رکورد بازیافت معتبر نیست.");assert(!db[item.collection].some(row=>row.id===item.record.id),"این رکورد قبلاً وجود دارد و بازگردانی ممکن نیست.",409);if(item.collection==="files"){const f=item.record;assert(fs.existsSync(path.join(fileDir,f.id+".bin")),"محتوای سند بازیافت موجود نیست.",409);if(f.taskId)assert(db.tasks.some(t=>t.id===f.taskId)||rows.some(r=>r.collection==="tasks"&&r.record.id===f.taskId),"ابتدا وظیفه مرتبط با این سند را از بازیافت بازگردانید.",409);if(f.financeId&&f.financeType)assert(db[f.financeType]?.some(r=>r.id===f.financeId)||rows.some(r=>r.collection===f.financeType&&r.record.id===f.financeId),"ابتدا رکورد مالی مرتبط با این سند را بازگردانید.",409);const group=f.versionGroupId||f.id,siblings=db.files.filter(x=>(x.versionGroupId||x.id)===group);assert(siblings.every(x=>["scope","projectId","taskId","meetingId","financeType","financeId"].every(k=>(x[k]||"")===(f[k]||""))),"ارتباط نسخه‌های سند تغییر کرده است؛ ابتدا وظیفه یا رکورد مالی مرتبط را بازگردانید.",409);}}
    const links=entry.links||[];
    for(const link of links){const row=db[link.collection]?.find(r=>r.id===link.recordId);assert(row&&row.version===link.afterVersion&&link.fields.every(k=>JSON.stringify(row[k]??null)===JSON.stringify(link.afterFields[k])),"رکورد مرتبط پس از حذف تغییر کرده است؛ برای جلوگیری از بازنویسی تغییرات، بازگردانی متوقف شد.",409);guardFinance(link.collection,link.before,row);if(link.collection==="files")guardFile(row);}
    const projectIds=new Set([...rows.map(x=>x.collection==="projects"?x.record.id:x.record.projectId),...links.map(x=>x.before.projectId)].filter(Boolean)),beforeFinance=new Map([...projectIds].map(pid=>[pid,ctx.financialState(pid)]));
    const restored=[];
    for(const item of rows){let row=structuredClone(item.record);row.version=(row.version||1)+1;row.updatedAt=now();delete row.deletedAt;
      if(item.collection==="employees"){delete row.passwordHash;delete row.login;row.active=false;row.financeAccess=false;row.projectIds=[];}
      if(item.collection==="files"&&["PROJECT","FINANCE"].includes(row.scope)){
        // A deleted revision must not reintroduce an old, broader policy after
        // the document's remaining revisions have been made confidential.
        const groupId=row.versionGroupId||row.id,siblings=db.files.filter(f=>(f.versionGroupId||f.id)===groupId);
        if(siblings.length){const current={visibility:siblings[0].visibility||"PROJECT",allowedUserIds:siblings[0].allowedUserIds||[]};assert(siblings.every(f=>fileAccessKey(f)===fileAccessKey(siblings[0])),"محدوده دسترسی نسخه‌های سند ناسازگار است؛ ابتدا مدیر دسترسی سند را یکسان کند.",409);Object.assign(row,structuredClone(current));}
      }
      guardFinance(item.collection,row,null);if(item.collection==="files")guardFile(row);
      db[item.collection].push(row);if(db.history[item.collection])db.history[item.collection]=db.history[item.collection].filter(h=>h.id!==row.id);
      restored.push({collection:item.collection,row});
    }
    const linked=[];for(const link of links){const current=db[link.collection].find(r=>r.id===link.recordId),before={...current};for(const k of link.fields){if(Object.hasOwn(link.before,k))current[k]=structuredClone(link.before[k]);else delete current[k];}current.version++;current.updatedAt=now();linked.push({collection:link.collection,before,row:current});}
    for(const item of [...restored,...linked])if(!["employees","files"].includes(item.collection))validate(item.collection,item.row,item.row,u);
    for(const pid of projectIds){const before=beforeFinance.get(pid),after=ctx.financialState(pid),excess=s=>s&&s.allocated>s.obligation?s.allocated-s.obligation:0n;assert(excess(after)<=excess(before),"بازگردانی باعث افزایش دریافت‌ها و تعهد مراحل بیش از بدهی پروژه می‌شود.",409);}
    for(const item of restored)audit(u,"restore",item.collection,item.row.id,null,item.row);for(const item of linked)audit(u,"update",item.collection,item.row.id,item.before,item.row);
    r.trash=r.trash.filter(e=>e.id!==rid);return{restored:true,id:rid,collection:entry.collection,recordId:entry.recordId,records:rows.length,employeeLoginDisabled:entry.collection==="employees"};
  }
  function collectFiles(state){return [...new Map(fileRecords(state).map(f=>[f.id,f])).values()];}
  function makePayload(){const state=structuredClone(getDb()),files=[];let total=Buffer.byteLength(JSON.stringify(state));assert(total<=MAX_BACKUP_STATE_BYTES,"حجم اطلاعات برای پشتیبان محلی بیش از حد است.",413);for(const file of collectFiles(state)){assert(UUID.test(file.id),"شناسه سند پشتیبان معتبر نیست.");const filename=path.join(fileDir,file.id+".bin");assert(fs.existsSync(filename),"یک سند روی دیسک موجود نیست؛ پشتیبان ناقص ساخته نشد.",409);const bytes=fs.readFileSync(filename);total+=bytes.length;assert(total<=MAX_BACKUP_RAW_BYTES,"حجم پشتیبان این نسخه محلی بیش از ۸۰ مگابایت است.",413);files.push({id:file.id,size:bytes.length,sha256:sha(bytes),base64:bytes.toString("base64")});}return{format:"office-workspace-payload",version:1,createdAt:now(),officeId:state.security.officeId,state,files};}
  function deriveKey(phrase,salt){return new Promise((resolve,reject)=>crypto.scrypt(phrase,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(key)));}
  async function encode(payload,phrase){const portable=phrase!==undefined;if(portable)passphrase(phrase);assert(portable||localKey,"کلید پشتیبان محلی موجود نیست؛ رمز قابل انتقال وارد کنید.",409);const salt=portable?crypto.randomBytes(16):Buffer.alloc(0),iv=crypto.randomBytes(12),key=portable?await deriveKey(phrase,salt):localKey;const cipher=crypto.createCipheriv("aes-256-gcm",key,iv);const data=Buffer.concat([cipher.update(zlib.gzipSync(Buffer.from(JSON.stringify(payload)))),cipher.final()]);return Buffer.from(JSON.stringify({format:"office-workspace-encrypted",version:1,algorithm:"aes-256-gcm",kdf:portable?"scrypt":"local-key",salt:salt.toString("base64"),iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")}));}
  function base64(value,max){assert(typeof value==="string"&&value.length<=Math.ceil(max*4/3)+4&&value.length%4===0&&/^[A-Za-z0-9+/]*={0,2}$/.test(value),"داده پشتیبان معتبر نیست.");return Buffer.from(value,"base64");}
  function validatePayload(payload){
    assert(payload?.format==="office-workspace-payload"&&payload.version===1&&payload.state&&Array.isArray(payload.files),"ساختار پشتیبان پشتیبانی نمی‌شود.");const s=payload.state;
    assert(s.schemaVersion===1&&s.office&&collections.every(c=>Array.isArray(s[c])&&s[c].length<=25000)&&Array.isArray(s.audit),"اطلاعات پشتیبان ناقص است.");
    assert(s.security?.version===1&&(/^[a-f0-9]{32}$/.test(s.security.officeId)||UUID.test(s.security.officeId))&&s.security.officeId===payload.officeId&&s.security.users&&typeof s.security.users==="object"&&!Array.isArray(s.security.users),"اطلاعات امنیتی پشتیبان معتبر نیست.");
    assert(s.history&&["projects","clients","employees"].every(c=>Array.isArray(s.history[c])),"سوابق پشتیبان معتبر نیست.");
    assert(s.reliability?.version===1&&["trash","periods","financialAudit"].every(k=>Array.isArray(s.reliability[k])),"سوابق بازیافت پشتیبان معتبر نیست.");
    for(const c of collections){const seen=new Set();for(const r of s[c]){assert(r&&UUID.test(r.id)&&!seen.has(r.id)&&Number.isInteger(r.version)&&r.version>=1,"شناسه یا نسخه رکورد پشتیبان معتبر نیست.");seen.add(r.id);}}
    const iso=value=>typeof value==="string"&&!Number.isNaN(Date.parse(value));
    const enumValue=(v,values)=>values.includes(v);
    for(const c of["projects","clients","employees"]){const seen=new Set(s[c].map(r=>r.id));for(const r of s.history[c]){assert(r&&UUID.test(r.id)&&!seen.has(r.id)&&iso(r.deletedAt)&&Number.isInteger(r.version)&&r.version>=1,"شناسه یا تاریخ سوابق پشتیبان معتبر نیست.");seen.add(r.id);}}
    assert(typeof s.office.name==="string"&&s.office.name.length<=160&&["fa","en"].includes(s.office.defaultLanguage)&&["IRR","EUR","USD"].includes(s.office.currency)&&["persian","gregory"].includes(s.office.calendar)&&Number.isFinite(s.office.workdayHours)&&s.office.workdayHours>=1&&s.office.workdayHours<=24&&Array.isArray(s.office.workdays)&&s.office.workdays.length>0&&s.office.workdays.every(d=>Number.isInteger(d)&&d>=0&&d<=6),"تنظیمات دفتر پشتیبان معتبر نیست.");
    try{new Intl.DateTimeFormat("en",{timeZone:s.office.timezone}).format();}catch{assert(false,"منطقه زمانی پشتیبان معتبر نیست.");}
    const logins=new Set();for(const e of s.employees){assert(typeof e.name==="string"&&e.name.trim()&&enumValue(e.role,["OWNER","PM","ARCHITECT","DRAFTER","ENGINEER","SUPERVISOR","FINANCE","ADMIN","MEMBER"])&&typeof e.active==="boolean"&&typeof e.financeAccess==="boolean"&&Number.isFinite(e.capacityHours)&&e.capacityHours>=1&&e.capacityHours<=24,"مشخصات کارمند پشتیبان معتبر نیست.");if(e.login){assert(typeof e.login==="string"&&/^[a-zA-Z0-9@._-]{3,100}$/.test(e.login)&&!logins.has(e.login.toLowerCase())&&typeof e.passwordHash==="string"&&/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(e.passwordHash),"اطلاعات ورود پشتیبان معتبر نیست.");logins.add(e.login.toLowerCase());}else assert(!e.passwordHash,"رمز بدون نام کاربری در پشتیبان مجاز نیست.");}
    assert(s.employees.filter(e=>e.active===true&&e.role==="OWNER"&&e.passwordHash&&e.login).length===1,"پشتیبان باید دقیقاً یک مدیر دفتر فعال داشته باشد.");
    for(const [uid,security]of Object.entries(s.security.users)){assert(UUID.test(uid)&&s.employees.some(e=>e.id===uid)&&security&&Array.isArray(security.recoveryCodes)&&security.recoveryCodes.length<=100&&security.recoveryCodes.every(c=>c&&/^[a-f0-9]{32}$/.test(c.salt)&&/^[a-f0-9]{64}$/.test(c.hash)),"کدهای بازیابی پشتیبان معتبر نیست.");if(security.temporaryReset)assert(/^[a-f0-9]{32}$/.test(security.temporaryReset.salt)&&/^[a-f0-9]{64}$/.test(security.temporaryReset.hash),"کد موقت پشتیبان معتبر نیست.");}
    if(s.security.emergencyKey)assert(/^[a-f0-9]{32}$/.test(s.security.emergencyKey.salt)&&/^[a-f0-9]{64}$/.test(s.security.emergencyKey.hash),"کلید اضطراری پشتیبان معتبر نیست.");
    const clientIds=new Set([...s.clients,...s.history.clients].map(c=>c.id)),employeeIds=new Set([...s.employees,...s.history.employees].map(e=>e.id));
    for(const p of[...s.projects,...s.history.projects]){assert(clientIds.has(p.clientId)&&employeeIds.has(p.managerId)&&typeof p.name==="string"&&["IRR","EUR","USD"].includes(p.currency)&&/^(0|[1-9]\d{0,17})(?:\.0{1,2})?$/.test(p.budget||"0")&&["ACTIVE","ON_HOLD","COMPLETED"].includes(p.status),"مشخصات پروژه پشتیبان معتبر نیست.");date(p.startDate,true);date(p.dueDate,true);assert(p.dueDate>=p.startDate,"مهلت پروژه پشتیبان معتبر نیست.");}
    for(const c of s.clients)assert(typeof c.name==="string"&&["PERSON","COMPANY"].includes(c.type),"مشخصات مشتری پشتیبان معتبر نیست.");
    for(const c of collections)for(const r of s[c])for(const key of["date","startDate","dueDate","chequeDate"])if(r[key])date(r[key],true);
    for(const t of s.tasks)assert(typeof t.title==="string"&&t.title.trim()&&["TODO","IN_PROGRESS","IN_REVIEW","DONE"].includes(t.status)&&Number.isInteger(t.durationDays)&&t.durationDays>=1&&t.durationDays<=3650&&employeeIds.has(t.assigneeId),"وظیفه پشتیبان معتبر نیست.");
    for(const t of s.tasks){const visited=new Set([t.id]);let cursor=t;while(cursor.predecessorId){const next=s.tasks.find(x=>x.id===cursor.predecessorId);assert(next&&next.projectId===t.projectId&&!visited.has(next.id),"وابستگی وظایف پشتیبان معتبر نیست.");visited.add(next.id);cursor=next;}}
    for(const m of s.meetings)assert(typeof m.title==="string"&&["PLANNED","HELD","CANCELLED"].includes(m.status)&&Array.isArray(m.participantIds)&&m.participantIds.every(e=>employeeIds.has(e))&&/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(m.endTime)&&m.endTime>m.time,"جلسه پشتیبان معتبر نیست.");
    for(const t of s.timeEntries)assert(employeeIds.has(t.employeeId)&&s.tasks.some(x=>x.id===t.taskId&&x.projectId===t.projectId)&&Number.isFinite(t.hours)&&t.hours>0&&t.hours<=24,"زمان کار پشتیبان معتبر نیست.");
    const projectIds=new Set([...s.projects,...s.history.projects].map(p=>p.id));for(const e of s.employees)if(e.projectIds!==undefined)assert(Array.isArray(e.projectIds)&&e.projectIds.length<=25000&&new Set(e.projectIds).size===e.projectIds.length&&e.projectIds.every(pid=>typeof pid==="string"&&projectIds.has(pid)),"پروژه‌های مجاز کارمند در پشتیبان معتبر نیستند.");for(const m of s.meetings)assert(m.visibility===undefined||["PROJECT","PARTICIPANTS"].includes(m.visibility),"محدوده جلسه در پشتیبان معتبر نیست.");for(const c of["tasks","timeEntries","meetings","receipts","expenses","paymentStages","invoices"])for(const r of s[c])assert(projectIds.has(r.projectId),"پشتیبان دارای ارجاع پروژه نامعتبر است.");
    for(const c of["receipts","expenses","paymentStages"])for(const r of s[c])assert(typeof r.amount==="string"&&/^(0|[1-9]\d{0,17})(\.\d{1,2})?$/.test(r.amount),"مبلغ پشتیبان معتبر نیست.");
    for(const r of s.receipts)assert(["CASH","TRANSFER","CARD","CHEQUE"].includes(r.method)&&["PENDING","CLEARED","CANCELLED"].includes(r.settlementStatus)&&s.projects.concat(s.history.projects).some(p=>p.id===r.projectId&&p.currency===r.currency),"دریافت پشتیبان معتبر نیست.");
    for(const r of s.paymentStages)assert(["PLANNED","DUE","PAID"].includes(r.status),"مرحله پرداخت پشتیبان معتبر نیست.");
    for(const e of s.reliability.trash)assert(e&&UUID.test(e.id)&&collections.includes(e.collection)&&UUID.test(e.recordId)&&e.record?.id===e.recordId&&Array.isArray(e.removed)&&e.removed.every(r=>collections.includes(r.collection)&&UUID.test(r.record?.id)),"بازیافت پشتیبان معتبر نیست.");
    for(const p of s.reliability.periods){assert(p&&UUID.test(p.id)&&["CLOSED","REOPENED"].includes(p.status)&&projectIds.has(p.projectId)&&Number.isInteger(p.version)&&p.version>=1,"دوره مالی پشتیبان معتبر نیست.");date(p.throughDate,true);}
    const groups=new Map();for(const f of s.files){assert(["PROJECT","FINANCE","BRAND","PROFILE","MOTION"].includes(f.scope)&&typeof f.name==="string"&&f.name.length<=240&&!/[\x00-\x1f\\/]/.test(f.name)&&Number.isInteger(f.size)&&f.size>0&&f.size<=(f.scope==="MOTION"?MAX_MOTION_FILE_BYTES:MAX_FILE_BYTES)&&typeof f.mime==="string","مشخصات فایل پشتیبان معتبر نیست.");if(["PROJECT","FINANCE"].includes(f.scope)){assert(projectIds.has(f.projectId),"پروژه سند پشتیبان معتبر نیست.");const visibility=f.visibility||"PROJECT",allowed=f.allowedUserIds||[];assert(["PROJECT","MANAGERS","SELECTED"].includes(visibility)&&Array.isArray(allowed)&&allowed.length<=100&&new Set(allowed).size===allowed.length&&allowed.every(uid=>typeof uid==="string"&&employeeIds.has(uid))&&(visibility!=="SELECTED"||allowed.length>0)&&(visibility==="SELECTED"||allowed.length===0),"محدوده دسترسی سند در پشتیبان معتبر نیست.");}if(f.versionGroupId){assert(UUID.test(f.versionGroupId)&&Number.isSafeInteger(f.revisionNumber)&&f.revisionNumber>0&&["DRAFT","APPROVED","REJECTED"].includes(f.reviewStatus),"نسخه سند پشتیبان معتبر نیست.");const group=groups.get(f.versionGroupId)||[];assert(!group.some(r=>r.revisionNumber===f.revisionNumber)&&group.every(r=>["scope","projectId","taskId","meetingId","financeType","financeId"].every(k=>(r[k]||"")===(f[k]||""))&&fileAccessKey(r)===fileAccessKey(f)),"ارتباط نسخه‌های سند پشتیبان معتبر نیست.");group.push(f);groups.set(f.versionGroupId,group);}}
    // Optional modules validate their own additive state without making older
    // office backups depend on collections that did not exist when saved.
    if(ctx.validateExtensions)ctx.validateExtensions(s);
    const expected=new Map(),found=new Map();
    // Recycle-bin documents can become live again. Apply the same inert-file
    // policy to every metadata occurrence, not only the currently visible rows.
    for(const f of fileRecords(s)){
      assert(f&&UUID.test(f.id),"شناسه سند پشتیبان معتبر نیست.");validateFile(f,undefined,assert);
      if(["PROJECT","FINANCE"].includes(f.scope))assert(projectIds.has(f.projectId),"پروژه سند پشتیبان معتبر نیست.");
      if(f.scope==="PROFILE")assert(UUID.test(f.ownerId)&&employeeIds.has(f.ownerId),"صاحب عکس پروفایل پشتیبان معتبر نیست.");
      const old=expected.get(f.id);assert(!old||["name","mime","scope","size","ownerId"].every(k=>(old[k]||"")===(f[k]||"")),"مشخصات تکراری سند پشتیبان ناسازگار است.");expected.set(f.id,f);
    }
    for(const key of["logoFileId","letterheadFileId"])if(s.office[key]){const f=s.files.find(f=>f.id===s.office[key]);assert(f?.scope==="BRAND"&&(key!=="logoFileId"||RASTER_TYPES.includes(f.mime)),"فایل نشان یا سربرگ دفتر در پشتیبان معتبر نیست.");}
    if(s.office.loginMotion?.fileId){const motion=s.files.find(f=>f.id===s.office.loginMotion.fileId);assert(motion?.scope==="MOTION","فایل پویانمایی دفتر در پشتیبان معتبر نیست.");}for(const employee of s.employees)if(employee.photoFileId){const f=s.files.find(f=>f.id===employee.photoFileId);assert(f?.scope==="PROFILE"&&f.ownerId===employee.id,"عکس کارمند در پشتیبان معتبر نیست.");}
    let total=Buffer.byteLength(JSON.stringify(s));assert(total<=MAX_BACKUP_STATE_BYTES,"حجم اطلاعات برای پشتیبان محلی بیش از حد است.",413);
    assert(payload.files.length===expected.size,"تعداد اسناد پشتیبان کامل نیست.");
    for(const f of payload.files){assert(f&&UUID.test(f.id)&&!found.has(f.id)&&expected.has(f.id),"شناسه فایل پشتیبان معتبر نیست.");const metadata=expected.get(f.id),bytes=base64(f.base64,metadata.scope==="MOTION"?MAX_MOTION_FILE_BYTES:MAX_FILE_BYTES);assert(bytes.length===f.size&&bytes.length===metadata.size&&sha(bytes)===f.sha256,"صحت محتوای سند پشتیبان تأیید نشد.");validateFile(metadata,bytes,assert);total+=bytes.length;assert(total<=MAX_BACKUP_RAW_BYTES,"حجم پشتیبان بیش از حد مجاز است.",413);found.set(f.id,bytes);}
    return found;
  }
  async function decode(bytes,phrase){assert(bytes.length>0&&bytes.length<=MAX_ARCHIVE,"حجم پشتیبان بیش از حد مجاز است.",413);let envelope;try{envelope=JSON.parse(bytes.toString("utf8"));}catch{assert(false,"فایل پشتیبان معتبر نیست.");}assert(envelope?.format==="office-workspace-encrypted"&&envelope.version===1&&envelope.algorithm==="aes-256-gcm"&&["scrypt","local-key"].includes(envelope.kdf),"فرمت پشتیبان پشتیبانی نمی‌شود.");const portable=envelope.kdf==="scrypt";if(portable)passphrase(phrase);assert(portable||localKey,"کلید اصلی این نصب برای بازکردن پشتیبان محلی لازم است.",409);const salt=base64(envelope.salt,16),iv=base64(envelope.iv,12),tag=base64(envelope.tag,16),encrypted=base64(envelope.data,MAX_ARCHIVE);assert(iv.length===12&&tag.length===16&&salt.length===(portable?16:0),"رمزگذاری پشتیبان معتبر نیست.");const key=portable?await deriveKey(phrase,salt):localKey;let payload;try{const cipher=crypto.createDecipheriv("aes-256-gcm",key,iv);cipher.setAuthTag(tag);payload=JSON.parse(zlib.gunzipSync(Buffer.concat([cipher.update(encrypted),cipher.final()]),{maxOutputLength:MAX_PAYLOAD}).toString("utf8"));}catch{assert(false,"رمز پشتیبان نادرست است یا فایل آسیب دیده است.");}const files=validatePayload(payload);return{payload,files,portable};}
  function summary(payload,portable){return{valid:true,officeName:String(payload.state.office.name||""),createdAt:payload.createdAt,files:payload.files.length,records:collections.reduce((n,c)=>n+payload.state[c].length,0),portable};}
  async function backup(kind="manual",phrase){const payload=makePayload(),bytes=await encode(payload,phrase),rid=id(),metadata={id:rid,createdAt:payload.createdAt,size:bytes.length,kind,portable:phrase!==undefined,files:payload.files.length,officeName:payload.state.office.name||""};assert(bytes.length<=MAX_ARCHIVE,"حجم پشتیبان بیش از حد مجاز است.",413);const destination=path.join(backupDir,rid+".officebackup");fs.writeFileSync(destination,bytes,{flag:"wx",mode:0o600});try{await decode(bytes,phrase);const items=readIndex();items.push(metadata);writeIndex(items);const automatic=items.filter(x=>x.kind==="automatic").sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),remove=new Set(automatic.slice(14).map(x=>x.id));if(remove.size){writeIndex(items.filter(x=>!remove.has(x.id)));for(const x of remove)try{fs.unlinkSync(path.join(backupDir,x+".officebackup"));}catch{}}if(kind==="automatic"){lastAutomatic=metadata.createdAt;lastError="";}return metadata;}catch(error){try{fs.unlinkSync(destination);}catch{}throw error;}}
  function source(input){if(input.id){assert(UUID.test(input.id),"شناسه پشتیبان معتبر نیست.");assert(readIndex().some(x=>x.id===input.id),"پشتیبان یافت نشد.",404);return fs.readFileSync(path.join(backupDir,input.id+".officebackup"));}return base64(input.archiveBase64,MAX_ARCHIVE);}
  function backupList(u){owner(u);return{items:readIndex().filter(x=>UUID.test(x.id)&&fs.existsSync(path.join(backupDir,x.id+".officebackup"))).reverse(),maxImportBytes:MAX_ARCHIVE};}
  function status(u){owner(u);const latest=readIndex().filter(x=>x.kind==="automatic").at(-1);return{automatic:{enabled:!!localKey,intervalHours:24,retention:14,lastBackupAt:lastAutomatic||latest?.createdAt||null,lastError},storage:storageUsage(getDb(),fileDir,assert),localKeyOnly:true,portablePassphraseMin:12,maxImportBytes:MAX_ARCHIVE};}
  async function createBackup(req,u,input){owner(u);await requireCurrentPassword(req,u,input.password);const result=await backup("manual",input.passphrase||undefined);audit(u,"backup","backups",result.id,null,{name:"نسخه پشتیبان رمزگذاری‌شده"});return result;}
  async function verifyBackup(req,u,input){owner(u);await requireCurrentPassword(req,u,input.password);const decoded=await decode(source(input),input.passphrase);return summary(decoded.payload,decoded.portable);}
  async function restoreBackup(req,u,input){
    owner(u);await requireCurrentPassword(req,u,input.password);assert(input.confirmation==="RESTORE","تأیید صریح بازگردانی لازم است.");const decoded=await decode(source(input),input.passphrase),before=getDb();
    const pristine=before.employees.length===1&&collections.filter(c=>c!=="employees").every(c=>before[c].length===0)&&Object.values(before.history).every(rows=>Array.isArray(rows)&&rows.length===0)&&ensure().trash.length===0&&ensure().periods.length===0;
    assert(decoded.payload.officeId===before.security.officeId||(decoded.portable&&pristine),"این پشتیبان متعلق به دفتر دیگری است؛ فقط در نصب کاملاً خالی می‌توان نسخه قابل انتقال را بازیابی کرد.",409);
    // Preserve a complete safety archive before touching any current rows or bytes.
    await backup("before-restore",localKey?undefined:input.passphrase);const changed=[],created=[],planned=[],newIds=[];
    const next=decoded.payload.state;if(next.security.officeId===before.security.officeId){next.audit=[...new Map([...next.audit,...before.audit].map(a=>[a.id,a])).values()].sort((a,b)=>String(a.at).localeCompare(String(b.at)));next.reliability.financialAudit=[...new Map([...next.reliability.financialAudit,...before.reliability.financialAudit].map(a=>[a.id,a])).values()].sort((a,b)=>String(a.at).localeCompare(String(b.at)));}next.audit.push({id:id(),at:now(),userId:u.id,actor:u.name,action:"restore-backup",collection:"backups",recordId:input.id||"import",summary:"بازگردانی کامل نسخه پشتیبان دفتر",changedFields:[]});
    for(const [fid,bytes]of decoded.files){const filename=path.join(fileDir,fid+".bin");if(!fs.existsSync(filename))newIds.push(fid);else if(!fs.readFileSync(filename).equals(bytes))planned.push({id:fid,token:id()});}
    next.reliability.restoreGeneration=id();const journalBytes=JSON.stringify({version:1,generation:next.reliability.restoreGeneration,stateDigest:sha(Buffer.from(JSON.stringify(next,null,2))),changed:planned,created:newIds});fs.writeFileSync(restoreJournal,journalBytes,{flag:"wx",mode:0o600});const fd=fs.openSync(restoreJournal,"r+");try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    const removeJournal=()=>{if(fs.existsSync(restoreJournal))fs.unlinkSync(restoreJournal);};
    try{for(const [fid,bytes]of decoded.files){const filename=path.join(fileDir,fid+".bin"),change=planned.find(p=>p.id===fid);if(change){const stage=filename+".restore-"+change.token;fs.renameSync(filename,stage);changed.push({filename,stage});fs.writeFileSync(filename,bytes,{flag:"wx",mode:0o600});}else if(newIds.includes(fid)){fs.writeFileSync(filename,bytes,{flag:"wx",mode:0o600});created.push(filename);}}
      setDb(next);
      // Rollback byte swaps if the enclosing durable state commit fails.
      ctx.onRollback(()=>{for(const filename of created)try{fs.unlinkSync(filename);}catch{}for(const x of changed.reverse()){try{fs.unlinkSync(x.filename);}catch{}if(fs.existsSync(x.stage))fs.renameSync(x.stage,x.filename);}removeJournal();});
      afterCommit(()=>{sessions.clear();for(const x of changed)try{fs.unlinkSync(x.stage);}catch{}try{removeJournal();}catch{lastError="بازگردانی انجام شد؛ پاک‌سازی فایل موقت در راه‌اندازی بعدی تکرار می‌شود.";}});
      return{ok:true,relogin:true,files:decoded.files.size};
    }catch(error){setDb(before);for(const filename of created)try{fs.unlinkSync(filename);}catch{}for(const x of changed.reverse()){try{fs.unlinkSync(x.filename);}catch{}if(fs.existsSync(x.stage))fs.renameSync(x.stage,x.filename);}removeJournal();throw error;}
  }
  function downloadInfo(u,rid){owner(u);assert(UUID.test(rid)&&readIndex().some(x=>x.id===rid),"پشتیبان یافت نشد.",404);const filename=path.join(backupDir,rid+".officebackup");assert(fs.existsSync(filename),"پشتیبان یافت نشد.",404);const stat=fs.lstatSync(filename);assert(stat.isFile()&&!stat.isSymbolicLink(),"پشتیبان معتبر نیست.",409);return{path:filename,size:stat.size,name:"office-"+rid+".officebackup"};}
  function periodList(u){assert(canFinance(u),"دسترسی مالی لازم است.",403);return{items:ensure().periods.filter(p=>projectFinance(u,find("projects",p.projectId))).map(p=>({...p})).reverse()};}
  function closePeriod(u,input){owner(u);assert(find("projects",input.projectId),"پروژه یافت نشد.",404);date(input.throughDate,true);assert(typeof input.reason==="string"&&input.reason.trim().length>=3&&input.reason.length<=1000,"دلیل بستن دوره را وارد کنید.");const today=new Intl.DateTimeFormat("en-CA",{timeZone:getDb().office.timezone||"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());assert(input.throughDate<=today,"بستن دوره برای تاریخ آینده مجاز نیست.");assert(!activePeriods(input.projectId).some(p=>p.throughDate>=input.throughDate),"این تاریخ قبلاً بسته شده است.",409);const row={id:id(),projectId:input.projectId,throughDate:input.throughDate,reason:input.reason.trim(),closedBy:u.name,closedById:u.id,closedAt:now(),status:"CLOSED",version:1};ensure().periods.push(row);audit(u,"close-period","financialPeriods",row.id,null,{...row,title:"بستن دوره مالی"});return row;}
  function reopenPeriod(u,rid,input){owner(u);const row=ensure().periods.find(p=>p.id===rid);assert(row,"دوره یافت نشد.",404);assert(row.version===input.version&&row.status==="CLOSED","وضعیت دوره تغییر کرده است.",409);assert(typeof input.reason==="string"&&input.reason.trim().length>=3&&input.reason.length<=1000,"دلیل بازگشایی را وارد کنید.");const before={...row};Object.assign(row,{status:"REOPENED",reopenedAt:now(),reopenedBy:u.name,reopenReason:input.reason.trim(),version:row.version+1});audit(u,"reopen-period","financialPeriods",row.id,before,row);return row;}
  function value(v){const[w,f=""]=String(v||"0").split(".");return BigInt(w)*100n+BigInt(f.padEnd(2,"0"));}
  function money(v,currency){const negative=v<0n,a=negative?-v:v;return(negative?"-":"")+(a/100n).toString()+(currency==="IRR"?"":"."+(a%100n).toString().padStart(2,"0"));}
  function ledger(u,pid){assert(canFinance(u),"دسترسی مالی لازم است.",403);const db=getDb(),p=find("projects",pid);assert(p,"پروژه یافت نشد.",404);assert(projectFinance(u,p),"به امور مالی این پروژه دسترسی ندارید.",403);let balance=0n,debit=0n,credit=0n;const rows=[{id:"contract-"+p.id,date:p.startDate,type:"CONTRACT",description:"مبلغ قرارداد",debit:p.budget||"0",credit:"0",recordId:p.id},...db.expenses.filter(r=>r.projectId===pid&&r.settlementStatus!=="CANCELLED").map(r=>({id:r.id,date:r.date,type:"EXPENSE",description:r.title||r.description||"هزینه پروژه",debit:r.amount,credit:"0",recordId:r.id})),...db.receipts.filter(r=>r.projectId===pid&&r.settlementStatus!=="CANCELLED"&&(r.settlementStatus|| (r.method==="CHEQUE"?"PENDING":"CLEARED"))==="CLEARED").map(r=>({id:r.id,date:r.date,type:"RECEIPT",description:r.description||"دریافت وصول‌شده",debit:"0",credit:r.amount,recordId:r.id}))].sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))||(a.type==="CONTRACT"?-1:b.type==="CONTRACT"?1:a.id.localeCompare(b.id))).map(r=>{debit+=value(r.debit);credit+=value(r.credit);balance+=value(r.debit)-value(r.credit);return{...r,balance:money(balance,p.currency)};});return{projectId:pid,projectName:p.name,currency:p.currency,rows,totals:{debit:money(debit,p.currency),credit:money(credit,p.currency),balance:money(balance,p.currency)},audit:ensure().financialAudit.filter(a=>a.projectId===pid).slice(-1000).reverse(),auditCoverage:"Detailed snapshots begin with version 1.6; earlier activity remains in general history."};}
  async function automatic(){if(!localKey||!getDb().employees.some(e=>e.role==="OWNER"&&e.passwordHash))return;try{const recent=readIndex().filter(x=>x.kind==="automatic").at(-1);if(recent&&Date.parse(recent.createdAt)>Date.now()-24*60*60e3){lastAutomatic=recent.createdAt;return;}await backup("automatic");}catch(error){lastError=error.message;}}
  const timer=setInterval(()=>ctx.writeTransaction(()=>automatic()).catch(error=>{lastError=error.message;}),60*60e3);timer.unref();
  return{ensure,finAudit,guardFinance,guardTaskDelete,guardFile,captureTrash,captureLink,trashList,restoreTrash,permanentlyDeleteTrash,fileReferenced,backupList,status,createBackup,verifyBackup,restoreBackup,downloadInfo,periodList,closePeriod,reopenPeriod,ledger,automatic,MAX_ARCHIVE};
};
