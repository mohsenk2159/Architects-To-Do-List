"use strict";
/* Shared permissions, reversible names and project-linked client accounts. */
(() => {
  const A=window.AO,l=(fa,en)=>A.l(fa,en),e=A.esc;
  const common={محمد:'Mohammad',علی:'Ali',علیرضا:'Alireza',رضا:'Reza',حسین:'Hossein',حسن:'Hassan',محسن:'Mohsen',مهدی:'Mehdi',احمد:'Ahmad',محمود:'Mahmoud',امیر:'Amir',امیرحسین:'Amirhossein',امیرعلی:'Amirali',محمدرضا:'Mohammadreza',محمدحسین:'Mohammadhossein',محمدعلی:'Mohammadali',محمدمهدی:'Mohammadmehdi',ابوالفضل:'Abolfazl',مجتبی:'Mojtaba',مصطفی:'Mostafa',مرتضی:'Morteza',سعید:'Saeed',مسعود:'Masoud',حمید:'Hamid',وحید:'Vahid',نوید:'Navid',نیما:'Nima',آرش:'Arash',آرمان:'Arman',سامان:'Saman',کیوان:'Keyvan',کیان:'Kian',داریوش:'Dariush',بهرام:'Bahram',فاطمه:'Fatemeh',زهرا:'Zahra',مریم:'Maryam',سارا:'Sara',نرگس:'Narges',نگار:'Negar',مهسا:'Mahsa',مهناز:'Mahnaz',نازنین:'Nazanin',الهام:'Elham',الهه:'Elaheh',سمیرا:'Samira',سمانه:'Samaneh',پریسا:'Parisa',پریا:'Paria',لیلا:'Leila',رویا:'Roya',شادی:'Shadi',شیرین:'Shirin',سحر:'Sahar',بهار:'Bahar',حدیث:'Hadis',ترانه:'Taraneh',نیلوفر:'Niloufar',یاسمن:'Yasaman',یاس:'Yas',کریمی:'Karimi',کرمی:'Karami',محمدی:'Mohammadi',احمدی:'Ahmadi',رضایی:'Rezaei',حسینی:'Hosseini',حسنی:'Hassani',جعفری:'Jafari',اکبری:'Akbari',عباسی:'Abbasi',قاسمی:'Ghasemi',کاظمی:'Kazemi',موسوی:'Mousavi',مرادی:'Moradi',رحیمی:'Rahimi',نوری:'Nouri',صادقی:'Sadeghi',معماری:'Architecture',معمار:'Architect',دفتر:'Office',شرکت:'Company',طراحی:'Design',گروه:'Group',پروژه:'Project',خانه:'House',ویلا:'Villa',مسکونی:'Residential',تجاری:'Commercial',اداری:'Office',ساختمان:'Building',تهران:'Tehran',اصفهان:'Isfahan',شیراز:'Shiraz',مشهد:'Mashhad',تبریز:'Tabriz',کرج:'Karaj',یک:'One',دو:'Two',سه:'Three'};
  const letters={'آ':'a','ا':'a','أ':'a','إ':'e','ب':'b','پ':'p','ت':'t','ث':'s','ج':'j','چ':'ch','ح':'h','خ':'kh','د':'d','ذ':'z','ر':'r','ز':'z','ژ':'zh','س':'s','ش':'sh','ص':'s','ض':'z','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'gh','ک':'k','ك':'k','گ':'g','ل':'l','م':'m','ن':'n','و':'v','ؤ':'o','ه':'h','ۀ':'eh','ة':'h','ی':'i','ي':'i','ى':'i','ئ':'y','ء':'', 'َ':'a','ِ':'e','ُ':'o','ّ':'','ْ':'','ً':'an','ٌ':'on','ٍ':'en','ـ':''};
  A.suggestEnglishName=value=>String(value||'').normalize('NFKC').replace(/[\u200c\u200d]/g,' ').split(/(\s+|[-/(),.])/).map(word=>common[word]||[...word].map(ch=>letters[ch]??(/[۰-۹]/.test(ch)?String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)):/[٠-٩]/.test(ch)?String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)):ch)).join('').replace(/^[a-z]/,ch=>ch.toUpperCase())).join('').replace(/[^\x20-\x7e]/g,'').replace(/\s+/g,' ').trim().slice(0,160);
  A.actions['suggest-english-name']=(source='name')=>{const form=document.getElementById('editorForm'),original=form?.elements[source],english=form?.elements.englishName;if(original&&english&&!english.disabled&&!english.readOnly){english.value=A.suggestEnglishName(original.value);english.dispatchEvent(new Event('input',{bubbles:true}));}};
  A.displayName=record=>{
    if(!record)return '—';const original=record.name||record.title||'';
    if(A.state.lang!=='en')return original||'—';
    if(record.englishName)return record.englishName;
    for(const group of A.catalog||[])for(const task of group.tasks||[])if(task.fa===original||task.en===original)return task.en;
    return A.suggestEnglishName(original)||original||'—';
  };
  A.heading=(title,subtitle,actions='')=>`<div class="page-heading"><div><span class="eyebrow">${e(A.displayName(A.data.office))}</span><h1>${e(title)}</h1><p>${e(subtitle)}</p></div><div class="heading-actions">${actions}</div></div>`;
  A.allProjects=()=>[...(A.data.projects||[]),...(A.data.history?.projects||[])];
  A.recordName=(collection,id)=>{const live=(A.data[collection]||[]).find(row=>row.id===id);if(live)return A.displayName(live);const past=(A.data.history?.[collection]||[]).find(row=>row.id===id);return past?A.displayName(past)+' · '+l('حذف‌شده','deleted'):'—';};
  A.name=A.recordName;
  const selectOriginal=A.select;
  A.select=(name,label,options,value='',extra='')=>{const source={projectId:'projects',clientId:'clients',managerId:'employees',assigneeId:'employees',employeeId:'employees'}[name];if(value&&source&&!options.some(([id])=>String(id)===String(value))&&(A.data.history?.[source]||[]).some(row=>row.id===value))options=[...options,[value,A.recordName(source,value)]];return selectOriginal(name,label,options,value,extra);};
  A.projectOpts=()=>[['',l('انتخاب پروژه','Select a project')],...A.data.projects.map(row=>[row.id,A.displayName(row)])];
  A.employeeOpts=()=>[['',l('تعیین نشده','Unassigned')],...A.data.employees.filter(row=>row.active!==false).map(row=>[row.id,A.displayName(row)])];
  A.clientAccounts=(clientId,projectId='')=>(A.data.bankAccounts||[]).filter(row=>row.kind==='SOURCE'&&((clientId&&row.clientId===clientId)||(projectId&&row.projectId===projectId)));
  A.projectSourceFields=(project,editing)=>{
    if(!A.canFinance(project.id))return '';
    const accounts=A.clientAccounts(project.clientId,project.id),selected=project.sourceAccountId||'';
    return `<fieldset class="full project-source-section"><legend>${l('حساب مبدأ واریز کارفرما','Client payment source account')}</legend>${A.canManage()?A.select('sourceAccountId',l('حساب ثبت‌شده کارفرما','Client bank account'),[['','-------'],...accounts.map(row=>[row.id,[row.label,row.bank,row.accountNumber||row.iban||row.cardNumber].filter(Boolean).join(' · ')])],selected,'data-project-client-account'+(accounts.length?' required':'')):('<p>'+e(accounts.find(a=>a.id===selected)?.label||l('ثبت نشده','Not entered'))+'</p>')}<p class="mini-note" data-project-account-hint>${accounts.length?l('پس از انتخاب کارفرما، نخستین حساب ثبت‌شده انتخاب می‌شود؛ می‌توانید حساب دیگری را انتخاب کنید.','The client’s first saved account is selected automatically; you can choose another.'):l('کارفرما را انتخاب کنید. اگر حسابی ندارد، ابتدا در پرونده مشتری حساب بانکی اضافه کنید.','Select a client. If no accounts exist, add a bank account in the client profile first.')}</p></fieldset>`;
  };
  A.syncProjectClientAccount=(form,autoSelect=true)=>{
    const client=form?.elements?.clientId,select=form?.elements?.sourceAccountId;if(!client||!select)return;
    const accounts=A.clientAccounts(client.value,form.dataset.projectId||''),previous=select.value;
    select.innerHTML='<option value="">-------</option>'+accounts.map(row=>`<option value="${e(row.id)}">${e([row.label,row.bank,row.accountNumber||row.iban||row.cardNumber].filter(Boolean).join(' · '))}</option>`).join('');
    select.value=autoSelect?(accounts[0]?.id||''):(accounts.some(row=>row.id===previous)?previous:'');select.required=!!accounts.length;
    const hint=form.querySelector('[data-project-account-hint]');if(hint)hint.textContent=accounts.length?l('حساب از پرونده همین کارفرما انتخاب شد؛ نیازی به ورود مجدد نیست.','Loaded from this client’s saved bank accounts. No re-entry is needed.'):l('برای این کارفرما حسابی ثبت نشده است؛ در پرونده مشتری تا 5 حساب اضافه کنید.','This client has no saved account. Add up to 5 accounts in the client profile.');
  };
  document.addEventListener('change',event=>{const form=event.target.form;if(event.target.name==='clientId'&&form?.dataset.projectForm)A.syncProjectClientAccount(form);});
  const deletionLabels={projects:['پروژه','project'],employees:['کارمند','employee'],clients:['مشتری','client'],contacts:['مخاطب','contact'],tasks:['وظیفه','task'],expenses:['هزینه','expense'],receipts:['دریافت','receipt'],paymentStages:['مرحله پرداخت','payment stage'],bankAccounts:['حساب بانکی','bank account']};
  A.deleteRecord=(collection,id)=>{
    if(!A.canDelete()||!deletionLabels[collection])return;
    const row=(A.data[collection]||[]).find(item=>item.id===id);if(!row)return;
    if(collection==='employees'&&(row.id===A.user.id||row.role==='OWNER')){A.toast(l('حساب مدیر اصلی و حساب در حال استفاده قابل حذف نیست.','The owner and current account cannot be deleted.'));return;}
    let details=l('این مورد از فهرست فعال برداشته می‌شود و در سطل بازیافت مدیر دفتر قابل بازیابی خواهد بود.','This item leaves the active list and can be restored from the office owner’s recycle bin.');
    if(collection==='projects'){
      const count=key=>(A.data[key]||[]).filter(item=>item.projectId===id).length;
      details=l('فقط پرونده فعال پروژه حذف می‌شود. مشتری، پرداخت‌ها، مراحل پرداخت، هزینه‌ها، وظایف، زمان‌ها، جلسات و اسناد حفظ می‌شوند و سوابق با نام پروژه حذف‌شده قابل مشاهده می‌مانند.','Only the active project record is removed. The client, payments, payment stages, expenses, tasks, time logs, meetings and files remain available under the historical project name.');
      details+=` ${l('سوابق حفظ‌شونده:','Records retained:')} ${A.n(count('tasks'))} ${l('وظیفه،','tasks,')} ${A.n(count('meetings'))} ${l('جلسه،','meetings,')} ${A.n(count('files'))} ${l('فایل،','files,')} ${A.n(['receipts','expenses','paymentStages','invoices'].reduce((n,key)=>n+count(key),0))} ${l('رکورد مالی.','financial records.')}`;
    }else if(collection==='tasks')details=l('وظیفه و زمان‌های ثبت‌شده آن حذف می‌شوند. اسناد در بخش اسناد پروژه حفظ می‌شوند و ارتباط وابستگی‌های بعدی بازتنظیم می‌شود.','The task and its time logs are deleted. Files remain in project Documents; successor dependencies are reconnected.');
    else if(collection==='employees')details=l('فقط مشخصات شخصی، عکس و حساب ورود کارمند حذف و نشست‌های او بسته می‌شود. وظایف، مسئولیت‌ها، حضور در جلسات، زمان‌ها و اسناد تغییر نمی‌کنند؛ نام تاریخی برای شناسایی سوابق باقی می‌ماند.','Only personal details, photo and sign-in access are removed and sessions end. Assignments, meeting participation, time logs and documents stay unchanged; a historical name identifies their records.');
    else if(collection==='clients')details=l('مشتری دارای پروژه در حال اجرا یا متوقف موقت قابل حذف نیست. پس از اتمام پروژه‌ها، فقط پرونده مشتری حذف می‌شود؛ پروژه‌ها، پرداخت‌ها، حساب‌های استفاده‌شده و ارتباط سوابق حفظ می‌شوند.','A client with an active or on-hold project cannot be deleted. Once those projects are complete, only the client record is removed; projects, payments, used bank accounts and historical links remain.');
    else if(['expenses','receipts','paymentStages'].includes(collection))details=l('رکورد مالی حذف می‌شود؛ فایل‌های پیوست در اسناد مالی پروژه حفظ می‌شوند و مانده‌ها دوباره محاسبه می‌شوند.','The financial entry is deleted. Its attachments remain in the project’s financial documents and balances recalculate.');
    else if(collection==='bankAccounts')details=l('حساب حذف و از پیش‌فرض پروژه و تراکنش‌های مرتبط جدا می‌شود؛ خود سوابق مالی حفظ می‌شوند.','The account is deleted and unlinked from project defaults and transactions; financial records remain.');
    details+=' '+l('رکورد حذف‌شده در سطل بازیافت مدیر دفتر نگهداری می‌شود. بازیابی، ناسازگاری احتمالی با اطلاعات جدید را بررسی می‌کند؛ کارمند فقط در وضعیت غیرفعال بازمی‌گردد.','The deleted record is retained in the office owner’s recycle bin. Restoration checks for conflicts with newer data; employees return inactive.');
    const label=l(...deletionLabels[collection]);
    A.openDialog(l('تأیید حذف ','Confirm deletion of ')+label,`<p><strong>${e(A.displayName(row)==='—'?(row.label||row.description||row.id):A.displayName(row))}</strong></p><div class="notice warning">${e(details)}</div><label class="check-row"><input type="checkbox" name="confirmDeletion" required><span>${l('پیامدهای حذف را خواندم و حذف را تأیید می‌کنم.','I have read the consequences and confirm this deletion.')}</span></label>`,async()=>{
      if(!A.canDelete())return;
      await A.api('/api/'+collection+'/'+encodeURIComponent(id),{method:'DELETE',body:{version:row.version}});
      if(collection==='projects'){for(const key of ['projectId','financeProjectId','documentProjectId','meetingProjectId','taskProjectId'])if(A.state[key]===id)A.state[key]='';if(A.state.view==='project'){A.state.view='projects';history.replaceState(null,'','#projects');}}
    });
    const submit=document.querySelector('#editor [type=submit]');if(submit){submit.textContent=l('انتقال به سطل بازیافت','Move to recycle bin');submit.classList.remove('primary');submit.classList.add('danger');}
  };
  A.actions['delete-record']=key=>{const split=key.indexOf(':');if(split>0)return A.deleteRecord(key.slice(0,split),key.slice(split+1));};
  A.canDeleteFile=()=>A.canDelete();
  const originalFileSection=A.fileSection,originalFileOrigin=A.fileOrigin;
  A.fileSection=file=>file.sourceNameSnapshot||originalFileSection(file);
  A.fileOrigin=file=>file.scope==='FINANCE'&&!file.financeType?l('امور مالی · رکورد حذف‌شده','Finance · deleted entry'):originalFileOrigin(file);
  const originalRender=A.render;
  A.render=()=>{originalRender();if(!A.user)return;const name=document.getElementById('profileName');if(name)name.textContent=A.displayName(A.user);const brand=A.displayName(A.data.office);for(const id of ['workspaceName','companyBrand','breadcrumbOffice'])if(brand&&document.getElementById(id))document.getElementById(id).textContent=brand;
    const nav=document.getElementById('navigation');if(nav&&!nav.querySelector('[data-view=profile]')){const button=document.createElement('button');button.type='button';button.className='nav-item'+(A.state.view==='profile'?' active':'');button.dataset.view='profile';button.innerHTML='<span class="nav-icon" aria-hidden="true">◉</span><span>'+l('پروفایل من','My profile')+'</span>';nav.insertBefore(button,nav.querySelector('[data-view=security]'));}
    document.title=(brand||'')+' · '+document.getElementById('breadcrumbTitle').textContent;
    if(A.state.view==='profile'){document.getElementById('breadcrumbTitle').textContent=l('پروفایل من','My profile');document.title=(brand||'')+' · '+l('پروفایل من','My profile');}
    const profile=document.querySelector('.sidebar-bottom .profile');if(profile){profile.dataset.view='profile';profile.tabIndex=0;profile.setAttribute('role','button');profile.setAttribute('aria-label',l('باز کردن پروفایل من','Open my profile'));const avatar=profile.querySelector('.avatar');const photo=A.profilePhotoUrl?.(A.user)||A.user.photoUrl||'';if(avatar&&photo){const image=document.createElement('img');image.src=photo;image.alt=l('عکس پروفایل','Profile photo');avatar.replaceChildren(image);} }
  };
  document.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&event.target.matches('.profile[data-view=profile]')){event.preventDefault();A.navigate('profile');}});
})();
