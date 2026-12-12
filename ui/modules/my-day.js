"use strict";
(() => {
  const A=window.AO,l=(fa,en)=>A.l(fa,en),e=A.esc;
  const panel=(title,body)=>`<section class="panel"><div class="panel-header"><h2>${e(title)}</h2></div>${body}</section>`;
  const name=row=>A.displayName?.(row)||row.name||row.title||'—';
  A.views.today=()=>{
    const today=A.today(),projects=A.data.projects||[],active=projects.filter(p=>p.status==='ACTIVE');
    const tasks=active.flatMap(project=>A.schedule(project).tasks.map(task=>({...task,project}))).filter(task=>task.assigneeId===A.user.id&&task.status!=='DONE').sort((a,b)=>a.end.localeCompare(b.end)||a.start.localeCompare(b.start));
    const late=tasks.filter(task=>task.end<today),due=tasks.filter(task=>task.end===today),ready=tasks.filter(task=>task.start<=today),review=tasks.filter(task=>task.status==='IN_REVIEW');
    const meetings=(A.data.meetings||[]).filter(meeting=>meeting.status==='PLANNED'&&meeting.date>=today&&(meeting.participantIds||[]).includes(A.user.id)).sort((a,b)=>(a.date+'T'+a.time).localeCompare(b.date+'T'+b.time));
    const rows=tasks.slice(0,30).map(task=>{
      const predecessor=(A.data.tasks||[]).find(row=>row.id===task.predecessorId),blocked=!!predecessor&&predecessor.status!=='DONE';
      const status=task.end<today?A.badge(l('عقب‌افتاده','Overdue'),'red'):task.end===today?A.badge(l('تحویل امروز','Due today'),'blue'):A.badge(l('در برنامه','Scheduled'));
      return `<tr><td><strong>${e(name(task))}</strong><div class="cell-meta">${e(name(task.project))}</div></td><td>${A.date(task.start)}<br>${A.date(task.end)}</td><td>${status}<div class="cell-meta">${e(A.taskStatus(task.status))}</div>${blocked?`<div class="cell-meta">${e(l('پیش‌نیاز هنوز تمام نشده: ','Predecessor unfinished: ')+name(predecessor))}</div>`:''}</td><td><div class="inline-actions">${A.btn(l('باز کردن وظیفه','Open task'),'edit-task',task.id,'secondary small')}${A.btn(l('پروژه','Project'),'open-project',task.projectId,'text small')}</div></td></tr>`;
    });
    const meetingRows=meetings.slice(0,15).map(meeting=>`<tr><td><strong>${e(name(meeting))}</strong><div class="cell-meta">${e(A.name('projects',meeting.projectId))}</div></td><td>${A.date(meeting.date)}<div class="cell-meta" dir="ltr">${e(A.localDigits?.(meeting.time)||meeting.time)} – ${e(A.localDigits?.(meeting.endTime)||meeting.endTime)}</div></td><td>${e(meeting.location||'—')}</td><td>${A.btn(l('جزئیات جلسه','Meeting details'),'edit-meeting',meeting.id,'secondary small')}</td></tr>`);
    const approvals=A.canPlan()?active.flatMap(project=>A.schedule(project).tasks).filter(task=>task.status==='IN_REVIEW'&&A.canPlan(task.projectId)):[];
    return A.heading(l('کارهای امروز من','My work today'),(name(A.user)||'')+' · '+A.date(today),A.btn(l('ثبت زمان کار','Log work time'),'new-time','','primary'))+
      `<section class="kpi-grid">${A.kpi(l('تحویل امروز','Due today'),A.n(due.length),l('وظیفه','tasks'))}${A.kpi(l('عقب‌افتاده','Overdue'),A.n(late.length),l('وظیفه','tasks'))}${A.kpi(l('شروع‌شده در برنامه','Scheduled to have started'),A.n(ready.length),l('وظیفه باز','open tasks'))}${A.kpi(l('جلسات امروز من','My meetings today'),A.n(meetings.filter(meeting=>meeting.date===today).length),l('جلسه','meetings'))}</section>`+
      `<p class="mini-note">${e(l('زمان‌ها بر اساس روزهای کاری دفتر و پیش‌نیاز وظایف محاسبه می‌شوند. پروژه‌های متوقف و پایان‌یافته در فهرست کار روزانه قرار نمی‌گیرند. این یادآورها هنگام باز بودن برنامه نمایش داده می‌شوند.','Dates use the office work calendar and task dependencies. Paused and completed projects are excluded from daily tasks. These reminders are shown while the application is open.'))}</p>`+
      panel(l('وظایف من به ترتیب تحویل','My tasks by due date'),A.table([l('وظیفه و پروژه','Task and project'),l('شروع و تحویل','Start and due date'),l('پیگیری','Follow-up'),l('عملیات','Actions')],rows))+
      (tasks.length>30?`<p class="mini-note">${e(l('۳۰ وظیفه نزدیک‌تر نمایش داده شده است. فهرست کامل در بخش وظایف قرار دارد.','Showing the next 30 tasks. The complete list is available on Tasks.'))}</p>`:'')+
      panel(l('جلسات پیش روی من','My upcoming meetings'),A.table([l('جلسه و پروژه','Meeting and project'),l('زمان','Time'),l('محل','Location'),l('عملیات','Actions')],meetingRows))+
      (A.canPlan()?panel(l('منتظر بازبینی مدیر','Waiting for manager review'),A.table([l('وظیفه','Task'),l('پروژه','Project'),l('مسئول','Assignee'),l('عملیات','Actions')],approvals.slice(0,20).map(task=>`<tr><td>${e(name(task))}</td><td>${e(A.name('projects',task.projectId))}</td><td>${e(A.name('employees',task.assigneeId))}</td><td>${A.btn(l('بازبینی','Review'),'edit-task',task.id,'secondary small')}</td></tr>`))):`<p class="mini-note">${e(l('وظایف من در بازبینی: ','My tasks in review: '))}${A.n(review.length)}</p>`);
  };
  const render=A.render;
  A.render=()=>{
    render();if(!A.user)return;
    const nav=document.getElementById('navigation');if(nav&&!nav.querySelector('[data-view="today"]')){
      const button=document.createElement('button');button.type='button';button.dataset.view='today';button.className='nav-item'+(A.state.view==='today'?' active':'');button.innerHTML='<span class="nav-icon" aria-hidden="true">☀</span><span>'+e(l('کارهای امروز من','My work today'))+'</span>';nav.insertBefore(button,nav.querySelector('[data-view="projects"]'));
    }
    if(A.state.view==='today'){const title=l('کارهای امروز من','My work today');document.getElementById('breadcrumbTitle').textContent=title;document.title=(A.displayName?.(A.data.office)||A.data.office?.name||'')+' · '+title;}
  };
})();
