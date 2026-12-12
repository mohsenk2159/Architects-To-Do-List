"use strict";
// Every process, account and upload in these checks is synthetic and isolated.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(root, "../../work/chat-api-"));
const {issueSetupToken, readTestState, persistedSnapshot}=require("./setup-fixture.cjs");
const setupToken=issueSetupToken(scratch);
const password = "Chat-regression-123!";
const report = { synthetic: true, startedAt: new Date().toISOString(), checks: [] };
let child, base, owner, stderr = "";
const persisted = () => persistedSnapshot(scratch);
const current = () => readTestState(scratch);
async function api(route, method = "GET", body, who = owner, raw = false) {
  const headers = {};
  if (who) { headers.cookie = who.cookie; headers["x-csrf-token"] = who.csrf; }
  if (body !== undefined) headers["content-type"] = raw ? "application/octet-stream" : "application/json";
  const target = new URL(base + route);
  if (target.pathname.includes("/attachments") && target.searchParams.has("name")) {
    headers["x-chat-file-name"] = encodeURIComponent(target.searchParams.get("name"));
    headers["x-chat-file-mime"] = target.searchParams.get("mime") || headers["content-type"] || "application/octet-stream";
    headers["x-chat-file-kind"] = target.searchParams.get("kind") || "file";
    target.search = "";
  }
  const response = await fetch(target, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data; try { data = JSON.parse(bytes.toString("utf8")); } catch {}
  return { status: response.status, data, bytes, headers: response.headers };
}
function session(r) {
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.data));
  return { cookie: r.headers.get("set-cookie").split(";")[0], csrf: r.data.csrfToken, user: r.data.user };
}
async function ok(route, method = "GET", body, who = owner, raw = false) {
  const result = await api(route, method, body, who, raw);
  assert.ok([200, 201].includes(result.status), route + ": " + result.status + " " + JSON.stringify(result.data));
  return result.data;
}
async function denied(route, method, body, who, codes = [403], raw = false) {
  const before = persisted(), result = await api(route, method, body, who, raw);
  assert.ok(codes.includes(result.status), route + ": " + result.status + " " + JSON.stringify(result.data));
  assert.equal(persisted(), before, "Rejected request persisted state: " + route);
  return result;
}
async function check(name, fn) { await fn(); report.checks.push({ name, passed: true }); console.log("PASS " + name); }
async function settingsPatch(changes) {
  const envelope = await ok("/api/chat/settings");
  return ok("/api/chat/settings", "PATCH", { version: envelope.settings.version, ...changes });
}
const thread = peerId => "/api/chat/conversations/" + encodeURIComponent(peerId);
const uploadRoute = (peerId, name = "گفت‌وگو.txt", mime = "text/plain", kind = "FILE") => thread(peerId) + "/attachments?" + new URLSearchParams({ name, mime, kind });
const style = { fontFamily: "vazir", fontSize: 16, color: "#123456" };
const messageInput = (text, attachmentIds = []) => ({ text, style, attachmentIds, clientId: crypto.randomUUID() });
async function start() {
  stderr = "";
  child = spawn(process.execPath, [path.join(root, "server.cjs")], { cwd: root, env: { ...process.env, PORT: "0", ARCHOFFICE_DATA_DIR: scratch }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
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
async function login(loginName) { return session(await api("/api/login", "POST", { login: loginName, password }, null)); }
(async () => {
  try {
    await start();
    owner = session(await api("/api/setup", "POST", { officeName: "دفتر آزمون گفت‌وگو", name: "مدیر آزمون", login: "chat-owner", password, token:setupToken }, null));
    const person = async (name, loginName, active = true) => ok("/api/employees", "POST", { name, role: "MEMBER", login: loginName, password, active, financeAccess: false, capacityHours: 8 });
    const alice = await person("آرزو کریمی", "chat-alice"), bob = await person("بهرام احمدی", "chat-bob"), outsider = await person("همکار بدون مجوز", "chat-outsider"), inactive = await person("کارمند غیرفعال", "chat-inactive", false);
    let a = await login(alice.login), b = await login(bob.login), other = await login(outsider.login);
    await check("Disabled chat exposes no conversations or employee directory", async () => {
      for (const who of [owner, a, b, other]) {
        const info = await ok("/api/chat/bootstrap", "GET", undefined, who);
        assert.equal(info.enabled, false); assert.equal(info.available, false);
        await denied("/api/chat/directory", "GET", undefined, who);
        await denied(thread(bob.id) + "/messages", "POST", messageInput("نباید ذخیره شود"), who);
      }
      const info = await ok("/api/chat/settings");
      assert.equal(info.settings.maxFileMB, 20); assert.equal(info.settings.retentionDays, 7);
      assert.ok(path.isAbsolute(info.settings.storagePath));
      assert.ok(typeof info.storage.freeBytes === "number" || info.storage.error);
    });
    await check("Only office owner can change chat policy and version and CSRF are enforced", async () => {
      const info = await ok("/api/chat/settings");
      await denied("/api/chat/settings", "GET", undefined, a);
      await denied("/api/chat/settings", "PATCH", { version: info.settings.version, enabled: true }, a);
      await denied("/api/chat/settings", "PATCH", { version: info.settings.version, enabled: true }, { ...owner, csrf: "invalid" });
      await denied("/api/chat/settings", "PATCH", { version: 99999, enabled: true }, owner, [409]);
      await settingsPatch({ enabled: true, allowedUserIds: [alice.id, bob.id], maxFileMB: 1, retentionDays: 2 });
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, a)).available, true);
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, owner)).available, true);
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, other)).available, false);
      await denied("/api/chat/directory", "GET", undefined, other);
    });
    await check("Directory searches all active staff using safe identity fields", async () => {
      const directory = await ok("/api/chat/directory", "GET", undefined, a);
      assert.ok(directory.employees.some(row => row.id === bob.id));
      assert.ok(directory.employees.some(row => row.id === outsider.id && row.chatAllowed === false));
      assert.ok(!directory.employees.some(row => row.id === inactive.id));
      const serialized = JSON.stringify(directory);
      for (const field of ["passwordHash", "recoveryCodes", "nationalId", "address", "login"]) assert.ok(!serialized.includes('"' + field + '"'), field + " leaked");
      const found = await ok("/api/chat/directory?search=" + encodeURIComponent("احمدی"), "GET", undefined, a);
      assert.deepEqual(found.employees.map(row => row.id), [bob.id]);
    });
    await check("Presence supports busy and appear offline without claiming offline staff online", async () => {
      await ok("/api/chat/presence", "POST", { status: "BUSY", active: true }, b);
      const first = await ok("/api/chat/directory?sort=online&onlineOnly=1", "GET", undefined, a);
      assert.ok(first.employees.some(row => row.id === bob.id && row.online === true && row.status === "BUSY"));
      await ok("/api/chat/presence", "POST", { status: "OFFLINE", active: true }, b);
      const second = await ok("/api/chat/directory?onlineOnly=1", "GET", undefined, a);
      assert.ok(!second.employees.some(row => row.id === bob.id));
      await denied("/api/chat/presence", "POST", { status: "ADMIN", active: true }, a, [400]);
    });
    let first, second;
    await check("Private messages persist while recipient is offline and retries are idempotent", async () => {
      const input = messageInput("پیام نخست برای همکار آفلاین 🌿");
      first = await ok(thread(bob.id) + "/messages", "POST", input, a);
      const again = await ok(thread(bob.id) + "/messages", "POST", input, a);
      assert.equal(again.id, first.id);
      second = await ok(thread(bob.id) + "/messages", "POST", messageInput("پیام دوم"), a);
      assert.equal(first.senderId, alice.id); assert.equal(first.recipientId, bob.id);
      assert.equal((await ok(thread(alice.id) + "/messages", "GET", undefined, b)).messages.length, 2);
      const info = await ok("/api/chat/bootstrap", "GET", undefined, b);
      assert.equal(info.unreadTotal, 2); assert.ok(info.notifications.some(item => item.peerId === alice.id && item.count === 2));
      const businessData = await ok("/api/data", "GET", undefined, owner);
      assert.ok(!JSON.stringify(businessData).includes(first.text), "Chat content leaked into business data export");
      assert.ok(!JSON.stringify(current().audit).includes(first.text), "Chat content leaked into audit");
    });
    await check("Read receipts cover only messages actually observed and pagination is stable", async () => {
      await ok(thread(alice.id) + "/read", "POST", { throughId: first.id }, b);
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, b)).unreadTotal, 1);
      const page = await ok(thread(alice.id) + "/messages?limit=1", "GET", undefined, b);
      assert.equal(page.messages.length, 1); assert.equal(page.messages[0].id, second.id); assert.ok(page.nextBefore);
      const previous = await ok(thread(alice.id) + "/messages?limit=1&before=" + encodeURIComponent(page.nextBefore), "GET", undefined, b);
      assert.deepEqual(previous.messages.map(row => row.id), [first.id]);
      await ok(thread(alice.id) + "/read", "POST", { throughId: second.id }, b);
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, b)).unreadTotal, 0);
      const sent = (await ok(thread(bob.id) + "/messages", "GET", undefined, a)).messages;
      assert.ok(sent.every(row => row.readAt));
    });
    await check("Access checks deny unrelated conversations, self messages, inactive and blocked peers", async () => {
      await denied(thread(alice.id) + "/messages", "GET", undefined, other);
      await denied(thread(alice.id) + "/messages", "POST", messageInput("خودم"), a, [400, 403]);
      await denied(thread(inactive.id) + "/messages", "POST", messageInput("غیرفعال"), a, [403, 404]);
      await denied(thread(outsider.id) + "/messages", "POST", messageInput("بی‌مجوز"), a, [403]);
      await denied(thread(bob.id) + "/messages", "POST", messageInput("بدون CSRF"), { ...a, csrf: "" });
    });
    await check("Message presentation is plain text with a strict style allowlist", async () => {
      const literal = '<img src=x onerror="alert(1)"> متن آزمایشی';
      const message = await ok(thread(bob.id) + "/messages", "POST", messageInput(literal), a);
      assert.equal(message.text, literal); assert.deepEqual(message.style, style);
      for (const badStyle of [{ ...style, fontFamily: "url(javascript:x)" }, { ...style, fontSize: 500 }, { ...style, color: "red;background:url(x)" }]) await denied(thread(bob.id) + "/messages", "POST", { ...messageInput("نامعتبر"), style: badStyle }, a, [400]);
      await denied(thread(bob.id) + "/messages", "POST", messageInput(""), a, [400]);
      await denied(thread(bob.id) + "/messages", "POST", messageInput("x".repeat(25000)), a, [400, 413]);
    });
    let attachment, fileMessage;
    const attachmentBytes = Buffer.from("Synthetic private upload. داده ساختگی", "utf8");
    await check("Uploads are server-side, private to both participants and attached without duplication", async () => {
      attachment = await ok(uploadRoute(bob.id), "POST", attachmentBytes, a, true);
      assert.ok(attachment.id); assert.equal(attachment.size, attachmentBytes.length); assert.ok(attachment.expiresAt);
      fileMessage = await ok(thread(bob.id) + "/messages", "POST", messageInput("پیوست", [attachment.id]), a);
      assert.equal(fileMessage.attachments[0].id, attachment.id);
      const download = await api("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, b);
      assert.equal(download.status, 200); assert.deepEqual(download.bytes, attachmentBytes);
      assert.ok(download.headers.get("content-disposition").startsWith("attachment"));
      await denied("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, other, [403, 404]);
      await denied("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, null, [401]);
      await denied(thread(owner.user.id) + "/messages", "POST", messageInput("تغییر گیرنده", [attachment.id]), a, [400, 403, 404, 409]);
      await denied(thread(alice.id) + "/messages", "POST", messageInput("استفاده از فایل دیگری", [attachment.id]), b, [400, 403, 404, 409]);
    });
    await check("Per-send limits and file type rules reject oversized and executable uploads", async () => {
      await denied(uploadRoute(bob.id, "oversized.txt"), "POST", Buffer.alloc(1024 * 1024 + 1, 65), a, [413], true);
      await denied(uploadRoute(bob.id, "unsafe.exe", "application/octet-stream"), "POST", Buffer.from("MZ inert bytes"), a, [400, 415], true);
      await denied(uploadRoute(bob.id), "POST", attachmentBytes, { ...a, csrf: "" }, [403], true);
      await denied(uploadRoute(bob.id), "POST", attachmentBytes, other, [403], true);
      const files = await ok("/api/files", "GET", undefined, owner);
      assert.ok(!files.some(row => row.id === attachment.id), "Temporary chat uploads leaked into project documents");
    });
    await check("Storage changes use a separate server folder and never accept protected application data", async () => {
      for (const storagePath of [root, scratch, path.join(scratch, "files"), "relative-chat-folder"]) {
        const info = await ok("/api/chat/settings");
        await denied("/api/chat/settings", "PATCH", { version: info.settings.version, storagePath }, owner, [400, 403, 409]);
      }
      const target = path.join(scratch, "custom-chat-files");
      const result = await settingsPatch({ storagePath: target });
      assert.equal(path.resolve(result.settings.storagePath), path.resolve(target));
      const changed = await ok(uploadRoute(bob.id, "new-folder.txt"), "POST", attachmentBytes, a, true);
      await ok(thread(bob.id) + "/messages", "POST", messageInput("پوشه جدید", [changed.id]), a);
      assert.ok(fs.readdirSync(target).length > 0);
      const old = await api("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, b);
      assert.equal(old.status, 200); assert.deepEqual(old.bytes, attachmentBytes);
      const disk = (await ok("/api/chat/settings")).storage;
      assert.ok(disk.usedBytes >= attachmentBytes.length); assert.ok(typeof disk.lowSpace === "boolean");
    });
    await check("Revoking a participant or disabling chat immediately denies file downloads and message APIs", async () => {
      await settingsPatch({ allowedUserIds: [alice.id] });
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, b)).available, false);
      await denied("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, b, [403, 404]);
      await denied(thread(bob.id) + "/messages", "POST", messageInput("مجوز لغو شده"), a);
      await settingsPatch({ allowedUserIds: [alice.id, bob.id], enabled: false });
      await denied(thread(bob.id) + "/messages", "GET", undefined, a);
      await denied("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, a, [403, 404]);
      await settingsPatch({ enabled: true });
    });
    await check("Restart keeps messages, settings and offline unread counts while presence expires", async () => {
      const before = (await ok(thread(bob.id) + "/messages", "GET", undefined, a)).messages;
      const unreadBefore = (await ok("/api/chat/bootstrap", "GET", undefined, b)).unreadTotal;
      await stop(); await start(); owner = await login("chat-owner"); a = await login(alice.login); b = await login(bob.login);
      const after = (await ok(thread(bob.id) + "/messages", "GET", undefined, a)).messages;
      assert.deepEqual(after.map(row => row.id), before.map(row => row.id));
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, b)).unreadTotal, unreadBefore);
      assert.equal((await ok("/api/chat/bootstrap", "GET", undefined, a)).available, true);
      const directory = await ok("/api/chat/directory", "GET", undefined, a);
      assert.ok(directory.employees.filter(row => row.id !== alice.id).every(row => row.online === false));
    });
    await check("SSE stream pushes live message, read receipt, and disconnects cleanly on logout", async () => {
      async function openSse(who) {
        const res = await fetch(base + "/api/chat/events", { headers: { cookie: who.cookie } });
        assert.equal(res.status, 200);
        assert.match(res.headers.get("content-type"), /^text\/event-stream/i);
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = "";
        async function nextEvent(timeoutMs = 5000) {
          const deadline = Date.now() + timeoutMs;
          while (true) {
            const sep = buf.indexOf("\n\n");
            if (sep >= 0) {
              const raw = buf.slice(0, sep); buf = buf.slice(sep + 2);
              if (raw.startsWith(":")) continue;
              let event = "message", dataStr = "";
              for (const line of raw.split(/\r?\n/)) {
                if (line.startsWith("event: ")) event = line.slice(7);
                else if (line.startsWith("data: ")) dataStr += line.slice(6);
              }
              return { event, data: JSON.parse(dataStr) };
            }
            const rem = deadline - Date.now();
            if (rem <= 0) throw new Error("SSE timeout waiting for event");
            const chunk = await Promise.race([
              reader.read(),
              new Promise((_, rej) => setTimeout(() => rej(Error("SSE read timeout")), rem))
            ]);
            if (chunk.done) return { event: "eof", data: null };
            buf += dec.decode(chunk.value, { stream: true });
          }
        }
        return { reader, nextEvent };
      }
      const sseA = await openSse(a), sseB = await openSse(b);
      assert.equal((await sseA.nextEvent()).event, "ready");
      const readyB = await sseB.nextEvent(); assert.equal(readyB.event, "ready"); assert.equal(readyB.data.available, true);
      const sent = await ok(thread(bob.id) + "/messages", "POST", messageInput("پیام زنده SSE"), a);
      const pushed = await sseB.nextEvent();
      assert.equal(pushed.event, "message"); assert.equal(pushed.data.type, "created"); assert.equal(pushed.data.message.id, sent.id); assert.equal(pushed.data.message.text, "پیام زنده SSE");
      const ownEcho = await sseA.nextEvent();
      assert.equal(ownEcho.event, "message"); assert.equal(ownEcho.data.message.id, sent.id);
      await ok(thread(alice.id) + "/read", "POST", { throughId: sent.id }, b);
      const readEvt = await sseA.nextEvent();
      assert.equal(readEvt.event, "read"); assert.equal(readEvt.data.readerId, bob.id); assert.ok(readEvt.data.messageIds.includes(sent.id));
      const readSelf = await sseB.nextEvent();
      assert.equal(readSelf.event, "read"); assert.equal(readSelf.data.readerId, bob.id);
      await ok("/api/logout", "POST", {}, b);
      const closed = await sseB.nextEvent();
      assert.equal(closed.event, "eof");
      await sseA.reader.cancel().catch(() => {});
    });
    await check("Owner-only stored files inventory and purge keep message text private and preserve state", async () => {
      other = await login(outsider.login);
      await denied("/api/chat/attachments", "GET", undefined, a);
      await denied("/api/chat/attachments", "GET", undefined, other);
      await denied("/api/chat/attachments", "GET", undefined, null, [401]);
      await denied("/api/chat/attachments/" + attachment.id, "DELETE", undefined, a);
      await denied("/api/chat/attachments/purge", "POST", { mode: "all" }, a);
      await denied("/api/chat/attachments/purge", "POST", { mode: "all" }, { ...owner, csrf: "invalid" });
      const inv = await ok("/api/chat/attachments?status=all", "GET", undefined, owner);
      assert.ok(inv.summary.storedCount >= 2);
      const invText = JSON.stringify(inv);
      for (const secretText of [first.text, "پیام زنده SSE", "پوشه جدید", "متن آزمایشی"]) assert.ok(!invText.includes(secretText), "Private message leaked to admin inventory: " + secretText);
      const customTarget = path.join(scratch, "custom-chat-files");
      assert.ok(fs.readdirSync(customTarget).some(name => name.endsWith(".chatblob")));
      const delOne = await ok("/api/chat/attachments/" + encodeURIComponent(attachment.id), "DELETE", undefined, owner);
      assert.equal(delOne.removed, 1);
      assert.equal(delOne.freedBytes, attachmentBytes.length);
      await denied("/api/chat/attachments/" + attachment.id + "/download", "GET", undefined, a, [410]);
      const aliceMsgs = (await ok(thread(bob.id) + "/messages", "GET", undefined, a)).messages;
      const purgedMsg = aliceMsgs.find(row => row.id === fileMessage.id);
      assert.equal(purgedMsg.text, "پیوست");
      assert.equal(purgedMsg.attachments[0].available, false);
      const invAfterOne = await ok("/api/chat/attachments?status=all", "GET", undefined, owner);
      const purgedRow = invAfterOne.attachments.find(row => row.id === attachment.id);
      assert.equal(purgedRow.status, "DELETED");
      assert.equal(purgedRow.onDisk, false);
      assert.equal(purgedRow.deleteReason, "ADMIN_PURGE");
      const purgeAll = await ok("/api/chat/attachments/purge", "POST", { mode: "all" }, owner);
      assert.ok(purgeAll.removed >= 1);
      assert.ok(!fs.readdirSync(customTarget).some(name => name.endsWith(".chatblob")));
      assert.equal((await ok("/api/chat/attachments", "GET", undefined, owner)).attachments.length, 0);
      assert.ok(!JSON.stringify(current().audit).includes("new-folder.txt"), "Attachment filename leaked into audit");
    });
    assert.equal(stderr, ""); report.passed = true;
  } catch (error) {
    report.passed = false; report.failure = { message: error.message, stack: error.stack, stderr }; console.error(error.stack); process.exitCode = 1;
  } finally {
    await stop(); report.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.join(root, "verification"), { recursive: true });
    fs.writeFileSync(path.join(root, "verification/chat-api.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, scratch, failure: report.failure }, null, 2));
  }
})();
