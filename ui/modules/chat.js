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
    serverOffset: 0, messageRevision: 0, messagesRequest: 0, changingMessages: new Set(), syncAt: '', events: null, sseReady: false, sseEverConnected: false};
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
    return `<div class="chat-storage-grid"><div><small>${e(l('فضای آزاد درایو', 'Free drive space'))}</small><strong>${storage.freeBytes == null ? '—' : e(size(storage.freeBytes))}</strong></div><div><small>${e(l('فایل‌های موقت گفت‌وگو', 'Temporary chat files'))}</small><strong>${e(size(storage.usedBytes))}</strong></div></div>${storage.error ? `<p class="notice warning">${e(storage.error)}</p>` : ''}${storage.lowSpace ? `<p class="notice warning">${e(l('فضای آزاد درایو به ۱۰ گیگابایت یا کمتر رسیده است. فایل‌های غیرضروری را پاک کنید یا پوشهٔ ذخیره را به درایو دیگری تغییر دهید.', 'Free drive space is 10 GB or less. Remove unneeded files or select a folder on another drive.'))}</p>` : ''}`;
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
  function showError(message, source = '') {
    S.error = message || ''; S.errorSource = source; const node = $('chatError');
    if (node) { node.textContent = S.error; node.hidden = !S.error; }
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
      const result = await response.json(); if (!response.ok) throw new Error(result.error || result.message || String(response.status));
      if (S.epoch === epoch && S.peerId === peerId) { current.attachments.push(result.attachment || result); showError(''); }
    } finally { if (S.epoch === epoch) { S.uploading = false; renderPending(); } }
  }
  async function sendMessage() {
    if (!available() || !S.peerId || S.sending || S.uploading) return;
    const current = draft(); if (!current.text.trim() && !current.attachments.length) { $('chatText')?.focus(); return; }
    if (S.recorder) { A.toast(l('ابتدا ضبط صدا را پایان دهید.', 'Finish the voice recording first.')); return; }
    const peerId = S.peerId, epoch = S.epoch; S.sending = true; renderPending();
    current.clientId ||= crypto.randomUUID();
    try {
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
    } catch (error) { if (S.epoch === epoch) showError(error.message); }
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
        try { await uploadFile(file, 'audio'); } catch (error) { showError(error.message); }
      }, {once: true});
      recorder.addEventListener('error', () => { stopRecording(true); showError(l('ضبط صدا متوقف شد؛ دوباره امتحان کنید.', 'Voice recording failed; please try again.')); });
      recorder.start(1000); S.recordingTimer = setInterval(() => { updateRecording(); if (Date.now() - S.recordingStarted >= 5 * 60000) stopRecording(false); }, 1000); updateRecording(); showError('');
    } catch (error) { showError(error.name === 'NotAllowedError' ? l('اجازهٔ دسترسی به میکروفون داده نشده است. آن را در تنظیمات مرورگر فعال کنید.', 'Microphone permission was denied. Enable it in your browser settings.') : error.message); }
  }
  A.chatSettingsCard = () => owner() ? `<section class="panel"><div class="panel-header"><h2>${e(l('گفت‌وگوی کارکنان', 'Staff conversations'))}</h2></div><div class="panel-body"><p class="mini-note">${e(l('فعال‌سازی، دسترسی کارکنان، محدودیت فایل و نگهداری موقت پیوست‌ها.', 'Enable chat, choose staff access, set file limits and temporary attachment retention.'))}</p><p class="mini-note">${e(S.bootstrap?.enabled ? l('وضعیت: فعال', 'Status: enabled') : l('وضعیت: غیرفعال', 'Status: disabled'))}</p>${A.btn(l('تنظیمات گفت‌وگو', 'Chat settings'), 'chat-settings')}</div></section>` : '';
  A.actions['chat-settings'] = async () => {
    if (!owner()) return;
    const result = await A.api('/api/chat/settings'); if (!owner()) return;
    let settings = result.settings;
    const allowed = new Set(settings.allowedUserIds || []), employees = result.employees || A.data.employees || [];
    const html = `<div class="chat-settings"><p class="mini-note">${e(l('این بخش فقط در اختیار مدیر دفتر است. با خاموش کردن گفت‌وگو، ابزار آن از همهٔ حساب‌ها پنهان می‌شود.', 'Only the office owner can change these settings. Turning chat off hides it from every account.'))}</p><label class="check-row"><input type="checkbox" name="chatEnabled"${settings.enabled ? ' checked' : ''}><span>${e(l('فعال‌سازی گفت‌وگو برای دفتر', 'Enable office conversations'))}</span></label><div class="form-grid">${A.field('chatMaxFileMB', l('حداکثر حجم هر فایل (مگابایت)', 'Maximum size per file (MB)'), settings.maxFileMB, 'number', 'required min="1" max="100" step="1"')}<p class="chat-field-help">${e(l('برای هر فایل، جداگانه محاسبه می‌شود؛ از ۱ تا ۱۰۰ مگابایت.', 'Applies to each file individually; from 1 to 100 MB.'))}</p>${A.field('chatRetentionDays', l('نگهداری فایل‌ها (روز)', 'Keep files for (days)'), settings.retentionDays, 'number', 'required min="1" max="365" step="1"')}<p class="chat-field-help">${e(l('از ۱ تا ۳۶۵ روز. فایل‌های منقضی به ترتیب زمان حذف می‌شوند؛ متن پیام باقی می‌ماند.', 'From 1 to 365 days. Expired files are deleted oldest first; message text remains.'))}</p>${A.field('chatStoragePath', l('پوشهٔ موقت روی سرور', 'Temporary folder on the server'), settings.storagePath, 'text', 'required maxlength="500" dir="ltr" autocomplete="off"')}<p class="chat-field-help">${e(l('مسیر کامل پوشه روی رایانهٔ سرور را وارد کنید. این مسیر مربوط به رایانهٔ کارمند نیست. با تغییر پوشه، فایل‌های قبلی تا پایان مهلت از محل قبلی قابل دریافت‌اند.', 'Enter an absolute folder path on the server computer, not the employee’s computer. Existing files remain downloadable from their original location until expiry.'))}</p></div><section class="chat-settings-staff"><h3>${e(l('کارکنان مجاز به گفت‌وگو', 'Staff allowed to use chat'))}</h3><p class="mini-note">${e(l('مدیر دفتر هنگام فعال بودن گفت‌وگو همیشه دسترسی دارد.', 'The office owner always has access when chat is enabled.'))}</p><label class="chat-settings-search"><input type="search" data-chat-settings-search placeholder="${e(l('جست‌وجو در کارکنان…', 'Search staff…'))}"></label><div class="chat-settings-person-list">${employees.filter(p => p.active !== false).map(p => `<label class="check-row" data-chat-settings-person="${e([p.name, p.englishName].join(' ').toLocaleLowerCase())}"><input type="checkbox" name="chatAllowedUserIds" value="${e(p.id)}"${allowed.has(p.id) || p.role === 'OWNER' ? ' checked' : ''}${p.role === 'OWNER' ? ' disabled' : ''}><span>${e(personName(p))}${p.role === 'OWNER' ? ' · ' + e(l('مدیر دفتر', 'Office owner')) : ''}</span></label>`).join('')}</div></section><section class="chat-settings-storage"><h3>${e(l('فضای ذخیره‌سازی سرور', 'Server storage'))}</h3><div id="chatSettingsStorage">${storageContent(result.storage)}</div></section><p class="notice">${e(l('پیوست‌های گفت‌وگو موقت هستند. اسناد مهم پروژه را در بخش اسناد پروژه ثبت کنید. دسترسی میکروفون در شبکه به HTTPS نیاز دارد.', 'Chat attachments are temporary. Store important project records in Project Documents. Microphone access over the network requires HTTPS.'))}</p></div>`;
    const save = async (_fd, form) => {
      const payload = {version: settings.version, enabled: form.elements.chatEnabled.checked, allowedUserIds: [...form.querySelectorAll('[name="chatAllowedUserIds"]:checked')].map(input => input.value), maxFileMB: Number(asciiDigits(form.elements.chatMaxFileMB.value)), retentionDays: Number(asciiDigits(form.elements.chatRetentionDays.value)), storagePath: form.elements.chatStoragePath.value.trim()};
      const saved = await A.api('/api/chat/settings', {method: 'PATCH', body: payload}); settings = saved.settings || saved;
      if ($('chatSettingsStorage')) $('chatSettingsStorage').innerHTML = storageContent(saved.storage);
      await loadBootstrap(true);
    };
    A.openDialog(l('تنظیمات گفت‌وگو', 'Conversation settings'), html, save, {wide: true, apply: save, applyReload: false});
  };
  document.addEventListener('input', event => {
    if (event.target.id === 'chatText') { draft().text = event.target.value; draft().clientId = ''; }
    if (event.target.matches('[data-chat-edit-style]')) styleEditor();
    if (event.target.id === 'chatPeopleSearch') { S.search = event.target.value; renderPeople(); }
    if (event.target.matches('[data-chat-settings-search]')) {
      const query = event.target.value.trim().toLocaleLowerCase();
      $('editor')?.querySelectorAll('[data-chat-settings-person]').forEach(node => { node.hidden = !!query && !node.dataset.chatSettingsPerson.includes(query); });
    }
    if (event.target.matches('[data-chat-style]') && S.peerId) {
      const key = event.target.dataset.chatStyle, value = event.target.value;
      if (key === 'fontFamily' && Object.hasOwn(fonts, value)) draft().style.fontFamily = value;
      if (key === 'fontSize' && Number(value) >= 10 && Number(value) <= 24) draft().style.fontSize = Number(value);
      if (key === 'color' && /^#[a-f\d]{6}$/i.test(value)) draft().style.color = value;
      styleMessages();
    }
  });
  document.addEventListener('change', async event => {
    if (event.target.matches('[data-chat-edit-style]')) styleEditor();
    if (event.target.id === 'chatPeopleSort') { S.sort = event.target.value; renderPeople(); }
    if (event.target.id === 'chatOnlineOnly') { S.onlineOnly = event.target.checked; renderPeople(); }
    if (event.target.id === 'chatStatus') { try { await presence(event.target.value); await loadBootstrap(true); } catch (error) { showError(error.message); } }
    if (event.target.id === 'chatFileInput') {
      const files = [...event.target.files]; event.target.value = '';
      try { for (const file of files) await uploadFile(file); } catch (error) { showError(error.message); }
    }
  });
  document.addEventListener('click', async event => {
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
  document.addEventListener('keydown', event => { if (event.target.id === 'chatText' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); sendMessage(); } });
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
