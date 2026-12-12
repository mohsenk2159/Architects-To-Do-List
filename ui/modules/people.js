"use strict";
/* Office people, CRM, meeting records and company identity. No external requests. */
(() => {
  const A = window.AO;
  const l = (fa, en) => A.l(fa, en), e = value => A.esc(value ?? "");
  const list = key => A.data[key] || [];
  const find = (key, id) => list(key).find(row => row.id === id);
  const editLabel = () => l("مشاهده و ویرایش", "View / edit");
  const blank = () => l("ثبت نشده", "Not entered");
  const operations = () => A.canManage();
  const section = (title, content, subtitle = "") => `<article class="panel"><div class="panel-header"><div><h2>${e(title)}</h2>${subtitle ? `<p>${e(subtitle)}</p>` : ""}</div></div><div class="panel-body">${content}</div></article>`;
  const note = text => `<p class="mini-note">${e(text)}</p>`;
  const text = (record, key) => String(record?.[key] ?? "");
  const displayName = row => A.displayName ? A.displayName(row) : row?.name || "";
  const deleteButton = (collection, row) => A.canDelete?.() && !(collection === "employees" && (row.role === "OWNER" || row.id === A.user.id)) ? A.btn(l("حذف", "Delete"), "people-delete", `${collection}:${row.id}`, "danger small") : "";
  const englishNameField = (row, disabled = "") => `<div class="english-name-field">${A.field("englishName",l("نام انگلیسی (قابل اصلاح)","English name (editable)"),text(row,"englishName"),"text",`maxlength="160" data-ascii dir="ltr" ${disabled}`)}${disabled ? "" : A.btn(l("پیشنهاد نام انگلیسی","Suggest English name"),"people-suggest-english","","small text")}</div>`;
  const val = (fd, key) => String(fd.get(key) ?? "").trim();
  const fullArea = (...args) => `<div class="full">${A.area(...args)}</div>`;
  const checkbox = (name, label, checked, extra = "") => `<label class="check-row"><input type="checkbox" name="${e(name)}" ${checked ? "checked" : ""} ${extra}><span>${e(label)}</span></label>`;
  const description = value => value ? `<p class="muted wrap">${e(value)}</p>` : `<span class="muted">—</span>`;
  const contactLines = row => `<span dir="ltr">${e(row.email || "—")}</span><div class="cell-meta" dir="ltr">${e(row.mobile || row.phone || "")}</div>`;
  const search = rows => {
    const q = String(A.state.query || "").trim().toLocaleLowerCase();
    return q ? rows.filter(row => Object.values(row).filter(value => typeof value === "string").join(" ").toLocaleLowerCase().includes(q)) : rows;
  };
  const roleDefinitions = [
    ["OWNER", "مدیر دفتر / مالک", "Office director / owner", "راهبری دفتر، تخصیص مسئولیت‌ها و کنترل همه بخش‌ها و امور مالی.", "Directs the practice, assigns responsibilities and controls office administration and finance."],
    ["PM", "مدیر پروژه", "Project manager", "هماهنگی تیم و مشاوران، برنامه‌ریزی تحویل و بازبینی مدارک پروژه.", "Coordinates staff and consultants, schedules delivery and reviews project documents."],
    ["ARCHITECT", "معمار / طراح", "Architect / designer", "تبدیل نیاز کارفرما به طرح، تهیه نقشه و مشخصات و هماهنگی طراحی.", "Develops client requirements into designs, drawings and specifications and coordinates design work."],
    ["DRAFTER", "نقشه‌کش / مدل‌ساز BIM", "Technical drafter / BIM modeler", "تهیه و اصلاح نقشه‌های دقیق، ابعاد و جزئیات تحت نظر معمار یا مهندس.", "Prepares and revises detailed drawings, dimensions and details under an architect or engineer."],
    ["ENGINEER", "مهندس مشاور / هماهنگ‌کننده", "Consultant engineer / coordinator", "تهیه و هماهنگی مدارک تخصصی سازه یا تأسیسات در محدوده مسئولیت واگذارشده.", "Prepares and coordinates assigned structural or building-services information."],
    ["SUPERVISOR", "ناظر / مسئول پیگیری اجرا", "Site reviewer / construction coordinator", "ثبت مشاهدات و اسناد بازدید، پیگیری مسائل اجرا و ارجاع مغایرت‌ها به تیم طراحی.", "Records site observations and documents, follows up construction issues and refers discrepancies to the design team."],
    ["FINANCE", "حسابدار / مسئول مالی", "Accountant / finance officer", "ثبت و بررسی اسناد مالی، دریافت‌ها و هزینه‌ها؛ دسترسی مالی با مجوز جداگانه مدیر.", "Records and examines financial documents, receipts and expenses; finance access requires a separate owner grant."],
    ["ADMIN", "مسئول اداری / ارتباط با مشتری", "Office administrator / client coordinator", "نگهداری اطلاعات مشتریان و مخاطبان و هماهنگی جلسات و ارتباطات اداری.", "Maintains client and contact information and coordinates meetings and office communications."],
    ["MEMBER", "همکار پروژه", "Project team member", "انجام وظایف واگذارشده، ثبت زمان و به‌روزرسانی مدارک مربوط به پروژه خود.", "Completes assigned work, records time and maintains documents for assigned projects."]
  ];
  const role = code => roleDefinitions.find(row => row[0] === code) || roleDefinitions.at(-1);
  const roleName = code => { const row = role(code); return l(row[1], row[2]); };
  const roleDescription = code => { const row = role(code); return l(row[3], row[4]); };
  A.roleLabel = A.roleLabel || roleName;

  A.views.clients = () => A.heading(l("مشتریان", "Clients"), l("پرونده کامل اشخاص و شرکت‌ها، پروژه‌ها و راه‌های ارتباطی", "Complete client identity, company records, projects and contact details"), operations() ? A.btn(l("مشتری جدید", "New client"), "new-client", "", "primary") : "") +
    A.table([l("نام / شرکت", "Name / company"), l("نوع و شناسه", "Type / identity"), l("اطلاعات تماس", "Contact details"), l("شهر / آدرس", "City / address"), l("پروژه‌ها", "Projects"), l("اقدام", "Action")], search(list("clients")).map(row => `<tr><td><strong>${e(displayName(row))}</strong><div class="cell-meta">${e(row.companyName)}</div></td><td>${A.badge(row.type === "COMPANY" ? l("حقوقی", "Company") : l("حقیقی", "Individual"), "gray")}<div class="cell-meta">${e(row.nationalId || row.registrationNo || "—")}</div></td><td>${contactLines(row)}</td><td><span>${e(row.city || "—")}</span><div class="cell-meta wrap">${e(row.address)}</div></td><td>${A.n(list("projects").filter(project => project.clientId === row.id).length)}</td><td><div class="inline-actions">${A.btn(A.canEditClient(row.id) ? editLabel() : l("مشاهده", "View"), "edit-client", row.id)}${deleteButton("clients",row)}</div></td></tr>`));

  function openClient(id) {
    let saved = find("clients", id);
    const row = saved || {};
    if(!id&&!A.canManage())return;
    const readOnly = id?!A.canEditClient(id):!A.canManage();
    const disabled = readOnly ? "disabled" : "";
    const banks = list("bankAccounts").filter(account => id && account.kind === "SOURCE" && (account.clientId === id || (!account.clientId && find("projects",account.projectId)?.clientId === id))).map(account => ({...account}));
    let selectedBank = -1, editingBank = null;
    const bankKeys = ["label","holder","bank","accountNumber","iban","cardNumber","notes"];
    const bankSummary = account => `${account.label} · ${account.bank} · ${account.accountNumber || account.iban || account.cardNumber || ""}`;
    function bankMarkup() {
      const account = selectedBank >= 0 ? banks[selectedBank] : null;
      return `<div class="client-bank-toolbar">${A.select("clientBankAccountPicker",l("حساب‌های بانکی مشتری","Client bank accounts"),[["","-------"],...banks.map((item,index)=>[String(index),bankSummary(item)])],selectedBank >= 0 ? String(selectedBank) : "", "data-client-bank-picker")}${A.canManage() ? `<button type="button" class="button small secondary" data-action="client-bank-add" ${banks.length>=5?'disabled':''}>${l("افزودن حساب","Add account")}</button>` : ""}</div><p class="mini-note">${A.n(banks.length)} / 5 · ${banks.length>5?l("حساب‌های قدیمی حفظ شده‌اند؛ برای افزودن حساب، تعداد باید کمتر از 5 باشد.","Legacy accounts are preserved. Reduce the count below 5 to add another."):l("حساب‌ها برای پروژه‌های بعدی همین مشتری هم قابل انتخاب‌اند.","Accounts can be reused for this client's future projects.")}</p>${account ? `<div class="client-bank-summary"><span>${e(account.holder)}</span><bdi dir="ltr">${e(account.accountNumber || account.iban || account.cardNumber)}</bdi><div class="inline-actions">${A.canManage() ? A.btn(l("ویرایش حساب","Edit account"),"client-bank-edit","","small text") : ""}${!readOnly && A.canDelete?.() ? A.btn(l("حذف حساب","Delete account"),"client-bank-remove","","small danger") : ""}</div></div>` : ""}<div id="clientBankFields"></div><p id="clientBankError" class="form-error" role="alert" hidden></p>`;
    }
    function renderBanks() { const host=document.getElementById("clientBanks"); if(host)host.innerHTML=bankMarkup(); }
    function showBankEditor(index) {
      if(!A.canManage())return;
      if(index < 0 && banks.length >= 5){A.toast(l("برای هر مشتری حداکثر 5 حساب ثبت می‌شود.","Each client can have up to 5 bank accounts."));return;}
      editingBank=index;
      const item=index>=0?banks[index]:{},host=document.getElementById("clientBankFields");
      if(!host)return;
      host.innerHTML=`<div class="client-bank-edit-fields form-grid">${A.field("clientBank_label",l("عنوان حساب","Account label"),item.label||"","text","required maxlength=120")}${A.field("clientBank_bank",l("نام بانک","Bank name"),item.bank||"","text","required maxlength=120")}${A.field("clientBank_holder",l("نام و نام خانوادگی صاحب حساب / شرکت","Account holder / company"),item.holder||"","text","required maxlength=160")}${A.field("clientBank_accountNumber",l("شماره حساب","Account number"),item.accountNumber||"","text",'data-ascii data-numeric dir="ltr" maxlength="40"')}${A.field("clientBank_iban",l("شبا / IBAN","IBAN"),item.iban||"","text",'data-ascii dir="ltr" maxlength="34"')}${A.field("clientBank_cardNumber",l("شماره کارت","Card number"),item.cardNumber||"","text",'data-ascii data-numeric dir="ltr" maxlength="19"')}${A.area("clientBank_notes",l("یادداشت حساب","Account notes"),item.notes||"","maxlength=1000")}<div class="inline-actions full">${A.btn(l("ثبت در فهرست حساب‌ها","Apply account"),"client-bank-apply","","small primary")}${A.btn(l("انصراف","Cancel"),"client-bank-cancel","","small text")}</div></div>`;
      host.querySelector("input")?.focus();
    }
    function applyBank() {
      if(editingBank===null)return true;
      const form=document.getElementById("editorForm"),host=document.getElementById("clientBankFields"),error=document.getElementById("clientBankError");
      if(!form||!host)return false;
      for(const input of host.querySelectorAll("input,textarea"))if(!input.reportValidity())return false;
      const item={...(editingBank>=0?banks[editingBank]:{}),...Object.fromEntries(bankKeys.map(key=>[key,String(form.elements[`clientBank_${key}`]?.value||"").trim()]))};
      for(const key of ["accountNumber","cardNumber"])if(A.latinDigits)item[key]=A.latinDigits(item[key]);
      item.iban=item.iban.replace(/ /g,"").toUpperCase();
      let message="";
      if(!item.accountNumber&&!item.iban&&!item.cardNumber)message=l("حداقل شماره حساب، شبا یا کارت را وارد کنید.","Enter at least an account number, IBAN or card number.");
      if(item.accountNumber&&!/^[0-9]{3,40}$/.test(item.accountNumber))message=l("شماره حساب باید 3 تا 40 رقم انگلیسی باشد.","Account number must contain 3 to 40 English digits.");
      if(item.cardNumber&&!/^[0-9]{12,19}$/.test(item.cardNumber))message=l("شماره کارت باید 12 تا 19 رقم انگلیسی باشد.","Card number must contain 12 to 19 English digits.");
      if(item.iban&&!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(item.iban))message=l("فرمت شبا صحیح نیست.","The IBAN format is invalid.");
      if(message){error.textContent=message;error.hidden=false;return false;}
      if(editingBank>=0)banks[editingBank]=item;else banks.push(item);
      selectedBank=editingBank>=0?editingBank:banks.length-1;editingBank=null;renderBanks();return true;
    }
    const html = `<div class="form-grid">
      ${A.select("type", l("نوع مشتری", "Client type"), [["PERSON", l("شخص حقیقی", "Individual")], ["COMPANY", l("شخص حقوقی / شرکت", "Company")]], row.type || "PERSON", disabled)}
      ${A.field("name", l("نام و نام خانوادگی / نام مشتری", "Full / client name"), text(row,"name"), "text", `required maxlength="160" ${disabled}`)}
      ${englishNameField(row,disabled)}
      ${A.field("companyName", l("نام شرکت / سازمان", "Company / organisation"), text(row,"companyName"), "text", `maxlength="160" ${disabled}`)}
      ${A.field("nationalId", l("کد ملی / شناسه ملی", "National / company identifier"), text(row,"nationalId"), "text", `maxlength="40" dir="ltr" ${disabled}`)}
      ${A.field("registrationNo", l("شماره ثبت", "Registration number"), text(row,"registrationNo"), "text", `maxlength="50" ${disabled}`)}
      ${A.field("taxId", l("شناسه مالیاتی / اقتصادی", "Tax identifier"), text(row,"taxId"), "text", `maxlength="50" dir="ltr" ${disabled}`)}
      ${A.field("email", l("ایمیل", "Email"), text(row,"email"), "email", `maxlength="200" dir="ltr" ${disabled}`)}
      ${A.field("phone", l("تلفن ثابت", "Telephone"), text(row,"phone"), "tel", `maxlength="40" dir="ltr" ${disabled}`)}
      ${A.field("mobile", l("تلفن همراه", "Mobile"), text(row,"mobile"), "tel", `maxlength="40" dir="ltr" ${disabled}`)}
      ${A.field("website", l("وب‌سایت", "Website"), text(row,"website"), "url", `maxlength="300" dir="ltr" ${disabled}`)}
      ${A.field("city", l("شهر", "City"), text(row,"city"), "text", `maxlength="100" ${disabled}`)}
      ${A.field("postalCode", l("کد پستی", "Postal code"), text(row,"postalCode"), "text", `maxlength="30" dir="ltr" ${disabled}`)}
      ${fullArea("address", l("آدرس کامل", "Full address"), text(row,"address"), `maxlength="1000" ${disabled}`)}
      ${fullArea("notes", l("توضیحات و ترجیحات ارتباطی", "Notes and communication preferences"), text(row,"notes"), `maxlength="5000" ${disabled}`)}
      <fieldset class="full client-bank-section"><legend>${l("حساب‌های بانکی مشتری (حداکثر 5 حساب)","Client bank accounts (up to 5)")}</legend><div id="clientBanks">${bankMarkup()}</div></fieldset>
      ${saved ? `<div class="full">${section(l("مخاطبان مرتبط", "Linked contacts"), list("contacts").filter(person=>person.clientId===id).map(person=>`<p>${e(displayName(person))} · ${e(person.title || "")} · <bdi>${e(person.mobile || person.email || "")}</bdi></p>`).join("") || note(l("برای این مشتری هنوز مخاطبی ثبت نشده است.", "No contacts have been linked to this client.")))}</div>` : ""}
      </div>`;
    A.openDialog(saved ? l("پرونده مشتری", "Client profile") : l("مشتری جدید", "New client"), html, async fd => {
      if (readOnly) return;
      if(!applyBank())throw new Error(l("اطلاعات حساب بانکی را اصلاح کنید.","Review the bank account details."));
      const record = { ...(saved || {}), ...Object.fromEntries(["type","name","englishName","companyName","nationalId","registrationNo","taxId","email","phone","mobile","website","address","city","postalCode","notes"].map(key=>[key,val(fd,key)])), bankAccounts:banks.map(account=>Object.fromEntries(["id","version",...bankKeys].filter(key=>account[key]!==undefined).map(key=>[key,account[key]]))) };
      if(!A.canManage())delete record.bankAccounts;
      saved = await A.save("clients", record);
    }, {readOnly});
    document.getElementById("editorForm")?.addEventListener("change",event=>{if(!event.target.matches("[data-client-bank-picker]"))return;const next=event.target.value===""?-1:Number(event.target.value);if(editingBank!==null&&!applyBank()){event.target.value=selectedBank>=0?String(selectedBank):"";return;}selectedBank=next;editingBank=null;renderBanks();});
    A.actions["client-bank-add"]=()=>showBankEditor(-1);
    A.actions["client-bank-edit"]=()=>{if(selectedBank>=0)showBankEditor(selectedBank);};
    A.actions["client-bank-apply"]=applyBank;
    A.actions["client-bank-cancel"]=()=>{editingBank=null;renderBanks();};
    A.actions["client-bank-remove"]=()=>{if(readOnly||!A.canDelete?.()||selectedBank<0)return;if(!window.confirm(l("این حساب از فهرست مشتری حذف شود؟ ارتباط آن با اسناد مالی قبلی نیز جدا می‌شود.","Remove this client account? Its links to existing financial records will be cleared.")))return;banks.splice(selectedBank,1);selectedBank=-1;editingBank=null;renderBanks();};
  }
  A.actions["people-delete"] = key => { if(!A.canDelete?.())return;const [collection,id]=String(key).split(":");if(["clients","contacts","employees"].includes(collection)&&id)return A.deleteRecord(collection,id); };
  A.actions["people-suggest-english"] = () => {const form=document.getElementById("editorForm"),name=form?.elements.name,english=form?.elements.englishName;if(name&&english&&!english.disabled){english.value=A.suggestEnglishName?.(name.value)||name.value;english.dispatchEvent(new Event("input",{bubbles:true}));}};
  A.actions["new-client"] = () => openClient();
  A.actions["edit-client"] = id => openClient(id);

  A.views.contacts = () => A.heading(l("دفتر مخاطبان", "Contact directory"), l("کارفرمایان، نمایندگان، مشاوران، پیمانکاران و ارتباطات دفتر", "Clients, representatives, consultants, contractors and office contacts"), operations() ? A.btn(l("مخاطب جدید", "New contact"), "new-contact", "", "primary") : "") +
    A.table([l("نام و سمت", "Name / title"), l("شرکت", "Company"), l("مشتری مرتبط", "Linked client"), l("اطلاعات تماس", "Contact details"), l("آدرس", "Address"), l("اقدام", "Action")], search(list("contacts")).map(row=>`<tr><td><strong>${e(displayName(row))}</strong><div class="cell-meta">${e(row.title)}</div></td><td>${e(row.company||"—")}</td><td>${e(A.name("clients",row.clientId)||"—")}</td><td>${contactLines(row)}</td><td class="wrap">${e(row.address||"—")}</td><td><div class="inline-actions">${A.btn(A.canEditClient(row.clientId)?editLabel():l("مشاهده","View"),"edit-contact",row.id)}${deleteButton("contacts",row)}</div></td></tr>`));
  function openContact(id) {
    if(!id&&!A.canManage())return;
    let saved=find("contacts",id); const row=saved||{}, readOnly=id?!A.canEditClient(row.clientId):!A.canManage(), disabled=readOnly?"disabled":"";
    A.openDialog(saved?l("پرونده مخاطب","Contact profile"):l("مخاطب جدید","New contact"),`<div class="form-grid">
      ${A.field("name",l("نام و نام خانوادگی","Full name"),text(row,"name"),"text",`required maxlength="160" ${disabled}`)}
      ${englishNameField(row,disabled)}
      ${A.field("title",l("سمت / نقش در ارتباط","Title / relationship"),text(row,"title"),"text",`maxlength="160" ${disabled}`)}
      ${A.field("company",l("شرکت / سازمان","Company / organisation"),text(row,"company"),"text",`maxlength="160" ${disabled}`)}
      ${A.select("clientId",l("مشتری مرتبط (اختیاری)","Linked client (optional)"),[["",l("بدون ارتباط","Not linked")],...list("clients").map(client=>[client.id,displayName(client)])],row.clientId||"",disabled)}
      ${A.field("email",l("ایمیل","Email"),text(row,"email"),"email",`maxlength="200" dir="ltr" ${disabled}`)}
      ${A.field("phone",l("تلفن ثابت","Telephone"),text(row,"phone"),"tel",`maxlength="40" dir="ltr" ${disabled}`)}
      ${A.field("mobile",l("تلفن همراه","Mobile"),text(row,"mobile"),"tel",`maxlength="40" dir="ltr" ${disabled}`)}
      ${fullArea("address",l("آدرس","Address"),text(row,"address"),`maxlength="1000" ${disabled}`)}
      ${fullArea("notes",l("یادداشت و حوزه همکاری","Notes / collaboration area"),text(row,"notes"),`maxlength="5000" ${disabled}`)}
      </div>`,async fd=>{if(readOnly)return;saved=await A.save("contacts",{...(saved||{}),...Object.fromEntries(["name","englishName","title","company","email","phone","mobile","address","clientId","notes"].map(key=>[key,val(fd,key)]))});},{readOnly});
  }
  A.actions["new-contact"]=()=>openContact(); A.actions["edit-contact"]=id=>openContact(id);

  const permissionsFor = item => item.role==="OWNER" ? l("تمام بخش‌ها، کارکنان، تنظیمات و مالی", "All office areas, staff, settings and finance") : [
    ["PM","ADMIN"].includes(item.role) ? l("اطلاعات مشتریان و مخاطبان", "Clients and contacts") : l("پروژه‌های واگذارشده", "Assigned projects"),
    item.role==="PM" ? l("مدیریت برنامه و تخصیص وظایف", "Project schedule and assignments") : l("وظایف خود، زمان و مدارک مرتبط", "Own tasks, time and related files"),
    item.financeAccess ? l("امور مالی مجاز", "Finance authorised") : l("بدون دسترسی مالی", "No finance access")
  ].join(" · ");
  const workload = employee => {
    const own=list("tasks").filter(task=>task.assigneeId===employee.id), active=own.filter(task=>task.status!=="DONE");
    const planned=active.reduce((sum,task)=>sum+Number(task.durationDays||0)*Number(A.data.office?.workdayHours||8),0);
    const actual=list("timeEntries").filter(entry=>entry.employeeId===employee.id).reduce((sum,entry)=>sum+Number(entry.hours||0),0);
    return {own,active,planned,actual};
  };
  A.views.team=()=> A.heading(l("مدیریت کارکنان", "Staff management"),l("مشخصات، مسئولیت‌ها، حساب ورود، مجوزها و ظرفیت تیم", "Profiles, responsibilities, sign-in accounts, permissions and team capacity"),A.canManage()?A.btn(l("کارمند جدید","New employee"),"new-employee","","primary"):"")+
    note(l("عنوان شغلی به‌تنهایی مجوز حرفه‌ای یا دسترسی مالی ایجاد نمی‌کند. دسترسی مالی فقط با انتخاب صریح مدیر دفتر فعال می‌شود.","A job title is not a professional certification or finance permission. Finance access requires an explicit office owner grant."))+
    A.table([l("کارمند / کد","Employee / code"),l("سمت و نقش","Job title / role"),l("تماس","Contact"),l("ظرفیت روزانه","Daily capacity"),l("بار باز / زمان واقعی","Open workload / actual time"),l("دسترسی / وضعیت","Access / status"),l("اقدام","Action")],search(list("employees")).map(row=>{const w=workload(row);return `<tr><td><div class="staff-identity">${A.profileAvatar?.(row)||""}<div><strong>${e(displayName(row))}</strong><div class="cell-meta">${e(row.employeeCode||"—")}</div></div></div></td><td>${e(row.title||roleName(row.role))}<div class="cell-meta">${e(roleName(row.role))}</div></td><td>${contactLines(row)}</td><td>${A.n(row.capacityHours||8)} ${l("ساعت","hours")}</td><td>${A.n(w.active.length)} ${l("وظیفه باز","open tasks")}<div class="cell-meta">${A.n(w.planned)} ${l("ساعت برآورد باز","open estimated hours")} · ${A.n(w.actual)} ${l("ساعت ثبت‌شده","logged hours")}</div></td><td>${A.badge(row.active===false?l("غیرفعال","Inactive"):l("فعال","Active"),row.active===false?"gray":"")}<div class="cell-meta">${e(row.role==="OWNER"?l("مدیر دفتر","Office owner"):row.financeAccess?l("دارای مجوز مالی","Finance authorised"):l("دسترسی عملیاتی","Operations"))}</div></td><td><div class="inline-actions">${A.btn(A.canManage()?editLabel():l("مشاهده","View"),"edit-employee",row.id)}${deleteButton("employees",row)}</div></td></tr>`;}))+
    section(l("الگوهای مسئولیت دفتر معماری","Architecture practice role templates"),A.table([l("عنوان","Role"),l("مسئولیت اصلی","Main responsibility"),l("محدوده پیشنهادی در برنامه","Suggested app scope")],roleDefinitions.map(row=>`<tr><td>${e(l(row[1],row[2]))}</td><td class="wrap">${e(l(row[3],row[4]))}</td><td class="wrap">${e(permissionsFor({role:row[0],financeAccess:false}))}</td></tr>`)),l("شرح‌ها بر پایه منابع BLS تدوین شده‌اند؛ نقش‌های مهندسی و پیگیری اجرا الگوهای قابل تنظیم دفترند.","Descriptions draw on BLS references; engineering and site coordination are configurable office templates."));

  function openEmployee(id) {
    let saved=find("employees",id);const row=saved||{},readOnly=!A.canManage(),disabled=readOnly?"disabled":"";
    const roleOptions=roleDefinitions.filter(r=>r[0]!=="OWNER"||row.role==="OWNER").map(r=>[r[0],l(r[1],r[2])]);
    const w=saved?workload(saved):null;
    const html=`<div class="form-grid">
      ${A.field("name",l("نام و نام خانوادگی","Full name"),text(row,"name"),"text",`required maxlength="160" ${disabled}`)}
      ${englishNameField(row,disabled)}
      ${A.field("employeeCode",l("کد پرسنلی","Employee code"),text(row,"employeeCode"),"text",`maxlength="50" dir="ltr" ${disabled}`)}
      ${A.select("role",l("نقش دسترسی در سامانه","Application access role"),roleOptions,row.role||"MEMBER",`${disabled} data-employee-role`)}
      ${A.field("title",l("عنوان شغلی","Job title"),row.title||roleName(row.role||"MEMBER"),"text",`required maxlength="160" ${disabled}`)}
      <div class="full"><p class="notice" id="employee-role-description">${e(roleDescription(row.role||"MEMBER"))}</p></div>
      ${A.field("email",l("ایمیل کاری","Work email"),text(row,"email"),"email",`maxlength="200" dir="ltr" ${disabled}`)}
      ${A.field("phone",l("تلفن / داخلی","Telephone / extension"),text(row,"phone"),"tel",`maxlength="40" dir="ltr" ${disabled}`)}
      ${A.field("mobile",l("تلفن همراه","Mobile"),text(row,"mobile"),"tel",`maxlength="40" dir="ltr" ${disabled}`)}
      ${A.canManage()?A.field("nationalId",l("کد ملی / شناسه هویتی","National identifier"),text(row,"nationalId"),"text",`maxlength="40" dir="ltr" ${disabled}`):""}
      ${A.select("employmentType",l("نوع همکاری","Employment type"),[["FULL_TIME",l("تمام‌وقت","Full time")],["PART_TIME",l("پاره‌وقت","Part time")],["CONTRACT",l("قراردادی / مشاور","Contract / consultant")],["INTERN",l("کارآموز","Intern")]],row.employmentType||"FULL_TIME",disabled)}
      ${A.field("startDate",l("تاریخ شروع همکاری","Start date"),text(row,"startDate"),"date",disabled)}
      ${A.field("capacityHours",l("ظرفیت کاری روزانه (ساعت)","Daily capacity (hours)"),row.capacityHours??8,"number",`required min="1" max="24" step="0.5" ${disabled}`)}
      ${fullArea("skills",l("تخصص‌ها، نرم‌افزارها و مسئولیت‌ها","Specialties, software and responsibilities"),text(row,"skills"),`maxlength="5000" ${disabled}`)}
      ${A.canManage()?fullArea("address",l("آدرس کامل","Full address"),text(row,"address"),`maxlength="1000" ${disabled}`):""}
      ${A.canManage()?`<div class="full"><h3>${l("حساب کاربری و مجوزها","Sign-in and permissions")}</h3>${note(l("برای ساخت حساب ورود، نام کاربری و رمز حداقل ۱۰ کاراکتری وارد کنید. خالی‌گذاشتن رمز هنگام ویرایش، رمز قبلی را نگه می‌دارد.","Provide a login and a password of at least 10 characters to enable sign-in. Leave the password blank when editing to retain the existing password."))}</div>
      ${A.field("login",l("نام کاربری (اختیاری)","Login (optional)"),text(row,"login"),"text",`maxlength=80 autocomplete=off dir=ltr ${row.id===A.user.id?"readonly":""}`)}
      ${row.id===A.user.id?`<div class="full">${note(l("برای تغییر رمز خود، از بخش امنیت حساب استفاده کنید و رمز فعلی را تأیید کنید.","Change your own password in Account security and confirm your current password."))}${A.btn(l("امنیت حساب من","My account security"),"people-own-security","","secondary")}</div>`:A.field("password",l("رمز جدید (اختیاری)","New password (optional)"),"","password","minlength=10 maxlength=256 autocomplete=new-password dir=ltr")}
      <div class="full">${checkbox("financeAccess",l("مجوز امور مالی و اسناد محرمانه مالی","Allow finance and confidential financial documents"),row.role==="OWNER"||row.financeAccess===true,row.role==="OWNER"?"disabled":"")}${checkbox("active",l("کارمند فعال / مجاز به ورود","Active employee / sign-in allowed"),row.active!==false,row.id===A.user.id?"disabled":"")}</div>`:""}
      ${A.canManage()?`<fieldset class="full project-access-grants"><legend>${l("پروژه‌های مجاز کارمند","Employee project access")}</legend><p class="mini-note">${l("دسترسی صریح را انتخاب کنید. مدیریت پروژه یا داشتن وظیفه هم دسترسی می‌دهد؛ برای لغو کامل، آن مسئولیت‌ها را نیز تغییر دهید. مجوز مالی فقط در همین پروژه‌های مجاز اعمال می‌شود.","Choose explicit project grants. Managing a project or owning a task also grants access; remove those assignments to fully revoke access. Finance permission applies only to accessible projects.")}</p><div class="participant-grid">${list("projects").map(project=>`<label class="check-row"><input type="checkbox" name="projectIds" value="${e(project.id)}" ${(row.projectIds||[]).includes(project.id)?"checked":""} ${row.role==="OWNER"?"disabled":""}><span>${e(displayName(project))}</span></label>`).join("")||note(l("پروژه‌ای ثبت نشده است.","No projects yet."))}</div></fieldset>`:""}
      ${saved?`<div class="full">${section(l("خلاصه وظایف و ظرفیت","Assignments and capacity"),`<p>${e(permissionsFor(row))}</p><p>${A.n(w.active.length)} ${l("وظیفه باز","open tasks")} · ${A.n(w.planned)} ${l("ساعت برآورد باز","open estimated hours")} · ${A.n(w.actual)} ${l("ساعت واقعی ثبت‌شده","actual logged hours")}</p>${w.own.map(task=>`<p>• ${e(task.title)} — ${e(A.name("projects",task.projectId))}</p>`).join("")}`)}</div>`:""}
      </div>`;
    A.openDialog(saved?l("پرونده کارمند","Employee profile"):l("کارمند جدید","New employee"),html,async fd=>{
      if(readOnly)return;
      const login=val(fd,"login"),password=val(fd,"password");
      if(!saved?.login&&login&&!password)throw new Error(l("برای فعال‌سازی ورود کارمند، رمز عبور را وارد کنید.","Enter a password to activate this employee's login."));
      if(password&&!login)throw new Error(l("برای رمز جدید، نام کاربری هم لازم است.","A login is required with a password."));
      if(password&&password.length<10)throw new Error(l("رمز عبور باید حداقل ۱۰ کاراکتر داشته باشد.","The password must contain at least 10 characters."));
      const record={...(saved||{}),...Object.fromEntries(["name","englishName","employeeCode","role","title","email","phone","mobile","nationalId","address","skills","employmentType","startDate","login"].map(key=>[key,val(fd,key)])),capacityHours:Number(fd.get("capacityHours")),financeAccess:val(fd,"role")==="OWNER"||fd.has("financeAccess"),active:row.id===A.user.id?true:fd.has("active")};
      record.projectIds=[...new Set([...fd.getAll("projectIds").map(String),...(row.projectIds||[]).filter(pid=>!list("projects").some(p=>p.id===pid))])];
      if(password)record.password=password;
      saved=await A.save("employees",record);
    },{readOnly});
  }
  A.actions["new-employee"]=()=>openEmployee();A.actions["edit-employee"]=id=>openEmployee(id);
  A.actions["people-own-security"]=()=>{document.getElementById("editor")?.close();A.actions["security-open"]?.();};

  let meetingProject="";
  const meetingStatus=code=>({PLANNED:l("برنامه‌ریزی‌شده","Planned"),HELD:l("برگزارشده","Held"),CANCELLED:l("لغوشده","Cancelled")}[code]||code);
  A.views.meetings=()=>{
    const inProject=A.state.view==="project",effectiveProject=inProject?A.state.projectId:meetingProject;
    const rows=search(list("meetings")).filter(row=>!effectiveProject||row.projectId===effectiveProject).sort((x,y)=>(y.date||"").localeCompare(x.date||""));
    return A.heading(l("جلسات و صورتجلسه‌ها","Meetings and minutes"),l("شرکت‌کنندگان، دستور جلسه، تصمیم‌ها، پیگیری‌ها و اسناد هر جلسه","Participants, agendas, decisions, follow-ups and meeting files"),A.btn(l("جلسه جدید","New meeting"),"new-meeting","","primary"))+
      `<div class="toolbar"><div class="filter-group">${A.select("meetingProject",l("فیلتر پروژه","Project filter"),[["",l("همه پروژه‌ها","All projects")],...A.allProjects().map(project=>[project.id,A.name("projects",project.id)])],effectiveProject,inProject?"disabled":"data-meeting-project")}</div><span class="count-label">${A.n(rows.length)} ${l("جلسه","meetings")}</span></div>`+
      A.table([l("جلسه / پروژه","Meeting / project"),l("زمان / محل","Time / location"),l("طرفین جلسه","Participants"),l("اسناد همین جلسه","This meeting’s files"),l("وضعیت","Status"),l("اقدام","Action")],rows.map(row=>`<tr><td><strong>${e(row.title)}</strong><div class="cell-meta">${e(A.name("projects",row.projectId))}</div></td><td>${A.date(row.date)} <bdi>${e(row.time||"")}${row.endTime?`–${e(row.endTime)}`:""}</bdi><div class="cell-meta">${e(row.location)}</div></td><td class="wrap">${e((row.participantIds||[]).map(personId=>A.name("employees",personId)).filter(Boolean).join("، ")||"—")}<div class="cell-meta wrap">${e(row.externalParticipants||"")}</div></td><td class="meeting-files-cell">${A.meetingFilesList(row.id,row.projectId)}</td><td>${A.badge(meetingStatus(row.status),row.status==="CANCELLED"?"gray":row.status==="HELD"?"":"blue")}</td><td>${A.btn(editLabel(),"edit-meeting",row.id)}</td></tr>`));
  };
  function openMeeting(id) {
    let saved=find("meetings",id);if(id&&!saved)return;
    const row=saved||{},projectId=row.projectId||A.state.projectId||list("projects")[0]?.id||"",readOnly=!!saved&&!A.canEditMeeting(saved),planning=A.canPlan(projectId),participants=row.participantIds||[A.user.id];
    if(!saved&&!list("projects").length){A.toast(l("ابتدا یک پروژه ثبت کنید.","Create a project first."));return;}
    const html=`<div class="form-grid">
      ${A.field("title",l("عنوان جلسه","Meeting title"),text(row,"title"),"text","required maxlength=200")}
      ${A.select("projectId",l("پروژه","Project"),list("projects").map(project=>[project.id,displayName(project)]),projectId,saved&&!planning?"disabled":"required")}
      ${A.select("visibility",l("محدوده مشاهده جلسه","Meeting visibility"),[["PROJECT",l("اعضای پروژه","Project members")],["PARTICIPANTS",l("فقط شرکت‌کنندگان و مدیر پروژه","Participants and project manager only")]],row.visibility||"PROJECT",planning?"":"disabled")}
      ${A.field("date",l("تاریخ","Date"),row.date||A.today(),"date","required")}
      ${A.field("time",l("ساعت شروع","Start time"),row.time||"10:00","time","required")}
      ${A.field("endTime",l("ساعت پایان","End time"),row.endTime||"11:00","time","required")}
      ${A.field("location",l("محل / لینک جلسه","Location / meeting link"),text(row,"location"),"text","maxlength=500")}
      ${A.select("status",l("وضعیت","Status"),["PLANNED","HELD","CANCELLED"].map(code=>[code,meetingStatus(code)]),row.status||"PLANNED")}
      <fieldset class="full"><legend>${l("شرکت‌کنندگان دفتر","Office participants")}</legend><div class="participant-grid">${[...list("employees"),...(A.data.history?.employees||[]).filter(employee=>participants.includes(employee.id))].filter(employee=>employee.active!==false||participants.includes(employee.id)).map(employee=>`<label class="check-row"><input type="checkbox" name="participantIds" value="${e(employee.id)}" ${participants.includes(employee.id)?"checked":""} ${saved&&!planning?"disabled":""}><span>${e(displayName(employee))} <small class="muted">${e(employee.title||"")}</small></span></label>`).join("")}</div></fieldset>
      ${fullArea("externalParticipants",l("طرفین بیرونی جلسه؛ نام، سازمان و راه تماس","External participants: name, organisation and contact"),text(row,"externalParticipants"),"maxlength=5000")}
      ${fullArea("agenda",l("دستور جلسه","Agenda"),text(row,"agenda"),"maxlength=10000")}
      ${fullArea("minutes",l("متن صورتجلسه","Meeting minutes"),text(row,"minutes"),"maxlength=20000")}
      ${fullArea("decisions",l("تصمیم‌ها و تأییدها","Decisions and approvals"),text(row,"decisions"),"maxlength=10000")}
      ${fullArea("actionItems",l("اقدامات بعدی؛ مسئول و مهلت هر اقدام","Follow-up actions: owner and deadline"),text(row,"actionItems"),"maxlength=10000")}
      <div class="full">${!readOnly?A.fileInput("attachments",l("اسناد و پیوست‌های صورتجلسه","Minutes and meeting attachments")):""}${saved?`<section class="meeting-files-section"><h3>${l("اسناد همین جلسه","This meeting’s files")}</h3>${A.meetingFilesList(saved.id,saved.projectId)}</section>`:""}</div>
      ${note(l("پیوست‌ها محرمانگی جلسه را به ارث می‌برند. ویرایش محتوا برای شرکت‌کنندگان و مدیر پروژه است؛ تغییر محرمانگی و طرفین فقط با مدیر پروژه است.","Attachments inherit meeting privacy. Participants and the project manager can edit content; only the project manager changes privacy and participants."))}
      </div>`;
    A.openDialog(saved?l("ویرایش جلسه و صورتجلسه","Edit meeting and minutes"):l("جلسه جدید","New meeting"),html,async(fd,form)=>{
      if(readOnly)return;
      if(val(fd,"endTime")<=val(fd,"time"))throw Error(l("ساعت پایان باید بعد از شروع باشد.","End time must be after start time."));
      const target=saved&&!planning?saved.projectId:val(fd,"projectId"),canPlan=A.canPlan(target);
      const record={...(saved||{}),...Object.fromEntries(["title","date","time","endTime","location","externalParticipants","agenda","minutes","decisions","actionItems","status"].map(key=>[key,val(fd,key)])),projectId:target,visibility:canPlan?val(fd,"visibility")||"PROJECT":row.visibility||"PROJECT",participantIds:saved&&!planning?saved.participantIds:fd.getAll("participantIds").map(String)};
      saved=await A.save("meetings",record);await A.upload(form.elements.attachments.files,{scope:"PROJECT",projectId:saved.projectId,meetingId:saved.id});
    },{readOnly});
    const form=document.getElementById("editorForm");if(readOnly)for(const field of form.querySelectorAll("input,select,textarea"))field.disabled=true;
    if(!saved)form.elements.projectId.addEventListener("change",()=>{const privacy=form.elements.visibility;privacy.disabled=!A.canPlan(form.elements.projectId.value);if(privacy.disabled)privacy.value="PROJECT";});
  }
  A.actions["new-meeting"]=()=>openMeeting();A.actions["edit-meeting"]=id=>openMeeting(id);

  const officeFields=[
    ["name","نام نمایشی دفتر","Office display name","text","required maxlength=160"],
    ["legalName","نام ثبتی / حقوقی","Registered / legal name","text","maxlength=200"],
    ["registrationNo","شماره ثبت","Registration number","text","maxlength=50"],
    ["taxId","شناسه مالیاتی / اقتصادی","Tax identifier","text","maxlength=50 dir=ltr"],
    ["email","ایمیل دفتر","Office email","email","maxlength=200 dir=ltr"],
    ["phone","تلفن دفتر","Office telephone","tel","maxlength=40 dir=ltr"],
    ["mobile","تلفن همراه دفتر","Office mobile","tel","maxlength=40 dir=ltr"],
    ["website","وب‌سایت","Website","url","maxlength=300 dir=ltr"],
    ["country","کشور","Country","text","maxlength=100"],
    ["province","استان / منطقه","Province / region","text","maxlength=100"],
    ["city","شهر","City","text","maxlength=100"],
    ["postalCode","کد پستی","Postal code","text","maxlength=30 dir=ltr"]
  ];
  const motionCopyFields=[
    ["location","عنوان موقعیت", "Location label"],["tagline","شعار بالای صحنه","Top tagline"],["kicker","عنوان کوتاه","Kicker"],["headline","تیتر اصلی","Main headline"],["description","متن معرفی","Introduction"],
    ["stepPlan","گام نقشه دوبعدی","2D plan step"],["stepModel","گام مدل سه‌بعدی","3D model step"],["stepBuild","گام ساخت رباتیک","Robotic build step"],["projectTitle","عنوان پروژه نمایشی","Display project title"],["projectCaption","توضیح پایین صحنه","Scene caption"],
    ["stageDraft","مرحله طراحی نقشه","Floor-plan stage"],["stage3d","مرحله مدل سه‌بعدی","3D model stage"],["stageFoundation","مرحله پی‌سازی","Foundation stage"],["stageRobotic","مرحله ساخت رباتیک","Robotic construction stage"],["stageFacade","مرحله نمای شیشه‌ای","Glass facade stage"],["stageRoof","مرحله تکمیل سقف","Roof completion stage"],["stageComplete","مرحله پایانی","Final stage"]
  ];
  const motionSizeFields=[
    ["location","اندازه موقعیت","Location size",8,16],["tagline","اندازه شعار","Tagline size",8,18],["kicker","اندازه عنوان کوتاه","Kicker size",10,22],["headline","اندازه تیتر اصلی","Headline size",22,52],["description","اندازه متن معرفی","Description size",10,22],["process","اندازه گام‌ها","Process step size",8,16],["projectTitle","اندازه عنوان پروژه","Project title size",8,18],["projectCaption","اندازه توضیح پایین","Caption size",8,16],["stage","اندازه متن مرحله ساخت","Construction stage size",9,20]
  ];
  const motionLayoutFields=[
    ["location","موقعیت عنوان موقعیت","Location label position"],["tagline","موقعیت شعار","Tagline position"],["kicker","موقعیت عنوان کوتاه","Kicker position"],["headline","موقعیت تیتر اصلی","Main headline position"],["description","موقعیت متن معرفی","Introduction position"],["stepPlan","نمایش گام نقشه دوبعدی","Show 2D plan step"],["stepModel","نمایش گام مدل سه‌بعدی","Show 3D model step"],["stepBuild","نمایش گام ساخت رباتیک","Show robotic build step"],["process","موقعیت گام‌های ساخت","Process steps position"],["projectTitle","موقعیت عنوان پروژه","Project title position"],["projectCaption","موقعیت توضیح پایین","Caption position"],["stage","موقعیت مرحله ساخت","Construction stage position"]
  ];
  function motionEditorRows(motion,sizes,copy){
    const stageKeys=["stageDraft","stage3d","stageFoundation","stageRobotic","stageFacade","stageRoof","stageComplete"];
    const steps=["stepPlan","stepModel","stepBuild"];
    return motionLayoutFields.map(([key,fa,en])=>{
      const item=motion.layout?.[key]||{visible:true,x:50,y:50};
      const size=motionSizeFields.find(row=>row[0]===key)||motionSizeFields.find(row=>row[0]==="process");
      const keys=key==="stage"?stageKeys:key==="process"?[]:[key];
      const text=key==="process"?`<p class="mini-note">${e(l("متن، نمایش و جایگاه هر گام در ردیف همان گام تنظیم می‌شود.","Each step’s text, visibility and position are edited in its own row."))}</p>`:keys.map(textKey=>{const meta=motionCopyFields.find(row=>row[0]===textKey)||[textKey,textKey,textKey];return `<div class="motion-inline-copy-set"><strong>${e(l(meta[1],meta[2]))}</strong>${["fa","en"].map(lang=>`<label class="motion-inline-copy"><span>${lang==="fa"?l("متن فارسی","Persian text"):l("متن انگلیسی","English text")}</span><textarea name="motionCopy_${lang}_${textKey}" maxlength="120" rows="2">${e(copy[lang]?.[textKey]||"")}</textarea></label>`).join("")}</div>`;}).join("");
      const sizeControl=key==="process"||key==="stage"||motionSizeFields.some(row=>row[0]===key)?`${A.field(`motionSize_${size[0]}`,l(size[1],size[2]),sizes[size[0]]??size[3],"number",`required min=${size[3]} max=${size[4]} step=1`)}<small class="field-hint">${e(l(`محدوده مجاز: ${size[3]} تا ${size[4]} پیکسل`,`Allowed: ${size[3]}–${size[4]} px`))}</small>`:`<small class="field-hint motion-shared-size">${e(l("اندازه گام‌ها در ردیف «گام‌های ساخت» تنظیم می‌شود.","Step size is set in the process row."))}</small>`;
      return `<article class="motion-editor-row" data-motion-editor-key="${key}"><div class="motion-row-title"><strong>${e(l(fa,en))}</strong><label class="check-row"><input type="checkbox" name="motionVisible_${key}" ${item.visible!==false?"checked":""}><span>${l("نمایش داده شود","Show")}</span></label></div><div class="motion-row-fields"><div class="motion-row-text">${text}</div><div class="motion-row-size">${sizeControl}</div><div class="motion-row-position"><div class="motion-xy-grid">${A.field(`motionX_${key}`,"X",item.x,"number","required min=0 max=100 step=1")}${A.field(`motionY_${key}`,"Y",item.y,"number","required min=0 max=100 step=1")}</div><small class="field-hint">${e(l("محدوده مجاز: ۰ تا ۱۰۰ درصد","Allowed: 0–100%"))}${steps.includes(key)?`<br>${e(l("نسبت به قاب گام‌های ساخت؛ با جابه‌جایی گروه، همه گام‌ها حرکت می‌کنند.","Relative to the process frame; moving the group carries every step."))}`:""}</small></div></div></article>`;
    }).join("");
  }
  A.views.settings=()=>{
    const o=A.data.office||{},motion=o.loginMotion||{};
    const tabs=[
      ["office",l("مشخصات دفتر و سربرگ","Office & letterhead")],
      ["schedule",l("زمان، زبان و تقویم","Time, language & calendar")],
      ["appearance",l("ظاهر صفحه ورود","Sign-in appearance")],
      ...(A.canManage()&&A.chatSettingsCard?[["chat",l("گفت‌وگو","Conversations")]]:[]),
      ...(A.canManage()?[["shortcut",l("شبکه و میانبر همکاران","Network & shortcut")]]:[]),
      ...(A.canFinance()&&A.finance?.accountsPanel?[["accounts",l("حساب‌های بانکی دفتر","Office bank accounts")]]:[])
    ];
    const activeTab=tabs.some(([id])=>id===A.state.settingsTab)?A.state.settingsTab:tabs[0][0];
    A.state.settingsTab=activeTab;
    const renderTabContent=()=>{
      if(activeTab==="office"){
        const details=officeFields.map(([key,fa,en])=>`<div><dt>${e(l(fa,en))}</dt><dd><bdi>${e(o[key]||"—")}</bdi></dd></div>`).join("")+`<div><dt>${e(l("آدرس کامل","Full address"))}</dt><dd>${e(o.address||"—")}</dd></div>`;
        const letterhead=section(l("سربرگ مکاتبات","Letterhead"),`${note(l("سربرگ ذخیره‌شده برای مکاتبات نسخه بعد آماده می‌ماند.","The saved letterhead will be available for correspondence in a future version."))}${o.letterheadFileId?`<a class="button secondary" href="/api/files/${encodeURIComponent(o.letterheadFileId)}/download">${l("دانلود سربرگ ذخیره‌شده","Download saved letterhead")}</a><img class="letterhead-preview" src="${e(A.filePreview(o.letterheadFileId))}" alt="${e(l("پیش‌نمایش سربرگ شرکت","Company letterhead preview"))}">`:note(l("سربرگ هنوز بارگذاری نشده است.","No letterhead has been uploaded."))}`);
        return `<div class="settings-topic-grid">${section(l("مشخصات دفتر","Office details"),`${o.logoFileId?`<img class="office-logo" src="${e(A.filePreview(o.logoFileId))}" alt="${e(l("لوگوی دفتر","Office logo"))}">`:""}<h2>${e(o.name||l("دفتر معماری","Architecture office"))}</h2><dl class="definition-list">${details}</dl>${A.canManage()?A.btn(l("ویرایش مشخصات دفتر","Edit office details"),"edit-office-profile","","small primary"):""}`)}${letterhead}</div>`;
      }
      if(activeTab==="schedule"){
        const schedule=`<dl class="definition-list"><div><dt>${l("زبان پیش‌فرض","Default language")}</dt><dd>${e(o.defaultLanguage==="en"?"English":"فارسی")}</dd></div><div><dt>${l("نوع تقویم","Calendar")}</dt><dd>${e(o.calendar==="gregory"?l("میلادی","Gregorian"):l("شمسی","Persian"))}</dd></div><div><dt>${l("منطقه زمانی","Time zone")}</dt><dd><bdi>${e(o.timezone||"Asia/Tehran")}</bdi></dd></div><div><dt>${l("واحد پول پیش‌فرض","Default currency")}</dt><dd>${e(A.currencyLabel?A.currencyLabel(o.currency||"IRR"):o.currency||"IRR")}</dd></div><div><dt>${l("ساعت هر روز کاری","Hours per workday")}</dt><dd>${A.n(o.workdayHours||8)}</dd></div><div><dt>${l("روزهای کاری","Working days")}</dt><dd>${e((o.workdays||[1,2,3,4,5]).map(day=>dayLabel(day)).join("، "))}</dd></div></dl>`;
        return `<div class="settings-tab-panel">${section(l("زمان، زبان و تقویم","Time, language and calendar"),`${schedule}${A.canManage()?A.btn(l("ویرایش زمان و تقویم","Edit time and calendar"),"edit-office-schedule","","small primary"):""}`)}</div>`;
      }
      if(activeTab==="appearance"){
        const motionFile=find("files",motion.fileId),motionPreview=motionFile?(motionFile.mime?.startsWith("video/")?`<video class="motion-settings-preview" src="/api/branding/motion" controls muted playsinline preload="metadata"></video>`:`<img class="motion-settings-preview" src="/api/branding/motion" alt="${e(l("پویانمایی فعلی صفحه ورود","Current login motion"))}">`):note(l("پویانمایی پیش‌فرض فعال است.","The built-in animation is active."));
        return `<div class="settings-tab-panel">${section(l("ظاهر صفحه ورود","Sign-in appearance"),`${motionPreview}${note(l("قاب با نسبت ثابت ۸۰۰×۵۴۰ (۴۰:۲۷) در نمایشگرهای بزرگ به‌صورت انعطاف‌پذیر بزرگ می‌شود. برای بهترین کیفیت همین نسبت را رعایت کنید؛ حجم فایل حداکثر ۲۰ مگابایت است.","The frame keeps an 800×540 (40:27) ratio and scales up responsively on larger displays. Keep this ratio for best quality; files are limited to 20 MB."))}<dl class="definition-list"><div><dt>${l("شفافیت پس‌زمینه متن‌ها","Text background transparency")}</dt><dd>${A.n(motion.textTransparency??20)}٪</dd></div><div><dt>${l("شفافیت تصویر یا پویانمایی","Image or animation transparency")}</dt><dd>${A.n(motion.mediaTransparency??0)}٪</dd></div></dl>${A.canManage()?`<div class="settings-actions">${A.btn(l("ویرایش پویانمایی و متن‌ها","Edit animation and text"),"edit-login-motion","","small primary")}${A.btn(l("بازگردانی پیش‌فرض‌ها","Restore defaults"),"reset-login-motion","","small secondary")}</div>`:""}`)}</div>`;
      }
      if(activeTab==="chat"&&A.canManage()&&A.chatSettingsCard)return `<div class="settings-tab-panel">${A.chatSettingsCard()}</div>`;
      if(activeTab==="shortcut"&&A.canManage()){
        setTimeout(loadOfficeShortcutInfo,0);
        return `<div class="settings-tab-panel">${section(l("میانبر دسترسی همکاران","Staff access shortcut"),`<div class="office-shortcut" data-office-shortcut><p>${e(l("بسته میانبر ویندوزی را بسازید و با روش دلخواه برای همکاران بفرستید. نشانی شبکه و پورت فعال از همین رایانه خوانده می‌شوند.","Create a Windows shortcut package and share it with colleagues. The network address and active port are read from this computer."))}</p><div class="office-shortcut-fields"><label><span>${e(l("نشانی شبکهٔ شناسایی‌شده","Detected network address"))}</span><select data-shortcut-address disabled><option value="">${e(l("در حال شناسایی…","Detecting…"))}</option></select></label><label><span>${e(l("پورت نصب","Installed port"))}</span><input data-shortcut-port type="number" dir="ltr" readonly></label></div><p class="mini-note" data-shortcut-status aria-live="polite">${e(l("در حال خواندن نشانی و پورت از سرور…","Reading the server address and port…"))}</p><button type="button" class="button primary" data-action="download-office-shortcut" disabled>${e(l("ساخت و دانلود بسته میانبر","Create and download shortcut package"))}</button></div>`)}</div>`;
      }
      if(activeTab==="accounts"&&A.canFinance()&&A.finance?.accountsPanel)return `<div class="settings-tab-panel">${A.finance.accountsPanel("DESTINATION")}</div>`;
      return "";
    };
    const tabBar=`<div class="tabs settings-tabs" role="tablist" aria-label="${e(l("بخش‌های تنظیمات","Settings sections"))}">${tabs.map(([id,title])=>`<button type="button" role="tab" aria-selected="${id===activeTab}" class="${id===activeTab?"active":""}" data-action="settings-tab" data-id="${id}">${e(title)}</button>`).join("")}</div>`;
    return A.heading(l("تنظیمات","Settings"),l("هر بخش از تنظیمات در سربرگ جداگانه قرار دارد.","Each settings topic is organized into its own tab."))+tabBar+renderTabContent();
  };
  async function loadOfficeShortcutInfo(){
    const box=document.querySelector("[data-office-shortcut]");if(!box||!A.canManage())return;
    const select=box.querySelector("[data-shortcut-address]"),port=box.querySelector("[data-shortcut-port]"),status=box.querySelector("[data-shortcut-status]"),button=box.querySelector('[data-action="download-office-shortcut"]');
    try{
      const info=await A.api("/api/admin/shortcut");if(!box.isConnected)return;port.value=info.port==null?"":String(info.port);select.replaceChildren();
      for(const item of info.addresses||[]){const option=document.createElement("option");option.value=item.address;option.textContent=(item.interfaceName?item.interfaceName+" · ":"")+item.address;select.append(option);}
      select.disabled=!info.available;button.disabled=!info.available;
      status.textContent=info.available?l("آدرس و پورت از تنظیم واقعی سرور خوانده شد. در صورت چند رابط شبکه، نشانی مناسب شبکهٔ دفتر را انتخاب کنید.","Address and port were read from the running server. If several network adapters are listed, choose the one used by the office network."):info.reason||l("نشانی شبکه‌ای برای اشتراک میانبر پیدا نشد.","No shareable local network address was found.");
    }catch(error){if(!box.isConnected)return;select.disabled=true;button.disabled=true;status.textContent=error.message;}
  }
  A.actions["download-office-shortcut"]=async(_id,button)=>{
    const box=button.closest("[data-office-shortcut]"),select=box?.querySelector("[data-shortcut-address]"),status=box?.querySelector("[data-shortcut-status]");if(!select?.value)return;
    button.disabled=true;
    try{
      const target=new URL("/api/admin/shortcut/download",location.origin);target.searchParams.set("address",select.value);const link=document.createElement("a");link.href=target.href;link.target="_blank";link.rel="noopener";document.body.append(link);link.click();link.remove();
      status.textContent=l("بسته میانبر با نشانی و پورت فعلی دانلود شد. آن را برای همکاران بفرستید؛ پس از استخراج فایل ZIP، فایل .url را باز کنند.","The shortcut package with the current address and port was downloaded. Share it with colleagues; after extracting the ZIP, they can open the .url file.");
    }catch(error){status.textContent=error.message;await loadOfficeShortcutInfo();}
    finally{if(button.isConnected)button.disabled=!select.value;}
  };
  function dayLabel(day){return l(["یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه","شنبه"][day],["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][day]);}
  function openOfficeProfile(){
    if(!A.canManage())return;
    const current=A.data.office||{};
    const html=`<div class="form-grid">${officeFields.map(([key,fa,en,type,extra])=>A.field(key,l(fa,en),text(current,key),type,extra)).join("")}${fullArea("address",l("آدرس کامل دفتر","Complete office address"),text(current,"address"),"maxlength=1000")}
      <div class="full"><label>${e(l("لوگوی دفتر (PNG / JPG / WEBP)","Office logo (PNG / JPG / WEBP)"))}<input type="file" name="officeLogo" accept=".png,.jpg,.jpeg,.webp"></label>${current.logoFileId?`<img class="office-logo" src="${e(A.filePreview(current.logoFileId))}" alt="${e(l("لوگوی فعلی","Current logo"))}">`:""}</div>
      <div class="full"><label>${e(l("سربرگ شرکت (PNG / JPG / WEBP)","Company letterhead (PNG / JPG / WEBP)"))}<input type="file" name="letterhead" accept=".png,.jpg,.jpeg,.webp"></label></div></div>`;
    A.openDialog(l("ویرایش مشخصات دفتر","Edit office details"),html,async(fd,form)=>{
      const changes=Object.fromEntries([...officeFields.map(item=>item[0]),"address"].map(key=>[key,val(fd,key)]));
      for(const [name,key] of [["officeLogo","logoFileId"],["letterhead","letterheadFileId"]]){
        const selected=form.elements[name].files;if(!selected.length)continue;
        if(!/\.(png|jpe?g|webp)$/i.test(selected[0].name))throw new Error(l("فقط تصویر PNG، JPG یا WEBP پذیرفته می‌شود.","Only PNG, JPG and WEBP images are accepted."));
        const uploaded=await A.upload(selected,{scope:"BRAND"});if(uploaded[0])changes[key]=uploaded[0].id;else if(A.uploadWarnings?.length)throw new Error(A.uploadWarnings.join(" · "));
      }
      await A.api("/api/office",{method:"PATCH",body:{version:current.version,...changes}});
    },{wide:true});
  }
  function openOfficeSchedule(){
    if(!A.canManage())return;
    const current=A.data.office||{};
    const html=`<div class="form-grid">${A.select("defaultLanguage",l("زبان پیش‌فرض دفتر","Office default language"),[["fa","فارسی"],["en","English"]],current.defaultLanguage||"fa")}${A.select("calendar",l("نوع تقویم","Calendar"),[["persian",l("شمسی","Persian")],["gregory",l("میلادی","Gregorian")]],current.calendar||"persian")}${A.field("timezone",l("منطقه زمانی (شناسه IANA)","Time zone (IANA identifier)"),current.timezone||"Asia/Tehran","text","required maxlength=100 dir=ltr placeholder=Asia/Tehran")}${A.select("currency",l("واحد پول پیش‌فرض","Default currency"),[["IRR",l("ریال","Iranian rial")],["EUR",l("یورو","Euro")],["USD",l("دلار","US Dollar")]],current.currency||"IRR")}${A.field("workdayHours",l("ساعت در هر روز کاری","Hours per workday"),current.workdayHours||8,"number","required min=1 max=24 step=0.5")}<fieldset class="full"><legend>${l("روزهای کاری برای محاسبه زمان‌بندی","Working days used for scheduling")}</legend><div class="participant-grid">${[6,0,1,2,3,4,5].map(day=>`<label class="check-row"><input type="checkbox" name="workdays" value="${day}" ${(current.workdays||[1,2,3,4,5]).includes(day)?"checked":""}><span>${e(dayLabel(day))}</span></label>`).join("")}</div></fieldset>${note(l("تغییر روزها یا ساعت کاری، برآورد زمان برنامه پروژه‌ها را به‌روز می‌کند. تعطیلات رسمی در این محاسبه وارد نشده‌اند.","Changing working days or hours recalculates project schedule estimates. Public holidays are not included."))}</div>`;
    A.openDialog(l("ویرایش زمان، زبان و تقویم","Edit time, language and calendar"),html,async fd=>{
      const days=fd.getAll("workdays").map(Number);if(!days.length)throw new Error(l("حداقل یک روز کاری را انتخاب کنید.","Select at least one working day."));
      const timezone=val(fd,"timezone");try{new Intl.DateTimeFormat("en",{timeZone:timezone}).format(new Date());}catch{throw new Error(l("منطقه زمانی معتبر نیست؛ برای مثال Asia/Tehran یا Europe/Berlin.","Enter a valid time zone such as Asia/Tehran or Europe/Berlin."));}
      await A.api("/api/office",{method:"PATCH",body:{version:current.version,defaultLanguage:val(fd,"defaultLanguage"),calendar:val(fd,"calendar"),timezone,currency:val(fd,"currency"),workdayHours:Number(fd.get("workdayHours")),workdays:days}});
    },{wide:true});
  }
  function openLoginMotion(){
    if(!A.canManage())return;
    const current=A.data.office||{},motion=current.loginMotion||{},sizes=motion.fontSizes||{},copy=motion.copy||{fa:{},en:{}};
    const numeric=value=>Number(A.latinDigits?A.latinDigits(value):value);
    const mediaTypes={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif",mp4:"video/mp4",webm:"video/webm"};
    let refreshSavedMedia=()=>{};
    const transparencyField=(name,label,value,max)=>`<label class="full transparency-control"><span>${e(label)} <output for="${e(name)}">${A.n(value)}٪</output></span><input id="${e(name)}" name="${e(name)}" type="range" min="0" max="${max}" step="1" value="${value}" data-motion-transparency></label>`;
    const html=`<div class="motion-settings-form"><div class="motion-frame-guide"><div class="motion-frame-example">۸۰۰ × ۵۴۰ · ۴۰:۲۷</div><p>${e(l("قاب نسبت ۴۰:۲۷ دارد و با اندازهٔ پنل و نمایشگر به‌صورت انعطاف‌پذیر بزرگ یا کوچک می‌شود. تصویر داخل قاب کامل و با حاشیهٔ ۱۰ پیکسلی نمایش داده می‌شود؛ برش یا کشیدگی ندارد.","The frame keeps a 40:27 ratio and scales to the panel and display. Images fit completely inside with a 10-pixel inset, without cropping or distortion."))}<br>${e(l("فرمت‌ها: PNG، JPG، WebP، GIF، MP4، WebM · حداکثر حجم: ۲۰ مگابایت","Formats: PNG, JPG, WebP, GIF, MP4, WebM · Maximum file size: 20 MB"))}</p></div>
      <div class="form-grid"><label class="full">${e(l("تصویر یا فایل پویانمایی","Image or animation file"))}<input type="file" name="motionAsset" accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm"></label>
        ${A.select("motionFontFamily",l("فونت متن‌های صفحه ورود","Sign-in text font"),[["vazir",l("وزیر","Vazir")],["tahoma","Tahoma"],["arial","Arial"],["system",l("فونت سیستم","System font")]],motion.fontFamily||"vazir")}
        ${transparencyField("motionTextTransparency",l("میزان شفافیت پس‌زمینهٔ متن‌ها","Text background transparency"),motion.textTransparency??20,80)}
        ${transparencyField("motionMediaTransparency",l("میزان شفافیت تصویر یا پویانمایی","Image or animation transparency"),motion.mediaTransparency??0,70)}
      </div><fieldset class="full motion-settings"><legend>${l("ویرایش متن، اندازه و جایگاه روی تصویر","Edit text, size and position on the artwork")}</legend><p class="mini-note">${l("برای هر نوشته، متن فارسی و انگلیسی، اندازه، نمایش و مختصات X/Y را در یک ردیف تنظیم کنید. هر نوشته فقط داخل قاب تصویر می‌ماند.","Edit Persian and English text, size, visibility and X/Y coordinates together in one row. Every text stays inside the artwork frame.")}</p><div class="motion-editor-list">${motionEditorRows(motion,sizes,copy)}</div></fieldset>
      <section class="full motion-live-preview-panel"><h3>${e(l("پیش‌نمایش زنده","Live preview"))}</h3><p class="mini-note">${e(l("روی نوشته کلیک کنید و با ماوس بکشید؛ مختصات X و Y در ردیف همان نوشته خودکار پر می‌شوند. کلیدهای جهت هم نوشته را جابه‌جا می‌کنند؛ با Shift حرکت ۱۰ درصدی و با Esc لغو کشیدن انجام می‌شود. برای ذخیره از «اعمال تغییرات» استفاده کنید.","Click a caption and drag it; its X/Y fields update automatically. Arrow keys also move it; hold Shift for 10% steps, or press Esc to cancel a drag. Use Apply changes to save."))}</p><div class="motion-preview-selection" role="status" data-motion-selection>${e(l("برای انتخاب، روی یکی از نوشته‌های داخل قاب کلیک کنید.","Click a caption inside the frame to select it."))}</div><div class="motion-live-preview" data-motion-live-preview></div></section></div>`;
    const saveLoginMotion=async(fd,form)=>{
      const nextCopy={fa:{},en:{}};for(const lang of ["fa","en"])for(const [key] of motionCopyFields)nextCopy[lang][key]=String(fd.get(`motionCopy_${lang}_${key}`)??"");
      const fontSizes=Object.fromEntries(motionSizeFields.map(([key])=>[key,numeric(fd.get(`motionSize_${key}`))]));
      const layout=Object.fromEntries(motionLayoutFields.map(([key])=>[key,{visible:fd.get(`motionVisible_${key}`)==="on",x:numeric(fd.get(`motionX_${key}`)),y:numeric(fd.get(`motionY_${key}`))}]));
      for(const key of ["stepPlan","stepModel","stepBuild"]){const old=layout[key]||{x:50,y:50};layout[key]={...old,visible:fd.get(`motionVisible_${key}`)==="on"};}
      const loginMotion={...(current.loginMotion||motion),fontFamily:val(fd,"motionFontFamily"),fontSizes,layout,copy:nextCopy,textTransparency:numeric(fd.get("motionTextTransparency")),mediaTransparency:numeric(fd.get("motionMediaTransparency"))};
      const selected=form.elements.motionAsset.files[0];let motionAsset;
      if(selected){const ext=selected.name.split(".").pop().toLowerCase();if(selected.size>20*1024*1024)throw new Error(l("حجم فایل حداکثر ۲۰ مگابایت است.","The file must be 20 MB or less."));if(!mediaTypes[ext])throw new Error(l("فرمت تصویر یا پویانمایی پشتیبانی نمی‌شود.","This image or animation format is not supported."));const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=()=>reject(new Error(l("خواندن فایل انجام نشد.","Could not read the selected file.")));reader.readAsDataURL(selected);});motionAsset={name:selected.name,mime:mediaTypes[ext],base64};}
      const removeMotionAsset=!!form.elements.removeMotionAsset?.checked;if(removeMotionAsset)loginMotion.fileId="";
      const saved=await A.api("/api/office",{method:"PATCH",body:{version:current.version,loginMotion,removeMotionAsset,...(motionAsset?{motionAsset}:{})}});
      if(saved&&typeof saved.version!=="undefined")current.version=saved.version;
      current.loginMotion=saved?.loginMotion||loginMotion;
      A.data.office={...A.data.office,...current};
      // The office PATCH also creates/replaces the MOTION file. Refresh the
      // file inventory without rebuilding the dialog so a second Apply (and a
      // reopen) can resolve its MIME type and render video as video.
      if(motionAsset||removeMotionAsset){await A.reload();Object.assign(current,A.data.office);A.data.office=current;refreshSavedMedia(selected);}
    };
    A.openDialog(l("ویرایش پویانمایی و متن‌های ورود","Edit sign-in animation and text"),html,saveLoginMotion,{wide:true,apply:saveLoginMotion,applyReload:false});
    setTimeout(()=>{
      const dialog=document.querySelector('#editor'),preview=dialog?.querySelector('[data-motion-live-preview]');if(!dialog||!preview||typeof A.mountLoginMotionPreview!=="function")return;
      let objectUrl="";
      const readConfig=()=>{
        const nextCopy={fa:{},en:{}};for(const lang of ["fa","en"])for(const [key] of motionCopyFields)nextCopy[lang][key]=String(dialog.querySelector(`[name="motionCopy_${lang}_${key}"]`)?.value??"");
        const fontSizes=Object.fromEntries(motionSizeFields.map(([key])=>[key,numeric(dialog.querySelector(`[name="motionSize_${key}"]`)?.value??11)]));
        const layout=Object.fromEntries(motionLayoutFields.map(([key])=>[key,{visible:!!dialog.querySelector(`[name="motionVisible_${key}"]`)?.checked,x:numeric(dialog.querySelector(`[name="motionX_${key}"]`)?.value??50),y:numeric(dialog.querySelector(`[name="motionY_${key}"]`)?.value??50)}]));
        const selected=dialog.querySelector('[name="motionAsset"]')?.files?.[0],mime=selected?mediaTypes[selected.name.split('.').pop().toLowerCase()]:undefined;
        return {fontFamily:dialog.querySelector('[name="motionFontFamily"]')?.value||motion.fontFamily||"vazir",fontSizes,layout,copy:nextCopy,textTransparency:numeric(dialog.querySelector('[name="motionTextTransparency"]')?.value??motion.textTransparency??20),mediaTransparency:numeric(dialog.querySelector('[name="motionMediaTransparency"]')?.value??motion.mediaTransparency??0),previewMotionUrl:objectUrl||undefined,previewMotionMime:objectUrl?mime:undefined};
      };
      const labels=Object.fromEntries(motionLayoutFields.map(([key,fa,en])=>[key,l(fa,en)]));
      let selectedKey="";
      const showSelection=key=>{
        selectedKey=key;
        dialog.querySelectorAll('[data-motion-editor-key]').forEach(row=>row.classList.toggle('is-motion-linked',row.dataset.motionEditorKey===key));
        const status=dialog.querySelector('[data-motion-selection]'),x=dialog.querySelector(`[name="motionX_${key}"]`),y=dialog.querySelector(`[name="motionY_${key}"]`);
        if(status)status.textContent=labels[key]+" · X: "+(x?.value||"")+" · Y: "+(y?.value||"");
      };
      const bridge=A.mountLoginMotionPreview(preview,readConfig(),{labels,onSelect:showSelection,onPositionChange:(key,position)=>{
        for(const axis of ["x","y"]){const field=dialog.querySelector(`[name="motion${axis.toUpperCase()}_${key}"]`);if(field){field.value=A.localDigits?A.localDigits(position[axis]):position[axis];field.setCustomValidity("");}}
        showSelection(key);
      }}),sync=()=>{bridge?.update(readConfig());if(selectedKey)showSelection(selectedKey);};
      dialog.querySelectorAll('input,select,textarea').forEach(input=>input.addEventListener('input',sync));
      dialog.querySelectorAll('input,select,textarea').forEach(input=>input.addEventListener('change',sync));
      const file=dialog.querySelector('[name="motionAsset"]');file?.addEventListener('change',()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);const selected=file.files?.[0];objectUrl=selected?URL.createObjectURL(selected):"";sync();});
      refreshSavedMedia=selected=>{if(file?.files?.[0]!==selected)return;file.value="";if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl="";sync();};
      dialog.addEventListener('close',()=>{bridge?.destroy();if(objectUrl)URL.revokeObjectURL(objectUrl);},{once:true});
    },0);
  }
  A.actions["settings-tab"]=tab=>{A.state.settingsTab=tab;A.render();};
  A.actions["edit-office-profile"]=()=>openOfficeProfile();
  A.actions["edit-office-schedule"]=()=>openOfficeSchedule();
  A.actions["edit-login-motion"]=()=>openLoginMotion();
  A.actions["edit-office"]=()=>openOfficeSchedule();
  A.actions["reset-login-motion"]=async()=>{
    if(!A.canManage())return;
    if(!window.confirm(l("تنظیمات متن و رسانهٔ صفحه ورود به حالت اولیه برگردد؟ رسانهٔ سفارشی حذف می‌شود.","Restore the original sign-in appearance? The custom media will be removed.")))return;
    const current=A.data.office||{};await A.api("/api/office",{method:"PATCH",body:{version:current.version,resetLoginMotion:true}});await A.reload();A.render();A.toast(l("پویانمایی و تنظیمات اولیه بازگردانده شد.","The original animation and settings were restored."));
  };
  document.addEventListener("input",event=>{const input=event.target;if(!input.matches("[data-motion-transparency]"))return;const output=input.closest("label")?.querySelector("output");if(output)output.textContent=A.n(input.value)+"٪";});

  document.addEventListener("change",event=>{
    if(event.target.matches("[data-meeting-project]")){meetingProject=event.target.value;A.render();}
    if(event.target.matches("[data-employee-role]")){
      const field=event.target.form?.elements.title,descriptionNode=document.getElementById("employee-role-description");
      if(field&&(!field.value||roleDefinitions.some(row=>field.value===l(row[1],row[2]))))field.value=roleName(event.target.value);
      if(descriptionNode)descriptionNode.textContent=roleDescription(event.target.value);
    }
  });
})();
