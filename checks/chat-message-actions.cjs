"use strict";
// Synthetic clocks, accounts and files only. Never reads the office runtime.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(root, "../../work/chat-message-actions-"));
const {issueSetupToken, persistedSnapshot}=require("./setup-fixture.cjs");
const uuid = () => crypto.randomUUID();
const report = { synthetic: true, startedAt: new Date().toISOString(), checks: [] };
const createChat = require(path.join(root, "chat.cjs"));
const originalNow = Date.now;
let tick = originalNow(), child, base, stderr = "", ownerSession;
Date.now = () => tick;
const makePerson = (name, role = "MEMBER") => ({ id: uuid(), name, role, active: true, login: "synthetic-" + uuid(), passwordHash: "synthetic-hash" });
const owner = makePerson("مدیر ساختگی", "OWNER"), alice = makePerson("آرزو ساختگی"), bob = makePerson("بهرام ساختگی"), third = makePerson("همکار سوم");
let db = { employees: [owner, alice, bob, third], history: { employees: [] }, security: { officeId: uuid() }, audit: [] };
const commits = [], rollbacks = [], style = { fontFamily: "vazir", fontSize: 16, color: "#123456" };
const dataDir = path.join(scratch, "unit-data"), storagePath = path.join(scratch, "unit-files");
fs.mkdirSync(dataDir);
const ctx = { getDb: () => db, dataDir, id: uuid, now: () => new Date(tick).toISOString(),
  find: (collection, id) => db[collection]?.find(row => row.id === id), isOwner: person => person.role === "OWNER",
  assert: (condition, message, status = 400) => { if (!condition) throw Object.assign(new Error(message), { status }); },
  audit: () => {}, afterCommit: fn => commits.push(fn), onRollback: fn => rollbacks.push(fn) };
let chat = createChat(ctx);
function commit() { while (commits.length) commits.shift()(); rollbacks.length = 0; }
function rollback() { for (const fn of rollbacks.splice(0).reverse()) fn(); commits.length = 0; }
function tx(fn, abort = false) {
  const before = structuredClone(db);
  try { const result = fn(); if (abort) throw Error("Simulated persistence failure"); commit(); return result; }
  catch (error) { rollback(); db = before; throw error; }
}
function rejected(fn, codes = [400, 403, 404, 409, 410]) {
  const before = JSON.stringify(db);
  assert.throws(() => tx(fn), error => codes.includes(error.status), "Mutation should fail closed");
  assert.equal(JSON.stringify(db), before, "Rejected mutation changed persisted state");
}
const input = (text, attachmentIds = []) => ({ text, attachmentIds, style, clientId: uuid() });
const send = (text = "متن نخست", attachmentIds = []) => tx(() => chat.send(alice, bob.id, input(text, attachmentIds)));
const stored = id => db.chat.messages.find(row => row.id === id);
const received = id => chat.messages(bob, alice.id).messages.find(row => row.id === id);
async function check(name, fn) { await fn(); report.checks.push({ name, passed: true }); console.log("PASS " + name); }
async function upload() {
  const bytes = Buffer.from("Synthetic file for delete and rollback");
  const req = Readable.from(bytes); req.headers = { "content-length": String(bytes.length) }; req.aborted = false;
  const stage = await chat.stageUpload(req, alice, bob.id, { name: "پیوست.txt", mime: "text/plain", kind: "FILE" });
  return tx(() => chat.commitUpload(alice, stage));
}

