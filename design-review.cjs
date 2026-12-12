"use strict";
// Review issues point to immutable uploaded revision IDs. Search and extracted
// text always inherit the exact file's current project/meeting/finance policy.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFile}=require('node:child_process');
module.exports=function createDesignReview(ctx){
  const {getDb,assert,id,now,audit,find,liveUser,isOwner,projectManager,projectMember,fileAllowed,versionMatches,date,fileDir,writeTransaction,afterCommit}=ctx;
  const MAX_TEXT=200000,MAX_TOTAL=4*1024*1024,MAX_QUEUE=30,queue=[],active=new Set();let pumping=false,capPromise;
  const fresh=()=>({version:1,issues:[],indexes:[]});
  function store(write=false){let value=getDb().designReview;if(!value){value=fresh();if(write)getDb().designReview=value;}assert(value.version===1&&Array.isArray(value.issues)&&Array.isArray(value.indexes),'ساختار بازبینی اسناد معتبر نیست.',500);return value;}
  function text(value,label,max,required=false){assert(typeof value==='string'&&value.length<=max&&(!required||value.trim()),label+' معتبر نیست.');return value.trim();}
  const normalized=value=>String(value||'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064B-\u065F\u0670]/g,'').replace(/\u200c/g,' ').replace(/\s+/g,' ').toLocaleLowerCase('fa');
  function fileFor(user,fileId){const userNow=liveUser(user),file=getDb().files.find(f=>f.id===fileId);assert(file&&['PROJECT','FINANCE'].includes(file.scope)&&fileAllowed(userNow,file),'به این سند دسترسی ندارید.',403);return{u:userNow,file};}
  const manager=(u,f)=>projectManager(u,find('projects',f.projectId));
  const publicIndex=row=>({fileId:row.fileId,status:['QUEUED','RUNNING'].includes(row.status)&&!active.has(row.jobId)?'INTERRUPTED':row.status,engine:row.engine||'',language:row.language||'',characters:row.text?.length||0,truncated:!!row.truncated,updatedAt:row.updatedAt,message:row.message||''});
  const visibleIssue=(u,issue)=>{const file=getDb().files.find(f=>f.id===issue.fileId);return !!file&&fileAllowed(u,file);};
  function issueView(u,issue){return{...issue,canEdit:manager(u,find('files',issue.fileId))||issue.createdBy===u.id||issue.assigneeId===u.id};}
  function command(binary,args,limit=MAX_TEXT*5,timeout=30000){return new Promise((resolve,reject)=>{execFile(binary,args,{encoding:'utf8',windowsHide:true,timeout,maxBuffer:limit,shell:false,env:{...process.env,OMP_THREAD_LIMIT:'1'}},(error,stdout)=>error?reject(error):resolve(stdout));});}
  const binaries={ocr:process.env.ARCHOFFICE_TESSERACT||'tesseract',pdf:process.env.ARCHOFFICE_PDFTOTEXT||'pdftotext',raster:process.env.ARCHOFFICE_PDFTOPPM||'pdftoppm'};
  async function capabilities(){
    if(!capPromise)capPromise=(async()=>{const result={text:true,pdfText:false,imageOcr:false,pdfOcr:false,languages:[],offline:true,maxTextCharacters:MAX_TEXT,maxPdfOcrPages:10};
      const results=await Promise.allSettled([command(binaries.ocr,['--list-langs'],32768,5000),command(binaries.pdf,['-v'],32768,5000),command(binaries.raster,['-v'],32768,5000)]);
      if(results[0].status==='fulfilled'){result.languages=results[0].value.split(/\r?\n/).map(s=>s.trim()).filter(s=>/^[a-z]{3}(?:_[a-zA-Z0-9_]+)?$/.test(s));result.imageOcr=result.languages.length>0;}
      result.pdfText=results[1].status==='fulfilled';result.pdfOcr=result.imageOcr&&results[2].status==='fulfilled';return result;})();
    return capPromise;
  }
  async function read(user,url){
    const u=liveUser(user),parts=url.pathname.split('/').filter(Boolean),projectId=url.searchParams.get('projectId')||'';
    if(projectId)assert(projectMember(u,find('projects',projectId)),'به این پروژه دسترسی ندارید.',403);
    if(parts.length===2){const s=store(),files=getDb().files.filter(f=>['PROJECT','FINANCE'].includes(f.scope)&&(!projectId||f.projectId===projectId)&&fileAllowed(u,f));const ids=new Set(files.map(f=>f.id));return{issues:s.issues.filter(r=>ids.has(r.fileId)).map(r=>issueView(u,r)),indexes:s.indexes.filter(r=>ids.has(r.fileId)).map(publicIndex),capabilities:await capabilities()};}
    if(parts[2]==='search'&&parts.length===3){const raw=text(url.searchParams.get('q')||'','عبارت جستجو',160,true),query=normalized(raw);assert(query.length>=2,'عبارت جستجو حداقل دو نویسه است.');const results=[];
      for(const file of getDb().files){if(!['PROJECT','FINANCE'].includes(file.scope)||projectId&&file.projectId!==projectId||!fileAllowed(u,file))continue;const row=store().indexes.find(r=>r.fileId===file.id&&r.status==='READY'),content=row?.text||'',source=normalized(content),at=source.indexOf(query),metadata=normalized(file.name+' '+file.description);if(at<0&&!metadata.includes(query))continue;
        // Normalization changes offsets, so snippets are built from normalized text.
        results.push({fileId:file.id,name:file.name,projectId:file.projectId,revisionNumber:file.revisionNumber||1,description:file.description||'',source:at>=0?'CONTENT':'METADATA',snippet:at>=0?source.slice(Math.max(0,at-70),at+query.length+160):file.description||'',indexStatus:row?.status||'NOT_INDEXED'});if(results.length===100)break;}
      return{query:raw,results,limit:100};}
    if(parts[2]==='files'&&parts[4]==='text'&&parts.length===5){const{file}=fileFor(u,parts[3]),row=store().indexes.find(r=>r.fileId===file.id);return row?{...publicIndex(row),text:row.status==='READY'?row.text:''}:{fileId:file.id,status:'NOT_INDEXED',text:''};}
    assert(false,'مسیر بازبینی سند یافت نشد.',404);
  }
  function issueWrite(user,input,old){
    const{u,file}=fileFor(user,old?.fileId||input.fileId);assert(getDb().projects.some(p=>p.id===file.projectId),'پروژه حذف‌شده فقط قابل مشاهده است.',409);
    const permitted=old?['version','title','description','assigneeId','dueDate','status','resolution','page','position','modelViewpoint']:['fileId','title','description','assigneeId','dueDate','page','position','modelViewpoint'];assert(Object.keys(input).every(k=>permitted.includes(k)),'فیلد بازبینی سند معتبر نیست.');
    if(old){assert(manager(u,file)||old.createdBy===u.id||old.assigneeId===u.id,'اجازه ویرایش این مورد را ندارید.',403);versionMatches(input,old);}
    const value={...(old||{}),...input};delete value.version;value.title=text(value.title,'عنوان',160,true);value.description=text(value.description||'','توضیح',4000);value.assigneeId=value.assigneeId||'';value.dueDate=value.dueDate||'';
    assert(value.assigneeId&&value.dueDate,'مسئول و مهلت رفع مورد را تعیین کنید.');date(value.dueDate,true);const assignee=getDb().employees.find(e=>e.id===value.assigneeId&&e.active!==false);assert(assignee&&projectMember(assignee,find('projects',file.projectId))&&fileAllowed(assignee,file),'مسئول باید عضو مجاز پروژه و مجاز به مشاهده همین سند باشد.');
    if(old&&value.assigneeId!==old.assigneeId)assert(manager(u,file)||old.createdBy===u.id,'تغییر مسئول فقط با مدیر پروژه یا ثبت‌کننده ممکن است.',403);
    value.page=value.page===''||value.page==null?null:Number(value.page);assert(value.page===null||Number.isInteger(value.page)&&value.page>=1&&value.page<=100000,'شماره صفحه معتبر نیست.');value.position=text(value.position||'','نشانی محل',300);value.modelViewpoint=text(value.modelViewpoint||'','دیدگاه مدل',1000);assert(value.page!==null||value.position||value.modelViewpoint,'شماره صفحه یا محل دقیق مورد روی نقشه را مشخص کنید.');
    value.status=value.status||'OPEN';assert(['OPEN','RESOLVED'].includes(value.status),'وضعیت مورد معتبر نیست.');value.resolution=text(value.resolution||'','توضیح اقدام',1000);if(old&&value.status!==old.status)assert(value.resolution,'برای رفع یا بازگشایی، توضیح بنویسید.');
    const before=old?structuredClone(old):null,row={...value,id:old?.id||id(),fileId:file.id,projectId:file.projectId,revisionNumber:old?.revisionNumber||file.revisionNumber||1,createdBy:old?.createdBy||u.id,createdAt:old?.createdAt||now(),updatedAt:now(),version:(old?.version||0)+1};
    const events=old?.history||[];assert(events.length<10000,'تعداد پیگیری‌های این مورد به سقف مجاز رسیده است.',409);row.history=[...events,{at:row.updatedAt,userId:u.id,status:row.status,note:row.resolution||row.description,action:!old?'CREATE':old.status!==row.status?(row.status==='RESOLVED'?'RESOLVE':'REOPEN'):'UPDATE'}];
    if(old)store(true).issues[store().issues.findIndex(r=>r.id===old.id)]=row;else store(true).issues.push(row);audit(u,old?'update':'create','drawingIssues',row.id,before,row);getDb().audit.at(-1).summary=!old?'ثبت مورد بازبینی نقشه':old.status!==row.status?(row.status==='RESOLVED'?'رفع مورد نقشه':'بازگشایی مورد نقشه'):'ویرایش مورد نقشه';return issueView(u,row);
  }
  async function extract(file,language){
    const filename=path.join(fileDir,file.id+'.bin'),bytes=await fs.promises.readFile(filename);assert(bytes.length<=8*1024*1024,'حجم سند بیش از حد است.',413);const caps=await capabilities();
    if(file.mime==='text/plain'){const utf16=bytes[0]===0xff&&bytes[1]===0xfe;return{text:bytes.toString(utf16?'utf16le':'utf8').replace(/^\uFEFF/,''),engine:'UTF_TEXT'};}
    if(file.mime==='application/pdf'&&caps.pdfText){const content=await command(binaries.pdf,['-enc','UTF-8','-layout',filename,'-']);if(content.trim())return{text:content,engine:'PDF_TEXT'};}
    const languages=language.split('+');if(!caps.imageOcr||!languages.every(lang=>caps.languages.includes(lang)))return{status:'UNAVAILABLE',message:'موتور محلی OCR یا زبان انتخابی نصب نیست؛ متن دستی فایل TXT همچنان قابل جستجو است.'};
    if(['image/png','image/jpeg','image/webp'].includes(file.mime))return{text:await command(binaries.ocr,[filename,'stdout','-l',language]),engine:'TESSERACT'};
    if(file.mime==='application/pdf'&&caps.pdfOcr){const temp=await fs.promises.mkdtemp(path.join(os.tmpdir(),'office-ocr-'));try{const prefix=path.join(temp,'page');await command(binaries.raster,['-f','1','-l','10','-scale-to','2200','-png',filename,prefix],32768,30000);const pages=(await fs.promises.readdir(temp)).filter(n=>/^page-\d+\.png$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));let result='';for(const page of pages){result+='\n'+await command(binaries.ocr,[path.join(temp,page),'stdout','-l',language]);if(result.length>MAX_TEXT)break;}return{text:result,engine:'TESSERACT_PDF',truncated:true};}finally{await fs.promises.rm(temp,{recursive:true,force:true});}}
    return{status:'UNSUPPORTED',message:'استخراج متن این قالب فعال نیست؛ فایل اصلی قابل دانلود است.'};
  }
  function queueIndex(user,fileId,input){
    const{u,file}=fileFor(user,fileId);assert(Object.keys(input).every(k=>['version','language'].includes(k)),'گزینه استخراج متن معتبر نیست.');versionMatches(input,file);const language=input.language||'fas+eng';assert(['fas+eng','fas','eng'].includes(language),'زبان استخراج معتبر نیست.');const existing=store().indexes.find(r=>r.fileId===fileId);if(existing&&active.has(existing.jobId))return publicIndex(existing);assert(active.size<MAX_QUEUE,'صف پردازش پر است؛ کمی بعد دوباره تلاش کنید.',429);
    const row={fileId,jobId:id(),officeId:getDb().security.officeId,requestedBy:u.id,language,status:'QUEUED',updatedAt:now(),text:''};const data=store(true);if(existing)data.indexes[data.indexes.indexOf(existing)]=row;else data.indexes.push(row);
    afterCommit(()=>{active.add(row.jobId);queue.push(structuredClone(row));setImmediate(pump);});return{...publicIndex(row),status:'QUEUED'};
  }
  async function pump(){if(pumping)return;pumping=true;try{while(queue.length){const job=queue.shift();try{let file;
        await writeTransaction(()=>{const row=store().indexes.find(r=>r.jobId===job.jobId),user=getDb().employees.find(e=>e.id===job.requestedBy);if(!row||job.officeId!==getDb().security.officeId||!user)return;const selected=fileFor(user,job.fileId);file={...selected.file};row.status='RUNNING';row.updatedAt=now();});if(!file)continue;
        let result;try{result=await extract(file,job.language);}catch(error){result={status:'FAILED',message:error.code==='ENOENT'?'ابزار استخراج محلی در دسترس نیست.':'پردازش سند کامل نشد؛ قالب یا محدودیت زمان و حجم را بررسی کنید.'};}
        await writeTransaction(()=>{const row=store().indexes.find(r=>r.jobId===job.jobId),user=getDb().employees.find(e=>e.id===job.requestedBy);if(!row||job.officeId!==getDb().security.officeId||!user)return;fileFor(user,job.fileId);let content=typeof result.text==='string'?result.text:'';const other=store().indexes.filter(r=>r.jobId!==job.jobId).reduce((n,r)=>n+(r.text?.length||0),0),limit=Math.max(0,Math.min(MAX_TEXT,MAX_TOTAL-other));row.status=result.status||(content.trim()?'READY':'EMPTY');row.text=content.slice(0,limit);row.truncated=!!result.truncated||content.length>limit;row.engine=result.engine||'';row.message=result.message||'';row.updatedAt=now();if(!limit&&content){row.status='FAILED';row.message='ظرفیت نمایه متن دفتر پر است.';}});
      }catch{/* Revoked access/deleted file/restore: never recreate a stale index. */}finally{active.delete(job.jobId);}}}finally{pumping=false;}}
  function write(user,method,parts,input){
    const u=liveUser(user);if(method==='POST'&&parts.length===3&&parts[2]==='issues')return issueWrite(u,input);
    if(method==='PATCH'&&parts.length===4&&parts[2]==='issues'){const old=store().issues.find(r=>r.id===parts[3]);assert(old&&visibleIssue(u,old),'مورد بازبینی یافت نشد.',404);return issueWrite(u,input,old);}
    if(method==='POST'&&parts.length===5&&parts[2]==='files'&&parts[4]==='index')return queueIndex(u,parts[3],input);
    assert(false,'روش بازبینی سند پشتیبانی نمی‌شود.',405);
  }
  function validState(s){
    if(s.designReview===undefined)return;const v=s.designReview,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
    assert(v&&v.version===1&&Array.isArray(v.issues)&&v.issues.length<=25000&&Array.isArray(v.indexes)&&v.indexes.length<=25000,'ساختار بازبینی اسناد پشتیبان معتبر نیست.');
    const files=new Map((s.files||[]).map(f=>[f.id,f]));for(const entry of s.reliability?.trash||[]){if(entry.collection==='files'&&entry.record)files.set(entry.record.id,entry.record);for(const removed of entry.removed||[])if(removed.collection==='files'&&removed.record)files.set(removed.record.id,removed.record);}
    const employees=new Set([...(s.employees||[]),...(s.history?.employees||[])].map(r=>r.id)),projects=new Set([...(s.projects||[]),...(s.history?.projects||[])].map(r=>r.id)),issueIds=new Set(),indexedFiles=new Set(),jobIds=new Set();
    const bounded=(x,max)=>typeof x==='string'&&x.length<=max,iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));let total=0;
    for(const row of v.issues){
      const file=files.get(row?.fileId);assert(row&&UUID.test(row.id)&&!issueIds.has(row.id)&&Number.isInteger(row.version)&&row.version>=1&&file&&['PROJECT','FINANCE'].includes(file.scope)&&file.projectId===row.projectId&&projects.has(row.projectId)&&row.revisionNumber===(file.revisionNumber||1),'ارجاع یا نسخه مورد نقشه پشتیبان معتبر نیست.');issueIds.add(row.id);
      assert(bounded(row.title,160)&&row.title.trim()&&bounded(row.description,4000)&&bounded(row.position,300)&&bounded(row.modelViewpoint,1000)&&bounded(row.resolution,1000)&&['OPEN','RESOLVED'].includes(row.status)&&employees.has(row.assigneeId)&&employees.has(row.createdBy)&&iso(row.createdAt)&&iso(row.updatedAt),'مشخصات مورد نقشه پشتیبان معتبر نیست.');date(row.dueDate,true);
      assert((row.page===null||Number.isInteger(row.page)&&row.page>=1&&row.page<=100000)&&(row.page!==null||row.position||row.modelViewpoint)&&Array.isArray(row.history)&&row.history.length>0&&row.history.length<=10000,'محل یا تاریخچه مورد نقشه معتبر نیست.');
      for(const event of row.history)assert(event&&iso(event.at)&&employees.has(event.userId)&&['OPEN','RESOLVED'].includes(event.status)&&['CREATE','UPDATE','RESOLVE','REOPEN'].includes(event.action)&&bounded(event.note,4000),'رویداد مورد نقشه پشتیبان معتبر نیست.');
    }
    for(const row of v.indexes){const file=files.get(row?.fileId);assert(row&&file&&['PROJECT','FINANCE'].includes(file.scope)&&UUID.test(row.jobId)&&!jobIds.has(row.jobId)&&!indexedFiles.has(row.fileId)&&row.officeId===s.security?.officeId&&employees.has(row.requestedBy)&&['fas+eng','fas','eng'].includes(row.language)&&['QUEUED','RUNNING','READY','EMPTY','UNAVAILABLE','UNSUPPORTED','FAILED'].includes(row.status)&&bounded(row.text,MAX_TEXT)&&iso(row.updatedAt)&&(row.message===undefined||bounded(row.message,1000))&&(row.engine===undefined||['','UTF_TEXT','PDF_TEXT','TESSERACT','TESSERACT_PDF'].includes(row.engine))&&(row.truncated===undefined||typeof row.truncated==='boolean'),'نمایه متن پشتیبان معتبر نیست.');jobIds.add(row.jobId);indexedFiles.add(row.fileId);total+=row.text.length;}
    assert(total<=MAX_TOTAL,'حجم نمایه متن پشتیبان بیش از حد مجاز است.');
  }
  validState(getDb());
  return{read,write,capabilities,validState,isReadRoute:url=>url.pathname==='/api/design-review'||/^\/api\/design-review\/(?:search|files\/[^/]+\/text)$/.test(url.pathname),isWriteRoute:(method,parts)=>method==='POST'&&parts[1]==='design-review'&&(parts.length===3&&parts[2]==='issues'||parts.length===5&&parts[2]==='files'&&parts[4]==='index')||method==='PATCH'&&parts[1]==='design-review'&&parts.length===4&&parts[2]==='issues'};
};
