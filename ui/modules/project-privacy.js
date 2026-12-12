"use strict";
/* Client controls mirror the server policy; every read and write is checked there. */
(() => {
  const A=window.AO,e=A.esc,l=(fa,en)=>A.l(fa,en);
  const visibilityOptions=()=>[['PROJECT',l('اعضای مجاز پروژه','Authorized project members')],['MANAGERS',l('فقط مدیر دفتر و مدیر همین پروژه','Office owner and this project manager only')],['SELECTED',l('مدیران و افراد انتخاب‌شده','Managers and selected people')]];
  const projectTeam=projectId=>(A.data.employees||[]).filter(person=>person.active!==false&&((A.data.permissions?.projectMembers?.[projectId]||[]).includes(person.id)||person.role==='OWNER'||(A.data.projects||[]).some(project=>project.id===projectId&&project.managerId===person.id)||(person.projectIds||[]).includes(projectId)||(A.data.tasks||[]).some(task=>task.projectId===projectId&&task.assigneeId===person.id)));
  function policyFields(projectId,visibility='PROJECT',allowed=[],prefix=''){
    const team=projectTeam(projectId),selected=new Set(allowed);
    return `<fieldset class="full document-access-policy"><legend>${l('محرمانگی سند','Document privacy')}</legend>${A.select(prefix+'visibility',l('محدوده مشاهده و دانلود','View and download access'),visibilityOptions(),visibility,'data-document-privacy')}<div class="privacy-members" ${visibility==='SELECTED'?'':'hidden'}><p class="mini-note">${l('دسترسی افراد منتخب، مجوز پروژه و مجوز مالی لازم را جایگزین نمی‌کند.','Selected people must also hold project access and, for financial files, finance permission.')}</p><div class="participant-grid">${team.map(person=>`<label class="check-row"><input type="checkbox" name="${e(prefix+'allowedUserIds')}" value="${e(person.id)}" ${selected.has(person.id)?'checked':''}><span>${e(A.displayName(person))}</span></label>`).join('')||`<p class="mini-note">${l('ابتدا اعضای پروژه را تعیین کنید.','Assign project members first.')}</p>`}</div></div></fieldset>`;
  }
  function wirePolicy(container){
    const field=container?.querySelector('[data-document-privacy]'),members=container?.querySelector('.privacy-members');
    if(field&&members)field.addEventListener('change',()=>{members.hidden=field.value!=='SELECTED';});
  }
  A.actions['document-access']=id=>{
    const file=(A.data.files||[]).find(f=>f.id===id);if(!file||!A.canPlan(file.projectId))return;
    A.openDialog(l('دسترسی سند و تمام نسخه‌ها','Access to the document and all revisions'),`<p><strong dir="auto">${e(file.name)}</strong></p><p class="notice">${l('این تغییر روی تمام نسخه‌های این سند اعمال می‌شود. محدودیت جلسه و اسناد مالی نیز همچنان برقرار است.','This change applies to every revision. Meeting privacy and financial permissions continue to apply.')}</p><div class="form-grid">${policyFields(file.projectId,file.visibility||'PROJECT',file.allowedUserIds||[])}</div>`,async fd=>{
      const visibility=String(fd.get('visibility')),allowedUserIds=visibility==='SELECTED'?fd.getAll('allowedUserIds').map(String):[];
      if(visibility==='SELECTED'&&!allowedUserIds.length)throw Error(l('حداقل یک فرد را انتخاب کنید.','Select at least one person.'));
      await A.api('/api/files/'+encodeURIComponent(id)+'/access',{method:'PATCH',body:{version:file.version,visibility,allowedUserIds}});
    },{wide:true});wirePolicy(document.getElementById('editor'));
  };
  // Choose privacy at upload time so restricted files never need a public first upload.
  const originalDialog=A.openDialog;
  A.openDialog=(title,html,submit,options={})=>{
    const result=originalDialog(title,html,submit,options),form=document.getElementById('editorForm');
    // The project-creation form also contains an attachments input, but its
    // selects must remain the explicit ------- placeholders until the project
    // is saved. Privacy controls belong to document-upload dialogs only.
    if(!form?.elements.attachments||options.readOnly||options.projectForm||!A.canPlan())return result;
    const currentProject=()=>form.elements.projectId?.value||form.dataset.projectId||(A.state.view==='documents'?A.state.documentProjectId:A.state.view==='finance'?A.state.financeProjectId:A.state.projectId)||'';
    const host=document.createElement('div');host.className='upload-document-privacy';form.querySelector('.dialog-content')?.append(host);
    function render(){const pid=currentProject();host.innerHTML=A.canPlan(pid)?policyFields(pid,'PROJECT',[],'document'):`<p class="mini-note">${l('اسناد برای اعضای مجاز پروژه ثبت می‌شوند. محرمانگی بیشتر را مدیر همین پروژه تعیین می‌کند.','Files are visible to authorized project members. This project’s manager controls additional restrictions.')}</p>`;wirePolicy(host);}
    render();form.elements.projectId?.addEventListener('change',render);
    return result;
  };
  const originalUpload=A.upload;
  A.upload=(files,meta)=>{
    const form=document.getElementById('editorForm'),field=form?.elements.documentvisibility;
    if(field&&A.canPlan(meta.projectId)&&['PROJECT','FINANCE'].includes(meta.scope)){
      const visibility=field.value,allowedUserIds=visibility==='SELECTED'?Array.from(form.querySelectorAll('[name=documentallowedUserIds]:checked'),input=>input.value):[];
      meta={...meta,visibility,allowedUserIds};
    }
    return originalUpload(files,meta);
  };
  const originalFiles=A.filesList;
  A.filesList=(filter={},options={})=>{
    const markup=originalFiles(filter,options),container=document.createElement('div');container.innerHTML=markup;
    for(const row of container.querySelectorAll('[data-file-row]')){
      const file=(A.data.files||[]).find(f=>f.id===row.dataset.fileRow);if(!file||!['MANAGERS','SELECTED'].includes(file.visibility))continue;
      row.querySelector('td')?.insertAdjacentHTML('beforeend',A.badge(file.visibility==='MANAGERS'?l('محرمانه مدیران','Managers only'):l('افراد منتخب','Selected people'),'amber'));
    }
    return container.innerHTML;
  };
})();