// The HTTP fixture exercises the actual authenticated routes and durable restart.
const password = "Chat-actions-regression-123!", httpDir = path.join(scratch, "http-data");
const setupToken=issueSetupToken(httpDir);
async function start() {
  stderr = "";
  child = spawn(process.execPath, [path.join(root, "server.cjs")], { cwd: root, env: { ...process.env, PORT: "0", ARCHOFFICE_DATA_DIR: httpDir }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.on("data", bytes => stderr += bytes);
  base = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(Error("Startup: " + stderr)), 15000);
    child.once("exit", code => { clearTimeout(timer); reject(Error("Exit " + code + ": " + stderr)); });
    child.stdout.on("data", bytes => {
      output += bytes;
      const line = output.split(/\r?\n/).find(value => value.startsWith('{"url"'));
      if (line) { clearTimeout(timer); resolve(JSON.parse(line).url); }
    });
  });
}
async function stop() {
  if (child && child.exitCode === null) await new Promise(resolve => { child.once("exit", resolve); child.kill("SIGTERM"); });
}
async function api(route, method = "GET", body, who = ownerSession) {
  const headers = {};
  if (who) { headers.cookie = who.cookie; headers["x-csrf-token"] = who.csrf; }
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json(); return { status: response.status, data, headers: response.headers };
}
async function ok(route, method, body, who) {
  const result = await api(route, method, body, who);
  assert.ok([200, 201].includes(result.status), route + ": " + result.status + " " + JSON.stringify(result.data));
  return result.data;
}
function session(result) {
  assert.ok([200, 201].includes(result.status), JSON.stringify(result.data));
  return { cookie: result.headers.get("set-cookie").split(";")[0], csrf: result.data.csrfToken, user: result.data.user };
}
const thread = peerId => "/api/chat/conversations/" + encodeURIComponent(peerId) + "/messages";
const action = messageId => "/api/chat/messages/" + encodeURIComponent(messageId);

