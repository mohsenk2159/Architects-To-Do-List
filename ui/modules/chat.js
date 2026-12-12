"use strict";
/* Private office conversations. Message text is always rendered as text, never HTML. */
(() => {
  const A = window.AO, e = A.esc, l = (fa, en) => A.l(fa, en), $ = id => document.getElementById(id);
  const statuses = ['ONLINE', 'BUSY', 'DND', 'AWAY', 'OFFLINE'];
  const fonts = {vazir: 'Vazir, Tahoma, sans-serif', tahoma: 'Tahoma, sans-serif', arial: 'Arial, sans-serif', system: 'system-ui, sans-serif'};
  const colors = ['#193b49', '#146b59', '#235da7', '#8540a6', '#a93247', '#9a5c16'];
  const asciiDigits = value => String(value).replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const S = {userId: '', epoch: 0, bootstrap: null, people: [], messages: [], peerId: '', before: null, search: '', sort: 'name', onlineOnly: false,
    drafts: new Map(), notified: new Map(), directoryBusy: false, messagesBusy: false, bootBusy: false, sending: false, uploading: false,
    error: '', errorSource: '', lastActivity: Date.now(), lastBootstrap: 0, lastPresence: 0, lastDirectory: 0, lastMessages: 0, lastRead: '', loading: false, recorder: null,
    stream: null, recordingTimer: null, recordingStarted: 0, audioChunks: [], cancelRecording: false, notificationDialog: null,
    serverOffset: 0, messageRevision: 0, messagesRequest: 0, changingMessages: new Set(), syncAt: '', events: null, sseReady: false, sseEverConnected: false,
    adminFiles: {loaded: false, loading: false, busy: false, error: '', filter: 'stored', sort: 'largest', search: '', selected: new Set(), data: null}};
  const owner = () => A.user?.role === 'OWNER';
  const available = () => !!(A.user && S.bootstrap?.available && S.bootstrap.enabled);
  const personName = p => (A.state.lang === 'en' && p?.englishName) || p?.name || l('همکار', 'Colleague');
  const selected = () => S.people.find(p => p.id === S.peerId);
  const statusName = s => ({ONLINE: l('آنلاین', 'Available'), BUSY: l('مشغول', 'Busy'), DND: l('مزاحم نشوید', 'Do not disturb'), AWAY: l('دور از دسترس', 'Away'), OFFLINE: l('آفلاین', 'Offline')})[s] || l('آفلاین', 'Offline');
  const draft = () => draftFor(S.peerId);
  function captureDraft() {
    const input = $('chatText');
    if (input) draftFor(input.dataset.chatDraftPeer || '').text = input.value;
  }
  function receivedMessage(message) {
    if (Number.isFinite(Date.parse(message.serverNow))) S.serverOffset = Date.parse(message.serverNow) - Date.now();
    const {serverNow, ...value} = message;
    return value;
  }
  function canChangeMessage(message, action) {
    return !!(message && message.senderId === A.user?.id && !message.deletedAt && message[action === 'edit' ? 'canEdit' : 'canDelete'] &&
      Date.now() + S.serverOffset <= Date.parse(message[action === 'edit' ? 'editUntil' : 'deleteUntil']));
  }
  const size = bytes => {
    const n = Number(bytes) || 0;
    return n >= 1024 ** 3 ? A.n(n / 1024 ** 3) + ' ' + l('گیگابایت', 'GB') : n >= 1024 ** 2 ? A.n(n / 1024 ** 2) + ' ' + l('مگابایت', 'MB') : A.n(Math.ceil(n / 1024)) + ' ' + l('کیلوبایت', 'KB');
  };
  function timestamp(value) {
    try { return new Intl.DateTimeFormat(A.state.lang === 'fa' ? 'fa-IR' : 'en-GB', {calendar: A.data.office?.calendar === 'gregory' ? 'gregory' : 'persian', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: A.data.office?.timezone || 'Asia/Tehran'}).format(new Date(value)); }
    catch { return ''; }
  }
  function avatar(p) {
    return `<span class="chat-avatar">${p?.photoUrl ? `<img src="${e(p.photoUrl)}" alt="" loading="lazy">` : `<span>${e(personName(p).trim().slice(0, 1))}</span>`}<i class="chat-presence chat-presence-${e(String(p?.status || 'OFFLINE').toLowerCase())}" aria-label="${e(statusName(p?.status))}"></i></span>`;
  }
  function disconnectEvents() {
    S.sseReady = false;
    if (S.events) { try { S.events.close(); } catch {} S.events = null; }
  }
  function connectEvents() {
    if (!A.user || S.events || typeof EventSource !== 'function') return;
    const epoch = S.epoch, who = A.user.id;
    const es = new EventSource('/api/chat/events', {withCredentials: true});
    S.events = es;
    es.addEventListener('ready', () => {
      if (S.epoch !== epoch || A.user?.id !== who || S.events !== es) { try { es.close(); } catch {} return; }
      const reconnected = S.sseEverConnected;
      S.sseReady = true; S.sseEverConnected = true;
      if (reconnected) {
        loadBootstrap(true).catch(() => {});
        if (available() && A.state.view === 'chat') {
          loadDirectory().catch(() => {});
          if (S.peerId) loadMessages().catch(() => {});
        }
      }
    });
    es.addEventListener('message', event => {
      if (S.epoch !== epoch || A.user?.id !== who || S.events !== es) return;
      let payload; try { payload = JSON.parse(event.data); } catch { return; }
      const msg = payload?.message ? receivedMessage(payload.message) : null;
      if (!msg) return;
      const inActivePeer = A.state.view === 'chat' && S.peerId &&
        ((msg.senderId === A.user.id && msg.recipientId === S.peerId) || (msg.senderId === S.peerId && msg.recipientId === A.user.id));
      if (inActivePeer) {
        S.messageRevision++;
        const exists = S.messages.some(row => row.id === msg.id);
        if (exists) S.messages = S.messages.map(row => row.id === msg.id ? msg : row);
        else if (payload.type === 'created') S.messages = [...S.messages, msg];
        renderMessages(payload.type === 'created');
        if (payload.type === 'created' && msg.senderId === S.peerId) markRead().catch(() => {});
      }
      if (payload.type === 'created') {
        if (msg.recipientId === A.user.id) loadBootstrap(true).catch(() => {});
        if (A.state.view === 'chat' && available()) loadDirectory().catch(() => {});
      }
    });
    es.addEventListener('read', event => {
      if (S.epoch !== epoch || A.user?.id !== who || S.events !== es) return;
      let payload; try { payload = JSON.parse(event.data); } catch { return; }
      if (Array.isArray(payload?.messageIds) && payload.messageIds.length && A.state.view === 'chat' && S.peerId === payload.readerId) {
        const ids = new Set(payload.messageIds);
        S.messageRevision++;
        S.messages = S.messages.map(row => ids.has(row.id) ? {...row, readAt: payload.readAt} : row);
        renderMessages();
      }
      if (payload?.readerId === A.user.id && typeof payload.unreadTotal === 'number' && S.bootstrap) {
        S.bootstrap.unreadTotal = payload.unreadTotal; updateNav();
      }
    });
    es.addEventListener('presence', event => {
      if (S.epoch !== epoch || A.user?.id !== who || S.events !== es) return;
      let payload; try { payload = JSON.parse(event.data); } catch { return; }
      if (!payload?.userId) return;
      let touched = false;
      S.people = S.people.map(p => p.id === payload.userId ? (touched = true, {...p, status: payload.status, online: payload.online}) : p);
      if (payload.userId === A.user.id && S.bootstrap) {
        S.bootstrap.presence = {status: payload.status, online: payload.online, preference: payload.preference || S.bootstrap.presence?.preference || 'ONLINE'};
        const status = $('chatStatus'); if (status && document.activeElement !== status) status.value = payload.status;
      }
      if (touched && A.state.view === 'chat') renderPeople();
    });
    es.addEventListener('settings', () => {
      if (S.epoch !== epoch || A.user?.id !== who || S.events !== es) return;
      loadBootstrap(true).catch(() => {});
    });
    es.onerror = () => {
      if (S.events === es) S.sseReady = false;
      if (es.readyState === 2 && S.events === es) S.events = null;
    };
  }
  function reset() {
    disconnectEvents();
    stopRecording(true);
    S.epoch++; S.userId = ''; S.bootstrap = null; S.people = []; S.messages = []; S.peerId = ''; S.before = null;
    S.drafts.clear(); S.notified.clear(); S.error = ''; S.errorSource = ''; S.lastRead = ''; S.lastBootstrap = 0; S.lastPresence = 0; S.lastMessages = 0;
    S.bootBusy = S.directoryBusy = S.messagesBusy = S.sending = S.uploading = false;
    S.lastDirectory = 0;
    S.serverOffset = 0; S.messageRevision++; S.messagesRequest++; S.changingMessages.clear(); S.syncAt = ''; S.sseEverConnected = false;
    S.adminFiles = {loaded: false, loading: false, busy: false, error: '', filter: 'stored', sort: 'largest', search: '', selected: new Set(), data: null};
    const ed = $('editor'); if (ed && !ed.open) ed.replaceChildren();
    S.notificationDialog?.close(); S.notificationDialog?.remove(); S.notificationDialog = null;
  }
  function notificationStamp(n) { return `${n.lastMessageAt || ''}|${n.count || 0}`; }
  function showNotifications() {
    if (!available() || document.hidden || $('editor')?.open || S.notificationDialog?.open) return;
    const unread = (S.bootstrap.notifications || []).filter(n => n.count > 0 && S.notified.get(n.peerId) !== notificationStamp(n) && !(A.state.view === 'chat' && S.peerId === n.peerId && document.hasFocus()));
    if (!unread.length) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'chat-new-message-dialog'; dialog.setAttribute('aria-labelledby', 'chatNotificationTitle');
    dialog.innerHTML = `<div class="dialog-heading"><h2 id="chatNotificationTitle">${e(l('پیام جدید دارید', 'You have new messages'))}</h2><button type="button" class="button secondary" data-chat-notice-close aria-label="${e(l('بستن', 'Close'))}">×</button></div><p class="mini-note">${e(l('پیام‌های همکاران در گفت‌وگو منتظر شماست.', 'Your colleagues have left messages for you.'))}</p><div class="chat-notice-items">${unread.map(n => {
      const p = S.people.find(row => row.id === n.peerId);
      return `<button type="button" class="chat-notice-item" data-chat-notice-peer="${e(n.peerId)}"><span>${e(p ? personName(p) : n.name || l('گفت‌وگوی همکار', 'Colleague conversation'))}</span><span class="chat-unread">${e(A.n(n.count))}</span><span>${e(l('مشاهده', 'Open'))}</span></button>`;
    }).join('')}</div><div class="dialog-actions"><button type="button" class="button secondary" data-chat-notice-close>${e(l('بعداً می‌خوانم', 'Read later'))}</button></div>`;
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-chat-notice-close]')) dialog.close();
      const peer = event.target.closest('[data-chat-notice-peer]');
      if (peer) { dialog.close(); openPeer(peer.dataset.chatNoticePeer); }
    });
    dialog.addEventListener('close', () => { dialog.remove(); if (S.notificationDialog === dialog) S.notificationDialog = null; }, {once: true});
    document.body.append(dialog); S.notificationDialog = dialog;
    for (const n of unread) S.notified.set(n.peerId, notificationStamp(n));
    dialog.showModal();
  }
  function updateNav() {
    const nav = $('navigation'); if (!nav) return;
    let button = nav.querySelector('[data-view="chat"]');
    if (!available()) { button?.remove(); return; }
    if (!button) {
      button = document.createElement('button'); button.type = 'button'; button.dataset.view = 'chat';
      nav.insertBefore(button, nav.querySelector('[data-view="security"]'));
    }
    button.className = 'nav-item' + (A.state.view === 'chat' ? ' active' : '');
    button.innerHTML = `<span class="nav-icon" aria-hidden="true">☏</span><span>${e(l('گفت‌وگو', 'Conversations'))}</span>${S.bootstrap.unreadTotal ? `<span class="chat-nav-count">${e(A.n(S.bootstrap.unreadTotal))}</span>` : ''}`;
  }
  function storageContent(storage) {
    if (!storage) return `<p class="mini-note">${e(l('در حال بررسی فضای سرور…', 'Checking server storage…'))}</p>`;
    const total = Number(storage.totalBytes) || 0, free = Number(storage.freeBytes) || 0, chatUsed = Number(storage.usedBytes) || 0;
    const diskUsedPct = total > 0 ? Math.min(100, Math.max(0, Math.round(((total - free) / total) * 100))) : 0;
    const chatSharePct = total > 0 && chatUsed > 0 ? Math.min(diskUsedPct || 100, Math.max(1, Math.round((chatUsed / total) * 100))) : 0;
    const otherUsedPct = Math.max(0, diskUsedPct - chatSharePct);
    return `<div class="chat-storage-grid"><div><small>${e(l('فضای آزاد درایو', 'Free drive space'))}</small><strong>${storage.freeBytes == null ? '—' : e(size(storage.freeBytes))}</strong></div><div><small>${e(l('فایل‌های موقت گفت‌وگو', 'Temporary chat files'))}</small><strong>${e(size(storage.usedBytes))}</strong></div></div>${total > 0 ? `<div class="chat-disk-bar" aria-hidden="true"><span class="chat-disk-bar-chat" data-bar-pct="${chatSharePct}"></span><span class="chat-disk-bar-other" data-bar-pct="${otherUsedPct}"></span></div><p class="chat-disk-legend"><span><i class="chat-dot is-chat"></i>${e(l('فایل‌های گفت‌وگو', 'Chat files'))}: ${e(size(chatUsed))}</span><span><i class="chat-dot is-other"></i>${e(l('سایر داده‌های درایو', 'Other drive usage'))}</span><span>${e(l('ظرفیت کل', 'Total'))}: ${e(size(total))}</span></p>` : ''}${storage.error ? `<p class="notice warning">${e(storage.error)}</p>` : ''}${storage.lowSpace ? `<p class="notice warning">${e(l('فضای آزاد درایو به ۱۰ گیگابایت یا کمتر رسیده است. فایل‌های غیرضروری را پاک کنید یا پوشهٔ ذخیره را به درایو دیگری تغییر دهید.', 'Free drive space is 10 GB or less. Remove unneeded files or select a folder on another drive.'))}</p>` : ''}`;
  }
  function updateWarning() {
    $('chatStorageWarning')?.remove();
    if (!owner() || A.state.view !== 'dashboard' || !S.bootstrap?.storage?.lowSpace) return;
    const warning = document.createElement('section'); warning.id = 'chatStorageWarning'; warning.className = 'notice warning chat-storage-warning'; warning.setAttribute('role', 'alert');
    warning.innerHTML = `<strong>${e(l('هشدار فضای ذخیره‌سازی گفت‌وگو', 'Chat storage warning'))}</strong><p>${e(l('فضای آزاد درایو فایل‌های گفت‌وگو به ۱۰ گیگابایت یا کمتر رسیده است:', 'The chat file drive has 10 GB or less free:'))} ${e(size(S.bootstrap.storage.freeBytes))}</p>${A.btn(l('تنظیمات گفت‌وگو', 'Chat settings'), 'chat-settings')}`;
    $('main')?.prepend(warning);
  }
  async function loadBootstrap(force = false) {
    if (!A.user || S.bootBusy || (!force && Date.now() - S.lastBootstrap < 14000)) return;
    const who = A.user.id, epoch = S.epoch; S.bootBusy = true;
    try {
      const data = await A.api('/api/chat/bootstrap');
      if (!A.user || A.user.id !== who || S.epoch !== epoch) return;
      connectEvents();
      const wasAvailable = available(); S.bootstrap = data; S.lastBootstrap = Date.now();
      if (available() && !S.people.length) await loadDirectory();
      if (wasAvailable && !available()) { stopRecording(true); if (A.state.view === 'chat') A.navigate('dashboard'); }
      updateNav(); updateWarning();
      if (available()) {
        const status = $('chatStatus'); if (status && document.activeElement !== status) status.value = typeof data.presence === 'string' ? data.presence : data.presence?.status || 'ONLINE';
        if (A.state.view === 'chat' && !$('chatWorkspace')) A.render();
        showNotifications();
      }
    } catch (error) { if (A.state.view === 'chat' && S.epoch === epoch) showError(error.message); }
    finally { if (S.epoch === epoch) S.bootBusy = false; }
  }
  async function presence(status) {
    if (!available()) return;
    const body = {active: !document.hidden && Date.now() - S.lastActivity < 5 * 60000};
    if (status) body.status = status;
    const result = await A.api('/api/chat/presence', {method: 'POST', body});
    S.lastPresence = Date.now(); if (S.bootstrap) S.bootstrap.presence = result.presence || result;
    return result;
  }
  function renderPeople() {
    const container = $('chatPeople'); if (!container) return;
    const search = S.search.trim().toLocaleLowerCase(A.state.lang === 'fa' ? 'fa' : 'en');
    const collator = new Intl.Collator(A.state.lang === 'fa' ? 'fa' : 'en', {sensitivity: 'base', numeric: true});
    let people = S.people.filter(p => p.id !== A.user?.id && (!S.onlineOnly || p.online) && (!search || [p.name, p.englishName, p.title].some(v => String(v || '').toLocaleLowerCase().includes(search))));
    people.sort((a, b) => {
      if (S.sort === 'online' && !!a.online !== !!b.online) return a.online ? -1 : 1;
      const aName = personName(a), bName = personName(b);
      return collator.compare(S.sort === 'surname' ? aName.trim().split(/\s+/).at(-1) : aName, S.sort === 'surname' ? bName.trim().split(/\s+/).at(-1) : bName) || collator.compare(aName, bName);
    });
    container.innerHTML = people.length ? people.map(p => `<button type="button" class="chat-person${p.id === S.peerId ? ' is-selected' : ''}${p.chatAllowed === false ? ' is-restricted' : ''}" data-chat-peer="${e(p.id)}" aria-pressed="${p.id === S.peerId}">${avatar(p)}<span class="chat-person-copy"><strong>${e(personName(p))}</strong><small>${e(p.chatAllowed === false ? l('گفت‌وگو غیرفعال', 'Chat disabled') : statusName(p.status))}${p.title ? ' · ' + e(p.title) : ''}</small></span>${p.unreadCount ? `<span class="chat-unread">${e(A.n(p.unreadCount))}</span>` : ''}</button>`).join('') : `<p class="chat-empty-list">${e(l('همکاری با این شرایط پیدا نشد.', 'No colleagues match these filters.'))}</p>`;
    const count = $('chatPeopleCount'); if (count) count.textContent = A.n(people.length);
    const header = $('chatPeerHeader'), peer = selected();
    if (header && peer) header.innerHTML = `${avatar(peer)}<div><h2>${e(personName(peer))}</h2><p>${e(statusName(peer.status))}${peer.title ? ' · ' + e(peer.title) : ''}</p></div>`;
    syncComposerAvailability(peer);
  }
  function syncComposerAvailability(peer) {
    const input = $('chatText');
    if (!input || !peer) return;
    const disabled = peer.chatAllowed === false;
    if (input.disabled !== disabled) {
      input.disabled = disabled;
      input.placeholder = disabled ? l('دسترسی گفت‌وگوی این همکار غیرفعال است.', 'Chat is disabled for this colleague.') : l('پیام خود را بنویسید…', 'Write a message…');
      const fileInput = $('chatFileInput'), rec = $('chatRecordButton'), emojiBtn = document.querySelector('[data-chat-emoji-toggle]');
      if (fileInput) fileInput.disabled = disabled;
      if (rec) rec.disabled = disabled;
      if (emojiBtn) emojiBtn.disabled = disabled;
      renderPending();
    }
  }
  async function loadDirectory() {
    if (!available() || S.directoryBusy) return;
    const epoch = S.epoch; S.directoryBusy = true;
    try {
      const result = await A.api('/api/chat/directory');
      if (S.epoch !== epoch || !A.user) return;
      S.people = result.employees || []; if (S.bootstrap && result.unreadTotal !== undefined) S.bootstrap.unreadTotal = result.unreadTotal;
      renderPeople(); updateNav();
    } catch (error) { if (S.epoch === epoch) showError(error.message); }
    finally { if (S.epoch === epoch) S.directoryBusy = false; }
  }
  function showError(message, source = '', notify = false) {
    S.error = message || ''; S.errorSource = source; const node = $('chatError');
    if (node) { node.textContent = S.error; node.hidden = !S.error; }
    if (notify && S.error && A.toast) A.toast(S.error);
  }
  function attachmentHtml(file) {
    if (file.deletedAt || file.expired || file.available === false) return `<div class="chat-attachment is-expired"><span aria-hidden="true">▧</span><span><strong>${e(file.name)}</strong><small>${e(l('مهلت نگهداری فایل پایان یافته است.', 'This temporary file has expired.'))}</small></span></div>`;
    const url = '/api/chat/attachments/' + encodeURIComponent(file.id) + '/download';
    const audio = file.kind === 'audio' || file.kind === 'VOICE';
    return `<div class="chat-attachment"><span class="chat-file-icon" aria-hidden="true">${audio ? '♫' : '▧'}</span><span class="chat-file-details"><strong>${e(file.name)}</strong><small>${e(size(file.size))}${file.expiresAt ? ' · ' + e(l('نگهداری تا ', 'Available until ') + timestamp(file.expiresAt)) : ''}</small>${audio ? `<audio controls preload="none" src="${url}">${e(l('مرورگر پخش صدا را پشتیبانی نمی‌کند.', 'Your browser does not support audio playback.'))}</audio>` : ''}</span><a class="button secondary small" href="${url}" download>${e(l('دانلود', 'Download'))}</a></div>`;
  }
  function styleMessages() {
    document.querySelectorAll('[data-chat-message-text]').forEach(node => {
      const msg = S.messages.find(row => row.id === node.dataset.chatMessageText), style = msg?.style || {};
      node.style.fontFamily = fonts[style.fontFamily] || fonts.vazir;
      node.style.fontSize = (Number.isInteger(style.fontSize) && style.fontSize >= 10 && style.fontSize <= 24 ? style.fontSize : 15) + 'px';
      node.style.color = /^#[a-f\d]{6}$/i.test(style.color || '') ? style.color : colors[0];
    });
    const input = $('chatText'); if (input && S.peerId) { const style = draft().style; input.style.fontFamily = fonts[style.fontFamily]; input.style.fontSize = style.fontSize + 'px'; input.style.color = style.color; }
  }
  function renderMessages(scroll = false, prepend = false) {
    const node = $('chatMessages'); if (!node) return;
    const height = node.scrollHeight, top = node.scrollTop, nearBottom = height - top - node.clientHeight < 100;
    node.innerHTML = S.messages.length ? S.messages.map(message => `<article class="chat-message${message.senderId === A.user?.id ? ' is-own' : ''}${message.deletedAt ? ' is-deleted' : ''}" data-chat-message="${e(message.id)}"><div class="chat-message-bubble">${message.deletedAt ? `<p class="chat-deleted-text">${e(l('این پیام حذف شد.', 'This message was deleted.'))}</p>` : `${message.text ? `<p data-chat-message-text="${e(message.id)}" dir="auto">${e(message.text)}</p>` : ''}${(message.attachments || []).map(attachmentHtml).join('')}`}<div class="chat-message-meta"><time datetime="${e(message.createdAt)}">${e(timestamp(message.createdAt))}</time>${message.editedAt && !message.deletedAt ? `<span class="chat-edited-label" title="${e(timestamp(message.editedAt))}">${e(l('ویرایش‌شده', 'Edited'))}</span>` : ''}${message.senderId === A.user?.id && !message.deletedAt ? `<span title="${e(message.readAt ? l('خوانده شده', 'Read') : l('ارسال شده', 'Sent'))}" class="${message.readAt ? 'chat-is-read' : ''}">${message.readAt ? '✓✓' : '✓'}</span>` : ''}</div>${messageActions(message)}</div></article>`).join('') : `<div class="chat-conversation-empty"><span aria-hidden="true">☏</span><h3>${e(l('آغاز یک گفت‌وگو', 'Start a conversation'))}</h3><p>${e(l('اولین پیام را برای همکارتان بنویسید.', 'Write the first message to your colleague.'))}</p></div>`;
    styleMessages();
    if (prepend) node.scrollTop = top + node.scrollHeight - height;
    else if (scroll || nearBottom) node.scrollTop = node.scrollHeight;
    else node.scrollTop = top;
    const older = $('chatOlder'); if (older) older.hidden = !S.before;
  }
  function messageActions(message) {
    const disabled = S.changingMessages.has(message.id) ? ' disabled' : '';
    const edit = canChangeMessage(message, 'edit'), remove = canChangeMessage(message, 'delete');
    if (!edit && !remove) return '';
    return `<div class="chat-message-actions">${edit ? `<button type="button" data-chat-edit="${e(message.id)}" title="${e(l('تا ۱۵ دقیقه پس از ارسال', 'Up to 15 minutes after sending'))}"${disabled}>${e(l('ویرایش', 'Edit'))}</button>` : ''}${remove ? `<button type="button" data-chat-delete="${e(message.id)}" title="${e(l('تا ۱ دقیقه پس از ارسال؛ حذف برای هر دو نفر', 'Up to 1 minute after sending; delete for everyone'))}"${disabled}>${e(l('حذف برای هر دو نفر', 'Delete for everyone'))}</button>` : ''}</div>`;
  }
  function refreshMessageActions() {
    for (const action of ['edit', 'delete']) document.querySelectorAll(`[data-chat-${action}]`).forEach(button => {
      const message = S.messages.find(row => row.id === button.dataset[action === 'edit' ? 'chatEdit' : 'chatDelete']);
      if (!canChangeMessage(message, action)) button.remove();
    });
    const form = $('editorForm'), messageId = form?.querySelector('[data-chat-edit-message]')?.dataset.chatEditMessage;
    if (messageId && !canChangeMessage(S.messages.find(row => row.id === messageId), 'edit')) {
      form.querySelector('[type="submit"]').disabled = true;
      const note = form.querySelector('[data-chat-edit-deadline]');
      if (note) note.textContent = l('مهلت ویرایش پایان یافته یا پیام حذف شده است.', 'The edit window has ended or this message was deleted.');
    }
  }
  function applyMessage(message, peerId, epoch) {
    if (S.epoch !== epoch || S.peerId !== peerId) return;
    S.messageRevision++;
    S.messages = S.messages.map(row => row.id === message.id ? receivedMessage(message) : row);
    S.lastMessages = 0; renderMessages();
    loadBootstrap(true).catch(() => {}); loadDirectory().catch(() => {});
  }
  function editMessage(messageId) {
    const message = S.messages.find(row => row.id === messageId);
    if (!canChangeMessage(message, 'edit') || S.changingMessages.has(messageId)) return;
    const peerId = S.peerId, epoch = S.epoch, style = message.style || {};
    const content = `<div class="chat-message-editor" data-chat-edit-message="${e(message.id)}"><p class="mini-note" data-chat-edit-deadline>${e(l('ویرایش تا ۱۵ دقیقه از زمان ارسال ممکن است و برای هر دو نفر اعمال می‌شود.', 'Edits are available for 15 minutes after sending and update the message for both people.'))}</p><label>${e(l('متن پیام', 'Message text'))}<textarea name="chatEditText" maxlength="10000" rows="5" dir="auto"${message.attachments?.length ? '' : ' required'}>${e(message.text)}</textarea></label><div class="chat-format-toolbar"><label>${e(l('فونت', 'Font'))}<select name="chatEditFont" data-chat-edit-style>${Object.entries({vazir: l('وزیر', 'Vazir'), tahoma: 'Tahoma', arial: 'Arial', system: l('سیستم', 'System')}).map(([value, label]) => `<option value="${value}"${style.fontFamily === value ? ' selected' : ''}>${e(label)}</option>`).join('')}</select></label><label>${e(l('اندازه', 'Size'))}<select name="chatEditSize" data-chat-edit-style>${Array.from({length: 15}, (_, i) => i + 10).map(n => `<option value="${n}"${n === style.fontSize ? ' selected' : ''}>${e(A.n(n))}</option>`).join('')}</select></label><label>${e(l('رنگ', 'Color'))}<input type="color" name="chatEditColor" data-chat-edit-style value="${e(style.color || colors[0])}"></label></div>${message.attachments?.length ? `<p class="mini-note">${e(l('پیوست‌های این پیام حفظ می‌شوند.', 'The attachments on this message will be kept.'))}</p>` : ''}</div>`;
    A.openDialog(l('ویرایش پیام', 'Edit message'), content, async (_fd, form) => {
      if (!canChangeMessage(S.messages.find(row => row.id === messageId), 'edit')) throw new Error(l('مهلت ویرایش این پیام پایان یافته است.', 'The edit window for this message has ended.'));
      const saved = await A.api('/api/chat/messages/' + encodeURIComponent(messageId), {method: 'PATCH', body: {text: form.elements.chatEditText.value, style: {fontFamily: form.elements.chatEditFont.value, fontSize: Number(form.elements.chatEditSize.value), color: form.elements.chatEditColor.value}}});
      applyMessage(saved, peerId, epoch);
    });
    styleEditor();
  }
  function styleEditor() {
    const form = $('editorForm'), input = form?.elements.chatEditText;
    if (!input) return;
    input.style.fontFamily = fonts[form.elements.chatEditFont.value] || fonts.vazir;
    input.style.fontSize = Number(form.elements.chatEditSize.value) + 'px';
    input.style.color = form.elements.chatEditColor.value;
  }
  async function deleteMessage(messageId) {
    const message = S.messages.find(row => row.id === messageId);
    if (!canChangeMessage(message, 'delete') || S.changingMessages.has(messageId)) return;
    if (!window.confirm(l('این پیام و پیوست‌های آن برای هر دو نفر حذف شود؟', 'Delete this message and its attachments for both people?'))) return;
    const peerId = S.peerId, epoch = S.epoch; S.changingMessages.add(messageId); renderMessages();
    try {
      const deleted = await A.api('/api/chat/messages/' + encodeURIComponent(messageId), {method: 'DELETE'});
      applyMessage(deleted, peerId, epoch); showError('');
    } catch (error) { if (S.epoch === epoch) showError(error.message); }
    finally { if (S.epoch === epoch) { S.changingMessages.delete(messageId); if (S.peerId === peerId) renderMessages(); } }
  }
  async function markRead() {
    if (!available() || document.hidden || !document.hasFocus() || A.state.view !== 'chat' || !S.peerId) return;
    const last = [...S.messages].reverse().find(m => m.recipientId === A.user.id && !m.readAt && !m.deletedAt);
    if (!last || last.id === S.lastRead) return;
    const peerId = S.peerId, epoch = S.epoch;
    try {
      await A.api('/api/chat/conversations/' + encodeURIComponent(peerId) + '/read', {method: 'POST', body: {throughId: last.id}});
      if (S.epoch !== epoch || peerId !== S.peerId) return;
      S.lastRead = last.id;
      const peer = selected(); if (peer) peer.unreadCount = 0;
      renderPeople(); await loadBootstrap(true);
    } catch (error) { if (S.epoch === epoch) showError(error.message); }
  }
  async function loadMessages(older = false, initial = false) {
    if (!available() || !S.peerId || S.messagesBusy) return;
    const peerId = S.peerId, epoch = S.epoch, revision = S.messageRevision, request = ++S.messagesRequest; S.messagesBusy = true;
    try {
      const result = await A.api('/api/chat/conversations/' + encodeURIComponent(peerId) + '/messages?limit=50' + (older && S.before ? '&before=' + encodeURIComponent(S.before) : '') + (S.syncAt ? '&changedSince=' + encodeURIComponent(S.syncAt) : ''));
      if (S.epoch !== epoch || S.peerId !== peerId || !A.user || request !== S.messagesRequest) return;
      if (S.messageRevision !== revision) { S.lastMessages = 0; return; }
      const incoming = (result.messages || []).map(receivedMessage);
      const updates = new Map((result.changes || []).map(message => [message.id, receivedMessage(message)]));
      let merged = incoming;
      if (older) merged = [...incoming.filter(m => !S.messages.some(x => x.id === m.id)), ...S.messages];
      else if (!initial && S.messages.length > 50) {
        const index = S.messages.findIndex(m => m.id === incoming[0]?.id);
        if (index >= 0) merged = [...S.messages.slice(0, index), ...incoming];
        else merged = [...S.messages, ...incoming.filter(m => !S.messages.some(x => x.id === m.id))];
      }
      // Changes can belong to an earlier page already on screen, beyond the
      // latest fifty messages. Reconcile those too without losing the cursor.
      merged = merged.map(message => updates.get(message.id) || message);
      if (result.syncAt) { S.syncAt = result.syncAt; S.serverOffset = Date.parse(result.syncAt) - Date.now(); }
      if (initial || older || S.messages.length <= 50) S.before = result.nextBefore || null;
      const changed = JSON.stringify(merged) !== JSON.stringify(S.messages); S.messages = merged;
      if (changed || initial) renderMessages(initial, older);
      S.lastMessages = Date.now(); if (initial || S.errorSource === 'messages') showError(''); await markRead();
    } catch (error) { if (S.epoch === epoch && peerId === S.peerId && request === S.messagesRequest) showError(error.message, 'messages'); }
    finally { if (S.epoch === epoch && request === S.messagesRequest) S.messagesBusy = false; }
  }
  function composerHtml() {
    const current = draft(), peer = selected(), disabled = peer?.chatAllowed === false;
    return `<div class="chat-format-toolbar" aria-label="${e(l('قالب پیام', 'Message formatting'))}"><label>${e(l('فونت', 'Font'))}<select data-chat-style="fontFamily">${Object.entries({vazir: l('وزیر', 'Vazir'), tahoma: 'Tahoma', arial: 'Arial', system: l('سیستم', 'System')}).map(([value, label]) => `<option value="${value}"${current.style.fontFamily === value ? ' selected' : ''}>${e(label)}</option>`).join('')}</select></label><label>${e(l('اندازه', 'Size'))}<select data-chat-style="fontSize">${[10, 12, 14, 15, 16, 18, 20, 22, 24].map(n => `<option value="${n}"${n === current.style.fontSize ? ' selected' : ''}>${e(A.n(n))}</option>`).join('')}</select></label><label>${e(l('رنگ', 'Color'))}<input type="color" value="${e(current.style.color)}" data-chat-style="color" aria-label="${e(l('رنگ نوشته', 'Text color'))}"></label><small>${e(l('اندازه مجاز: ۱۰ تا ۲۴ پیکسل', 'Allowed size: 10–24 px'))}</small></div><div class="chat-compose-body"><textarea id="chatText" data-chat-draft-peer="${e(S.peerId)}" maxlength="4000" rows="3" dir="auto" placeholder="${e(disabled ? l('دسترسی گفت‌وگوی این همکار غیرفعال است.', 'Chat is disabled for this colleague.') : l('پیام خود را بنویسید…', 'Write a message…'))}"${disabled ? ' disabled' : ''}>${e(current.text)}</textarea><div id="chatPendingAttachments" class="chat-pending-attachments"></div><div id="chatEmojiPicker" class="chat-emoji-picker" hidden>${['😀', '😊', '🙂', '👍', '🙏', '✅', '👋', '🎉', '☕', '💡', '📐', '🏗️', '❤️', '🤔', '👌', '🌷'].map(emoji => `<button type="button" data-chat-emoji="${emoji}" aria-label="${emoji}">${emoji}</button>`).join('')}</div><div class="chat-compose-actions"><div class="chat-compose-tools"><button type="button" class="button secondary" data-chat-emoji-toggle aria-controls="chatEmojiPicker" aria-expanded="false"${disabled ? ' disabled' : ''}>☺ <span>${e(l('ایموجی', 'Emoji'))}</span></button><label class="button secondary chat-file-label">▧ <span>${e(l('فایل', 'File'))}</span><input id="chatFileInput" type="file" multiple${disabled ? ' disabled' : ''}></label><button type="button" id="chatRecordButton" class="button secondary" data-chat-record${disabled ? ' disabled' : ''}>● <span>${e(l('پیام صوتی', 'Voice message'))}</span></button></div><button type="button" id="chatSendButton" class="button primary" data-chat-send${disabled ? ' disabled' : ''}>${e(l('ارسال پیام', 'Send message'))} ↗</button></div><div class="chat-compose-hint"><span>${e(l('Ctrl + Enter برای ارسال', 'Ctrl + Enter to send'))}</span><span>${e(l('حداکثر هر فایل: ', 'Per-file limit: '))}${e(A.n(S.bootstrap?.maxFileMB || S.bootstrap?.settings?.maxFileMB || 20))} ${e(l('مگابایت', 'MB'))}</span></div><p id="chatRecordingStatus" class="chat-recording-status" role="status" hidden></p></div>`;
  }
  function renderPending() {
    const node = $('chatPendingAttachments'); if (!node || !S.peerId) return;
    node.innerHTML = draft().attachments.map(file => `<div class="chat-pending-file"><span>${e(file.kind === 'audio' || file.kind === 'VOICE' ? '♫ ' : '▧ ')}${e(file.name)} <small>${e(size(file.size))}</small></span><button type="button" data-chat-remove-file="${e(file.id)}" aria-label="${e(l('حذف پیوست از پیام', 'Remove attachment from message'))}">×</button></div>`).join('');
    const send = $('chatSendButton'); if (send) send.disabled = S.sending || S.uploading || selected()?.chatAllowed === false;
  }
  function renderConversation() {
    const node = $('chatConversation'); if (!node) return;
    captureDraft();
    if (!S.peerId) { node.innerHTML = `<div class="chat-select-empty"><span aria-hidden="true">☏</span><h2>${e(l('گفت‌وگو با همکاران', 'Talk to your colleagues'))}</h2><p>${e(l('از فهرست کارکنان، یک همکار را برای گفت‌وگو انتخاب کنید.', 'Select a colleague from the staff list to open a conversation.'))}</p><small>${e(l('پیام‌ها و فایل‌ها در سرور دفتر نگهداری می‌شوند.', 'Messages and files are stored on your office server.'))}</small></div>`; return; }
    const peer = selected();
    node.innerHTML = `<header class="chat-conversation-header"><div id="chatPeerHeader">${avatar(peer)}<div><h2>${e(personName(peer))}</h2><p>${e(statusName(peer?.status))}</p></div></div><button type="button" class="button secondary small" data-chat-refresh aria-label="${e(l('تازه‌سازی گفت‌وگو', 'Refresh conversation'))}">↻</button></header><div class="chat-history-toolbar"><button type="button" class="button text small" id="chatOlder" data-chat-older hidden>${e(l('پیام‌های قدیمی‌تر', 'Earlier messages'))}</button><span>${e(l('گفت‌وگوی خصوصی بین دو همکار', 'Private conversation between two colleagues'))}</span></div><div id="chatMessages" class="chat-messages" aria-label="${e(l('پیام‌ها', 'Messages'))}" tabindex="0"></div><div class="chat-composer">${composerHtml()}</div>`;
    styleMessages(); renderPending(); renderMessages(true);
  }
  async function openPeer(peerId) {
    if (!available()) { await loadBootstrap(true); if (!available()) return; }
    if (S.sending || S.uploading) { A.toast(l('لطفاً تا پایان ارسال صبر کنید.', 'Please wait for the current upload or send to finish.')); return; }
    stopRecording(true);
    captureDraft();
    S.peerId = peerId; S.messages = []; S.before = null; S.messagesBusy = false; S.lastRead = ''; S.error = ''; S.syncAt = ''; S.messageRevision++; S.messagesRequest++;
    if (A.state.view !== 'chat') A.navigate('chat'); else { renderPeople(); renderConversation(); }
    await loadDirectory(); await loadMessages(false, true); $('chatText')?.focus();
  }
  function draftFor(peerId) {
    if (!S.drafts.has(peerId)) S.drafts.set(peerId, {text: '', attachments: [], style: {fontFamily: 'vazir', fontSize: 15, color: colors[0]}, clientId: ''});
    return S.drafts.get(peerId);
  }
  A.actions['chat-open'] = peerId => openPeer(peerId);
  A.views.chat = () => {
    if (!S.bootstrap) { queueMicrotask(() => loadBootstrap(true)); return A.heading(l('گفت‌وگو', 'Conversations'), l('در حال بررسی دسترسی…', 'Checking access…')); }
    if (!available()) return A.heading(l('گفت‌وگو در دسترس نیست', 'Conversations unavailable'), l('گفت‌وگو باید توسط مدیر دفتر برای حساب شما فعال شود.', 'The office owner must enable conversations for your account.'));
    queueMicrotask(() => { renderPeople(); renderConversation(); loadDirectory(); if (S.peerId) loadMessages(false, !S.messages.length); presence().catch(error => showError(error.message)); });
    return A.heading(l('گفت‌وگو', 'Conversations'), l('ارتباط مستقیم با همکاران دفتر', 'Stay connected with your office colleagues'), owner() ? A.btn(l('تنظیمات گفت‌وگو', 'Chat settings'), 'chat-settings') : '') + `<div id="chatError" class="notice warning" role="alert"${S.error ? '' : ' hidden'}>${e(S.error)}</div><section id="chatWorkspace" class="chat-workspace"><aside class="chat-directory"><div class="chat-directory-heading"><div><h2>${e(l('کارکنان دفتر', 'Office staff'))}</h2><span id="chatPeopleCount">${e(A.n(S.people.length))}</span></div><label class="chat-self-status"><span>${e(l('وضعیت من', 'My status'))}</span><select id="chatStatus">${statuses.map(status => `<option value="${status}"${status === (typeof S.bootstrap.presence === 'string' ? S.bootstrap.presence : S.bootstrap.presence?.status || 'ONLINE') ? ' selected' : ''}>${e(statusName(status))}</option>`).join('')}</select></label></div><div class="chat-directory-filters"><label class="chat-search"><span class="sr-only">${e(l('جست‌وجوی همکار', 'Search colleagues'))}</span><input type="search" id="chatPeopleSearch" value="${e(S.search)}" placeholder="${e(l('نام، نام خانوادگی یا عنوان…', 'Name, surname or title…'))}"></label><label class="chat-sort"><span>${e(l('مرتب‌سازی', 'Sort by'))}</span><select id="chatPeopleSort"><option value="name"${S.sort === 'name' ? ' selected' : ''}>${e(l('نام', 'First name'))}</option><option value="surname"${S.sort === 'surname' ? ' selected' : ''}>${e(l('نام خانوادگی', 'Surname'))}</option><option value="online"${S.sort === 'online' ? ' selected' : ''}>${e(l('آنلاین بودن', 'Online status'))}</option></select></label><label class="chat-online-filter"><input type="checkbox" id="chatOnlineOnly"${S.onlineOnly ? ' checked' : ''}>${e(l('فقط آنلاین‌ها', 'Online only'))}</label></div><div id="chatPeople" class="chat-people" aria-label="${e(l('فهرست همکاران', 'Colleague list'))}"></div><p class="chat-directory-footnote">${e(l('● سبز: آنلاین · قرمز: مشغول · زرد: دور از دسترس', '● Green: available · Red: busy · Amber: away'))}</p></aside><section id="chatConversation" class="chat-conversation" aria-label="${e(l('گفت‌وگوی انتخاب‌شده', 'Selected conversation'))}"></section></section>`;
  };
  async function uploadFile(file, kind = 'file') {
    if (!available() || !S.peerId || S.uploading || S.sending) throw new Error(l('اکنون امکان بارگذاری وجود ندارد.', 'Cannot upload right now.'));
    const limit = (S.bootstrap.maxFileMB || S.bootstrap.settings?.maxFileMB || 20) * 1024 * 1024;
    if (file.size > limit) throw new Error(l('حجم این فایل از محدودیت هر ارسال بیشتر است: ', 'This file exceeds the per-file limit: ') + size(limit));
    if (!file.size) throw new Error(l('فایل خالی قابل ارسال نیست.', 'Empty files cannot be sent.'));
    const peerId = S.peerId, epoch = S.epoch, current = draft(); S.uploading = true; renderPending();
    try {
      const response = await fetch('/api/chat/conversations/' + encodeURIComponent(peerId) + '/attachments', {method: 'POST', credentials: 'same-origin', headers: {'x-csrf-token': A.csrf, 'Content-Type': file.type || 'application/octet-stream', 'x-chat-file-name': encodeURIComponent(file.name || 'voice-message.webm'), 'x-chat-file-mime': file.type || 'application/octet-stream', 'x-chat-file-kind': kind}, body: file});
      const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.error || result.message || l('خطا در بارگذاری فایل (' + response.status + ')', 'Upload failed (' + response.status + ')'));
      if (S.epoch === epoch && S.peerId === peerId) { current.attachments.push(result.attachment || result); showError(''); }
    } finally { if (S.epoch === epoch) { S.uploading = false; renderPending(); } }
  }
  async function sendMessage() {
    if (!available() || !S.peerId || S.sending || S.uploading) return;
    captureDraft();
    const current = draft(); if (!current.text.trim() && !current.attachments.length) { $('chatText')?.focus(); return; }
    if (S.recorder) { A.toast(l('ابتدا ضبط صدا را پایان دهید.', 'Finish the voice recording first.')); return; }
    const peerId = S.peerId, epoch = S.epoch; S.sending = true; renderPending();
    try {
      current.clientId ||= A.uuid();
      const sent = await A.api('/api/chat/conversations/' + encodeURIComponent(peerId) + '/messages', {method: 'POST', body: {text: current.text, style: current.style, attachmentIds: current.attachments.map(file => file.id), clientId: current.clientId}});
      if (S.epoch !== epoch || peerId !== S.peerId) return;
      // The send endpoint returns the complete public message. Render it
      // immediately instead of waiting for a second GET round-trip; the next
      // poll still reconciles the conversation with the server.
      if (sent?.id && !S.messages.some(message => message.id === sent.id)) {
        S.messageRevision++;
        S.messages = [...S.messages, receivedMessage(sent)];
        renderMessages(true);
      }
      current.text = ''; current.attachments = []; current.clientId = ''; const input = $('chatText'); if (input) input.value = '';
      showError('');
      if (!S.sseReady) { loadMessages().catch(() => {}); loadDirectory().catch(() => {}); }
      input?.focus();
    } catch (error) { if (S.epoch === epoch) showError(error.message, 'send', true); }
    finally { if (S.epoch === epoch) { S.sending = false; renderPending(); } }
  }
  function updateRecording() {
    const node = $('chatRecordingStatus'), button = $('chatRecordButton');
    if (button) { button.classList.toggle('is-recording', !!S.recorder); button.innerHTML = S.recorder ? '■ <span>' + e(l('پایان ضبط', 'Finish recording')) + '</span>' : '● <span>' + e(l('پیام صوتی', 'Voice message')) + '</span>'; }
    if (!node) return; node.hidden = !S.recorder;
    if (S.recorder) { const elapsed = Math.floor((Date.now() - S.recordingStarted) / 1000); node.textContent = l('در حال ضبط: ', 'Recording: ') + A.n(Math.floor(elapsed / 60)) + ':' + A.n(elapsed % 60).padStart(2, A.n(0)) + ' · ' + l('حداکثر ۵ دقیقه؛ برای پایان، دوباره دکمه را بزنید.', 'Up to 5 minutes; press again to finish.'); }
  }
  function stopRecording(cancel = false) {
    if (cancel) S.cancelRecording = true;
    const recorder = S.recorder; S.recorder = null; clearInterval(S.recordingTimer); S.recordingTimer = null;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    S.stream?.getTracks().forEach(track => track.stop()); S.stream = null; updateRecording();
  }
  async function recordAudio() {
    if (S.recorder) { stopRecording(false); return; }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      showError(l('مرورگر برای دسترسی به میکروفون به اتصال امن نیاز دارد. روی خود سرور از localhost استفاده کنید؛ برای دستگاه‌های شبکه باید HTTPS فعال باشد. ارسال فایل صوتی از دکمهٔ فایل همچنان ممکن است.', 'Microphone access requires a secure connection. Use localhost on the server or HTTPS for network devices. You can still attach an audio file using the File button.')); return;
    }
    if (S.uploading || S.sending || !S.peerId || !available()) return;
    const peerId = S.peerId, epoch = S.epoch;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      if (S.epoch !== epoch || S.peerId !== peerId || A.state.view !== 'chat') { stream.getTracks().forEach(track => track.stop()); return; }
      const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? {mimeType: mime} : undefined);
      S.stream = stream; S.recorder = recorder; S.audioChunks = []; S.cancelRecording = false; S.recordingStarted = Date.now();
      const maxBytes = (S.bootstrap.maxFileMB || S.bootstrap.settings?.maxFileMB || 20) * 1024 ** 2;
      recorder.addEventListener('dataavailable', event => { if (event.data.size) S.audioChunks.push(event.data); if (S.audioChunks.reduce((total, chunk) => total + chunk.size, 0) > maxBytes) { stopRecording(true); showError(l('حجم ضبط از محدودیت هر ارسال بیشتر شد.', 'The recording exceeded the per-file size limit.')); } });
      recorder.addEventListener('stop', async () => {
        stream.getTracks().forEach(track => track.stop());
        if (S.cancelRecording || S.epoch !== epoch || S.peerId !== peerId || !available()) return;
        const type = recorder.mimeType.split(';')[0] || 'audio/webm', extension = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File(S.audioChunks, 'voice-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension, {type});
        try { await uploadFile(file, 'audio'); } catch (error) { showError(error.message, 'upload', true); }
      }, {once: true});
      recorder.addEventListener('error', () => { stopRecording(true); showError(l('ضبط صدا متوقف شد؛ دوباره امتحان کنید.', 'Voice recording failed; please try again.')); });
      recorder.start(1000); S.recordingTimer = setInterval(() => { updateRecording(); if (Date.now() - S.recordingStarted >= 5 * 60000) stopRecording(false); }, 1000); updateRecording(); showError('');
    } catch (error) { showError(error.name === 'NotAllowedError' ? l('اجازهٔ دسترسی به میکروفون داده نشده است. آن را در تنظیمات مرورگر فعال کنید.', 'Microphone permission was denied. Enable it in your browser settings.') : error.message); }
  }
  function applyBarWidths(scope = document) {
    scope?.querySelectorAll?.('[data-bar-pct]').forEach(node => {
      const pct = Math.max(0, Math.min(100, Number(node.dataset.barPct) || 0));
      node.style.width = pct + '%';
    });
  }
  function adminPersonName(row, prefix) {
    const fa = row?.[prefix + 'Name'] || '', en = row?.[prefix + 'EnglishName'] || '';
    return (A.state.lang === 'en' && en) || fa || en || l('همکار', 'Colleague');
  }
  function fileTypeBadge(name, kind) {
    if (kind === 'VOICE') return {code: 'VOICE', tone: 'voice', icon: '♫'};
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (ext === 'pdf') return {code: 'PDF', tone: 'pdf', icon: '▧'};
    if (['dwg', 'dxf', 'ifc', 'rvt', 'rfa', 'skp', '3dm', 'obj', 'stl', 'max'].includes(ext)) return {code: ext.toUpperCase().slice(0, 4), tone: 'cad', icon: '◈'};
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4'].includes(ext)) return {code: ext.toUpperCase().slice(0, 4), tone: 'img', icon: '▣'};
    if (['zip', 'rar', '7z'].includes(ext)) return {code: ext.toUpperCase().slice(0, 4), tone: 'zip', icon: '▤'};
    return {code: (ext && ext.length <= 5 ? ext : 'FILE').toUpperCase(), tone: 'doc', icon: '▤'};
  }
  function adminStatusBadge(row) {
    if (row.status === 'ACTIVE') return `<span class="badge">${e(l('فعال', 'Active'))}</span>`;
    if (row.status === 'EXPIRED') return `<span class="badge amber">${e(l('منقضی روی سرور', 'Expired on disk'))}</span>`;
    if (row.status === 'PENDING') return `<span class="badge blue">${e(l('ارسال‌نشده', 'Pending'))}</span>`;
    return `<span class="badge gray">${e(row.onDisk ? l('منتظر حذف فیزیکی', 'Pending unlink') : l('حذف‌شده', 'Deleted'))}</span>`;
  }
  function adminReasonLabel(row) {
    if (row.status === 'DELETED') {
      const reasons = {
        ADMIN_PURGE: l('پاکسازی توسط مدیر', 'Removed by owner'),
        RETENTION: l('انقضای مهلت نگهداری', 'Retention expired'),
        MESSAGE_DELETED: l('حذف پیام توسط فرستنده', 'Message deleted'),
        UNSENT: l('فایل رهاشده بدون ارسال', 'Abandoned upload')
      };
      return reasons[row.deleteReason] || l('حذف‌شده', 'Deleted');
    }
    if (row.status === 'EXPIRED') return l('منقضی شده و قابل پاکسازی', 'Expired — safe to purge');
    if (row.status === 'PENDING') return l('معلق در صف ارسال', 'Staged upload');
    const ms = Date.parse(row.expiresAt) - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return l('در آستانه انقضا', 'Expiring soon');
    const hours = Math.ceil(ms / 3600000);
    if (hours < 24) return l('حدود ' + A.n(hours) + ' ساعت تا انقضا', A.n(hours) + 'h remaining');
    const days = Math.ceil(ms / 86400000);
    return l(A.n(days) + ' روز تا انقضا', A.n(days) + 'd left');
  }
  function isDeletableFile(row) { return !!row && (!row.deletedAt || !!row.onDisk); }
  function filteredAdminFiles() {
    const af = S.adminFiles, all = af.data?.attachments || [];
    const q = af.search.trim().toLocaleLowerCase(A.state.lang === 'fa' ? 'fa' : 'en');
    const list = all.filter(row => {
      if (af.filter === 'stored' && !isDeletableFile(row)) return false;
      if (af.filter === 'ACTIVE' && row.status !== 'ACTIVE') return false;
      if (af.filter === 'FILE' && (!isDeletableFile(row) || row.kind === 'VOICE')) return false;
      if (af.filter === 'VOICE' && (!isDeletableFile(row) || row.kind !== 'VOICE')) return false;
      if (af.filter === 'EXPIRED' && row.status !== 'EXPIRED' && !(row.deletedAt && row.onDisk)) return false;
      if (af.filter === 'DELETED' && row.status !== 'DELETED') return false;
      if (q && ![row.name, row.senderName, row.senderEnglishName, row.recipientName, row.recipientEnglishName].some(v => String(v || '').toLocaleLowerCase().includes(q))) return false;
      return true;
    });
    const sort = af.sort;
    list.sort((a, b) => {
      if (sort === 'largest') return b.size - a.size || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
      if (sort === 'smallest') return a.size - b.size || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
      if (sort === 'oldest') return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
      if (sort === 'expiring') return (a.expiresAt || '').localeCompare(b.expiresAt || '') || a.id.localeCompare(b.id);
      return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
    });
    return list;
  }
  function adminSummaryMarkup() {
    const af = S.adminFiles, data = af.data;
    if (!data) return '';
    const sum = data.summary || {}, st = data.storage || {};
    const fileShare = sum.usedBytes > 0 ? Math.round((Number(sum.fileBytes) || 0) / sum.usedBytes * 100) : 0;
    const voiceShare = sum.usedBytes > 0 ? Math.max(0, 100 - fileShare) : 0;
    const freeLow = !!st.lowSpace;
    return `<div class="chat-files-kpis"><article class="chat-files-kpi"><small>${e(l('کل فایل‌های موجود روی سرور', 'Stored on server'))}</small><strong>${e(size(sum.usedBytes || 0))}</strong><span>${e(A.n(sum.storedCount || 0) + ' ' + l('فایل', 'files'))}</span></article><article class="chat-files-kpi is-active"><small>${e(l('پیوست‌های فعال', 'Active attachments'))}</small><strong>${e(size(sum.activeBytes || 0))}</strong><span>${e(A.n(sum.activeCount || 0) + ' ' + l('فعال', 'active') + ' · ' + A.n(sum.voiceCount || 0) + ' ' + l('صوتی', 'voice'))}</span></article><article class="chat-files-kpi${(sum.reclaimableBytes || 0) > 0 ? ' is-warn' : ''}"><small>${e(l('منقضی / قابل آزادسازی', 'Expired / reclaimable'))}</small><strong>${e(size(sum.reclaimableBytes || 0))}</strong><span>${e(A.n(sum.expiredCount || 0) + ' ' + l('فایل منقضی', 'expired'))}</span></article><article class="chat-files-kpi${freeLow ? ' is-danger' : ''}"><small>${e(l('فضای آزاد درایو', 'Free disk space'))}</small><strong>${st.freeBytes == null ? '—' : e(size(st.freeBytes))}</strong><span>${e(freeLow ? l('کمتر از ۱۰ گیگابایت', 'Below 10 GB') : l('وضعیت عادی', 'Healthy'))}</span></article></div>${(sum.usedBytes || 0) > 0 ? `<div class="chat-files-breakdown"><div class="chat-files-breakdown-bar" aria-hidden="true"><span class="chat-bar-file" data-bar-pct="${fileShare}"></span><span class="chat-bar-voice" data-bar-pct="${voiceShare}"></span></div><div class="chat-files-breakdown-legend"><span><i class="chat-dot is-file"></i>${e(l('اسناد و تصاویر', 'Documents & media'))}: ${e(size(sum.fileBytes || 0))}</span><span><i class="chat-dot is-voice"></i>${e(l('پیام‌های صوتی', 'Voice notes'))}: ${e(size(sum.voiceBytes || 0))}</span>${data.settings?.storagePath ? `<code class="chat-path-chip" dir="ltr" title="${e(data.settings.storagePath)}">${e(data.settings.storagePath)}</code>` : ''}</div></div>` : (data.settings?.storagePath ? `<p class="chat-files-path-note"><span>${e(l('مسیر ذخیره روی سرور:', 'Server folder:'))}</span> <code class="chat-path-chip" dir="ltr">${e(data.settings.storagePath)}</code></p>` : '')}${st.error ? `<p class="notice warning">${e(st.error)}</p>` : ''}${freeLow ? `<p class="notice warning">${e(l('فضای آزاد درایو فایل‌های گفت‌وگو به ۱۰ گیگابایت یا کمتر رسیده است. می‌توانید فایل‌های حجیم یا منقضی زیر را حذف کنید.', 'Free drive space for chat files has dropped to 10 GB or less. Purge large or expired files below.'))}</p>` : ''}`;
  }
  function adminFiltersMarkup() {
    const af = S.adminFiles, sum = af.data?.summary || {};
    const defs = [
      ['stored', l('موجود روی سرور', 'On server'), sum.storedCount || 0],
      ['ACTIVE', l('فعال', 'Active'), sum.activeCount || 0],
      ['FILE', l('فایل و تصویر', 'Files'), sum.fileCount || 0],
      ['VOICE', l('پیام صوتی', 'Voice'), sum.voiceCount || 0],
      ['EXPIRED', l('منقضی‌شده', 'Expired'), sum.expiredCount || 0],
      ['DELETED', l('تاریخچه حذف', 'History'), sum.deletedCount || 0]
    ];
    return defs.map(([id, title, count]) => `<button type="button" class="chat-filter-pill${af.filter === id ? ' is-active' : ''}" data-chat-files-filter="${id}"><span>${e(title)}</span><b>${e(A.n(count))}</b></button>`).join('');
  }
  function adminFilesBodyMarkup() {
    const af = S.adminFiles;
    if (af.loading && !af.data) return `<div class="chat-files-empty"><p>${e(l('در حال دریافت فهرست فایل‌های ذخیره‌شده…', 'Loading stored conversation files…'))}</p></div>`;
    if (af.error && !af.data) return `<p class="notice warning">${e(af.error)}</p>`;
    if (!af.data) return '';
    const sum = af.data.summary || {}, rows = filteredAdminFiles();
    const visibleIds = new Set(rows.map(r => r.id));
    for (const id of [...af.selected]) if (!visibleIds.has(id) || !isDeletableFile(rows.find(r => r.id === id))) af.selected.delete(id);
    const deletableRows = rows.filter(isDeletableFile);
    const allChecked = deletableRows.length > 0 && deletableRows.every(r => af.selected.has(r.id));
    const selectedRows = deletableRows.filter(r => af.selected.has(r.id));
    const selectedBytes = selectedRows.reduce((n, r) => n + (r.size || 0), 0);
    const arrow = A.state.lang === 'fa' ? '←' : '→';
    const bulkBar = `<div class="chat-files-bulkbar"><label class="chat-files-check-all"><input type="checkbox" data-chat-files-select-all${allChecked ? ' checked' : ''}${!deletableRows.length || af.busy ? ' disabled' : ''}><span>${e(selectedRows.length ? l(A.n(selectedRows.length) + ' فایل انتخاب‌شده (' + size(selectedBytes) + ')', A.n(selectedRows.length) + ' selected (' + size(selectedBytes) + ')') : l('انتخاب همهٔ موارد نمایش‌داده‌شده (' + A.n(deletableRows.length) + ')', 'Select all shown (' + A.n(deletableRows.length) + ')'))}</span></label><div class="chat-files-bulk-actions">${(sum.expiredCount || 0) > 0 || (sum.reclaimableBytes || 0) > 0 ? `<button type="button" class="button secondary small" data-chat-files-purge-expired${af.busy ? ' disabled' : ''}>${e(l('پاکسازی منقضی‌ها', 'Purge expired'))} (${e(size(sum.reclaimableBytes || 0))})</button>` : ''}${selectedRows.length ? `<button type="button" class="button danger small" data-chat-files-delete-selected${af.busy ? ' disabled' : ''}>${e(l('حذف انتخاب‌شده‌ها', 'Delete selected'))} (${e(A.n(selectedRows.length))})</button>` : ''}${(sum.deletableCount || 0) > 0 ? `<button type="button" class="button small chat-btn-danger-outline" data-chat-files-purge-all${af.busy ? ' disabled' : ''}>${e(l('حذف همهٔ فایل‌ها', 'Purge all files'))}</button>` : ''}</div></div>`;
    const listHtml = rows.length ? `<div class="chat-files-list">${rows.map(row => {
      const badge = fileTypeBadge(row.name, row.kind), canDelete = isDeletableFile(row), checked = af.selected.has(row.id);
      return `<article class="chat-file-row${!canDelete ? ' is-purged' : ''}${checked ? ' is-checked' : ''}" data-chat-file-id="${e(row.id)}">${canDelete ? `<label class="chat-file-check"><input type="checkbox" data-chat-file-select="${e(row.id)}"${checked ? ' checked' : ''}${af.busy ? ' disabled' : ''} aria-label="${e(row.name)}"></label>` : `<span class="chat-file-check is-empty" aria-hidden="true">✓</span>`}<span class="chat-ext-badge is-${e(badge.tone)}" aria-hidden="true"><span>${e(badge.icon)}</span><b>${e(badge.code)}</b></span><div class="chat-file-meta-main"><div class="chat-file-title-line"><strong class="chat-file-name"><bdi dir="auto">${e(row.name)}</bdi></strong>${adminStatusBadge(row)}</div><div class="chat-file-subline"><span class="chat-file-pair">${e(adminPersonName(row, 'sender'))} ${arrow} ${e(adminPersonName(row, 'recipient'))}</span><span aria-hidden="true">·</span><time datetime="${e(row.createdAt)}">${e(timestamp(row.createdAt))}</time><span aria-hidden="true">·</span><span class="chat-file-expiry">${e(adminReasonLabel(row))}</span></div></div><div class="chat-file-aside"><strong class="chat-file-size">${e(size(row.size))}</strong>${canDelete ? `<button type="button" class="button danger small" data-chat-files-delete-one="${e(row.id)}"${af.busy ? ' disabled' : ''}>${e(l('حذف', 'Delete'))}</button>` : `<span class="chat-file-purged-tag">${e(l('آزاد شده', 'Cleaned'))}</span>`}</div></article>`;
    }).join('')}</div>` : `<div class="chat-files-empty"><span aria-hidden="true">${sum.totalRecords ? '⌕' : '▤'}</span><strong>${e(sum.totalRecords ? l('فایلی با این فیلتر یا جست‌وجو پیدا نشد.', 'No stored files match the current filter.') : l('هنوز هیچ فایلی در گفت‌وگوها ذخیره نشده است.', 'No files have been stored in conversations yet.'))}</strong><p>${e(sum.totalRecords ? l('فیلتر وضعیت را تغییر دهید یا عبارت جست‌وجو را پاک کنید.', 'Try switching the status tab or clearing your search query.') : l('پس از ارسال فایل یا پیام صوتی توسط همکاران، مدیریت حجم و حذف آن‌ها از اینجا انجام می‌شود.', 'Once staff exchange files or voice notes, you can monitor storage and purge them here.'))}</p></div>`;
    const truncatedNote = af.data.totalMatched > (af.data.attachments?.length || 0) ? `<p class="mini-note">${e(l('نمایش ' + A.n(af.data.attachments.length) + ' مورد از ' + A.n(af.data.totalMatched) + ' رکورد ثبت‌شده.', 'Showing ' + A.n(af.data.attachments.length) + ' of ' + A.n(af.data.totalMatched) + ' stored records.'))}</p>` : '';
    return `${af.error ? `<p class="notice warning">${e(af.error)}</p>` : ''}${bulkBar}${listHtml}${truncatedNote}<p class="chat-files-privacy-note">${e(l('حفظ حریم خصوصی: مدیر دفتر تنها نام و حجم فایل‌های ذخیره‌شده را برای مدیریت فضا می‌بیند؛ متن پیام‌ها محرمانه باقی می‌ماند.', 'Privacy preserved: the owner can inspect and purge file storage metadata without reading private message text.'))}</p>`;
  }
  function adminFilesShellMarkup() {
    const af = S.adminFiles;
    const sortOpts = [['largest', l('بزرگ‌ترین حجم', 'Largest first')], ['newest', l('جدیدترین', 'Newest first')], ['oldest', l('قدیمی‌ترین', 'Oldest first')], ['expiring', l('نزدیک‌ترین به انقضا', 'Expiring soon')], ['smallest', l('کوچک‌ترین حجم', 'Smallest first')]];
    return `<div class="chat-files-console"><div class="chat-files-banner"><div><h3>${e(l('فایل‌های ذخیره‌شده گفت‌وگو', 'Stored conversation files'))}</h3><p>${e(l('نمای لحظه‌ای فایل‌ها و پیام‌های صوتی روی سرور، به همراه امکان حذف تکی یا گروهی برای آزادسازی فضا.', 'Inspect attachments and voice notes on the server and purge selected or expired files cleanly.'))}</p></div><button type="button" class="button secondary small" data-chat-files-refresh${af.loading || af.busy ? ' disabled' : ''}>↻ ${e(l('بروزرسانی', 'Refresh'))}</button></div><div data-chat-files-summary>${adminSummaryMarkup()}</div><div class="chat-files-controls"><div class="chat-files-filters" data-chat-files-filters role="tablist" aria-label="${e(l('فیلتر فایل‌های گفت‌وگو', 'Filter stored chat files'))}">${adminFiltersMarkup()}</div><div class="chat-files-toolbar"><input type="search" data-chat-files-search value="${e(af.search)}" placeholder="${e(l('جست‌وجوی نام فایل یا همکار…', 'Search file or colleague…'))}" aria-label="${e(l('جست‌وجوی فایل‌های گفت‌وگو', 'Search chat files'))}"><select data-chat-files-sort aria-label="${e(l('مرتب‌سازی', 'Sort files'))}">${sortOpts.map(([val, label]) => `<option value="${val}"${af.sort === val ? ' selected' : ''}>${e(label)}</option>`).join('')}</select></div></div><div data-chat-files-body>${adminFilesBodyMarkup()}</div></div>`;
  }
  function syncAdminFilesUi(bodyOnly = false) {
    document.querySelectorAll('[data-chat-admin-files]').forEach(mount => {
      const hasBody = mount.querySelector('[data-chat-files-body]');
      if (!hasBody) { mount.innerHTML = adminFilesShellMarkup(); applyBarWidths(mount); return; }
      if (!bodyOnly) {
        const sumEl = mount.querySelector('[data-chat-files-summary]');
        const filtersEl = mount.querySelector('[data-chat-files-filters]');
        if (sumEl) sumEl.innerHTML = adminSummaryMarkup();
        if (filtersEl) filtersEl.innerHTML = adminFiltersMarkup();
        const refreshBtn = mount.querySelector('[data-chat-files-refresh]');
        if (refreshBtn) refreshBtn.disabled = !!(S.adminFiles.loading || S.adminFiles.busy);
      }
      const bodyEl = mount.querySelector('[data-chat-files-body]');
      if (bodyEl) bodyEl.innerHTML = adminFilesBodyMarkup();
      const searchEl = mount.querySelector('[data-chat-files-search]');
      if (searchEl && document.activeElement !== searchEl && searchEl.value !== S.adminFiles.search) searchEl.value = S.adminFiles.search;
      const sortEl = mount.querySelector('[data-chat-files-sort]');
      if (sortEl && sortEl.value !== S.adminFiles.sort) sortEl.value = S.adminFiles.sort;
      applyBarWidths(mount);
    });
    const footprint = document.querySelector('[data-chat-policy-footprint]');
    if (footprint && S.adminFiles.data?.summary) footprint.textContent = size(S.adminFiles.data.summary.usedBytes || 0);
  }
  async function loadAdminFiles(showSpinner = false) {
    if (!owner()) return;
    const af = S.adminFiles;
    if (af.loading) return;
    const epoch = S.epoch; af.loading = true; if (showSpinner && !af.data) syncAdminFilesUi();
    try {
      const res = await A.api('/api/chat/attachments?status=all&limit=1000');
      if (S.epoch !== epoch || !owner()) return;
      af.data = res; af.loaded = true; af.error = '';
      if (S.bootstrap && res.storage) S.bootstrap.storage = res.storage;
      if ($('chatSettingsStorage') && res.storage) { $('chatSettingsStorage').innerHTML = storageContent(res.storage); applyBarWidths($('chatSettingsStorage')); }
      updateWarning();
    } catch (error) {
      if (S.epoch === epoch) af.error = error.message;
    } finally {
      if (S.epoch === epoch) { af.loading = false; syncAdminFilesUi(); }
    }
  }
  function confirmAdminPurge({title, summary, fileName = '', danger = false}) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'chat-admin-confirm-dialog';
      dialog.setAttribute('aria-labelledby', 'chatPurgeConfirmTitle');
      dialog.innerHTML = `<div class="dialog-heading"><h2 id="chatPurgeConfirmTitle">${e(title)}</h2><button type="button" class="button secondary small" data-chat-purge-cancel aria-label="${e(l('بستن', 'Close'))}">×</button></div><div class="chat-purge-confirm-body">${fileName ? `<p class="chat-purge-filename"><bdi dir="auto">${e(fileName)}</bdi></p>` : ''}<p class="mini-note">${e(summary)}</p><p class="notice${danger ? ' warning' : ''}">${e(l('این عملیات تنها فایل ذخیره‌شده روی دیسک را حذف می‌کند؛ متن پیام‌ها و سایر اطلاعات دفتر دست‌نخورده می‌ماند.', 'Only the stored file on the server disk will be removed; message text and office records remain untouched.'))}</p></div><div class="dialog-actions"><button type="button" class="button secondary" data-chat-purge-cancel>${e(l('انصراف', 'Cancel'))}</button><button type="button" class="button danger" data-chat-purge-confirm>${e(l('تأیید و حذف فایل', 'Delete permanently'))}</button></div>`;
      let settled = false;
      const done = value => { if (settled) return; settled = true; dialog.close(); dialog.remove(); resolve(value); };
      dialog.addEventListener('click', ev => {
        if (ev.target.closest('[data-chat-purge-cancel]')) done(false);
        else if (ev.target.closest('[data-chat-purge-confirm]')) done(true);
      });
      dialog.addEventListener('cancel', () => done(false));
      dialog.addEventListener('close', () => done(false));
      document.body.append(dialog);
      dialog.showModal();
      dialog.querySelector('[data-chat-purge-cancel]')?.focus();
    });
  }
  async function runAdminPurge(action, payload, confirmMeta) {
    if (!owner() || S.adminFiles.busy) return;
    if (!await confirmAdminPurge(confirmMeta)) return;
    const af = S.adminFiles, epoch = S.epoch; af.busy = true; af.error = ''; syncAdminFilesUi();
    try {
      let result;
      if (action === 'single') result = await A.api('/api/chat/attachments/' + encodeURIComponent(payload), {method: 'DELETE'});
      else result = await A.api('/api/chat/attachments/purge', {method: 'POST', body: payload});
      if (S.epoch !== epoch) return;
      if (Array.isArray(payload?.ids)) for (const id of payload.ids) af.selected.delete(id);
      if (typeof payload === 'string') af.selected.delete(payload);
      if (action !== 'single' && payload?.mode !== 'selected') af.selected.clear();
      const count = result.removed || result.unlinkedOnly || 0;
      A.toast(count ? l(`${A.n(count)} فایل حذف و ${size(result.freedBytes || 0)} فضا آزاد شد.`, `Deleted ${A.n(count)} file(s) and freed ${size(result.freedBytes || 0)}.`) : l('فایل فعالی برای پاکسازی وجود نداشت.', 'No active files required cleanup.'));
      await loadBootstrap(true);
    } catch (error) {
      if (S.epoch === epoch) { af.error = error.message; A.toast(error.message); }
    } finally {
      if (S.epoch === epoch) { af.busy = false; await loadAdminFiles(false); }
    }
  }
  A.chatSettingsCard = () => {
    if (!owner()) return '';
    const st = S.adminFiles.data?.settings || S.bootstrap?.settings || {};
    const sum = S.adminFiles.data?.summary || {};
    const enabled = typeof st.enabled === 'boolean' ? st.enabled : !!S.bootstrap?.enabled;
    const allowedCount = Array.isArray(st.allowedUserIds) ? st.allowedUserIds.length : 0;
    setTimeout(() => { applyBarWidths(document); loadAdminFiles(!S.adminFiles.data); }, 0);
    return `<div class="chat-settings-tab-stack"><section class="panel"><div class="panel-header"><div><h2>${e(l('تنظیمات گفت‌وگوی کارکنان', 'Staff conversation policy'))}</h2><p>${e(l('فعال‌سازی، دسترسی کارکنان، محدودیت حجم و مدت نگهداری موقت فایل‌ها.', 'Enable chat, control staff access, and configure file limits and retention.'))}</p></div><span class="badge ${enabled ? '' : 'gray'}">${e(enabled ? l('گفت‌وگو فعال', 'Enabled') : l('گفت‌وگو غیرفعال', 'Disabled'))}</span></div><div class="panel-body"><dl class="definition-list"><div><dt>${e(l('حداکثر حجم هر ارسال', 'Per-send size limit'))}</dt><dd>${e(A.n(st.maxFileMB || S.bootstrap?.maxFileMB || 20))} ${e(l('مگابایت', 'MB'))}</dd></div><div><dt>${e(l('نگهداری خودکار فایل‌ها', 'Automatic file retention'))}</dt><dd>${e(A.n(st.retentionDays || S.bootstrap?.retentionDays || 7))} ${e(l('روز', 'days'))}</dd></div><div><dt>${e(l('همکاران مجاز', 'Allowed colleagues'))}</dt><dd>${allowedCount ? e(A.n(allowedCount) + ' ' + l('نفر + مدیر دفتر', 'staff + owner')) : e(l('تنها مدیر دفتر / تنظیم از دکمه زیر', 'Owner / click below to configure'))}</dd></div><div><dt>${e(l('فضای اشغال‌شده فعلی', 'Current file footprint'))}</dt><dd data-chat-policy-footprint>${e(size(sum.usedBytes ?? S.bootstrap?.storage?.usedBytes ?? 0))}</dd></div></dl><div class="settings-actions">${A.btn(l('تنظیمات گفت‌وگو', 'Chat settings'), 'chat-settings', '', 'primary')}</div></div></section><section class="panel chat-admin-files-panel"><div class="panel-body"><div data-chat-admin-files="tab">${S.adminFiles.data ? adminFilesShellMarkup() : `<p class="mini-note">${e(l('در حال بارگذاری فایل‌های ذخیره‌شده گفت‌وگو…', 'Loading stored conversation files…'))}</p>`}</div></div></section></div>`;
  };
  A.actions['chat-settings'] = async () => {
    if (!owner()) return;
    const result = await A.api('/api/chat/settings'); if (!owner()) return;
    let settings = result.settings, dirty = false, submitted = false;
    const allowed = new Set(settings.allowedUserIds || []), employees = result.employees || A.data.employees || [];
    const html = `<div class="chat-settings"><p class="mini-note">${e(l('این بخش فقط در اختیار مدیر دفتر است. با خاموش کردن گفت‌وگو، ابزار آن از همهٔ حساب‌ها پنهان می‌شود.', 'Only the office owner can change these settings. Turning chat off hides it from every account.'))}</p><label class="check-row"><input type="checkbox" name="chatEnabled"${settings.enabled ? ' checked' : ''}><span>${e(l('فعال‌سازی گفت‌وگو برای دفتر', 'Enable office conversations'))}</span></label><div class="form-grid">${A.field('chatMaxFileMB', l('حداکثر حجم هر فایل (مگابایت)', 'Maximum size per file (MB)'), settings.maxFileMB, 'number', 'required min="1" max="100" step="1"')}<p class="chat-field-help">${e(l('برای هر فایل، جداگانه محاسبه می‌شود؛ از ۱ تا ۱۰۰ مگابایت.', 'Applies to each file individually; from 1 to 100 MB.'))}</p>${A.field('chatRetentionDays', l('نگهداری فایل‌ها (روز)', 'Keep files for (days)'), settings.retentionDays, 'number', 'required min="1" max="365" step="1"')}<p class="chat-field-help">${e(l('از ۱ تا ۳۶۵ روز. فایل‌های منقضی به ترتیب زمان حذف می‌شوند؛ متن پیام باقی می‌ماند.', 'From 1 to 365 days. Expired files are deleted oldest first; message text remains.'))}</p>${A.field('chatStoragePath', l('پوشهٔ موقت روی سرور', 'Temporary folder on the server'), settings.storagePath, 'text', 'required maxlength="500" dir="ltr" autocomplete="off"')}<p class="chat-field-help">${e(l('مسیر کامل پوشه روی رایانهٔ سرور را وارد کنید. این مسیر مربوط به رایانهٔ کارمند نیست. با تغییر پوشه، فایل‌های قبلی تا پایان مهلت از محل قبلی قابل دریافت‌اند.', 'Enter an absolute folder path on the server computer, not the employee’s computer. Existing files remain downloadable from their original location until expiry.'))}</p></div><section class="chat-settings-staff"><h3>${e(l('کارکنان مجاز به گفت‌وگو', 'Staff allowed to use chat'))}</h3><p class="mini-note">${e(l('مدیر دفتر هنگام فعال بودن گفت‌وگو همیشه دسترسی دارد.', 'The office owner always has access when chat is enabled.'))}</p><label class="chat-settings-search"><input type="search" data-chat-settings-search placeholder="${e(l('جست‌وجو در کارکنان…', 'Search staff…'))}"></label><div class="chat-settings-person-list">${employees.filter(p => p.active !== false).map(p => `<label class="check-row" data-chat-settings-person="${e([p.name, p.englishName].join(' ').toLocaleLowerCase())}"><input type="checkbox" name="chatAllowedUserIds" value="${e(p.id)}"${allowed.has(p.id) || p.role === 'OWNER' ? ' checked' : ''}${p.role === 'OWNER' ? ' disabled' : ''}><span>${e(personName(p))}${p.role === 'OWNER' ? ' · ' + e(l('مدیر دفتر', 'Office owner')) : ''}</span></label>`).join('')}</div></section><section class="chat-settings-storage"><h3>${e(l('فضای ذخیره‌سازی سرور', 'Server storage'))}</h3><div id="chatSettingsStorage">${storageContent(result.storage)}</div></section><section class="chat-settings-files"><div data-chat-admin-files="modal">${S.adminFiles.data ? adminFilesShellMarkup() : `<p class="mini-note">${e(l('در حال بارگذاری فایل‌های ذخیره‌شده…', 'Loading stored files…'))}</p>`}</div></section><p class="notice">${e(l('پیوست‌های گفت‌وگو موقت هستند. اسناد مهم پروژه را در بخش اسناد پروژه ثبت کنید. دسترسی میکروفون در شبکه به HTTPS نیاز دارد.', 'Chat attachments are temporary. Store important project records in Project Documents. Microphone access over the network requires HTTPS.'))}</p></div>`;
    const save = async (_fd, form, isSubmit = false) => {
      if (isSubmit) submitted = true;
      const payload = {version: settings.version, enabled: form.elements.chatEnabled.checked, allowedUserIds: [...form.querySelectorAll('[name="chatAllowedUserIds"]:checked')].map(input => input.value), maxFileMB: Number(asciiDigits(form.elements.chatMaxFileMB.value)), retentionDays: Number(asciiDigits(form.elements.chatRetentionDays.value)), storagePath: form.elements.chatStoragePath.value.trim()};
      const saved = await A.api('/api/chat/settings', {method: 'PATCH', body: payload}); settings = saved.settings || saved; dirty = true;
      if ($('chatSettingsStorage')) { $('chatSettingsStorage').innerHTML = storageContent(saved.storage); applyBarWidths($('chatSettingsStorage')); }
      await loadBootstrap(true);
      await loadAdminFiles(true);
    };
    A.openDialog(l('تنظیمات گفت‌وگو', 'Conversation settings'), html, (fd, form) => save(fd, form, true), {wide: true, apply: (fd, form) => save(fd, form, false), applyReload: false});
    $('editor')?.addEventListener('close', () => { if (dirty && !submitted) A.render(); }, {once: true});
    applyBarWidths($('editor'));
    loadAdminFiles(true);
  };
  function applyDraftStyle(target) {
    if (!target?.matches?.('[data-chat-style]') || !S.peerId) return;
    const key = target.dataset.chatStyle, value = target.value;
    if (key === 'fontFamily' && Object.hasOwn(fonts, value)) draft().style.fontFamily = value;
    if (key === 'fontSize' && Number(value) >= 10 && Number(value) <= 24) draft().style.fontSize = Number(value);
    if (key === 'color' && /^#[a-f\d]{6}$/i.test(value)) draft().style.color = value;
    styleMessages();
  }
  document.addEventListener('input', event => {
    if (event.target.id === 'chatText') { draft().text = event.target.value; draft().clientId = ''; }
    if (event.target.matches('[data-chat-edit-style]')) styleEditor();
    if (event.target.id === 'chatPeopleSearch') { S.search = event.target.value; renderPeople(); }
    if (event.target.matches('[data-chat-files-search]')) { S.adminFiles.search = event.target.value; syncAdminFilesUi(true); }
    if (event.target.matches('[data-chat-settings-search]')) {
      const query = event.target.value.trim().toLocaleLowerCase();
      $('editor')?.querySelectorAll('[data-chat-settings-person]').forEach(node => { node.hidden = !!query && !node.dataset.chatSettingsPerson.includes(query); });
    }
    applyDraftStyle(event.target);
  });
  document.addEventListener('change', async event => {
    applyDraftStyle(event.target);
    if (event.target.matches('[data-chat-files-sort]')) { S.adminFiles.sort = event.target.value; syncAdminFilesUi(true); }
    if (event.target.matches('[data-chat-files-select-all]')) {
      const rows = filteredAdminFiles().filter(isDeletableFile);
      if (event.target.checked) for (const r of rows) S.adminFiles.selected.add(r.id);
      else for (const r of rows) S.adminFiles.selected.delete(r.id);
      syncAdminFilesUi(true);
    }
    if (event.target.matches('[data-chat-file-select]')) {
      const id = event.target.dataset.chatFileSelect;
      if (event.target.checked) S.adminFiles.selected.add(id); else S.adminFiles.selected.delete(id);
      syncAdminFilesUi(true);
    }
    if (event.target.matches('[data-chat-edit-style]')) styleEditor();
    if (event.target.id === 'chatPeopleSort') { S.sort = event.target.value; renderPeople(); }
    if (event.target.id === 'chatOnlineOnly') { S.onlineOnly = event.target.checked; renderPeople(); }
    if (event.target.id === 'chatStatus') { try { await presence(event.target.value); await loadBootstrap(true); } catch (error) { showError(error.message); } }
    if (event.target.id === 'chatFileInput') {
      const files = [...event.target.files]; event.target.value = '';
      try { for (const file of files) await uploadFile(file); } catch (error) { showError(error.message, 'upload', true); }
    }
  });
  document.addEventListener('click', async event => {
    const adminFilter = event.target.closest('[data-chat-files-filter]');
    if (adminFilter && owner()) { S.adminFiles.filter = adminFilter.dataset.chatFilesFilter; syncAdminFilesUi(); return; }
    if (event.target.closest('[data-chat-files-refresh]') && owner()) { await loadAdminFiles(true); return; }
    const deleteOne = event.target.closest('[data-chat-files-delete-one]');
    if (deleteOne && owner()) {
      const row = S.adminFiles.data?.attachments?.find(r => r.id === deleteOne.dataset.chatFilesDeleteOne);
      if (!row || !isDeletableFile(row)) return;
      await runAdminPurge('single', row.id, {
        title: l('حذف فایل گفت‌وگو', 'Delete chat file'),
        fileName: row.name,
        summary: l(`حجم ${size(row.size)} بین ${adminPersonName(row, 'sender')} و ${adminPersonName(row, 'recipient')} حذف و فضا آزاد می‌شود.`, `Remove ${size(row.size)} exchanged between ${adminPersonName(row, 'sender')} and ${adminPersonName(row, 'recipient')}.`)
      });
      return;
    }
    if (event.target.closest('[data-chat-files-delete-selected]') && owner()) {
      const rows = filteredAdminFiles().filter(r => isDeletableFile(r) && S.adminFiles.selected.has(r.id));
      if (!rows.length) return;
      const bytes = rows.reduce((n, r) => n + (r.size || 0), 0);
      await runAdminPurge('selected', {mode: 'selected', ids: rows.map(r => r.id)}, {
        title: l('حذف فایل‌های انتخاب‌شده', 'Delete selected chat files'),
        summary: l(`${A.n(rows.length)} فایل انتخاب‌شده به حجم مجموع ${size(bytes)} برای همیشه از سرور حذف می‌شوند.`, `${A.n(rows.length)} selected file(s) totaling ${size(bytes)} will be permanently deleted from the server.`)
      });
      return;
    }
    if (event.target.closest('[data-chat-files-purge-expired]') && owner()) {
      const sum = S.adminFiles.data?.summary || {};
      await runAdminPurge('expired', {mode: 'expired'}, {
        title: l('پاکسازی فایل‌های منقضی‌شده', 'Purge expired files'),
        summary: l(`همهٔ فایل‌های منقضی یا رهاشده (${size(sum.reclaimableBytes || 0)}) از پوشهٔ سرور حذف می‌شوند.`, `All expired or pending-unlink files (${size(sum.reclaimableBytes || 0)}) will be purged from disk.`)
      });
      return;
    }
    if (event.target.closest('[data-chat-files-purge-all]') && owner()) {
      const sum = S.adminFiles.data?.summary || {};
      await runAdminPurge('all', {mode: 'all'}, {
        title: l('حذف همهٔ فایل‌های گفت‌وگو', 'Purge ALL conversation files'),
        danger: true,
        summary: l(`همهٔ ${A.n(sum.deletableCount || 0)} فایل ذخیره‌شده روی سرور (${size(sum.usedBytes || 0)}) از جمله فایل‌های فعال پاک می‌شوند.`, `All ${A.n(sum.deletableCount || 0)} stored files (${size(sum.usedBytes || 0)}), including active attachments, will be deleted.`)
      });
      return;
    }
    const edit = event.target.closest('[data-chat-edit]'); if (edit) { editMessage(edit.dataset.chatEdit); return; }
    const removeMessage = event.target.closest('[data-chat-delete]'); if (removeMessage) { await deleteMessage(removeMessage.dataset.chatDelete); return; }
    const peer = event.target.closest('[data-chat-peer]'); if (peer) { await openPeer(peer.dataset.chatPeer); return; }
    if (event.target.closest('[data-chat-send]')) { await sendMessage(); return; }
    if (event.target.closest('[data-chat-record]')) { await recordAudio(); return; }
    if (event.target.closest('[data-chat-refresh]')) { await loadDirectory(); await loadMessages(); return; }
    if (event.target.closest('[data-chat-older]')) { await loadMessages(true); return; }
    const toggle = event.target.closest('[data-chat-emoji-toggle]'); if (toggle) { const picker = $('chatEmojiPicker'); picker.hidden = !picker.hidden; toggle.setAttribute('aria-expanded', String(!picker.hidden)); }
    const emoji = event.target.closest('[data-chat-emoji]'); if (emoji && S.peerId) {
      const input = $('chatText'); if (!input) return; const start = input.selectionStart, end = input.selectionEnd;
      if (input.value.length - (end - start) + emoji.dataset.chatEmoji.length > input.maxLength) return;
      input.setRangeText(emoji.dataset.chatEmoji, start, end, 'end'); draft().text = input.value; draft().clientId = ''; input.focus();
    }
    const remove = event.target.closest('[data-chat-remove-file]'); if (remove && !S.sending && !S.uploading) { draft().attachments = draft().attachments.filter(file => file.id !== remove.dataset.chatRemoveFile); draft().clientId = ''; renderPending(); }
  });
  document.addEventListener('keydown', event => {
    if ((event.target.matches?.('[data-chat-files-search]') || event.target.matches?.('[data-chat-settings-search]')) && event.key === 'Enter') { event.preventDefault(); return; }
    if (event.target.id === 'chatText' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); sendMessage(); }
  });
  for (const event of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(event, () => { S.lastActivity = Date.now(); }, {passive: true});
  document.addEventListener('visibilitychange', () => { if (!document.hidden && available()) { presence().catch(() => {}); loadBootstrap(true); markRead(); } });
  window.addEventListener('focus', () => { if (available()) { markRead(); showNotifications(); } });
  const render = A.render;
  A.render = () => {
    // Preserve a composer draft when another module or a locale change asks the
    // shell to render again. The input event normally keeps this in sync; this
    // read-back also covers browser-driven fills and asynchronous refreshes.
    captureDraft();
    if (A.user && S.userId !== A.user.id) { reset(); S.userId = A.user.id; queueMicrotask(() => loadBootstrap(true)); }
    if (A.state.view !== 'chat') stopRecording(true);
    if (A.state.view === 'chat' && S.bootstrap && !available()) A.state.view = 'dashboard';
    render(); updateNav(); updateWarning();
    if (available() && A.state.view === 'chat') { const title = l('گفت‌وگو', 'Conversations'); if ($('breadcrumbTitle')) $('breadcrumbTitle').textContent = title; document.title = (A.data.office?.name || '') + ' · ' + title; }
  };
  const showAuth = A.showAuth; A.showAuth = (setup,setupAvailable) => { reset(); showAuth(setup,setupAvailable); };
  setInterval(() => {
    if (!A.user || document.hidden) return;
    captureDraft();
    refreshMessageActions();
    if (!S.events && typeof EventSource === 'function') connectEvents();
    if (!S.sseReady) loadBootstrap();
    if (!available()) return;
    if (Date.now() - S.lastPresence > 30000) presence().catch(() => {});
    if (!S.sseReady && A.state.view === 'chat') {
      if (Date.now() - S.lastDirectory > 8000) { S.lastDirectory = Date.now(); loadDirectory().catch(() => {}); }
      if (Date.now() - S.lastMessages > 2000) loadMessages().catch(() => {});
    }
    showNotifications();
  }, 1000);
  window.addEventListener('pagehide', () => { disconnectEvents(); stopRecording(true); });
})();
