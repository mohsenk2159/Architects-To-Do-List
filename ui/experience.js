"use strict";
/* Shared locale, input and document behaviors. Canonical dates remain ISO dates. */
(() => {
  const A=window.AO, esc=A.esc, l=(fa,en)=>A.l(fa,en);
  const ascii=/^[\x20-\x7e]*$/;
  A.latinDigits=value=>String(value??'').replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-1776)).replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/٬/g,',').replace(/٫/g,'.');
  A.localDigits=value=>{const text=A.latinDigits(value);return A.state.lang==='fa'?text.replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]).replace(/,/g,'٬').replace(/\./g,'٫'):text;};
  A.currencyLabel=code=>({IRR:l('ریال','IRR'),EUR:l('یورو','EUR'),USD:l('دلار','USD')})[code]||String(code||'');
  A.n=value=>{const raw=A.latinDigits(value).replace(/,/g,'');let number;try{number=/^-?\d+$/.test(raw)?BigInt(raw):Number(raw)||0;}catch{number=0;}return A.localDigits(new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(number));};
  A.moneyRaw=value=>A.latinDigits(value).replace(/,/g,'');
  A.money=(value,currency='IRR')=>{const [whole,fraction]=A.moneyRaw(value||'0').split('.');try{return A.localDigits(new Intl.NumberFormat('en-GB').format(BigInt(whole))+(fraction&&/[1-9]/.test(fraction)?'.'+fraction:''))+' '+esc(A.currencyLabel(currency));}catch{return esc(A.localDigits(value));}};
  A.calendar=()=>A.data.office?.calendar||'persian';
  const pformat=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
  const pparts=iso=>{const d=new Date(String(iso).slice(0,10)+'T12:00:00Z');if(isNaN(d))return null;const parts=pformat.formatToParts(d);return ['year','month','day'].map(t=>Number(parts.find(x=>x.type===t)?.value));};
  A.dateInput=iso=>{if(!iso)return '';if(A.calendar()==='gregory')return A.localDigits(String(iso).slice(0,10));const p=pparts(iso);return p?A.localDigits(p.map((x,i)=>String(x).padStart(i?2:4,'0')).join('/')) : '';};
  A.date=iso=>iso?A.dateInput(String(iso).slice(0,10)):'—';
  A.dateTime=value=>{if(!value)return '—';const d=new Date(value);if(isNaN(d))return String(value);const tz=A.data.office?.timezone||'Asia/Tehran';return A.localDigits(new Intl.DateTimeFormat('en-GB',{calendar:A.calendar(),numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:tz}).format(d));};
  A.parsePersianDate=value=>{
    value=A.latinDigits(value);
    if(!/^\d{4}\/\d{2}\/\d{2}$/.test(value))return '';
    const [y,m,d]=value.split('/').map(Number);if(y<1200||y>1600||m<1||m>12||d<1||d>31)return '';
    const wanted=y*10000+m*100+d;let lo=Math.floor(Date.UTC(y+621,0,1)/86400000),hi=Math.floor(Date.UTC(y+622,3,1)/86400000);
    while(lo<=hi){const mid=Math.floor((lo+hi)/2),iso=new Date(mid*86400000).toISOString().slice(0,10),p=pparts(iso),n=p[0]*10000+p[1]*100+p[2];if(n===wanted)return iso;if(n<wanted)lo=mid+1;else hi=mid-1;}return '';
  };
  A.parseGregorianDate=value=>{value=A.latinDigits(value);if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';const date=new Date(value+'T12:00:00Z');return !isNaN(date)&&date.toISOString().slice(0,10)===value?value:'';};
  const numericNames=/^(phone|mobile|nationalId|taxId|registrationNo|postalCode|accountNumber|cardNumber|emergencyContactPhone|hours|capacityHours|workdayHours|durationDays|phaseDays_.+|days_.+|sourceAccountNumber|sourceCardNumber|clientBank_accountNumber|clientBank_cardNumber)$/;
  const latinNames=/^(login|password|email|website|iban|code|employeeCode|reference|chequeNumber|number|time|endTime|timezone)$/;
  // Escape the hyphen for HTML's modern Unicode-set pattern parser.
  const usernamePattern='[A-Za-z0-9._\\-]{3,100}';
  const areaOriginal=A.area,selectOriginal=A.select;
  A.area=(name,label,value='',extra='')=>areaOriginal(name,A.localDigits(label),value,extra);
  A.select=(name,label,options,value='',extra='')=>selectOriginal(name,A.localDigits(label),numericNames.test(name)?options.map(([key,text])=>[key,A.localDigits(text)]):options,value,extra);
  const fieldOriginal=A.field;
  let passwordFieldSequence=0;
  const passwordEye=revealed=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${revealed?'<path d="M3 3l18 18"/>':''}</svg>`;
  A.field=(name,label,value='',type='text',extra='')=>{
    label=A.localDigits(String(label).replace(/نام کامل/g,'نام و نام خانوادگی'));
    if(type==='date'){
      if(A.calendar()==='gregory'&&A.state.lang!=='fa')return fieldOriginal(name,label,value,type,extra+' dir="ltr" data-ascii data-date-iso');
      const attrs=extra.replace(/\bid="([^"]+)"/g,'data-original-id="$1"');
      const gregory=A.calendar()==='gregory',example=gregory?'2026-12-07':'1405/09/16';
      return `<label><span>${esc(label)} <small class="calendar-label">${gregory?l('میلادی','Gregorian'):l('شمسی','Solar Hijri')}</small></span><input type="text" name="${esc(name)}__display" value="${esc(A.dateInput(value))}" data-date-field="${esc(name)}" data-date-calendar="${gregory?'gregory':'persian'}" data-local-number dir="ltr" inputmode="numeric" placeholder="${A.localDigits(example)}" maxlength="10" ${attrs}><input type="hidden" name="${esc(name)}" value="${esc(value||'')}"><small class="field-hint">${gregory?l('سال-ماه-روز، مانند '+A.localDigits(example),'YYYY-MM-DD, for example '+example):l('سال/ماه/روز، مانند '+A.localDigits(example),'YYYY/MM/DD, for example '+example)}</small></label>`;
    }
    const money=['budget','amount'].includes(name),numbers=numericNames.test(name)||type==='number'||/\bdata-numeric\b/.test(extra),latin=latinNames.test(name)||['email','url','password','time'].includes(type),localNumber=(money||numbers)&&!latin;
    if(money){const [whole,fraction]=A.moneyRaw(value).split('.');value=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction!==undefined?'.'+fraction:'');type='text';extra=extra.replace(/\bpattern="[^"]*"/g,'').replace(/\bmaxlength="?\d+"?/g,'')+' data-money inputmode="decimal" maxlength="30"';}
    if(numbers&&type==='number'){extra+=' data-native-number';type='text';}
    if(localNumber){value=A.localDigits(value);extra=extra.replace(/\bdata-ascii(?:="[^"]*")?/g,'').replace(/\bpattern="[^"]*"/g,'').replace(/\bplaceholder="([^"]*)"/g,(_all,placeholder)=>'placeholder="'+A.localDigits(placeholder)+'"').replace(/\bdir="[^"]*"/g,'')+' dir="ltr" data-local-number'+(numbers?' data-numeric':'');if(!/\binputmode=/.test(extra))extra+=' inputmode="decimal"';}
    else if(money||numbers||latin){extra=extra.replace(/\bdir="[^"]*"/g,'')+' dir="ltr" data-ascii'+(numbers?' data-numeric':'');}
    else if(!/\bdir=/.test(extra))extra+=' dir="'+(A.state.lang==='fa'?'rtl':'ltr')+'"';
    if(name==='login')extra=extra.replace(/\bmaxlength=(?:"\d+"|\d+)/g,'')+' minlength="3" maxlength="100" pattern="'+usernamePattern+'" data-username';
    if(name==='email')type='email';if(name==='website')type='url';
    if(type==='password'){
      const existingId=extra.match(/\bid=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/),id=existingId?(existingId[1]||existingId[2]||existingId[3]):'password-field-'+(++passwordFieldSequence);
      if(!existingId)extra+=' id="'+esc(id)+'"';
      const action=l('نمایش رمز','Show password'),disabled=/\bdisabled\b/.test(extra);
      return `<div class="password-field"><label for="${esc(id)}"><span>${esc(label)}</span></label><div class="password-input-wrap" dir="ltr"><input name="${esc(name)}" type="password" value="${esc(value)}" data-password-field ${extra}><button type="button" class="password-toggle" data-password-toggle aria-controls="${esc(id)}" aria-label="${esc(action)}" title="${esc(action)}" aria-pressed="false" ${disabled?'disabled':''}>${passwordEye(false)}</button></div></div>`;
    }
    return fieldOriginal(name,label,value,type,extra);
  };
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-password-toggle]');if(!button)return;event.preventDefault();
    const input=document.getElementById(button.getAttribute('aria-controls'));if(!input||!input.hasAttribute('data-password-field')||input.disabled)return;
    const start=input.selectionStart,end=input.selectionEnd,revealed=input.type==='password';input.type=revealed?'text':'password';
    try{if(start!==null&&end!==null)input.setSelectionRange(start,end);}catch{}
    const action=revealed?l('پنهان کردن رمز','Hide password'):l('نمایش رمز','Show password');button.setAttribute('aria-label',action);button.title=action;button.setAttribute('aria-pressed',String(revealed));button.innerHTML=passwordEye(revealed);
  });
  A.formData=form=>{const fd=new FormData(form);for(const input of form.querySelectorAll('[data-money],[data-local-number]'))if(input.name&&!input.disabled&&fd.has(input.name))fd.set(input.name,input.hasAttribute('data-money')?A.moneyRaw(input.value):A.latinDigits(input.value));for(const [key]of fd)if(key.endsWith('__display'))fd.delete(key);return fd;};
  A.projectSourceFields=(project,editing)=>{
    if(!A.canFinance())return '';
    const fields=editing?A.select('sourceAccountId',l('حساب مبدأ این پروژه','Project source account'),[['',l('انتخاب حساب','Choose account')],...A.data.bankAccounts.filter(x=>x.kind==='SOURCE'&&x.projectId===project.id).map(x=>[x.id,x.label+' · '+x.bank])],project.sourceAccountId||''):`<p class="mini-note">${l('مشخصات حسابی که کارفرما از آن واریز می‌کند؛ حداقل شماره حساب، شبا یا کارت را وارد کنید.','Enter the client account that pays this project, with at least an account number, IBAN or card number.')}</p><div class="form-grid">${A.field('sourceLabel',l('عنوان حساب','Account label'),'','text','required maxlength="120"')}${A.field('sourceHolder',l('نام و نام خانوادگی صاحب حساب / نام شرکت','Account holder / company'),'','text','required maxlength="160"')}${A.field('sourceBank',l('نام بانک','Bank'),'','text','required maxlength="120"')}${A.field('sourceAccountNumber',l('شماره حساب','Account number'),'','text','data-ascii data-numeric dir="ltr" maxlength="40"')}${A.field('sourceIban',l('شماره شبا / IBAN','IBAN'),'','text','data-ascii dir="ltr" maxlength="34"')}${A.field('sourceCardNumber',l('شماره کارت','Card number'),'','text','data-ascii data-numeric dir="ltr" maxlength="19"')}</div>`;
    return `<fieldset class="full"><legend>${l('حساب مبدأ واریز کارفرما','Client payment source account')}</legend>${fields}</fieldset>`;
  };
  A.readSourceAccount=fd=>{const get=key=>String(fd.get('source'+key)||'').trim(),record={label:get('Label'),holder:get('Holder'),bank:get('Bank'),accountNumber:get('AccountNumber'),iban:get('Iban').toUpperCase(),cardNumber:get('CardNumber')};if(!record.accountNumber&&!record.iban&&!record.cardNumber)throw Error(l('شماره حساب، شبا یا کارت مبدأ را وارد کنید.','Enter a source account number, IBAN or card number.'));return record;};
  function validateInput(input){
    if(!input.matches('input,textarea')||input.disabled||input.type==='hidden')return true;
    let message='',v=input.hasAttribute('data-local-number')?A.latinDigits(input.value):input.value;
    if(input.hasAttribute('data-ascii')&&!ascii.test(input.value))message=l('این قسمت را فقط با حروف و ارقام انگلیسی وارد کنید.','Use English letters and digits in this field.');
    if(!message&&input.hasAttribute('data-numeric')&&v&&!/^(?:\+)?[0-9 .:-]+$/.test(v))message=l('در این قسمت یک عدد معتبر وارد کنید.','Enter a valid number in this field.');
    if(!message&&input.hasAttribute('data-money')&&v&&!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(v))message=l('مبلغ را به صورت عدد معتبر وارد کنید.','Enter a valid amount.');
    if(!message&&input.name==='budget'&&v&&!/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(v))message=l('مبلغ قرارداد باید عدد صحیح و بدون اعشار باشد.','Contract amount must be a whole number.');
    if(!message&&input.hasAttribute('data-native-number')&&v){const n=Number(v),min=input.getAttribute('min'),max=input.getAttribute('max'),step=input.getAttribute('step')||'1';if(!Number.isFinite(n)||(min!==null&&n<Number(min))||(max!==null&&n>Number(max))||(step!=='any'&&Math.abs((n-Number(min||0))/Number(step)-Math.round((n-Number(min||0))/Number(step)))>0.000001))message=l('عدد خارج از محدوده یا گام مجاز است.','Number is outside the allowed range or step.');}
    if(!message&&input.name==='login'&&v&&!/^[A-Za-z0-9._-]{3,100}$/.test(v))message=l('نام کاربری باید ۳ تا ۱۰۰ نویسه انگلیسی بدون فاصله (حروف، عدد، نقطه، زیرخط یا خط تیره) داشته باشد.','Use 3–100 English letters, digits, periods, underscores or hyphens, without spaces.');
    if(!message&&input.name==='email'&&v&&!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v))message=l('ایمیل معتبر مانند name@example.com وارد کنید.','Enter an email such as name@example.com.');
    if(!message&&input.name==='website'&&v){try{const u=new URL(v);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.')||!ascii.test(v))throw Error();}catch{message=l('نشانی سایت معتبر با https:// یا http:// وارد کنید.','Enter a valid website beginning with https:// or http://.');}}
    if(input.dataset.dateField){const gregory=input.dataset.dateCalendar==='gregory',canonical=input.form?.elements.namedItem(input.dataset.dateField),iso=v?(gregory?A.parseGregorianDate(v):A.parsePersianDate(v)):'';if(!message&&v&&!iso)message=gregory?l('تاریخ میلادی معتبر با قالب سال-ماه-روز وارد کنید.','Enter a valid Gregorian date as YYYY-MM-DD.'):l('تاریخ شمسی معتبر با قالب سال/ماه/روز وارد کنید.','Enter a valid Solar Hijri date as YYYY/MM/DD.');if(canonical)canonical.value=message?'':iso;}
    input.setCustomValidity(message);
    let hint=input.parentElement.querySelector(':scope > .input-warning');if(message&&!hint){hint=document.createElement('small');hint.className='input-warning';hint.setAttribute('role','alert');input.parentElement.append(hint);}if(hint){hint.textContent=message;hint.hidden=!message;}
    input.setAttribute('aria-invalid',String(!!message));return !message;
  }
  function validateForm(form){for(const f of form.querySelectorAll('input,textarea'))validateInput(f);const desc=form.elements.attachmentDescription;if(desc){const hasFiles=[...form.querySelectorAll('input[type=file]')].some(x=>x.files?.length);desc.required=hasFiles;}return form.reportValidity();}
  document.addEventListener('submit',event=>{if(!validateForm(event.target)){event.preventDefault();event.stopImmediatePropagation();}},true);
  document.addEventListener('input',event=>{const x=event.target;if(x.matches('[data-local-number]')){const raw=A.latinDigits(x.value),start=x.selectionStart??x.value.length;if(x.matches('[data-money]')&&/^[0-9,]*(?:\.[0-9]{0,2})?$/.test(raw)){const rawBefore=A.latinDigits(x.value.slice(0,start)).replace(/,/g,'').length,[whole,fraction]=raw.replace(/,/g,'').split('.');x.value=A.localDigits(whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction!==undefined?'.'+fraction:''));let cursor=0,count=0;while(cursor<x.value.length&&count<rawBefore){if(A.latinDigits(x.value[cursor])!==',')count++;cursor++;}try{x.setSelectionRange(cursor,cursor);}catch{}}else{x.value=A.localDigits(raw);try{x.setSelectionRange(start,start);}catch{}}}validateInput(x);},true);
  document.addEventListener('change',event=>{if(event.target.matches('input,textarea'))validateInput(event.target);if(event.target.id==='documentProject'){A.state.documentProjectId=event.target.value;A.render();}if(event.target.type==='file'){const desc=event.target.form?.elements.attachmentDescription;if(desc)desc.required=[...event.target.form.querySelectorAll('input[type=file]')].some(x=>x.files?.length);}},true);
  const dialogOriginal=A.openDialog;
  A.openDialog=(title,html,submit,options)=>{dialogOriginal(title,html,async(_fd,form)=>submit(A.formData(form),form),options);const form=document.getElementById('editorForm');for(const f of form.querySelectorAll('[data-date-field]'))validateInput(f);};
  const fileInputOriginal=A.fileInput;
  A.fileInput=(name='attachments',label)=>fileInputOriginal(name,label)+A.area('attachmentDescription',l('توضیح کوتاه اسناد (حداکثر 120 کاراکتر)','Attachment description (up to 120 characters)'),'','maxlength="120" data-attachment-description placeholder="'+esc(l('این سند مربوط به چه کاری است؟','What is this document for?'))+'"');
  const uploadOriginal=A.upload;
  A.upload=(files,meta)=>uploadOriginal(files,{...meta,description:meta.description||(meta.scope==='BRAND'?l('هویت بصری دفتر','Office visual identity'):document.getElementById('editorForm')?.elements.attachmentDescription?.value.trim()||'')});
  A.fileOrigin=f=>f.financeType?l('امور مالی','Finance')+' · '+({receipts:l('دریافت‌ها','Receipts'),expenses:l('هزینه‌ها','Expenses'),paymentStages:l('مراحل پرداخت','Payment stages'),invoices:l('سند مالی پیشین','Legacy financial record')})[f.financeType]:f.meetingId?l('جلسات','Meetings'):f.taskId?l('وظایف','Tasks'):f.scope==='BRAND'?l('تنظیمات دفتر','Office settings'):l('پروژه','Project');
  A.fileSection=f=>f.meetingId?A.data.meetings.find(x=>x.id===f.meetingId)?.title||l('جلسه','Meeting'):f.taskId?A.data.tasks.find(x=>x.id===f.taskId)?.title||l('وظیفه','Task'):f.financeType?A.data[f.financeType]?.find(x=>x.id===f.financeId)?.title||l('سند مالی','Financial record'):A.name('projects',f.projectId);
  A.canDeleteFile=f=>f.scope==='FINANCE'?A.canFinance():f.scope==='BRAND'?A.canManage():A.canPlan()||f.uploadedBy===A.user?.id||f.createdBy===A.user?.id;
  A.fileCanPreview=f=>/\.(pdf|png|jpe?g|webp|txt)$/i.test(f.name||'');
  A.inDocumentDeletionContext=()=>!!A.user&&(A.state.view==='documents'||(A.state.view==='project'&&A.state.projectTab==='documents'))&&!document.querySelector('dialog[open]');
  const fileActions=(f,allowDelete=false)=>`<div class="inline-actions">${A.fileCanPreview(f)?A.btn(l('نمایش','Preview'),'preview-file',f.id,'small secondary'):''}<a class="button secondary small" href="/api/files/${encodeURIComponent(f.id)}/download" download>${l('دانلود','Download')}</a>${allowDelete&&A.canDeleteFile(f)?`<button type="button" class="button small danger" data-action="delete-file" data-id="${esc(f.id)}" data-file-delete-context="documents">${l('حذف','Delete')}</button>`:''}</div>`;
  A.meetingFilesList=(meetingId,projectId)=>{
    const meeting=(A.data.meetings||[]).find(item=>item.id===meetingId&&item.projectId===projectId);
    const files=meeting?(A.data.files||[]).filter(f=>f.scope==='PROJECT'&&f.projectId===projectId&&f.meetingId===meetingId&&!f.financeType&&!f.financeId):[];
    if(!files.length)return `<p class="mini-note meeting-files-empty">${l('هنوز سندی برای این جلسه اضافه نشده است.','No files have been added to this meeting yet.')}</p>`;
    return `<ul class="meeting-file-list" aria-label="${esc(l('اسناد همین جلسه','This meeting’s files'))}">${files.map(f=>`<li class="meeting-file-item" data-meeting-file="${esc(f.id)}"><div class="meeting-file-details"><strong class="meeting-file-name" dir="auto">${esc(f.name)}</strong><p class="meeting-file-description" dir="auto">${esc(f.description||l('توضیحی برای این سند ثبت نشده است.','No description has been added for this file.'))}</p></div>${fileActions(f)}</li>`).join('')}</ul>`;
  };
  A.filesList=(filter={},options={})=>{
    const files=(A.data.files||[]).filter(f=>Object.entries(filter).every(([k,v])=>!v||f[k]===v));
    if(!files.length)return `<p class="mini-note">${l('هنوز سندی اضافه نشده است.','No attachments yet.')}</p>`;
    const allowDelete=options.deletionContext==='documents'&&A.inDocumentDeletionContext();
    return `<div class="files-block">${A.table([l('نام فایل / تاریخ','File / date'),l('توضیح سند','Description'),l('بخش مربوطه','Related section'),l('محل افزودن','Added from'),l('اقدام','Action')],files.map(f=>`<tr data-file-row="${esc(f.id)}"><td><strong class="file-name" dir="auto">${esc(f.name)}</strong><div class="cell-meta"><bdi dir="ltr">${A.n(f.size/1024)} KB · ${A.date(f.createdAt)}</bdi></div></td><td class="wrap">${esc(f.description||l('سند قدیمی؛ توضیح ثبت نشده','Earlier document; no description'))}</td><td class="wrap">${esc(A.fileSection(f))}</td><td>${esc(A.fileOrigin(f))}${f.scope==='FINANCE'?A.badge(l('خصوصی مالی','Private finance'),'amber'):''}</td><td>${fileActions(f,allowDelete)}</td></tr>`))}</div>`;
  };
  A.actions['preview-file']=id=>{const f=A.data.files.find(x=>x.id===id);if(!f||!A.fileCanPreview(f))return;const src=A.filePreview(id);A.openDialog(f.name,`<p class="mini-note">${esc(f.description||'')}</p>${/\.(png|jpe?g|webp)$/i.test(f.name)?`<img class="document-preview-image" src="${esc(src)}" alt="${esc(f.description||f.name)}">`:`<iframe class="document-preview-frame" title="${esc(f.name)}" src="${esc(src)}"></iframe>`}<a class="button secondary" href="/api/files/${encodeURIComponent(id)}/download" download>${l('دانلود فایل','Download file')}</a>`,()=>{},{readOnly:true,wide:true});};
  A.actions['delete-file']=async id=>{const f=A.data.files.find(x=>x.id===id),visibleButton=[...document.querySelectorAll('#main [data-file-delete-context="documents"]')].some(button=>button.dataset.id===id);if(!f||!A.canDeleteFile(f)||!A.inDocumentDeletionContext()||!visibleButton)return;if(!window.confirm(l('این سند حذف شود؟ این کار قابل بازگشت نیست.','Delete this document? This cannot be undone.')))return;await A.api('/api/files/'+encodeURIComponent(id),{method:'DELETE',body:{version:f.version}});await A.reload();A.render();A.toast(l('سند حذف شد.','Document deleted.'));};
  A.heading=(title,subtitle,actions='')=>`<div class="page-heading"><div><span class="eyebrow">${esc(A.data.office?.name||l('دفتر معماری','Architecture office'))}</span><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="heading-actions">${actions}</div></div>`;
  A.auditSummary=x=>x.summary||({CREATE:l('ثبت اطلاعات جدید','Record created'),UPDATE:l('ویرایش اطلاعات','Details edited'),DELETE:l('حذف رکورد','Record deleted'),UPLOAD:l('افزودن سند','Document uploaded'),SETUP:l('راه‌اندازی دفتر','Office set up'),LOGIN:l('ورود کاربر','Signed in'),LOGOUT:l('خروج کاربر','Signed out')})[String(x.action||x.operation).toUpperCase()]||l('به‌روزرسانی اطلاعات','Information updated');
  const renderOriginal=A.render;
  A.render=()=>{renderOriginal();if(!A.user)return;const name=A.data.office?.name||l('دفتر معماری','Architecture office');for(const id of ['companyBrand','breadcrumbOffice']){const el=document.getElementById(id);if(el)el.textContent=name;}document.getElementById('logo').innerHTML=A.data.office?.logoFileId?`<img src="${A.filePreview(A.data.office.logoFileId)}" alt="${esc(name)}">`:'⌂';document.querySelector('.profile .avatar').textContent=A.user.name.slice(0,1);document.getElementById('localServerLabel').textContent=l('سرور محلی دفتر','Local office server');document.getElementById('localServerDetails').textContent=l('اطلاعات ذخیره‌شده روی این رایانه','Saved on this computer');};
  const authOriginal=A.showAuth;
  A.showAuth=(setup,setupAvailable)=>{authOriginal(setup,setupAvailable);document.title=(A.publicOfficeName||l('دفتر معماری','Architecture office'))+' · '+l('ورود','Sign in');};
})();
