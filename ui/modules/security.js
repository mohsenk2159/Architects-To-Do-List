"use strict";
/* Offline account security. Secrets live only in the issuing dialog until closed. */
(() => {
  const A=window.AO, $=id=>document.getElementById(id), e=A.esc, l=(fa,en)=>A.l(fa,en);
  let status=null,statusUserId='',statusError='',statusLoading=null,statusEpoch=0,dialogCleanup=null;
  const password=(name,label,autocomplete='current-password')=>A.field(name,label,'','password',`required minlength="10" maxlength="256" autocomplete="${autocomplete}"`);
  const note=text=>`<p class="mini-note">${e(text)}</p>`;
  const inputValue=(form,name)=>String(form.elements.namedItem(name)?.value||'');
  const datetime=value=>value?e(A.dateTime(value)):'—';

  function destroyDialog(){
    if(dialogCleanup){const clean=dialogCleanup;dialogCleanup=null;clean();}
  }
  function openSecurityDialog(title,content,submit,submitLabel=l('ادامه','Continue')){
    destroyDialog();
    const dialog=document.createElement('dialog');dialog.id='securityDialog';dialog.className='security-dialog';
    dialog.innerHTML=`<form id="securityForm" autocomplete="off"><div class="dialog-heading"><h2 id="securityDialogTitle">${e(title)}</h2><button class="button secondary" type="button" data-security-close aria-label="${e(l('بستن','Close'))}">×</button></div><div class="dialog-content">${content}</div><p class="form-error" data-security-error role="alert" hidden></p><div class="dialog-actions"><button class="button secondary" type="button" data-security-close>${l('بستن','Close')}</button>${submit?`<button class="button primary" type="submit">${e(submitLabel)}</button>`:''}</div></form>`;
    dialog.setAttribute('aria-labelledby','securityDialogTitle');document.body.append(dialog);
    const form=dialog.querySelector('form'),error=dialog.querySelector('[data-security-error]');
    let canClose=()=>true,onCleanup=()=>{},busy=false;
    const close=()=>{if(!busy&&canClose())destroyDialog();};
    const showError=message=>{error.textContent=message;error.hidden=false;};
    dialogCleanup=()=>{onCleanup();form.reset();dialog.querySelectorAll('input').forEach(x=>x.value='');dialog.innerHTML='';if(dialog.open)dialog.close();dialog.remove();};
    dialog.querySelectorAll('[data-security-close]').forEach(b=>b.addEventListener('click',close));
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('close',()=>{if(dialog.isConnected)destroyDialog();});
    if(submit)form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!form.reportValidity())return;busy=true;error.hidden=true;
      const button=form.querySelector('button[type=submit]');button.disabled=true;
      try{await submit(form,{close:destroyDialog,showError});}catch(err){if(dialog.isConnected)showError(A.authErrorMessage?.(err)||err.message);}
      finally{busy=false;if(button.isConnected)button.disabled=false;}
    });
    dialog.showModal();dialog.querySelector('input,select,button[type=submit]')?.focus();
    return {dialog,form,showError,setCanClose:fn=>canClose=fn,setCleanup:fn=>onCleanup=fn};
  }

  function matchingPasswords(form){
    const next=inputValue(form,'newPassword'),confirmation=inputValue(form,'confirmPassword');
    if(next!==confirmation)throw Error(l('رمز جدید و تکرار آن یکسان نیستند.','The new password and confirmation do not match.'));
    if(!/^[\x21-\x7e]{10,256}$/.test(next))throw Error(l('رمز باید 10 تا 256 نویسه انگلیسی و بدون فاصله باشد.','Use 10–256 English characters without spaces.'));
    return next;
  }
  const newPasswordFields=()=>password('newPassword',l('رمز عبور جدید','New password'),'new-password')+password('confirmPassword',l('تکرار رمز عبور جدید','Confirm new password'),'new-password');

  function backToLogin(login,message){
    A.publicOfficeName=A.data.office?.name||A.publicOfficeName;A.user=null;A.csrf='';A.data={};A.state.view='dashboard';
    history.replaceState(null,'',location.pathname+location.search);A.showAuth(false);
    const field=$('authForm')?.elements.login;if(field)field.value=login||'';
    if(message){const box=document.createElement('p');box.className='notice security-success';box.setAttribute('role','status');box.textContent=message;$('authForm')?.before(box);}
    $('authForm')?.elements.password?.focus();
  }

  function showSecretCard({title,login,codes,generatedAt,expiresAt,kind}){
    const company=A.data.office?.name||A.publicOfficeName||l('دفتر معماری','Architecture office');
    const instructions=kind==='personal'?l('هر کد فقط یک بار برای بازنشانی رمز همین حساب قابل استفاده است. این کارت را چاپ کنید یا در محل امن و جدا از رایانه دفتر نگه دارید. ساخت مجموعه جدید، کدهای قبلی را باطل می‌کند.','Each code resets only this account once. Print or save this card somewhere safe, separate from the office computer. Generating a new set invalidates the old codes.'):kind==='temporary'?l('این کد را پس از احراز هویت، فقط به صاحب همین حساب بدهید. کد یک‌بارمصرف است و 15 دقیقه اعتبار دارد؛ کاربر رمز جدید را خودش انتخاب می‌کند.','Verify the account holder before giving them this code. It is single-use and expires in 15 minutes. The user chooses their own new password.'):l('این کلید برای بازیابی حساب مدیر همین دفتر است و فقط یک بار قابل استفاده است. آن را جدا از رایانه نگه دارید و پس از استفاده، کلید جدید بسازید.','This single-use emergency key recovers an owner account in this office. Keep it separate from the computer and generate a replacement after using it.');
    const card=openSecurityDialog(title,`<section class="security-print-card"><span class="eyebrow">${e(company)}</span><h3>${e(title)}</h3><dl class="security-card-details"><div><dt>${l('نام کاربری','Username')}</dt><dd><bdi dir="ltr">${e(login)}</bdi></dd></div><div><dt>${l('زمان صدور','Issued')}</dt><dd><bdi dir="ltr">${datetime(generatedAt)}</bdi></dd></div>${expiresAt?`<div><dt>${l('اعتبار تا','Expires')}</dt><dd><bdi dir="ltr">${datetime(expiresAt)}</bdi></dd></div>`:''}</dl><ol class="security-code-list" dir="ltr">${codes.map(code=>`<li><code>${e(code)}</code></li>`).join('')}</ol><p>${e(instructions)}</p></section><div class="security-card-controls"><p class="notice warning">${l('این کدها فقط همین بار نمایش داده می‌شوند. قبل از بستن ذخیره‌شان کنید.','These codes are shown only once. Save them before closing.')}</p><div class="inline-actions"><button type="button" class="button primary" data-security-download>${l('دانلود کارت','Download card')}</button><button type="button" class="button secondary" data-security-print>${l('چاپ کارت','Print card')}</button></div><label class="check-label security-saved-check"><input type="checkbox" name="savedCodes"><span>${l('کارت را ذخیره کردم و از محرمانه بودن آن مراقبت می‌کنم.','I saved the card and will keep it private.')}</span></label></div>`,null);
    const urls=new Set();
    card.setCanClose(()=>{if(card.form.elements.savedCodes.checked)return true;card.showError(l('ابتدا کارت را ذخیره کنید و تیک تأیید را بزنید.','Save the card, then tick the confirmation before closing.'));return false;});
    card.setCleanup(()=>{for(const url of urls)URL.revokeObjectURL(url);urls.clear();codes.fill('');});
    card.dialog.querySelector('[data-security-download]').addEventListener('click',()=>{
      const lines=[company,title,l('نام کاربری: ','Username: ')+login,l('صدور: ','Issued: ')+(generatedAt||''),...(expiresAt?[l('اعتبار تا: ','Expires: ')+expiresAt]:[]),'',...codes.map((code,index)=>`${index+1}. ${code}`),'',instructions];
      const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/plain;charset=utf-8'}));urls.add(url);
      const anchor=document.createElement('a');anchor.href=url;anchor.download=`recovery-${kind}-${login.replace(/[^A-Za-z0-9_.-]/g,'_')}.txt`;document.body.append(anchor);anchor.click();anchor.remove();
      setTimeout(()=>{URL.revokeObjectURL(url);urls.delete(url);},1000);
    });
    card.dialog.querySelector('[data-security-print]').addEventListener('click',()=>{document.body.classList.add('printing-security-card');try{window.print();}finally{document.body.classList.remove('printing-security-card');}});
  }

  A.loadSecurityStatus=async(force=false)=>{
    if(!A.user)return null;const userId=A.user.id;
    if(!force&&statusUserId===userId&&status)return status;
    if(statusLoading&&!force)return statusLoading;
    const epoch=++statusEpoch;statusError='';
    const request=A.api('/api/account/security').then(value=>{if(A.user?.id===userId&&epoch===statusEpoch){status=value;statusUserId=userId;A.render();}return value;}).catch(err=>{if(A.user?.id===userId&&epoch===statusEpoch){statusError=err.message;A.render();}return null;}).finally(()=>{if(epoch===statusEpoch)statusLoading=null;});
    statusLoading=request;return request;
  };

  A.views.security=()=>{
    if(!status||statusUserId!==A.user.id){if(!statusLoading&&!statusError)queueMicrotask(()=>A.loadSecurityStatus());return A.heading(l('امنیت حساب من','My account security'),l('بازنشانی آفلاین و محافظت از دسترسی شما','Offline recovery and protection for your account'))+`<article class="panel"><div class="panel-body"><p>${e(statusError||l('در حال دریافت وضعیت امنیت حساب…','Loading account security…'))}</p>${statusError?A.btn(l('تلاش دوباره','Try again'),'security-reload'):''}</div></article>`;}
    const count=Number(status.recoveryCodesRemaining)||0,ready=count>0;
    return A.heading(l('امنیت حساب من','My account security'),l('برای بازیابی بدون اینترنت، کارت شخصی خود را از قبل ذخیره کنید.','Save your personal card in advance to recover your account without internet.'))+`<div class="security-account-strip"><span>${l('نام کاربری شما','Your username')}</span><strong><bdi dir="ltr">${e(status.login)}</bdi></strong>${A.badge(ready?l('بازیابی آماده است','Recovery ready'):l('کارت بازیابی نیاز است','Recovery card needed'),ready?'':'amber')}</div><div class="security-grid"><article class="panel security-panel"><div class="panel-header"><h2>${l('کدهای بازیابی شخصی','Personal recovery codes')}</h2></div><div class="panel-body"><p>${l('8 کد یک‌بارمصرف مخصوص همین حساب؛ برای همه اعضا و مدیر دفتر.','8 single-use codes for this account, available to every member and office owner.')}</p><p class="security-status"><strong dir="ltr">${e(count)}</strong> ${l('کد استفاده‌نشده','unused codes')}</p>${status.recoveryCodesGeneratedAt?note(l('آخرین صدور: ','Last issued: ')+A.dateTime(status.recoveryCodesGeneratedAt)):note(l('هنوز کارتی نساخته‌اید. قبل از فراموشی رمز، آن را بسازید.','No card has been generated yet. Create one before you forget your password.'))}${A.btn(ready?l('ساخت مجموعه جدید','Generate replacement codes'):l('ساخت کارت بازیابی','Create recovery card'),'security-generate-codes','','primary')}${note(l('کدها فقط هنگام صدور دیده می‌شوند؛ ساخت مجموعه جدید همه کدهای قبلی را باطل می‌کند.','Codes are shown only at issuance. A replacement set invalidates all previous codes.'))}</div></article><article class="panel security-panel"><div class="panel-header"><h2>${l('تغییر رمز عبور','Change password')}</h2></div><div class="panel-body"><p>${l('با وارد کردن رمز فعلی، رمز تازه‌ای برای حساب خود تعیین کنید.','Enter your current password to choose a new one for your account.')}</p>${note(l('پس از تغییر رمز، ورودهای قبلی این حساب بسته می‌شوند و باید دوباره وارد شوید.','Changing the password signs out all existing sessions for this account.'))}${A.btn(l('تغییر رمز من','Change my password'),'security-change-password')}</div></article>${A.canManage()?`<article class="panel security-panel"><div class="panel-header"><h2>${l('بازیابی کارکنان','Help a colleague recover')}</h2></div><div class="panel-body"><p>${l('پس از اطمینان از هویت کارمند، یک کد بازنشانی مخصوص حساب او صادر کنید.','After verifying the colleague’s identity, issue a reset code for their account.')}</p>${note(l('کد یک‌بارمصرف و 15 دقیقه‌ای است. رمز تازه را خود کارمند وارد می‌کند.','The code is single-use and valid for 15 minutes. The colleague sets their own new password.'))}${A.btn(l('صدور کد موقت','Issue temporary code'),'security-issue-token')}</div></article><article class="panel security-panel"><div class="panel-header"><h2>${l('کلید اضطراری مدیر دفتر','Office owner emergency key')}</h2></div><div class="panel-body">${A.badge(status.hasEmergencyKey?l('کلید آماده است','Key ready'):l('کلید ساخته نشده یا مصرف شده','Key missing or used'),status.hasEmergencyKey?'':'amber')}<p>${l('اگر رمز و کارت شخصی مدیر گم شد، با کلید اضطراری همین دفتر می‌توان رمز را بازنشانی کرد.','If an owner loses both the password and personal card, the office emergency key can reset the password.')}</p>${status.emergencyKeyGeneratedAt?note(l('آخرین صدور: ','Last issued: ')+A.dateTime(status.emergencyKeyGeneratedAt)):''}${A.btn(status.hasEmergencyKey?l('تعویض کلید اضطراری','Replace emergency key'):l('ساخت کلید اضطراری','Create emergency key'),'security-generate-emergency')}${note(l('کلید را چاپ کنید و جدا از رایانه نگه دارید. پس از استفاده باید کلید جدید ساخته شود.','Print the key and keep it separate from the computer. Generate a new key after use.'))}</div></article>`:''}</div>`;
  };

  A.actions['security-reload']=()=>A.loadSecurityStatus(true);
  A.actions['security-generate-codes']=()=>openSecurityDialog(l('ساخت کارت بازیابی شخصی','Create personal recovery card'),note(l('با صدور کارت جدید، کدهای قبلی باطل می‌شوند. رمز فعلی خود را وارد کنید.','Issuing a new card invalidates your old codes. Enter your current password.'))+`<div class="form-grid">${password('currentPassword',l('رمز عبور فعلی','Current password'))}</div>`,async(form,ui)=>{
    const result=await A.api('/api/account/recovery-codes',{method:'POST',body:{currentPassword:inputValue(form,'currentPassword')}});ui.close();await A.loadSecurityStatus(true);showSecretCard({title:l('کارت بازیابی شخصی','Personal recovery card'),login:result.login,codes:result.codes,generatedAt:result.generatedAt,kind:'personal'});
  },l('صدور 8 کد جدید','Issue 8 new codes'));
  A.actions['security-change-password']=()=>openSecurityDialog(l('تغییر رمز عبور من','Change my password'),note(l('پس از ذخیره، همه ورودهای این حساب بسته می‌شوند.','Saving will sign out all sessions for this account.'))+`<div class="form-grid">${password('currentPassword',l('رمز عبور فعلی','Current password'))}${newPasswordFields()}</div>`,async(form,ui)=>{
    const newPassword=matchingPasswords(form),login=status?.login||A.user?.login||'';await A.api('/api/account/password',{method:'POST',body:{currentPassword:inputValue(form,'currentPassword'),newPassword}});ui.close();backToLogin(login,l('رمز عبور تغییر کرد. با رمز جدید وارد شوید.','Password changed. Sign in with your new password.'));
  },l('ذخیره رمز جدید','Save new password'));
  A.actions['security-generate-emergency']=()=>{if(!A.canManage())return;openSecurityDialog(l('کلید اضطراری دفتر','Office emergency key'),note(l('ساخت کلید تازه، کلید قبلی همین دفتر را باطل می‌کند. رمز فعلی مدیر را وارد کنید.','Generating a new key invalidates the previous office key. Enter your current owner password.'))+`<div class="form-grid">${password('currentPassword',l('رمز عبور فعلی من','My current password'))}</div>`,async(form,ui)=>{
    const login=status?.login||A.user.login,result=await A.api('/api/account/emergency-key',{method:'POST',body:{currentPassword:inputValue(form,'currentPassword')}});ui.close();await A.loadSecurityStatus(true);showSecretCard({title:l('کلید اضطراری دفتر','Office emergency key'),login,codes:[result.emergencyKey],generatedAt:result.generatedAt,kind:'emergency'});
  },l('صدور کلید اضطراری','Issue emergency key'));};
  A.actions['security-issue-token']=()=>{if(!A.canManage())return;const users=(A.data.employees||[]).filter(x=>x.active!==false&&x.login);openSecurityDialog(l('صدور کد موقت بازنشانی','Issue temporary reset code'),note(l('این کد دسترسی به حساب انتخاب‌شده می‌دهد. ابتدا هویت صاحب حساب را بررسی کنید.','This code gives access to the selected account. Verify the account holder first.'))+`<div class="form-grid">${A.select('userId',l('حساب کاربر','User account'),[['',l('انتخاب کاربر','Choose a user')],...users.map(x=>[x.id,x.name+' · '+x.login])],'','required')}${password('currentPassword',l('رمز فعلی من، مدیر دفتر','My current owner password'))}</div>`,async(form,ui)=>{
    const result=await A.api('/api/account/reset-tokens',{method:'POST',body:{currentPassword:inputValue(form,'currentPassword'),userId:inputValue(form,'userId')}});ui.close();showSecretCard({title:l('کد موقت بازنشانی رمز','Temporary password reset code'),login:result.login,codes:[result.resetCode],generatedAt:new Date().toISOString(),expiresAt:result.expiresAt,kind:'temporary'});
  },l('صدور کد 15 دقیقه‌ای','Issue 15-minute code'));};

  const recoveryHelp=method=>({RECOVERY_CODE:l('یکی از 8 کد استفاده‌نشده کارت شخصی خود را وارد کنید. کارت باید پیش از فراموشی رمز ساخته شده باشد.','Enter one unused code from your personal recovery card. The card must have been generated before the password was lost.'),TEMPORARY_CODE:l('کد 15 دقیقه‌ای را از مدیر دفتر بگیرید. مدیر باید پیش از صدور کد، هویت شما را بررسی کند.','Get a 15-minute reset code from the office owner, who must verify your identity first.'),EMERGENCY_KEY:l('این روش فقط برای حساب مدیر دفتر است. کلید اضطراری باید قبلاً در همین دفتر ساخته و جداگانه نگهداری شده باشد.','For office owner accounts only. The emergency key must have been generated in this office and stored separately.')}[method]);
  A.actions['forgot-password']=()=>{
    const login=$('authForm')?.elements.login?.value||'';
    const ui=openSecurityDialog(l('بازنشانی آفلاین رمز عبور','Offline password reset'),note(l('به اینترنت، ایمیل یا پیامک نیازی نیست. نام کاربری و کد بازیابی معتبر لازم است.','No internet, email or SMS is needed. You need your username and a valid recovery code.'))+`<div class="form-grid">${A.field('login',l('نام کاربری','Username'),login,'text','required dir="ltr" data-ascii autocomplete="username" minlength="3" maxlength="100"')}${A.select('method',l('روش بازیابی','Recovery method'),[['RECOVERY_CODE',l('کد کارت شخصی','Personal recovery code')],['TEMPORARY_CODE',l('کد موقت مدیر دفتر','Temporary code from owner')],['EMERGENCY_KEY',l('کلید اضطراری مدیر دفتر','Office owner emergency key')]],'RECOVERY_CODE','required')}${A.field('code',l('کد بازیابی / کلید اضطراری','Recovery code / emergency key'),'','text','required data-ascii dir="ltr" autocomplete="off" maxlength="160" spellcheck="false" autocapitalize="characters"')}<p class="mini-note full" data-recovery-help>${e(recoveryHelp('RECOVERY_CODE'))}</p>${newPasswordFields()}</div>`,async(form,controls)=>{
      const newPassword=matchingPasswords(form),login=inputValue(form,'login').trim();await A.api('/api/recovery/reset',{method:'POST',body:{login,method:inputValue(form,'method'),code:inputValue(form,'code').trim(),newPassword}});controls.close();backToLogin(login,l('رمز بازنشانی شد. با رمز جدید وارد شوید.','Password reset. Sign in with your new password.'));
    },l('بازنشانی رمز','Reset password'));
    ui.form.elements.method.addEventListener('change',()=>{ui.dialog.querySelector('[data-recovery-help]').textContent=recoveryHelp(ui.form.elements.method.value);});
  };

  const renderOriginal=A.render;
  A.render=()=>{
    renderOriginal();if(!A.user||A.state.view==='security'||statusUserId!==A.user.id||!status||status.recoveryCodesRemaining>0)return;
    const banner=document.createElement('aside');banner.className='notice warning security-reminder';banner.setAttribute('role','note');banner.innerHTML=`<span>${l('برای فراموشی رمز آماده شوید: کارت بازیابی شخصی شما هنوز آماده نیست.','Prepare for a forgotten password: your personal recovery card is not ready yet.')}</span>${A.btn(l('امنیت حساب من','My account security'),'security-open','','small secondary')}`;$('main').prepend(banner);
  };
  A.actions['security-open']=()=>A.navigate('security');
  const showAppOriginal=A.showApp;
  A.showApp=()=>{showAppOriginal();A.loadSecurityStatus();};
  const showAuthOriginal=A.showAuth;
  A.showAuth=(setup,setupAvailable)=>{
    destroyDialog();status=null;statusUserId='';statusError='';statusLoading=null;statusEpoch++;
    document.documentElement.lang=A.state.lang;document.documentElement.dir=A.state.lang==='fa'?'rtl':'ltr';showAuthOriginal(setup,setupAvailable);
    if(!setup){const wrap=document.createElement('div');wrap.className='security-forgot';wrap.innerHTML=A.btn(l('رمز عبور را فراموش کرده‌ام','Forgot password?'),'forgot-password');$('authForm')?.after(wrap);}
  };
  window.addEventListener('pagehide',destroyDialog);
})();
