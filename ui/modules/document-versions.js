"use strict";
/* Latest upload and latest approved revision remain visibly distinct. */
(()=>{
  const A=window.AO,e=A.esc,l=(fa,en)=>A.l(fa,en);
  const eligible=f=>["PROJECT","FINANCE"].includes(f.scope);
  const number=f=>Number.isSafeInteger(f.revisionNumber)&&f.revisionNumber>0?f.revisionNumber:1;
  const group=f=>f.versionGroupId||f.id;
  const status=f=>["DRAFT","APPROVED","REJECTED"].includes(f.reviewStatus)?f.reviewStatus:"DRAFT";
  const rowsFor=f=>(A.data.files||[]).filter(x=>group(x)===group(f)&&["scope","projectId","taskId","meetingId","financeType","financeId"].every(k=>(x[k]||"")===(f[k]||""))).sort((a,b)=>number(b)-number(a));
  const latest=f=>rowsFor(f)[0]||f;
  const approved=f=>rowsFor(f).find(x=>status(x)==="APPROVED");
  const visible=rows=>rows.filter(f=>!eligible(f)||latest(f).id===f.id);
  const canReview=f=>A.user?.role==='OWNER'||(A.data.projects||[]).some(p=>p.id===f.projectId&&p.managerId===A.user?.id);
  const canUpload=f=>eligible(f)&&(A.data.projects||[]).some(p=>p.id===f.projectId)&&(f.scope!=='FINANCE'||A.canFinance(f.projectId));
  const label=f=>({DRAFT:l('پیش‌نویس / بررسی‌نشده','Draft / unreviewed'),APPROVED:l('تأییدشده','Approved'),REJECTED:l('ردشده','Rejected')})[status(f)];
  function badges(f){return `<span class="document-revision-badges">${A.badge(l('نسخه ','Revision ')+A.n(number(f)))} ${A.badge(label(f),status(f)==='REJECTED'?'red':status(f)==='DRAFT'?'amber':'')}${approved(f)?.id===f.id?A.badge(l('نسخه مصوب جاری','Current approved revision')):''}</span>`;}
  function links(f){return `${A.fileCanPreview(f)?A.btn(l('نمایش','Preview'),'preview-file',f.id,'small secondary'):''}<a class="button secondary small" href="/api/files/${encodeURIComponent(f.id)}/download" download>${l('دانلود','Download')}</a>`;}
  function approvedLink(f){const current=approved(f);return current&&current.id!==f.id?`<p class="mini-note">${l('نسخه مصوب جاری:','Current approved revision:')} ${A.n(number(current))} · <a href="/api/files/${encodeURIComponent(current.id)}/${A.fileCanPreview(current)?'preview':'download'}" target="_blank" rel="noopener">${l('باز کردن نسخه مصوب','Open approved revision')}</a></p>`:'';}
  function actions(f,central){return `<div class="inline-actions">${links(f)}${eligible(f)?A.btn(l('تاریخچه نسخه‌ها','Revision history'),'document-history',f.id,'small secondary'):''}${central&&canUpload(f)&&latest(f).id===f.id?A.btn(l('نسخه جدید','New revision'),'document-new-revision',f.id,'small secondary'):''}${central&&canReview(f)&&eligible(f)?A.btn(l('بازبینی','Review'),'document-review',f.id,'small secondary'):''}${central&&canReview(f)&&eligible(f)?A.btn(l('دسترسی سند','Document access'),'document-access',f.id,'small secondary'):''}${central&&A.canDeleteFile(f)?`<button type="button" class="button small danger" data-action="delete-file" data-id="${e(f.id)}" data-file-delete-context="documents">${l('حذف','Delete')}</button>`:''}</div>`;}
  const originalFiles=A.filesList;
  A.filesList=(filter={},options={})=>{
    let all=(A.data.files||[]).filter(f=>Object.entries(filter).every(([k,v])=>!v||f[k]===v));
    if(!all.some(eligible))return originalFiles(filter,options);
    const central=options.deletionContext==='documents'&&A.inDocumentDeletionContext(),showAll=central&&A.state.documentAllVersions,rows=showAll?all:visible(all);
    const toolbar=central?`<div class="document-revision-toolbar"><p class="mini-note">${l('فهرست اصلی آخرین نسخه هر سند را نشان می‌دهد؛ نسخه جدید نیاز به تأیید جداگانه دارد.','The list shows the latest upload of each document. Each new revision needs its own approval.')}</p>${A.btn(showAll?l('فقط آخرین نسخه‌ها','Latest revisions only'):l('نمایش همه نسخه‌ها','Show all revisions'),'document-toggle-versions','','small secondary')}</div>`:'';
    return `<div class="files-block document-version-list">${toolbar}${A.table([l('نام فایل / نسخه','File / revision'),l('توضیح سند','Description'),l('بخش مربوطه','Related section'),l('محل افزودن','Added from'),l('اقدام','Action')],rows.map(f=>`<tr data-file-row="${e(f.id)}"><td><strong class="file-name" dir="auto">${e(f.name)}</strong>${eligible(f)?badges(f):''}<div class="cell-meta">${A.n(f.size/1024)} KB · ${A.date(f.createdAt)}</div>${eligible(f)?approvedLink(f):''}</td><td class="wrap">${e(f.description||l('توضیح ثبت نشده','No description'))}</td><td class="wrap">${e(A.fileSection(f))}</td><td>${e(A.fileOrigin(f))}${f.scope==='FINANCE'?A.badge(l('خصوصی مالی','Private finance'),'amber'):''}</td><td>${actions(f,central)}</td></tr>`))}</div>`;
  };
  A.meetingFilesList=(meetingId,projectId)=>{
    const meeting=(A.data.meetings||[]).find(m=>m.id===meetingId&&m.projectId===projectId);
    const files=meeting?visible((A.data.files||[]).filter(f=>f.scope==='PROJECT'&&f.projectId===projectId&&f.meetingId===meetingId&&!f.financeType&&!f.financeId)):[];
    if(!files.length)return `<p class="mini-note meeting-files-empty">${l('هنوز سندی برای این جلسه اضافه نشده است.','No files have been added to this meeting yet.')}</p>`;
    return `<ul class="meeting-file-list" aria-label="${e(l('اسناد همین جلسه','This meeting’s files'))}">${files.map(f=>`<li class="meeting-file-item" data-meeting-file="${e(f.id)}"><div class="meeting-file-details"><strong class="meeting-file-name" dir="auto">${e(f.name)}</strong><p class="meeting-file-description" dir="auto">${e(f.description||l('توضیحی ثبت نشده است.','No description has been added.'))}</p>${badges(f)}${approvedLink(f)}</div><div class="inline-actions">${links(f)}${A.btn(l('نسخه‌ها','Revisions'),'document-history',f.id,'small secondary')}</div></li>`).join('')}</ul>`;
  };
  A.actions['document-toggle-versions']=()=>{if(!A.inDocumentDeletionContext())return;A.state.documentAllVersions=!A.state.documentAllVersions;A.render();};
  A.actions['document-history']=async id=>{
    const file=(A.data.files||[]).find(f=>f.id===id);if(!file||!eligible(file))return;
    const result=await A.api('/api/files/'+encodeURIComponent(id)+'/revisions');
    const html=`<p class="notice">${l('فایل هر نسخه جداگانه نگهداری می‌شود. آخرین بارگذاری لزوماً نسخه مصوب نیست.','Every revision keeps its original file. The latest upload is not necessarily the approved revision.')}</p>${A.table([l('نسخه / فایل','Revision / file'),l('وضعیت','Status'),l('شرح / بازبینی','Description / review'),l('ثبت‌کننده / تاریخ','Uploaded by / date'),l('اقدام','Action')],result.revisions.map(f=>`<tr data-revision-row="${e(f.id)}"><td><strong dir="auto">${e(f.name)}</strong><div class="cell-meta">${l('نسخه ','Revision ')}${A.n(number(f))}${result.latestId===f.id?' · '+l('آخرین بارگذاری','Latest upload'):''}</div></td><td>${A.badge(label(f),status(f)==='REJECTED'?'red':status(f)==='DRAFT'?'amber':'')}${result.approvedId===f.id?A.badge(l('مصوب جاری','Current approved')):''}</td><td class="wrap">${e(f.description||'')}${f.reviewNote?`<p class="mini-note">${e(f.reviewNote)}</p>`:''}${f.reviewedAt?`<div class="cell-meta">${e(A.name('employees',f.reviewedBy))} · ${A.date(f.reviewedAt)}</div>`:''}</td><td>${e(A.name('employees',f.createdBy))}<div class="cell-meta">${A.date(f.createdAt)}</div></td><td><div class="inline-actions">${links(f)}${result.canReview?A.btn(l('بازبینی','Review'),'document-review',f.id,'small secondary'):''}</div></td></tr>`))}`;
    A.openDialog(l('تاریخچه نسخه‌های سند','Document revision history'),html,()=>{},{readOnly:true,wide:true});
  };
  A.actions['document-new-revision']=id=>{
    const file=(A.data.files||[]).find(f=>f.id===id);if(!file||!canUpload(file)||latest(file).id!==file.id)return;
    A.openDialog(l('بارگذاری نسخه جدید سند','Upload a new document revision'),`<p class="notice">${l('فایل قبلی حفظ می‌شود. نسخه جدید در همین پروژه و بخش ثبت می‌شود و ابتدا پیش‌نویس است.','The previous file is retained. The new revision stays in this project and section and starts as a draft.')}</p><p><strong dir="auto">${e(file.name)}</strong> · ${l('نسخه فعلی ','Current revision ')}${A.n(number(file))}</p><div class="form-grid"><label class="full"><span>${l('فایل نسخه جدید (تا ۸ مگابایت)','New revision file (up to 8 MB)')}</span><input type="file" name="revisionFile" required accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.dwg,.dxf,.txt"></label>${A.area('description',l('توضیح نسخه جدید (حداکثر ۱۲۰ نویسه)','New revision description (up to 120 characters)'),file.description||'','required maxlength="120"')}</div>`,async(fd,form)=>{
      const next=form.elements.revisionFile.files[0];if(!next)throw Error(l('فایل نسخه جدید را انتخاب کنید.','Choose the new revision file.'));if(next.size>8*1024*1024)throw Error(l('حجم فایل بیش از ۸ مگابایت است.','The file exceeds 8 MB.'));
      const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error(l('خواندن فایل انجام نشد.','The file could not be read.')));reader.readAsDataURL(next);});
      await A.api('/api/files/'+encodeURIComponent(id)+'/revisions',{method:'POST',body:{version:file.version,name:next.name,mime:next.type,description:String(fd.get('description')||'').trim(),base64}});
    });
  };
  A.actions['document-review']=id=>{
    const file=(A.data.files||[]).find(f=>f.id===id);if(!file||!canReview(file)||!eligible(file))return;
    A.openDialog(l('بازبینی نسخه سند','Review document revision'),`<p><strong dir="auto">${e(file.name)}</strong> · ${l('نسخه ','Revision ')}${A.n(number(file))}</p><p class="mini-note">${l('تأیید هر نسخه مستقل است. برای رد سند، علت را وارد کنید.','Each revision is approved separately. Give a reason when rejecting a revision.')}</p><div class="form-grid">${A.select('reviewStatus',l('نتیجه بازبینی','Review decision'),[['','-------'],['APPROVED',l('تأیید نسخه','Approve revision')],['REJECTED',l('رد نسخه','Reject revision')],['DRAFT',l('بازگشت به پیش‌نویس','Return to draft')]],'','required')}${A.area('reviewNote',l('توضیح بازبینی','Review note'),'','maxlength="500"')}</div>`,async(fd)=>{const reviewStatus=fd.get('reviewStatus'),reviewNote=String(fd.get('reviewNote')||'').trim();if(reviewStatus==='REJECTED'&&!reviewNote)throw Error(l('علت رد سند را بنویسید.','Give a reason for rejecting this revision.'));await A.api('/api/files/'+encodeURIComponent(id)+'/review',{method:'PATCH',body:{version:file.version,reviewStatus,reviewNote}});});
  };
})();
