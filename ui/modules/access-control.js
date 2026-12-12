"use strict";
/* This screen explains the server's rules; employee edits use the existing API. */
(() => {
  const A=window.AO,l=(fa,en)=>A.l(fa,en),e=A.esc;
  const owner=()=>A.user?.role==='OWNER';
  const roleName=role=>A.roleLabel?.(role)||role;
  const panel=(title,content)=>`<section class="panel"><div class="panel-header"><h2>${e(title)}</h2></div><div class="panel-body">${content}</div></section>`;
  const hasFinance=person=>person.role==='OWNER'||person.financeAccess===true;
  const projectCount=person=>person.role==='OWNER'?(A.data.projects||[]).length:new Set((A.data.projects||[]).filter(project=>project.managerId===person.id||(person.projectIds||[]).includes(project.id)||(A.data.tasks||[]).some(task=>task.projectId===project.id&&task.assigneeId===person.id)).map(project=>project.id)).size;
  A.views.access=()=>{
    if(!owner())return A.heading(l('دسترسی کافی ندارید','Access restricted'),l('این بخش فقط برای مدیر دفتر است.','This page is available to the office owner.'));
    const rows=[
      ['OWNER',l('همه پروژه‌ها','All projects'),l('کامل','Full access'),l('همیشه فعال','Always granted'),l('مجاز','Allowed')],
      ['PM',l('فقط پروژه‌های مجاز؛ برنامه‌ریزی فقط در پروژه تحت مدیریت','Authorized projects; planning only for managed projects'),l('ویرایش پرونده‌های مرتبط؛ ایجاد فقط مدیر دفتر','Edit linked records; creation by owner only'),l('مجوز مالی + دسترسی همان پروژه','Finance grant + access to the same project'),l('غیرمجاز','Not allowed')],
      ['ADMIN',l('پروژه‌های واگذارشده','Assigned projects'),l('ویرایش پرونده‌های مرتبط؛ ایجاد فقط مدیر دفتر','Edit linked records; creation by owner only'),l('مجوز مالی + دسترسی همان پروژه','Finance grant + access to the same project'),l('غیرمجاز','Not allowed')],
      ['FINANCE',l('پروژه‌های واگذارشده','Assigned projects'),l('مشاهده مشتریان پروژه‌های قابل دسترس','View clients of accessible projects'),l('مجوز مالی + دسترسی همان پروژه','Finance grant + access to the same project'),l('غیرمجاز','Not allowed')],
      ...['ARCHITECT','DRAFTER','ENGINEER','SUPERVISOR','MEMBER'].map(role=>[role,l('پروژه‌های واگذارشده؛ ویرایش وظایف و زمان خود','Assigned projects; edit own tasks and time'),l('مشاهده مشتریان پروژه‌های قابل دسترس','View clients of accessible projects'),l('مجوز مالی + دسترسی همان پروژه','Finance grant + access to the same project'),l('غیرمجاز','Not allowed')])
    ];
    const matrix=A.table([l('نقش','Role'),l('پروژه و کارها','Projects and work'),l('مشتریان و مخاطبان','Clients and contacts'),l('اطلاعات و اسناد مالی','Financial data and documents'),l('حذف و بازیابی','Delete and restore')],rows.map(([role,...cells])=>`<tr><td><strong>${e(roleName(role))}</strong></td>${cells.map(cell=>`<td>${e(cell)}</td>`).join('')}</tr>`));
    const staff=(A.data.employees||[]).map(person=>`<tr><td><strong>${e(A.displayName?.(person)||person.name)}</strong><div class="cell-meta">${e(person.title||'')}</div></td><td>${e(roleName(person.role))}</td><td>${A.badge(person.active?l('فعال','Active'):l('غیرفعال','Inactive'),person.active?'success':'warning')}</td><td>${A.badge(hasFinance(person)?l('دارد','Granted'):l('ندارد','Not granted'),hasFinance(person)?'success':'')}</td><td>${A.n(projectCount(person))}</td><td>${A.btn(l('ویرایش دسترسی','Edit access'),'access-edit-person',person.id,'secondary small')}</td></tr>`);
    return A.heading(l('دسترسی‌ها و مسئولیت‌ها','Access and responsibilities'),l('قواعد دسترسی دفتر و مجوز واقعی هر کاربر؛ تغییر نقش و مجوز مالی فقط توسط مدیر دفتر.','Office access rules and actual user grants. Only the owner can change roles and financial access.'),A.btn(l('مدیریت کارکنان','Staff management'),'go-team'))+
      `<div class="notice">${e(l('مجوز مالی فقط در پروژه‌های مجاز کارمند اعمال می‌شود. از «ویرایش دسترسی» پروژه‌ها را انتخاب کنید. عنوان مدیر پروژه، دسترسی سراسری ایجاد نمی‌کند؛ مدیر دفتر دسترسی کامل دارد.','Finance permission applies only to accessible projects. Use Edit access to select project grants. A project-manager role never grants office-wide access; the owner retains full access.'))}</div>`+
      panel(l('مجوزهای فعلی کارکنان','Current staff permissions'),A.table([l('کارمند','Employee'),l('نقش','Role'),l('وضعیت حساب','Account status'),l('مجوز مالی','Finance access'),l('تعداد پروژه‌های عملیاتی','Operational project count'),l('عملیات','Actions')],staff))+
      panel(l('جدول قواعد دسترسی','Permission rules'),matrix)+
      panel(l('حفاظت از اطلاعات دفتر','Office information protection'),`<ul class="checklist"><li>${e(l('پشتیبان‌گیری، بازگردانی اطلاعات، سطل بازیافت و بستن یا بازگشایی دوره مالی فقط در اختیار مدیر دفتر است.','Backups, full restore, the recycle bin and closing or reopening financial periods are restricted to the owner.'))}</li><li>${e(l('کارکنان فقط می‌توانند مشخصات شخصی خود را ویرایش کنند. نام کاربری و دسترسی‌ها در پروفایل شخصی قابل تغییر نیست.','Staff can edit their own personal profile. Their username and permissions cannot be changed in the personal profile.'))}</li><li>${e(l('بازگرداندن کارمند حذف‌شده، ورود او را خودکار فعال نمی‌کند؛ مدیر باید حساب و مجوزها را دوباره بررسی کند.','Restoring a deleted employee does not reactivate sign-in automatically; the owner must review the account and permissions.'))}</li><li>${e(l('این نصب محلی برای یک دفتر است. شرکت‌های مستقل باید نصب و پوشه اطلاعات جدا داشته باشند.','This local instance serves one office. Independent companies need separate installations and data folders.'))}</li></ul>`);
  };
  A.actions['access-edit-person']=id=>{if(owner())return A.actions['edit-employee']?.(id);};
  const render=A.render;
  A.render=()=>{
    if(A.state.view==='access'&&!owner())A.state.view='dashboard';
    render();if(!A.user||!owner())return;
    const nav=document.getElementById('navigation');
    if(nav&&!nav.querySelector('[data-view="access"]')){
      const button=document.createElement('button');button.type='button';button.dataset.view='access';button.className='nav-item'+(A.state.view==='access'?' active':'');
      button.innerHTML='<span class="nav-icon" aria-hidden="true">◇</span><span>'+e(l('دسترسی‌ها','Access control'))+'</span>';
      nav.insertBefore(button,nav.querySelector('[data-view="security"]'));
    }
    if(A.state.view==='access'){
      const title=l('دسترسی‌ها و مسئولیت‌ها','Access and responsibilities');document.getElementById('breadcrumbTitle').textContent=title;
      document.title=(A.displayName?.(A.data.office)||A.data.office?.name||'')+' · '+title;
    }
  };
})();
