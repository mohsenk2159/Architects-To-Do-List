"use strict";
(() => {
  const A = window.AO, $ = id => document.getElementById(id), e = A.esc, l = (fa, en) => A.l(fa, en);
  const S = {userId: '', epoch: 0, revision: 0, bootstrap: null, orders: [], selectedId: '', drafts: new Map(), compose: null, editDraft: null, bootBusy: false, listBusy: false, lastBootstrap: 0, lastList: 0, error: '', sending: false, search: '', filter: ''};
  const owner = () => A.user?.role === 'OWNER';
  const selected = () => S.orders.find(order => order.id === S.selectedId);
  const canManageOrder = order => owner() && S.bootstrap?.canManage === true && order?.senderId === A.user?.id;
  const personName = row => A.state.lang === 'en' && row.englishName ? row.englishName : row.name;
  const timestamp = value => {
    if (!value) return '—';
    try { return new Intl.DateTimeFormat(A.state.lang === 'fa' ? 'fa-IR' : 'en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone: A.data.office?.timezone || 'Asia/Tehran', calendar: A.data.office?.calendar === 'gregory' ? 'gregory' : 'persian'}).format(new Date(value)); } catch { return '—'; }
  };
  const statusName = status => ({DONE: l('انجام شد', 'Done'), NOT_DONE: l('انجام نشد', 'Not done'), PENDING: l('هنوز گزارش نشده', 'Not reported')})[status] || status;
  const summary = order => ({done: order.items.filter(item => item.status === 'DONE').length, notDone: order.items.filter(item => item.status === 'NOT_DONE').length, total: order.items.length});
  const isUnread = order => order.assigneeId === A.user?.id && !order.seenAt || owner() && order.reportedAt && (!order.reportSeenAt || order.reportSeenAt < order.reportedAt);
  function reset() {
    S.epoch++; S.userId = ''; S.revision = 0; S.bootstrap = null; S.orders = []; S.selectedId = ''; S.drafts.clear(); S.compose = null; S.editDraft = null; S.bootBusy = false; S.listBusy = false; S.lastBootstrap = 0; S.lastList = 0; S.error = ''; S.sending = false; S.search = ''; S.filter = '';
    $('workOrderAlert')?.remove();
  }
  function current(epoch, who) { return !!A.user && S.epoch === epoch && A.user.id === who; }
  function reportDraft(order) {
    if (!S.drafts.has(order.id)) S.drafts.set(order.id, {version: order.version, revision: order.revision, dirty: false, items: order.items.map(item => ({id: item.id, status: item.status, note: item.note || ''}))});
    return S.drafts.get(order.id);
  }
  function captureDraft() {
    const form = $('workOrderReportForm');
    if (form && form.dataset.userId === A.user?.id) {
      const order = S.orders.find(row => row.id === form.dataset.orderId), draft = order && reportDraft(order);
      if (draft) for (const item of draft.items) {
        const status = form.querySelector(`[name="workOrderStatus-${item.id}"]:checked`)?.value || 'PENDING';
        const note = form.querySelector(`[data-workorder-note="${item.id}"]`)?.value || '';
        if (status !== item.status || note !== item.note) draft.dirty = true;
        item.status = status; item.note = note;
      }
    }
    const compose = $('workOrderComposer');
    if (compose && S.compose && compose.dataset.userId === A.user?.id) {
      const next = {title: $('workOrderTitle')?.value || '', assigneeIds: [...compose.querySelectorAll('[name="workOrderAssignees"]:checked')].map(node => node.value), items: [...compose.querySelectorAll('[data-workorder-compose-item]')].map(node => node.value)};
      const signature = JSON.stringify(next);
      if (S.compose.signature !== undefined && signature !== S.compose.signature) S.compose.clientId = crypto.randomUUID();
      Object.assign(S.compose, next, {signature});
    }
  }
  function showError(message) {
    S.error = message || '';
    const node = $('workOrderError'); if (node) { node.textContent = S.error; node.hidden = !S.error; }
  }
  function updateNav() {
    if (!A.user) return;
    const nav = $('navigation'); if (!nav) return;
    let button = nav.querySelector('[data-view="work-orders"]');
    if (!button) { button = document.createElement('button'); button.type = 'button'; button.dataset.view = 'work-orders'; nav.insertBefore(button, nav.querySelector('[data-view="tasks"]')); }
    button.className = 'nav-item' + (A.state.view === 'work-orders' ? ' active' : '');
    button.innerHTML = `<span class="nav-icon" aria-hidden="true">☑</span><span>${e(l('دستور کار', 'Work orders'))}</span>${S.bootstrap?.unreadTotal ? `<span class="work-order-nav-count">${e(A.n(S.bootstrap.unreadTotal))}</span>` : ''}`;
  }
  function updateAlert() {
    const shell = $('appShell'); if (!A.user || !shell || shell.hidden) { $('workOrderAlert')?.remove(); return; }
    const notices = S.bootstrap?.notifications || [];
    if (!notices.length) { $('workOrderAlert')?.remove(); return; }
    let node = $('workOrderAlert');
    if (!node) { node = document.createElement('section'); node.id = 'workOrderAlert'; node.className = 'work-order-alert'; node.setAttribute('role', 'alert'); shell.insertBefore(node, $('main')); }
    const signature = JSON.stringify([A.state.lang, notices, S.bootstrap.unreadTotal]);
    if (node.dataset.signature === signature) return;
    node.dataset.signature = signature;
    node.innerHTML = `<span class="work-order-alert-icon" aria-hidden="true">!</span><div><strong>${e(l('دستور کار و گزارش جدید', 'New work orders and reports'))}</strong><p>${e(S.bootstrap.unreadAssignments ? l('مدیر برای شما دستور کار جدید فرستاده است.', 'Your manager has sent you a new work order.') : l('گزارش جدید کارکنان آماده بررسی است.', 'New employee reports are ready to review.'))} <span>${e(A.n(S.bootstrap.unreadTotal))} ${e(l('مورد خوانده‌نشده', 'unread'))}</span></p></div><div class="work-order-alert-actions">${notices.slice(0, 3).map(notice => `<button type="button" class="button secondary small" data-workorder-open="${e(notice.id)}">${e(notice.kind === 'REPORT' ? l('گزارش: ', 'Report: ') : l('دستور کار: ', 'Work order: '))}${e(notice.title)}</button>`).join('')}${notices.length > 3 ? `<button type="button" class="button secondary small" data-view="work-orders">${e(l('نمایش همه', 'View all'))}</button>` : ''}</div>`;
  }
  function updateDashboard() {
    if (!A.user || A.state.view !== 'dashboard') return;
    let node = $('workOrderDashboard');
    if (!node) { node = document.createElement('section'); node.id = 'workOrderDashboard'; node.className = 'panel work-order-dashboard'; $('main')?.appendChild(node); }
    const signature = JSON.stringify([A.state.lang, owner(), S.bootstrap?.unreadTotal || 0]);
    if (node.dataset.signature === signature) return;
    node.dataset.signature = signature;
    node.innerHTML = `<div class="panel-header"><div><h2>${e(l('دستور کار شرکت', 'Company work orders'))}</h2><p>${e(owner() ? l('ارسال چک‌لیست به کارکنان و بررسی گزارش هر مورد.', 'Send staff checklists and review the result of each item.') : l('کارهای ارسالی مدیر و گزارش انجام آن‌ها.', 'Checklists from your manager and your work reports.'))}</p></div><div class="inline-actions">${owner() ? A.btn(l('دستور کار جدید', 'New work order'), 'work-order-new', '', 'primary') : ''}<button type="button" class="button secondary" data-view="work-orders">${e(l('باز کردن دستور کار', 'Open work orders'))}</button></div></div>${S.bootstrap?.unreadTotal ? `<div class="panel-body"><span class="work-order-unread-label">${e(A.n(S.bootstrap.unreadTotal))} ${e(l('مورد جدید برای بررسی', 'new items to review'))}</span></div>` : ''}`;
  }
  async function loadBootstrap(force = false) {
    if (!A.user || S.bootBusy || (!force && Date.now() - S.lastBootstrap < 5000)) return;
    const epoch = S.epoch, who = A.user.id; S.bootBusy = true; S.lastBootstrap = Date.now();
    try {
      const data = await A.api('/api/work-orders/bootstrap'); if (!current(epoch, who)) return;
      S.bootstrap = data; updateNav(); updateAlert(); updateDashboard();
    } catch (error) { if (current(epoch, who) && A.state.view === 'work-orders') showError(error.message); }
    finally { if (current(epoch, who)) S.bootBusy = false; }
  }
  async function loadOrders(force = false) {
    if (!A.user || S.listBusy || (!force && Date.now() - S.lastList < 5000)) return;
    const epoch = S.epoch, who = A.user.id, revision = S.revision; S.listBusy = true; S.lastList = Date.now();
    try {
      const result = await A.api('/api/work-orders'); if (!current(epoch, who) || revision !== S.revision) return;
      captureDraft(); S.orders = result.orders || []; renderList(); renderDetail();
    } catch (error) { if (current(epoch, who)) showError(error.message); }
    finally { if (current(epoch, who)) S.listBusy = false; }
  }
  function renderList() {
    const container = $('workOrderList'); if (!container) return;
    const query = S.search.trim().toLocaleLowerCase();
    const orders = S.orders.filter(order => (!S.filter || (S.filter === 'UNREAD' ? isUnread(order) : order.status === S.filter)) && (!query || [order.title, order.assigneeName, order.companyName, order.senderName].some(value => String(value || '').toLocaleLowerCase().includes(query))));
    const html = orders.length ? orders.map(order => {
      const count = summary(order);
      return `<button type="button" class="work-order-list-item${order.id === S.selectedId ? ' is-selected' : ''}${isUnread(order) ? ' is-unread' : ''}" data-workorder-open="${e(order.id)}" aria-pressed="${order.id === S.selectedId}"><span class="work-order-list-top"><strong>${e(order.title)}</strong>${isUnread(order) ? `<span class="work-order-unread-label">${e(l('جدید', 'New'))}</span>` : ''}</span><span>${e(owner() ? order.assigneeName : order.companyName)}</span><span class="work-order-list-meta">${e(order.status === 'REPORTED' ? l('گزارش ارسال شده', 'Report submitted') : l('منتظر گزارش', 'Awaiting report'))} · ${e(A.n(count.done))} / ${e(A.n(count.total))} ${e(l('انجام شد', 'done'))}</span><small>${e(timestamp(order.createdAt))}</small></button>`;
    }).join('') : `<p class="work-order-empty">${e(l('دستور کاری با این شرایط وجود ندارد.', 'No work orders match these filters.'))}</p>`;
    if (container.innerHTML !== html) container.innerHTML = html;
    if ($('workOrderCount')) $('workOrderCount').textContent = A.n(orders.length);
  }
  function resultsHtml(items) {
    return `<ol class="work-order-results">${items.map(item => `<li class="work-order-result"><div><span class="work-order-result-icon ${item.status === 'DONE' ? 'is-done' : item.status === 'NOT_DONE' ? 'is-not-done' : ''}" aria-hidden="true">${item.status === 'DONE' ? '✓' : item.status === 'NOT_DONE' ? '×' : '·'}</span><strong>${e(item.text)}</strong><span class="work-order-result-status">${e(statusName(item.status))}</span></div>${item.note ? `<p>${e(item.note)}</p>` : ''}</li>`).join('')}</ol>`;
  }
  function detailHtml(order) {
    const mine = order.assigneeId === A.user.id, count = summary(order);
    const managerActions = canManageOrder(order) ? `<div class="inline-actions work-order-manager-actions"><button type="button" class="button secondary small" data-workorder-edit="${e(order.id)}">${e(l('ویرایش دستور کار', 'Edit work order'))}</button><button type="button" class="button danger small" data-workorder-delete="${e(order.id)}">${e(l('حذف دستور کار', 'Delete work order'))}</button></div>` : '';
    const header = `<header class="work-order-detail-heading"><span class="work-order-company">${e(order.companyName)}</span><h2>${e(order.title)}</h2><p>${e(l('گیرنده: ', 'Assigned to: '))}${e(order.assigneeName)} · ${e(l('ارسال‌کننده: ', 'Sent by: '))}${e(order.senderName)}</p><p>${e(timestamp(order.createdAt))}</p>${managerActions}</header><div class="work-order-progress"><span>${e(A.n(count.done))} ${e(l('انجام شد', 'done'))}</span><span>${e(A.n(count.notDone))} ${e(l('انجام نشد', 'not done'))}</span><span>${e(A.n(count.total))} ${e(l('مورد', 'items'))}</span></div>`;
    if (!mine) return header + (order.reportedAt ? `<p class="work-order-report-date">${e(l('آخرین گزارش: ', 'Latest report: '))}${e(timestamp(order.reportedAt))}</p>` : `<p class="mini-note">${e(l('هنوز گزارشی از کارمند دریافت نشده است.', 'The employee has not submitted a report yet.'))}</p>`) + resultsHtml(order.items);
    const draft = reportDraft(order);
    return header + `<form id="workOrderReportForm" data-order-id="${e(order.id)}" data-user-id="${e(A.user.id)}"><p class="mini-note">${e(l('برای هر مورد «انجام شد» یا «انجام نشد» را انتخاب کنید. اگر انجام نشده، دلیل را بنویسید و سپس گزارش را ارسال کنید.', 'Choose Done or Not done for every item. Explain any unfinished work, then send your report.'))}</p>${order.reportedAt ? `<p class="work-order-report-date">${e(l('گزارش قبلی ارسال شده است؛ می‌توانید نتیجه جدید را دوباره گزارش کنید.', 'Your previous report was sent. You can submit an updated report.'))}</p>` : ''}${order.items.map((item, index) => {
      const response = draft.items.find(row => row.id === item.id) || item;
      return `<fieldset class="work-order-check-item" data-workorder-item="${e(item.id)}"><legend>${e(l('مورد ', 'Item '))}${e(A.n(index + 1))}</legend><p class="work-order-item-text">${e(item.text)}</p><div class="work-order-status-options">${['DONE', 'NOT_DONE'].map(status => `<label><input type="radio" name="workOrderStatus-${e(item.id)}" value="${status}"${response.status === status ? ' checked' : ''} required><span>${e(statusName(status))}</span></label>`).join('')}</div><label class="work-order-note-label"><span>${e(l('توضیحات', 'Notes'))} <small>${e(l('(برای «انجام نشد» الزامی است)', '(required for Not done)'))}</small></span><textarea rows="2" maxlength="2000" data-workorder-note="${e(item.id)}"${response.status === 'NOT_DONE' ? ' required' : ''}>${e(response.note || '')}</textarea></label></fieldset>`;
    }).join('')}<p id="workOrderReportError" class="form-error" role="alert" hidden></p><div class="work-order-report-actions"><span class="mini-note">${e(l('تا زمانی که ارسال نکنید، نتیجه برای مدیر فرستاده نمی‌شود.', 'Your results reach the manager only after you send them.'))}</span><button type="submit" class="button primary" data-workorder-submit${S.sending ? ' disabled' : ''}>${e(S.sending ? l('در حال ارسال…', 'Sending…') : l('ارسال گزارش به مدیر', 'Send report to manager'))}</button></div></form>`;
  }
  function renderDetail(force = false) {
    const node = $('workOrderDetail'); if (!node) return;
    const order = selected();
    if (!order) { node.innerHTML = `<div class="work-order-empty-detail"><span aria-hidden="true">☑</span><h2>${e(l('یک دستور کار را انتخاب کنید', 'Select a work order'))}</h2><p>${e(l('موارد چک‌لیست و گزارش هر کارمند اینجا نمایش داده می‌شود.', 'Checklist items and employee reports appear here.'))}</p></div>`; node.dataset.signature = ''; return; }
    const signature = [order.id, order.version, order.revision, A.state.lang, owner(), S.sending].join(':');
    const draft = S.drafts.get(order.id), reportForm = node.querySelector('#workOrderReportForm');
    if (draft && !draft.dirty && (draft.version !== order.version || draft.revision !== order.revision)) S.drafts.delete(order.id);
    if (!force && node.dataset.signature === signature) return;
    if (!force && draft?.dirty && reportForm) {
      const stale = draft.version !== order.version || draft.revision !== order.revision;
      if (stale) {
        let warning = reportForm.querySelector('[data-workorder-stale]');
        if (!warning) { warning = document.createElement('p'); warning.className = 'notice warning work-order-stale'; warning.dataset.workorderStale = ''; reportForm.prepend(warning); }
        warning.innerHTML = `${e(l('مدیر دستور کار را تغییر داده است. پیش‌نویس گزارش فعلی با نسخه جدید سازگار نیست. بارگیری مجدد، تغییرات فعلی را پاک می‌کند.', 'The manager changed this work order. This report draft is out of date. Reloading discards your current changes.'))} <button type="button" class="button secondary small" data-workorder-discard-draft="${e(order.id)}">${e(l('بارگیری نسخه جدید', 'Reload latest version'))}</button>`;
        const submit = reportForm.querySelector('[data-workorder-submit]'); if (submit) submit.disabled = true;
      }
      return;
    }
    node.innerHTML = detailHtml(order); node.dataset.signature = signature;
  }
  async function openOrder(id) {
    if (!A.user) return;
    captureDraft(); S.selectedId = id;
    if (A.state.view !== 'work-orders') A.navigate('work-orders');
    await loadOrders(true);
    const epoch = S.epoch, who = A.user?.id;
    if (!selected()) { showError(l('این دستور کار در دسترس شما نیست.', 'This work order is not available to you.')); return; }
    renderList(); renderDetail(true);
    try {
      const order = await A.api('/api/work-orders/' + encodeURIComponent(id) + '/seen', {method: 'POST', body: {}});
      if (!current(epoch, who)) return;
      S.revision++; const index = S.orders.findIndex(row => row.id === id); if (index >= 0 && S.orders[index].version <= order.version) S.orders[index] = order;
      await loadBootstrap(true); renderList();
    } catch (error) { if (current(epoch, who)) showError(error.message); }
  }
  async function submitReport(event) {
    event.preventDefault(); const form = event.target; if (S.sending || !form.reportValidity()) return;
    captureDraft(); const order = selected(); if (!order || order.assigneeId !== A.user?.id) return;
    const draft = reportDraft(order), epoch = S.epoch, who = A.user.id, button = form.querySelector('[data-workorder-submit]');
    if (draft.version !== order.version || draft.revision !== order.revision) { const error = $('workOrderReportError'); error.textContent = l('این دستور کار تغییر کرده است. بارگیری نسخه جدید را انتخاب کنید.', 'This work order changed. Reload its latest version before reporting.'); error.hidden = false; return; }
    if (draft.items.some(item => !['DONE', 'NOT_DONE'].includes(item.status) || item.status === 'NOT_DONE' && !item.note.trim())) { const error = $('workOrderReportError'); error.textContent = l('وضعیت همه موارد و دلیل کارهای انجام‌نشده را وارد کنید.', 'Complete every item and explain unfinished work.'); error.hidden = false; return; }
    S.sending = true; button.disabled = true; $('workOrderReportError').hidden = true;
    try {
      const result = await A.api('/api/work-orders/' + encodeURIComponent(order.id) + '/report', {method: 'POST', body: {revision: draft.revision ?? order.revision, version: draft.version, items: draft.items.map(item => ({id: item.id, status: item.status, note: item.note.trim()}))}});
      if (!current(epoch, who)) return;
      S.revision++; S.drafts.delete(order.id); S.orders[S.orders.findIndex(row => row.id === order.id)] = result; S.sending = false; renderList(); renderDetail(true); await loadBootstrap(true); A.toast(l('گزارش شما برای مدیر ارسال شد.', 'Your report was sent to the manager.'));
    } catch (error) {
      if (current(epoch, who)) { const node = $('workOrderReportError'); if (node) { node.textContent = error.status === 409 ? l('گزارش در پنجره دیگری تغییر کرده است. ابتدا این دستور کار را دوباره باز کنید.', 'This report changed in another window. Reopen the work order before sending again.') : error.message; node.hidden = false; } }
    } finally { if (current(epoch, who)) { S.sending = false; if (button.isConnected) button.disabled = false; } }
  }
  function editChecklistRows(order, draft = S.editDraft) {
    const container = $('workOrderEditItems'); if (!container) return;
    const locked = order.reports?.length > 0;
    container.innerHTML = draft.items.map((item, index) => `<div class="work-order-compose-row" data-workorder-edit-row="${index}"><label><span>${e(l('وظیفه ', 'Task '))}${e(A.n(index + 1))}</span><textarea rows="2" data-workorder-edit-item maxlength="1000" required${locked ? ' readonly aria-readonly="true"' : ''}>${e(item.text)}</textarea></label>${locked ? '' : `<button type="button" class="button secondary small" data-workorder-edit-remove="${index}" aria-label="${e(l('برداشتن وظیفه ', 'Remove task '))}${e(A.n(index + 1))}"${draft.items.length === 1 ? ' disabled' : ''}>×</button>`}</div>`).join('');
    const add = $('workOrderEditAdd'); if (add) { add.hidden = locked; add.disabled = draft.items.length >= 50; }
  }
  function captureEditDraft() {
    if (!S.editDraft || $('editorForm')?.dataset.workOrderEditId !== S.editDraft.id) return;
    const title = $('editorForm').elements.workOrderEditTitle;
    if (title) S.editDraft.title = title.value;
    S.editDraft.items = [...document.querySelectorAll('[data-workorder-edit-item]')].map(input => ({text: input.value}));
  }
  function editOrder(orderId) {
    const order = S.orders.find(row => row.id === orderId);
    if (!canManageOrder(order)) return;
    const locked = order.reports?.length > 0;
    S.editDraft = {id: order.id, revision: order.revision, items: order.items.map(item => ({text: item.text}))};
    const html = `<div class="work-order-editor"><p class="mini-note">${e(locked ? l('چون کارمند گزارشی ارسال کرده، متن موارد چک‌لیست قفل شده و فقط عنوان قابل ویرایش است.', 'An employee has submitted a report. Checklist items are locked; only the title can be edited.') : l('عنوان و موارد مستقل چک‌لیست را ویرایش کنید.', 'Edit the title and each independent checklist item.'))}</p><label class="work-order-field"><span>${e(l('عنوان دستور کار', 'Work order title'))}</span><input name="workOrderEditTitle" maxlength="160" value="${e(order.title)}" required></label><div class="work-order-compose-heading"><h3>${e(l('موارد چک‌لیست', 'Checklist items'))}</h3><button type="button" id="workOrderEditAdd" class="button secondary small" data-workorder-edit-add${locked ? ' hidden' : ''}>+ ${e(l('افزودن وظیفه', 'Add task'))}</button></div><div id="workOrderEditItems"></div></div>`;
    A.openDialog(l('ویرایش دستور کار', 'Edit work order'), html, async () => {
      if (!canManageOrder(order)) throw Error(l('فقط مدیر ارسال‌کننده می‌تواند این دستور کار را ویرایش کند.', 'Only the sending manager can edit this work order.'));
      captureEditDraft();
      const title = $('editorForm').elements.workOrderEditTitle.value.trim();
      const inputs = [...document.querySelectorAll('[data-workorder-edit-item]')];
      const items = inputs.map(input => ({text: input.value.trim()}));
      if (!title || title.length > 160) throw Error(l('عنوان دستور کار معتبر نیست.', 'Enter a valid work order title.'));
      if (!items.length || items.length > 50 || items.some(item => !item.text || item.text.length > 1000)) throw Error(l('هر مورد چک‌لیست باید متنی معتبر داشته باشد (حداکثر ۵۰ مورد).', 'Each checklist item must contain valid text (up to 50 items).'));
      const epoch = S.epoch, who = A.user.id;
      const result = await A.api('/api/work-orders/' + encodeURIComponent(order.id), {method: 'PATCH', body: {revision: S.editDraft.revision, title, items}});
      if (!current(epoch, who)) return;
      S.revision++; const index = S.orders.findIndex(row => row.id === order.id); if (index >= 0) S.orders[index] = result;
      S.editDraft = null;
      await loadBootstrap(true);
    }, {wide: true});
    $('editorForm').dataset.workOrderEditId = order.id;
    editChecklistRows(order);
  }
  async function deleteOrder(orderId) {
    const order = S.orders.find(row => row.id === orderId);
    if (!canManageOrder(order)) return;
    const confirmed = window.confirm(l(`دستور کار «${order.title}» برای ${order.assigneeName} و گزارش‌های آن حذف شود؟`, `Delete “${order.title}” for ${order.assigneeName} and remove its reports?`));
    if (!confirmed) return;
    const epoch = S.epoch, who = A.user.id;
    try {
      await A.api('/api/work-orders/' + encodeURIComponent(order.id), {method: 'DELETE', body: {revision: order.revision}});
      if (!current(epoch, who)) return;
      S.revision++; S.orders = S.orders.filter(row => row.id !== order.id); S.drafts.delete(order.id);
      if (S.selectedId === order.id) S.selectedId = '';
      renderList(); renderDetail(true); await loadBootstrap(true); A.toast(l('دستور کار حذف شد.', 'Work order deleted.'));
    } catch (error) { if (current(epoch, who)) A.toast(error.message); }
  }
  function composeRows() {
    const container = $('workOrderComposeItems'); if (!container || !S.compose) return;
    container.innerHTML = S.compose.items.map((text, index) => `<div class="work-order-compose-row"><label><span>${e(l('وظیفه ', 'Task '))}${e(A.n(index + 1))}</span><textarea rows="2" data-workorder-compose-item maxlength="1000" required>${e(text)}</textarea></label><button type="button" class="button secondary small" data-workorder-remove-item="${index}" aria-label="${e(l('برداشتن وظیفه ', 'Remove task '))}${e(A.n(index + 1))}"${S.compose.items.length === 1 ? ' disabled' : ''}>×</button></div>`).join('');
    const add = document.querySelector('[data-workorder-add-item]'); if (add) add.disabled = S.compose.items.length >= 50;
  }
  async function composeOrder() {
    if (!owner()) return;
    captureDraft(); await loadBootstrap(true); if (!owner()) return;
    S.compose ||= {title: '', assigneeIds: [], items: ['', '', ''], clientId: crypto.randomUUID()};
    const epoch = S.epoch, who = A.user.id, people = S.bootstrap?.employees || [];
    const html = `<div id="workOrderComposer" class="work-order-composer" data-user-id="${e(who)}"><p class="mini-note">${e(l('این چک‌لیست با نام شرکت ارسال می‌شود. برای هر کارمند، گزارش مستقلی ثبت خواهد شد.', 'This checklist is sent on behalf of the company. Each employee submits a separate report.'))}</p><label class="work-order-field"><span>${e(l('عنوان دستور کار', 'Work order title'))}</span><input id="workOrderTitle" name="workOrderTitle" value="${e(S.compose.title)}" maxlength="160" required></label><fieldset><legend>${e(l('گیرندگان', 'Recipients'))}</legend><label class="work-order-field"><span>${e(l('جست‌وجوی کارکنان', 'Search staff'))}</span><input type="search" id="workOrderPeopleSearch" placeholder="${e(l('نام، نام خانوادگی یا عنوان…', 'Name, surname or job title…'))}"></label><div class="work-order-recipients">${people.map(person => `<label data-workorder-person="${e([person.name, person.englishName, person.title].join(' ').toLocaleLowerCase())}"><input type="checkbox" name="workOrderAssignees" value="${e(person.id)}"${S.compose.assigneeIds.includes(person.id) ? ' checked' : ''}><span><strong>${e(personName(person))}</strong><small>${e(person.title || '')}</small></span></label>`).join('') || `<p class="mini-note">${e(l('کارمند فعال با حساب ورود موجود نیست. ابتدا از بخش کارکنان، حساب بسازید.', 'There are no active staff sign-in accounts. Create one on Office staff first.'))}</p>`}</div><small class="mini-note">${e(l('یک یا چند کارمند را انتخاب کنید.', 'Select one or more employees.'))}</small></fieldset><div class="work-order-compose-heading"><h3>${e(l('چک‌لیست کارها', 'Task checklist'))}</h3><button type="button" class="button secondary small" data-workorder-add-item>+ ${e(l('افزودن وظیفه', 'Add task'))}</button></div><div id="workOrderComposeItems"></div><p class="mini-note">${e(l('حداکثر ۵۰ مورد؛ هر مورد تا ۱۰۰۰ نویسه.', 'Up to 50 items; 1,000 characters per item.'))}</p></div>`;
    A.openDialog(l('ارسال دستور کار شرکت', 'Send company work order'), html, async () => {
      captureDraft(); if (!current(epoch, who) || !owner()) throw Error(l('دوباره وارد حساب مدیر شوید.', 'Sign in to the manager account again.'));
      if (!S.compose.assigneeIds.length) throw Error(l('حداقل یک کارمند را انتخاب کنید.', 'Select at least one employee.'));
      const payload = {title: S.compose.title.trim(), assigneeIds: [...S.compose.assigneeIds], items: S.compose.items.map(text => ({text: text.trim()})), clientId: S.compose.clientId};
      const result = await A.api('/api/work-orders', {method: 'POST', body: payload});
      if (!current(epoch, who)) return;
      S.revision++; S.compose = null; S.selectedId = result.orders?.[0]?.id || ''; await loadOrders(true); await loadBootstrap(true);
    }, {wide: true});
    composeRows(); const submit = $('editorForm').querySelector('[type="submit"]'); if (submit) submit.textContent = l('ارسال دستور کار', 'Send work order');
  }
  A.actions['work-order-new'] = composeOrder;
  A.views['work-orders'] = () => {
    queueMicrotask(() => { loadOrders(true); loadBootstrap(); renderList(); renderDetail(); });
    return A.heading(l('دستور کار', 'Work orders'), owner() ? l('چک‌لیست‌های شرکت و گزارش انجام کارکنان', 'Company checklists and employee work reports') : l('چک‌لیست‌های مدیر و ارسال گزارش انجام کار', 'Your manager’s checklists and your work reports'), owner() ? A.btn(l('دستور کار جدید', 'New work order'), 'work-order-new', '', 'primary') : '') + `<p id="workOrderError" class="notice warning" role="alert"${S.error ? '' : ' hidden'}>${e(S.error)}</p><section id="workOrdersWorkspace" class="work-orders-workspace"><aside class="panel work-order-directory"><div class="panel-header"><h2>${e(owner() ? l('دستور کارهای ارسالی', 'Sent work orders') : l('دستور کارهای من', 'My work orders'))}</h2><span id="workOrderCount">${e(A.n(S.orders.length))}</span></div><div class="work-order-filters"><label class="work-order-field"><span>${e(l('جست‌وجو', 'Search'))}</span><input type="search" id="workOrderSearch" value="${e(S.search)}" placeholder="${e(l('عنوان یا نام کارمند…', 'Title or employee name…'))}"></label><label class="work-order-field"><span>${e(l('وضعیت', 'Status'))}</span><select id="workOrderFilter"><option value="">${e(l('همه', 'All'))}</option><option value="UNREAD"${S.filter === 'UNREAD' ? ' selected' : ''}>${e(l('خوانده‌نشده', 'Unread'))}</option><option value="ASSIGNED"${S.filter === 'ASSIGNED' ? ' selected' : ''}>${e(l('منتظر گزارش', 'Awaiting report'))}</option><option value="REPORTED"${S.filter === 'REPORTED' ? ' selected' : ''}>${e(l('گزارش ارسال شده', 'Report submitted'))}</option></select></label></div><div id="workOrderList" class="work-order-list"></div></aside><section id="workOrderDetail" class="panel work-order-detail" aria-label="${e(l('جزئیات دستور کار', 'Work order details'))}"></section></section>`;
  };
  document.addEventListener('input', event => {
    if (event.target.closest('#workOrderReportForm, #workOrderComposer')) captureDraft();
    if (event.target.id === 'workOrderSearch') { S.search = event.target.value; renderList(); }
    if (event.target.id === 'workOrderPeopleSearch') { const query = event.target.value.trim().toLocaleLowerCase(); document.querySelectorAll('[data-workorder-person]').forEach(node => { node.hidden = !!query && !node.dataset.workorderPerson.includes(query); }); }
  });
  document.addEventListener('change', event => {
    if (event.target.closest('#workOrderReportForm')) {
      const fieldset = event.target.closest('[data-workorder-item]'); if (fieldset) { const note = fieldset.querySelector('[data-workorder-note]'); if (note) note.required = fieldset.querySelector('[type="radio"]:checked')?.value === 'NOT_DONE'; }
      captureDraft();
    }
    if (event.target.closest('#workOrderComposer')) captureDraft();
    if (event.target.id === 'workOrderFilter') { S.filter = event.target.value; renderList(); }
  });
  document.addEventListener('click', async event => {
    const open = event.target.closest('[data-workorder-open]'); if (open) { await openOrder(open.dataset.workorderOpen); return; }
    const discard = event.target.closest('[data-workorder-discard-draft]'); if (discard) { S.drafts.delete(discard.dataset.workorderDiscardDraft); renderDetail(true); return; }
    const edit = event.target.closest('[data-workorder-edit]'); if (edit) { editOrder(edit.dataset.workorderEdit); return; }
    const removeOrder = event.target.closest('[data-workorder-delete]'); if (removeOrder) { await deleteOrder(removeOrder.dataset.workorderDelete); return; }
    if (event.target.closest('[data-workorder-edit-add]')) {
      const order = selected(); if (canManageOrder(order) && S.editDraft?.id === order.id && !order.reports?.length) { captureEditDraft(); if (S.editDraft.items.length < 50) { S.editDraft.items.push({text: ''}); editChecklistRows(order); } }
    }
    const removeEditItem = event.target.closest('[data-workorder-edit-remove]');
    if (removeEditItem) {
      const order = selected(), index = Number(removeEditItem.dataset.workorderEditRemove);
      if (canManageOrder(order) && S.editDraft?.id === order.id && !order.reports?.length) { captureEditDraft(); if (S.editDraft.items.length > 1 && Number.isInteger(index)) { S.editDraft.items.splice(index, 1); editChecklistRows(order); } }
    }
    if (event.target.closest('[data-workorder-add-item]') && S.compose) { captureDraft(); if (S.compose.items.length < 50) { S.compose.items.push(''); S.compose.clientId = crypto.randomUUID(); composeRows(); document.querySelector('[data-workorder-compose-item]:last-of-type')?.focus(); } }
    const remove = event.target.closest('[data-workorder-remove-item]'); if (remove && S.compose && S.compose.items.length > 1) { captureDraft(); S.compose.items.splice(Number(remove.dataset.workorderRemoveItem), 1); S.compose.clientId = crypto.randomUUID(); composeRows(); }
  });
  document.addEventListener('submit', event => { if (event.target.id === 'workOrderReportForm') submitReport(event); });
  const render = A.render;
  A.render = () => {
    captureDraft();
    if (A.user && S.userId !== A.user.id) { reset(); S.userId = A.user.id; queueMicrotask(() => loadBootstrap(true)); }
    render(); if (!A.user) return; updateNav(); updateAlert(); updateDashboard();
    if (A.state.view === 'work-orders') { const title = l('دستور کار', 'Work orders'); if ($('breadcrumbTitle')) $('breadcrumbTitle').textContent = title; document.title = (A.data.office?.name || '') + ' · ' + title; }
  };
  const showAuth = A.showAuth; A.showAuth = (setup,setupAvailable) => { reset(); showAuth(setup,setupAvailable); };
  setInterval(() => { if (!A.user || document.hidden) return; loadBootstrap(); if (A.state.view === 'work-orders') loadOrders(); }, 1000);
  document.addEventListener('visibilitychange', () => { if (A.user && !document.hidden) { loadBootstrap(true); if (A.state.view === 'work-orders') loadOrders(true); } });
})();
