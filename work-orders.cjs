"use strict";
// Office work orders are private company checklists, independent of chat and
// project membership. Submitted reports are immutable snapshots of each item.
const crypto = require("node:crypto");
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const MAX_ORDERS = 25000, MAX_REPORTS = 1000;

module.exports = function createWorkOrders(ctx) {
  const {getDb, assert, id, now, isOwner, find, audit} = ctx;
  const empty = () => ({version: 1, orders: []});
  const object = value => !!value && typeof value === "object" && !Array.isArray(value);
  function state(write = false) {
    const db = getDb();
    if (!db.workOrders && write) db.workOrders = empty();
    const value = db.workOrders || empty();
    assert(value.version === 1 && Array.isArray(value.orders), "اطلاعات دستور کار معتبر نیست؛ پشتیبان را بررسی کنید.", 500);
    return value;
  }
  function person(user) {
    const current = user && find("employees", user.id);
    assert(current?.active === true, "حساب کاربری غیرفعال است.", 403);
    return current;
  }
  function owner(user) {
    const current = person(user);
    assert(isOwner(current), "فقط مدیر دفتر می‌تواند دستور کار ارسال کند.", 403);
    return current;
  }
  function keys(input, allowed) {
    assert(object(input) && Object.keys(input).every(key => allowed.includes(key)), "فیلدهای درخواست دستور کار معتبر نیستند.");
  }
  function text(value, label, max, required = true) {
    assert((value === undefined && !required) || (typeof value === "string" && value.length <= max && !value.includes("\0") && (!required || value.trim().length)), label + " را معتبر وارد کنید.");
    return typeof value === "string" ? value.trim() : "";
  }
  function contentSignature(title, items) {
    return crypto.createHash("sha256").update(JSON.stringify({title, items: items.map(item => item.text)})).digest("hex");
  }
  function upgradeRow(row) {
    if (!Array.isArray(row.items)) row.items = [];
    if (!Array.isArray(row.reports)) row.reports = [];
    row.revision ??= row.version;
    row.contentSignature ??= contentSignature(String(row.title || ""), row.items);
    row.deletedAt ??= null;
    row.reports.forEach((submission, index) => {
      submission.version ??= index + 2;
      submission.revision ??= submission.version;
    });
    return row;
  }
  function publicOrder(source) {
    const row = {...source, revision: source.revision ?? source.version, deletedAt: source.deletedAt ?? null,
      reports: (source.reports || []).map((report, index) => ({...report, version: report.version ?? index + 2, revision: report.revision ?? report.version ?? index + 2}))};
    return structuredClone(Object.fromEntries("id version revision title companyName senderId senderName assigneeId assigneeName createdAt seenAt reportedAt reportSeenAt deletedAt status items reports".split(" ").map(key => [key, row[key]])));
  }
  function visible(user, row) { return !row.deletedAt && (isOwner(user) || row.assigneeId === user.id); }
  function accessible(user, orderId) {
    assert(typeof orderId === "string" && UUID.test(orderId), "شناسه دستور کار معتبر نیست.");
    const row = state().orders.find(item => item.id === orderId && !item.deletedAt);
    // Use the same response for missing and private orders.
    assert(row && visible(user, row), "دستور کار یافت نشد.", 404);
    return row;
  }
  function log(user, action, row, before, summary) {
    audit(user, action, "workOrders", row.id, before, row);
    getDb().audit.at(-1).summary = summary;
  }
  function notifications(user) {
    const result = [];
    for (const row of state().orders) {
      const common = {id: row.id, title: row.title, employeeName: row.assigneeName, companyName: row.companyName};
      if (!row.deletedAt && row.assigneeId === user.id && !row.seenAt) result.push({...common, kind: "ASSIGNMENT", at: row.createdAt});
      if (!row.deletedAt && isOwner(user) && row.reportedAt && !row.reportSeenAt) result.push({...common, kind: "REPORT", at: row.reportedAt});
    }
    return result.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  }
  function bootstrap(user) {
    user = person(user);
    const entries = notifications(user), canManage = isOwner(user);
    return {enabled: true, canManage, unreadTotal: entries.length,
      unreadAssignments: entries.filter(item => item.kind === "ASSIGNMENT").length,
      unreadReports: entries.filter(item => item.kind === "REPORT").length,
      notifications: entries,
      ...(canManage ? {employees: getDb().employees.filter(employee => employee.active === true && employee.login && employee.passwordHash)
        .map(employee => ({id: employee.id, name: employee.name, englishName: employee.englishName || "", title: employee.title || ""}))
        .sort((a, b) => a.name.localeCompare(b.name, "fa"))} : {})};
  }
  function list(user) {
    user = person(user);
    return {orders: state().orders.filter(row => visible(user, row))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)).map(publicOrder)};
  }
  function get(user, orderId) { user = person(user); return publicOrder(accessible(user, orderId)); }
  function create(user, input) {
    user = owner(user);
    keys(input, ["title", "assigneeIds", "items", "clientId"]);
    const title = text(input.title, "عنوان دستور کار", 160);
    assert(typeof input.clientId === "string" && UUID.test(input.clientId), "شناسه ارسال معتبر نیست.");
    assert(Array.isArray(input.assigneeIds) && input.assigneeIds.length >= 1 && input.assigneeIds.length <= 100 &&
      new Set(input.assigneeIds).size === input.assigneeIds.length && input.assigneeIds.every(value => typeof value === "string" && UUID.test(value)), "حداقل یک کارمند و حداکثر ۱۰۰ کارمند متفاوت انتخاب کنید.");
    assert(Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 50, "دستور کار باید بین ۱ تا ۵۰ مورد داشته باشد.");
    const items = input.items.map(item => { keys(item, ["text"]); return {text: text(item.text, "متن هر وظیفه", 1000)}; });
    const assigneeIds = [...input.assigneeIds].sort();
    const signature = crypto.createHash("sha256").update(JSON.stringify({title, assigneeIds, items})).digest("hex");
    const previous = state().orders.filter(row => row.senderId === user.id && row.clientId === input.clientId);
    if (previous.length) {
      assert(previous.length === assigneeIds.length && previous.every(row => row.requestSignature === signature), "این شناسه ارسال قبلاً برای دستور کار دیگری استفاده شده است.", 409);
      return {orders: previous.map(publicOrder)};
    }
    // Validate every employee before touching state, so a mixed invalid list
    // can never produce a partially sent company instruction.
    const people = assigneeIds.map(employeeId => {
      const employee = find("employees", employeeId);
      assert(employee?.active === true && employee.login && employee.passwordHash, "کارمند انتخاب‌شده باید حساب ورود فعال داشته باشد.");
      return employee;
    });
    assert(state().orders.length + people.length <= MAX_ORDERS, "ظرفیت نگهداری دستور کار تکمیل شده است.", 409);
    const at = now(), companyName = String(getDb().office.name || "دفتر معماری");
    const orders = people.map(employee => ({id: id(), version: 1, revision: 1, title, companyName, recipientCount: people.length,
      senderId: user.id, senderName: user.name, assigneeId: employee.id, assigneeName: employee.name,
      createdAt: at, seenAt: null, reportedAt: null, reportSeenAt: null, status: "ASSIGNED",
      items: items.map(item => ({id: id(), text: item.text, status: "PENDING", note: ""})), reports: [],
      clientId: input.clientId, requestSignature: signature}));
    for (const row of orders) row.contentSignature = contentSignature(row.title, row.items);
    state(true).orders.push(...orders);
    for (const row of orders) log(user, "create", row, null, "ارسال چک‌لیست کاری شرکت به کارمند");
    return {orders: orders.map(publicOrder)};
  }
  function seen(user, orderId, input = {}) {
    user = person(user); keys(input, []);
    const row = accessible(user, orderId), at = now();
    if (row.assigneeId === user.id && !row.seenAt) row.seenAt = at;
    if (isOwner(user) && row.reportedAt && !row.reportSeenAt) row.reportSeenAt = at;
    // Read receipts do not change the report version: opening a manager's
    // dashboard must not invalidate an employee's report being composed.
    return publicOrder(row);
  }
  function report(user, orderId, input) {
    user = person(user);
    const row = accessible(user, orderId);
    assert(row.assigneeId === user.id, "فقط کارمند مسئول می‌تواند نتیجه این دستور کار را گزارش کند.", 403);
    keys(input, ["version", "revision", "items"]);
    assert(Number.isSafeInteger(input.version) && input.version === row.version && Number.isSafeInteger(input.revision) && input.revision === (row.revision ?? row.version), "دستور کار تغییر کرده است؛ صفحه را تازه کنید و دوباره گزارش دهید.", 409);
    assert(Array.isArray(input.items) && input.items.length === row.items.length, "نتیجه تمام موارد چک‌لیست را مشخص کنید.");
    const answers = new Map();
    for (const answer of input.items) {
      keys(answer, ["id", "status", "note"]);
      assert(typeof answer.id === "string" && row.items.some(item => item.id === answer.id) && !answers.has(answer.id), "شناسه موارد گزارش معتبر نیست.");
      assert(["DONE", "NOT_DONE"].includes(answer.status), "برای هر وظیفه «انجام شد» یا «انجام نشد» را انتخاب کنید.");
      const note = text(answer.note, "توضیح نتیجه", 2000, answer.status === "NOT_DONE");
      answers.set(answer.id, {status: answer.status, note});
    }
    assert(row.reports.length < MAX_REPORTS, "تعداد گزارش‌های این دستور کار به سقف مجاز رسیده است.", 409);
    const before = structuredClone(row), at = now();
    row.items = row.items.map(item => ({id: item.id, text: item.text, ...answers.get(item.id)}));
    row.version++;
    row.revision = (row.revision ?? row.version - 1) + 1;
    row.contentSignature = contentSignature(row.title, row.items);
    row.reports.push({id: id(), version: row.version, revision: row.revision, submittedAt: at, items: structuredClone(row.items)});
    row.reportedAt = at; row.reportSeenAt = null; row.seenAt ||= at;
    row.status = "REPORTED";
    log(user, "update", row, before, "ارسال گزارش انجام یا عدم انجام چک‌لیست به مدیر");
    return publicOrder(row);
  }

  function manageOrder(user, orderId) {
    user = owner(user);
    const row = accessible(user, orderId);
    assert(row.senderId === user.id, "فقط فرستنده اصلی می‌تواند این دستور کار را ویرایش یا حذف کند.", 403);
    return row;
  }
  function edit(user, orderId, input) {
    const row = manageOrder(user, orderId);
    keys(input, ["revision", "title", "items"]);
    assert(Number.isSafeInteger(input.revision) && input.revision === (row.revision ?? row.version), "دستور کار تغییر کرده است؛ صفحه را تازه کنید.", 409);
    const title = text(input.title, "عنوان دستور کار", 160);
    assert(Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 50, "دستور کار باید بین ۱ تا ۵۰ مورد داشته باشد.");
    const nextTexts = input.items.map(item => { keys(item, ["text"]); return text(item.text, "متن هر وظیفه", 1000); });
    const currentTexts = row.items.map(item => item.text);
    const checklistChanged = JSON.stringify(nextTexts) !== JSON.stringify(currentTexts);
    assert(!checklistChanged || row.reports.length === 0, "پس از ثبت اولین گزارش، موارد چک‌لیست قابل تغییر نیستند.", 409);
    if (!checklistChanged && title === row.title) return publicOrder(row);
    const before = structuredClone(row);
    row.title = title;
    if (checklistChanged) {
      row.items = nextTexts.map(itemText => ({id: id(), text: itemText, status: "PENDING", note: ""}));
      row.seenAt = null;
    }
    row.revision = (row.revision ?? row.version) + 1;
    row.contentSignature = contentSignature(row.title, row.items);
    log(user, "update", row, before, checklistChanged ? "ویرایش عنوان و موارد دستور کار و ارسال دوباره به کارمند" : "ویرایش عنوان دستور کار شرکتی");
    return publicOrder(row);
  }
  function remove(user, orderId, input) {
    const row = manageOrder(user, orderId);
    keys(input, ["revision"]);
    assert(Number.isSafeInteger(input.revision) && input.revision === (row.revision ?? row.version), "دستور کار تغییر کرده است؛ صفحه را تازه کنید.", 409);
    const before = structuredClone(row);
    row.deletedAt = now();
    log(user, "delete", row, before, "حذف نرم دستور کار از فهرست فعال");
    return {deleted: true, id: row.id, deletedAt: row.deletedAt};
  }

  function validState(db) {
    if (db.workOrders === undefined) return;
    const error = "اطلاعات دستور کار در پشتیبان معتبر نیست.";
    const s = db.workOrders;
    assert(object(s) && s.version === 1 && Array.isArray(s.orders) && s.orders.length <= MAX_ORDERS, error);
    const validText = (value, max, required = true) => typeof value === "string" && value.length <= max && !value.includes("\0") && (!required || !!value.trim());
    const timestamp = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
    const optionalTime = (value, min) => value === null || timestamp(value) && value >= min;
    const employeeIds = new Set([...(db.employees || []), ...(db.history?.employees || [])].map(employee => employee.id));
    const orderIds = new Set(), allItemIds = new Set(), reportIds = new Set(), requests = new Map();
    for (const row of s.orders) {
      assert(object(row), error);
      upgradeRow(row);
      assert(UUID.test(row.id) && !orderIds.has(row.id) && Number.isSafeInteger(row.version) && row.version >= 1 &&
        Number.isSafeInteger(row.revision) && row.revision >= row.version &&
        validText(row.title, 160) && validText(row.companyName, 160) && UUID.test(row.senderId) && employeeIds.has(row.senderId) &&
        UUID.test(row.assigneeId) && employeeIds.has(row.assigneeId) && validText(row.senderName, 160) && validText(row.assigneeName, 160) &&
        timestamp(row.createdAt) && optionalTime(row.seenAt, row.createdAt) && optionalTime(row.reportedAt, row.createdAt) &&
        optionalTime(row.reportSeenAt, row.reportedAt || row.createdAt) && optionalTime(row.deletedAt, row.createdAt) && ["ASSIGNED", "REPORTED"].includes(row.status) &&
        UUID.test(row.clientId) && /^[a-f0-9]{64}$/.test(row.requestSignature) && Array.isArray(row.items) && row.items.length >= 1 && row.items.length <= 50 &&
        /^[a-f0-9]{64}$/.test(row.contentSignature) && row.contentSignature === contentSignature(row.title, row.items) &&
        Array.isArray(row.reports) && row.reports.length <= MAX_REPORTS && row.version === row.reports.length + 1, error);
      orderIds.add(row.id);
      const requestKey = row.senderId + ":" + row.clientId, group = requests.get(requestKey) || [];
      assert(Number.isInteger(row.recipientCount) && row.recipientCount >= 1 && row.recipientCount <= 100 && group.length < row.recipientCount &&
        !group.some(other => other.assigneeId === row.assigneeId) && group.every(other => other.recipientCount === row.recipientCount && other.requestSignature === row.requestSignature && other.createdAt === row.createdAt), error);
      group.push(row); requests.set(requestKey, group);
      const itemIds = new Set();
      for (const item of row.items) {
        assert(object(item) && UUID.test(item.id) && !allItemIds.has(item.id) && validText(item.text, 1000) &&
          ["PENDING", "DONE", "NOT_DONE"].includes(item.status) && validText(item.note, 2000, item.status === "NOT_DONE") &&
          (item.status !== "PENDING" || item.note === ""), error);
        itemIds.add(item.id); allItemIds.add(item.id);
      }
      let previousAt = row.createdAt, previousRevision = 1;
      for (const [submissionIndex, submission] of row.reports.entries()) {
        assert(object(submission) && UUID.test(submission.id) && !reportIds.has(submission.id) && timestamp(submission.submittedAt) && submission.submittedAt >= previousAt &&
          Number.isSafeInteger(submission.version) && submission.version === submissionIndex + 2 && Number.isSafeInteger(submission.revision) &&
          submission.revision > previousRevision && submission.revision <= row.revision &&
          Array.isArray(submission.items) && submission.items.length === row.items.length, error);
        reportIds.add(submission.id); previousAt = submission.submittedAt;
        previousRevision = submission.revision;
        const answered = new Set();
        for (const answer of submission.items) {
          const item = object(answer) && row.items.find(entry => entry.id === answer.id);
          assert(item && !answered.has(answer.id) && answer.text === item.text && ["DONE", "NOT_DONE"].includes(answer.status) && validText(answer.note, 2000, answer.status === "NOT_DONE"), error);
          answered.add(answer.id);
        }
      }
      assert(group.length <= row.recipientCount, error);
      if (row.reports.length) {
        const last = row.reports.at(-1);
        assert(row.status === "REPORTED" && row.reportedAt === last.submittedAt && row.seenAt && JSON.stringify(row.items) === JSON.stringify(last.items) && row.items.every(item => item.status !== "PENDING"), error);
      } else assert(row.status === "ASSIGNED" && row.reportedAt === null && row.reportSeenAt === null && row.items.every(item => item.status === "PENDING"), error);
    }
    for (const group of requests.values()) assert(group.length === group[0].recipientCount, error);
  }
  validState(getDb());
  return {bootstrap, list, get, create, seen, report, edit, remove, validState};
};