(async () => {
  try {
    tx(() => chat.updateSettings(owner, { version: 1, enabled: true, allowedUserIds: [alice.id, bob.id, third.id], maxFileMB: 1, retentionDays: 1, storagePath }));
    await check("Only the sender receives edit/delete capabilities and original-send deadlines", () => {
      const message = send(); const receiver = received(message.id);
      assert.equal(message.canEdit, true); assert.equal(message.canDelete, true);
      assert.equal(receiver.canEdit, false); assert.equal(receiver.canDelete, false);
      assert.equal(Date.parse(message.deleteUntil) - Date.parse(message.createdAt), 60000);
      assert.equal(Date.parse(message.editUntil) - Date.parse(message.createdAt), 900000);
      assert.equal(Date.parse(message.serverNow), tick); assert.equal(message.editedAt, null); assert.equal(message.deletedAt, null);
    });
    await check("Editing changes both views without resetting original time, read receipt or deadline", () => {
      const message = send("ویرایش‌شدنی"); tx(() => chat.markRead(bob, alice.id, { throughId: message.id }));
      const readAt = stored(message.id).readAt; tick += 40000;
      const editedStyle = { fontFamily: "tahoma", fontSize: 20, color: "#aa5522" };
      const edited = tx(() => chat.editMessage(alice, message.id, { text: "  متن تازه 🌿  ", style: editedStyle }));
      assert.equal(edited.text, "متن تازه 🌿"); assert.deepEqual(edited.style, editedStyle); assert.equal(edited.editedAt, ctx.now());
      assert.equal(edited.createdAt, message.createdAt); assert.equal(edited.readAt, readAt);
      assert.equal(edited.deleteUntil, message.deleteUntil); assert.equal(edited.editUntil, message.editUntil);
      assert.equal(received(message.id).text, edited.text); assert.equal(received(message.id).editedAt, edited.editedAt);
      assert.equal(chat.bootstrap(bob).unreadTotal, 0, "An edit must not create an unread message");
    });
    await check("Edit window includes exactly fifteen minutes and rejects the following millisecond", () => {
      const message = send(); tick = Date.parse(message.createdAt) + 900000;
      assert.equal(tx(() => chat.editMessage(alice, message.id, { text: "در مرز مجاز" })).text, "در مرز مجاز");
      tick++; rejected(() => chat.editMessage(alice, message.id, { text: "دیر شده" }), [403, 409, 410]);
      assert.equal(chat.messages(alice, bob.id).messages.find(row => row.id === message.id).canEdit, false);
    });
    await check("Delete window includes exactly one minute and rejects the following millisecond", () => {
      const exact = send(); tick = Date.parse(exact.createdAt) + 60000;
      assert.ok(tx(() => chat.deleteMessage(alice, exact.id)).deletedAt);
      const late = send(); tick = Date.parse(late.createdAt) + 60001;
      rejected(() => chat.deleteMessage(alice, late.id), [403, 409, 410]);
      const visible = chat.messages(alice, bob.id).messages.find(row => row.id === late.id);
      assert.equal(visible.canDelete, false); assert.equal(visible.canEdit, true);
    });
    await check("Recipients, unrelated staff and office owner cannot mutate someone else's message", () => {
      const message = send();
      for (const person of [bob, third, owner]) {
        rejected(() => chat.editMessage(person, message.id, { text: "تغییر غیرمجاز" }), [403, 404]);
        rejected(() => chat.deleteMessage(person, message.id), [403, 404]);
      }
      rejected(() => chat.editMessage(alice, uuid(), { text: "ناشناخته" }), [403, 404]);
      rejected(() => chat.deleteMessage(alice, "invalid-message-id"), [400, 404]);
    });
    await check("Edits retain plain text, enforce format rules and reject attachment replacement", async () => {
      const message = send(); const literal = '<img src=x onerror="alert(1)"> متن';
      assert.equal(tx(() => chat.editMessage(alice, message.id, { text: literal })).text, literal);
      for (const body of [{ text: "" }, { text: " " }, { text: "x".repeat(10001) }, { text: "bad\u0000text" }, { text: 15 }, { text: "متن", style: { ...style, fontSize: 100 } }, { text: "متن", style: { ...style, color: "red;background:url(x)" } }, { text: "متن", style: { ...style, fontFamily: "javascript:bad" } }, { text: "متن", attachmentIds: [uuid()] }]) {
        rejected(() => chat.editMessage(alice, message.id, body), [400]);
      }
      const attachment = await upload(), attached = send("شرح پیوست", [attachment.id]);
      const edited = tx(() => chat.editMessage(alice, attached.id, { text: "شرح تازه" }));
      assert.deepEqual(edited.attachments.map(row => row.id), [attachment.id]);
      assert.equal(chat.downloadMeta(bob, attachment.id).size, attachment.size);
    });
    await check("Deletion removes content and attachment access for both participants and adjusts unread counts", async () => {
      const attachment = await upload(), payload = input("محتوای حذف‌شدنی", [attachment.id]);
      const message = tx(() => chat.send(alice, bob.id, payload)), unreadBefore = chat.bootstrap(bob).unreadTotal;
      const deleted = tx(() => chat.deleteMessage(alice, message.id));
      assert.ok(deleted.deletedAt); assert.equal(deleted.text, ""); assert.deepEqual(deleted.attachments, []); assert.deepEqual(deleted.style, {});
      assert.equal(deleted.canEdit, false); assert.equal(deleted.canDelete, false);
      assert.equal(received(message.id).text, ""); assert.deepEqual(received(message.id).attachments, []);
      assert.equal(chat.bootstrap(bob).unreadTotal, unreadBefore - 1);
      for (const person of [alice, bob]) rejected(() => chat.downloadMeta(person, attachment.id), [403, 404, 410]);
      assert.equal(fs.existsSync(path.join(storagePath, attachment.id + ".chatblob")), false);
      const retry = tx(() => chat.send(alice, bob.id, payload));
      assert.equal(retry.id, message.id); assert.ok(retry.deletedAt); assert.equal(retry.text, "");
      rejected(() => chat.editMessage(alice, message.id, { text: "احیای پیام" }), [403, 409, 410]);
      assert.ok(!JSON.stringify(db.chat.messages).includes(payload.text), "Deleted text remains in message state");
    });
    await check("A failed delete transaction restores original message, unread count and file bytes", async () => {
      const attachment = await upload(), message = send("برگشت تراکنش", [attachment.id]);
      const before = JSON.stringify(db), bytes = fs.readFileSync(path.join(storagePath, attachment.id + ".chatblob"));
      assert.throws(() => tx(() => chat.deleteMessage(alice, message.id), true), /persistence failure/);
      assert.equal(JSON.stringify(db), before);
      assert.deepEqual(fs.readFileSync(chat.downloadMeta(bob, attachment.id).path), bytes);
      assert.equal(received(message.id).text, message.text);
    });
    await check("Deleted cursors remain valid and backup validation preserves edit/delete state on recreation", () => {
      const one = send("نشانگر یک"), two = send("نشانگر دو"), three = send("نشانگر سه");
      tx(() => chat.deleteMessage(alice, two.id));
      const page = chat.messages(bob, alice.id, { limit: 1, before: two.id });
      assert.equal(page.messages[0].id, one.id);
      tx(() => chat.editMessage(alice, three.id, { text: "ویرایش ماندگار" }));
      chat.validState(db); db = JSON.parse(JSON.stringify(db)); chat = createChat(ctx);
      assert.ok(received(two.id).deletedAt); assert.equal(received(two.id).text, "");
      assert.equal(received(three.id).text, "ویرایش ماندگار"); assert.ok(received(three.id).editedAt);
    });
    await check("Changed-since deltas update older pages, include same-millisecond changes and stay private", () => {
      tick += 61000;
      const oldEdit = send("پیام قدیمی برای ویرایش"), oldDelete = send("پیام قدیمی برای حذف");
      const privateMessage = tx(() => chat.send(alice, third.id, input("پیام خصوصی همکار سوم")));
      for (let index = 0; index < 52; index++) send("پیام جدید " + index);
      const firstPage = chat.messages(bob, alice.id);
      assert.equal(firstPage.messages.length, 50); assert.deepEqual(firstPage.changes, []);
      assert.equal(Date.parse(firstPage.syncAt), tick);
      assert.ok(!firstPage.messages.some(row => [oldEdit.id, oldDelete.id].includes(row.id)), "Fixture must place mutated rows outside latest page");
      tx(() => chat.editMessage(alice, oldEdit.id, { text: "متن اصلاح‌شده در صفحه قدیمی" }));
      tx(() => chat.deleteMessage(alice, oldDelete.id));
      tx(() => chat.editMessage(alice, privateMessage.id, { text: "اصلاح خصوصی همکار سوم" }));
      // No tick advance: a cursor equal to editedAt/deletedAt must include both.
      for (const [viewer, peerId] of [[alice, bob.id], [bob, alice.id]]) {
        const delta = chat.messages(viewer, peerId, { changedSince: firstPage.syncAt });
        assert.deepEqual(delta.changes.map(row => row.id).sort(), [oldEdit.id, oldDelete.id].sort());
        assert.equal(delta.changes.find(row => row.id === oldEdit.id).text, "متن اصلاح‌شده در صفحه قدیمی");
        const tombstone = delta.changes.find(row => row.id === oldDelete.id);
        assert.ok(tombstone.deletedAt); assert.equal(tombstone.text, ""); assert.deepEqual(tombstone.attachments, []);
        assert.ok(delta.messages.every(row => ![oldEdit.id, oldDelete.id, privateMessage.id].includes(row.id)));
      }
      const privateDelta = chat.messages(third, alice.id, { changedSince: firstPage.syncAt });
      assert.deepEqual(privateDelta.changes.map(row => row.id), [privateMessage.id]);
      assert.deepEqual(chat.messages(bob, alice.id, { changedSince: new Date(tick + 1).toISOString() }).changes, []);
      for (const changedSince of ["not-a-timestamp", "x".repeat(41), 123, {}]) rejected(() => chat.messages(bob, alice.id, { changedSince }), [400]);
      assert.ok(chat.messages(bob, alice.id, { changedSince: firstPage.syncAt, limit: 1, before: oldDelete.id }).changes.some(row => row.id === oldEdit.id), "History cursor must not narrow the delta collection");
    });
    await check("Chat disable and access revocation also block edits and deletion", () => {
      const message = send();
      tx(() => chat.updateSettings(owner, { version: db.chat.settings.version, allowedUserIds: [bob.id, third.id] }));
      rejected(() => chat.editMessage(alice, message.id, { text: "لغو مجوز" }), [403]); rejected(() => chat.deleteMessage(alice, message.id), [403]);
      tx(() => chat.updateSettings(owner, { version: db.chat.settings.version, allowedUserIds: [alice.id, bob.id, third.id], enabled: false }));
      rejected(() => chat.editMessage(alice, message.id, { text: "غیرفعال" }), [403]); rejected(() => chat.deleteMessage(alice, message.id), [403]);
    });
    Date.now = originalNow;
    await start();
    ownerSession = session(await api("/api/setup", "POST", { officeName: "دفتر آزمون اقدامات پیام", name: "مدیر آزمون", login: "actions-owner", password, token:setupToken }, null));
    const worker = await ok("/api/employees", "POST", { name: "همکار آزمون", role: "MEMBER", login: "actions-worker", password, active: true, financeAccess: false, capacityHours: 8 });
    const workerSession = session(await api("/api/login", "POST", { login: "actions-worker", password }, null));
    const settings = await ok("/api/chat/settings"); await ok("/api/chat/settings", "PATCH", { version: settings.settings.version, enabled: true, allowedUserIds: [worker.id] });
    const httpEdited = await ok(thread(worker.id), "POST", input("پیام API"));
    await check("Actual PATCH/DELETE routes enforce sender, authentication and CSRF before changes", async () => {
      for (const method of ["PATCH", "DELETE"]) {
        const body = method === "PATCH" ? { text: "نباید تغییر کند" } : undefined;
        for (const [person, status] of [[null, 401], [{ ...ownerSession, csrf: "bad" }, 403], [workerSession, 403]]) {
          const before = persistedSnapshot(httpDir);
          const result = await api(action(httpEdited.id), method, body, person);
          assert.ok([status, ...(person === workerSession ? [404] : [])].includes(result.status), JSON.stringify(result));
          assert.equal(persistedSnapshot(httpDir), before);
        }
      }
      const updated = await ok(action(httpEdited.id), "PATCH", { text: "ویرایش واقعی HTTP" }); assert.ok(updated.editedAt);
      const receiver = await ok(thread(ownerSession.user.id), "GET", undefined, workerSession);
      assert.equal(receiver.messages.find(row => row.id === httpEdited.id).text, "ویرایش واقعی HTTP");
    });
    const httpDeleted = await ok(thread(worker.id), "POST", input("حذف واقعی HTTP"));
    await check("HTTP deletion is reflected on recipient and remains deleted after server restart", async () => {
      const result = await ok(action(httpDeleted.id), "DELETE"); assert.ok(result.deletedAt); assert.equal(result.text, "");
      const before = await ok(thread(ownerSession.user.id), "GET", undefined, workerSession);
      assert.equal(before.messages.find(row => row.id === httpDeleted.id).text, "");
      await stop(); await start();
      ownerSession = session(await api("/api/login", "POST", { login: "actions-owner", password }, null));
      const after = await ok(thread(worker.id));
      assert.ok(after.messages.find(row => row.id === httpDeleted.id).deletedAt);
      assert.equal(after.messages.find(row => row.id === httpDeleted.id).text, "");
      assert.equal(after.messages.find(row => row.id === httpEdited.id).text, "ویرایش واقعی HTTP");
      assert.equal(stderr, "");
    });
    report.passed = true;
  } catch (error) { report.passed = false; report.failure = { message: error.message, stack: error.stack, stderr }; console.error(error.stack); process.exitCode = 1; }
  finally {
    Date.now = originalNow; await stop(); report.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.join(root, "verification"), { recursive: true });
    fs.writeFileSync(path.join(root, "verification/chat-message-actions.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, scratch, failure: report.failure }, null, 2));
  }
})();
