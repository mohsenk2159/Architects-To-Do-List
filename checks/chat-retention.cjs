"use strict";
// Direct module regression checks. The data directory and every blob are synthetic.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Readable } = require("node:stream");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const work = fs.mkdtempSync(path.join(root, "../../work/chat-retention-"));
const dataDir = path.join(work, "data");
const storagePath = path.join(work, "chat-storage");
fs.mkdirSync(dataDir, { recursive: true });
const uuid = () => crypto.randomUUID();
const owner = { id: uuid(), name: "مدیر ساختگی", role: "OWNER", active: true, login: "retention-owner", passwordHash: "hash" };
const member = { id: uuid(), name: "همکار ساختگی", englishName: "Synthetic Worker", role: "MEMBER", active: true, login: "retention-member", passwordHash: "hash", version: 1 };
const db = { employees: [owner, member], history: { employees: [] }, security: { officeId: "chat-retention-office" }, audit: [] };
const commits = [], rollbacks = [];
const ctx = {
  getDb: () => db, dataDir, id: uuid, now: () => new Date().toISOString(), find: (collection, id) => db[collection]?.find(e => e.id === id),
  assert: (condition, message, status = 400) => { if (!condition) { const error = new Error(message); error.status = status; throw error; } },
  isOwner: user => user?.role === "OWNER", audit: () => {}, afterCommit: fn => commits.push(fn), onRollback: fn => rollbacks.push(fn)
};
const createChat = require(path.join(root, "chat.cjs"));
const chat = createChat(ctx);
const report = { synthetic: true, startedAt: new Date().toISOString(), checks: [] };
function commit() { while (commits.length) commits.shift()(); rollbacks.length = 0; }
function rollback() { for (const fn of rollbacks.splice(0).reverse()) fn(); commits.length = 0; }
async function check(name, fn) { await fn(); report.checks.push({ name, passed: true }); console.log("PASS " + name); }
function freshAttachment(createdAt, messageId, senderId = member.id, recipientId = owner.id) {
  const row = { id: uuid(), rootId: db.chat.roots[0].id, senderId, recipientId, name: "گفت‌وگو.txt", mime: "text/plain", kind: "FILE", size: 1, messageId, createdAt, deletedAt: null };
  db.chat.attachments.push(row); fs.writeFileSync(path.join(storagePath, row.id + ".chatblob"), "x"); return row;
}
function fakeUpload(bytes, filename = "پیوست.txt") {
  const req = Readable.from(bytes); req.headers = { "content-length": String(bytes.length) }; req.aborted = false; return req;
}
(async () => {
  try {
    await check("Settings create an isolated marked storage root and report available disk", () => {
      const configured = chat.updateSettings(owner, { version: 1, enabled: true, allowedUserIds: [member.id], maxFileMB: 1, retentionDays: 1, storagePath });
      assert.equal(path.resolve(configured.settings.storagePath), path.resolve(storagePath));
      assert.ok(fs.existsSync(path.join(storagePath, ".architects-chat-owner.json")));
      assert.ok(configured.storage.freeBytes === null || configured.storage.freeBytes >= 0);
      commit();
    });
    await check("Low-space warning uses the configured ten-gigabyte threshold", () => {
      const original = fs.statfsSync;
      try {
        fs.statfsSync = () => ({ bavail: 9n, bsize: 1024n * 1024n * 1024n, blocks: 20n });
        const storage = chat.settings(owner).storage;
        assert.equal(storage.freeBytes, 9 * 1024 ** 3);
        assert.equal(storage.totalBytes, 20 * 1024 ** 3);
        assert.equal(storage.lowSpace, true);
        assert.equal(storage.thresholdBytes, 10 * 1024 ** 3);
      } finally { fs.statfsSync = original; }
    });
    const message = { id: uuid(), senderId: member.id, recipientId: owner.id, text: "پیام نگهدارنده", style: { fontFamily: "vazir", fontSize: 16, color: "#123456" }, attachmentIds: [], createdAt: new Date(Date.now() - 4 * 86400000).toISOString(), readAt: null, clientId: null };
    db.chat.messages.push(message);
    await check("Cleanup removes no more than one hundred expired blobs, oldest first", () => {
      const rows = Array.from({ length: 105 }, (_, index) => freshAttachment(new Date(Date.now() - (10 + index) * 86400000).toISOString(), message.id));
      rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const result = chat.cleanup();
      assert.equal(result.removed, 100);
      const removed = rows.filter(row => row.deletedAt), remaining = rows.filter(row => !row.deletedAt);
      assert.equal(removed.length, 100); assert.equal(remaining.length, 5);
      assert.deepEqual(removed.map(row => row.id), rows.slice(0, 100).map(row => row.id));
      commit();
      assert.ok(removed.every(row => !fs.existsSync(path.join(storagePath, row.id + ".chatblob"))));
      assert.ok(remaining.every(row => fs.existsSync(path.join(storagePath, row.id + ".chatblob"))));
      const second = chat.cleanup(); assert.equal(second.removed, 5); commit();
      assert.ok(remaining.every(row => !fs.existsSync(path.join(storagePath, row.id + ".chatblob"))));
    });
    await check("Cleanup rollback restores both metadata and staged blob bytes", () => {
      const row = freshAttachment(new Date(Date.now() - 3 * 86400000).toISOString(), message.id);
      const original = path.join(storagePath, row.id + ".chatblob");
      const before = structuredClone(db.chat);
      const result = chat.cleanup(); assert.equal(result.removed, 1);
      assert.equal(row.deletedAt !== null, true);
      rollback();
      db.chat = before;
      assert.equal(db.chat.attachments.some(candidate => candidate.id === row.id && !candidate.deletedAt), true);
      assert.equal(fs.existsSync(original), true);
      assert.equal(fs.readFileSync(original, "utf8"), "x");
    });
    await check("One-send aggregate limit applies across attachments, while each staged upload has its own limit", async () => {
      const payload = Buffer.alloc(600 * 1024, 65);
      const one = await chat.stageUpload(fakeUpload(payload, "یک.txt"), member, owner.id, { name: "یک.txt", mime: "text/plain", kind: "FILE" });
      const first = chat.commitUpload(member, one); commit();
      const two = await chat.stageUpload(fakeUpload(payload, "دو.txt"), member, owner.id, { name: "دو.txt", mime: "text/plain", kind: "FILE" });
      const second = chat.commitUpload(member, two); commit();
      assert.equal(first.size, payload.length); assert.equal(second.size, payload.length);
      const before = db.chat.messages.length;
      assert.throws(() => chat.send(member, owner.id, { text: "دو فایل", attachmentIds: [first.id, second.id], style: { fontFamily: "vazir", fontSize: 16, color: "#123456" } }), error => error.status === 413);
      assert.equal(db.chat.messages.length, before);
      assert.equal(db.chat.attachments.find(row => row.id === first.id).messageId, null);
      assert.equal(db.chat.attachments.find(row => row.id === second.id).messageId, null);
    });
    await check("Tampered backup paths and attachment references fail closed", () => {
      const pathTampered = structuredClone(db.chat); pathTampered.roots[0].path = dataDir;
      assert.throws(() => chat.validState({ chat: pathTampered }), /گفت‌وگو|مسیر|پوشه/);
      const referenceTampered = structuredClone(db.chat); referenceTampered.attachments[0].rootId = uuid();
      assert.throws(() => chat.validState({ chat: referenceTampered }), /فایل|شناسه|پوشه/);
      const kindTampered = structuredClone(db.chat); kindTampered.attachments[0].kind = "EXECUTABLE";
      assert.throws(() => chat.validState({ chat: kindTampered }), /فایل|پشتیبان/);
    });
    await check("Owner purge requires owner role, rolls back safely, and validates state after purge", () => {
      const targetMsg = { id: uuid(), senderId: member.id, recipientId: owner.id, text: "نگهدارنده فایل مدیر", style: { fontFamily: "vazir", fontSize: 16, color: "#123456" }, attachmentIds: [], createdAt: nowIso(), readAt: null, clientId: null };
      function nowIso() { return new Date().toISOString(); }
      db.chat.messages.push(targetMsg);
      const activeRow = freshAttachment(new Date().toISOString(), targetMsg.id);
      targetMsg.attachmentIds.push(activeRow.id);
      assert.throws(() => chat.adminAttachments(member), error => error.status === 403);
      assert.throws(() => chat.adminDeleteAttachment(member, activeRow.id), error => error.status === 403);
      const inv = chat.adminAttachments(owner, { status: "stored" });
      assert.equal(inv.attachments.some(item => item.id === activeRow.id && item.onDisk && item.status === "ACTIVE"), true);
      const before = structuredClone(db.chat);
      const blob = path.join(storagePath, activeRow.id + ".chatblob");
      const res = chat.adminDeleteAttachment(owner, activeRow.id);
      assert.equal(res.removed, 1);
      assert.equal(activeRow.deleteReason, "ADMIN_PURGE");
      rollback();
      db.chat = before;
      assert.equal(fs.existsSync(blob), true);
      const committed = chat.adminPurgeAttachments(owner, { mode: "selected", ids: [before.attachments.at(-1).id] });
      assert.equal(committed.removed, 1);
      commit();
      assert.equal(fs.existsSync(blob), false);
      assert.doesNotThrow(() => chat.validState({ chat: structuredClone(db.chat) }));
    });
    report.passed = true;
  } catch (error) {
    report.passed = false; report.failure = { message: error.message, stack: error.stack }; console.error(error.stack); process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString(); fs.mkdirSync(path.join(root, "verification"), { recursive: true });
    fs.writeFileSync(path.join(root, "verification/chat-retention.json"), JSON.stringify(report, null, 2) + "\n");
    fs.rmSync(work, { recursive: true, force: true });
    console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, failure: report.failure }, null, 2));
  }
})();
