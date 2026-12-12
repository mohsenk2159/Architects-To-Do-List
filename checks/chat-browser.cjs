"use strict";
/* Synthetic end-to-end coverage for the private Conversations screen. Production data is never opened. */
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), {spawn} = require("node:child_process");
const root = path.resolve(__dirname, ".."), work = path.resolve(root, "../../work"), out = path.join(root, "verification");
fs.mkdirSync(work, {recursive: true}); fs.mkdirSync(out, {recursive: true});
const dataDir = fs.mkdtempSync(path.join(work, "chat-browser-"));
const {issueSetupToken} = require("./setup-fixture.cjs"), setupToken = issueSetupToken(dataDir);
const bundled = "C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1209-1414-0_26.1209.1414.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright";
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || bundled);
const browserPath = [process.env.BROWSER_EXECUTABLE, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].filter(Boolean).find(fs.existsSync);
const report = {synthetic: true, dataDir, checks: [], pageErrors: [], consoleErrors: [], requestFailures: [], screenshots: [], startedAt: new Date().toISOString()};
let server, browser, ownerPage, workerPage, base, log = "";
const password = "Chat-Browser-Synthetic_123!";
async function check(name, fn) { await fn(); report.checks.push({name, passed: true}); console.log("PASS " + name); }
async function start() {
  server = spawn(process.execPath, [path.join(root, "server.cjs")], {cwd: root, env: {...process.env, PORT: "0", ARCHOFFICE_DATA_DIR: dataDir}, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
  base = await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error("server startup timeout: " + log)), 15000); server.stdout.on("data", b => { log += b; for (const line of log.split(/\r?\n/)) try { const value = JSON.parse(line); if (value.url) { clearTimeout(timer); resolve(value.url); return; } } catch {} }); server.stderr.on("data", b => log += b); server.once("exit", code => reject(Error("server exit " + code + ": " + log))); });
  browser = await chromium.launch({headless: true, ...(browserPath ? {executablePath: browserPath} : {}), args: ["--no-first-run", "--disable-background-networking"]});
  ownerPage = await browser.newPage({viewport: {width: 1365, height: 980}, reducedMotion: "reduce"});
  ownerPage.setDefaultTimeout(15000); ownerPage.on("pageerror", e => report.pageErrors.push(e.message)); ownerPage.on("console", m => { if (m.type() === "error") report.consoleErrors.push(m.text()); }); ownerPage.on("requestfailed", r => report.requestFailures.push(r.url() + " " + (r.failure()?.errorText || "")));
  await ownerPage.goto(base); await ownerPage.locator("#authForm").waitFor();
  for (const [key, value] of Object.entries({officeName: "دفتر گفت‌وگو", name: "مدیر آزمایشی", token: setupToken, login: "chat-owner", password})) await ownerPage.locator(`#authForm [name="${key}"]`).fill(value);
  await ownerPage.locator('#authForm [type="submit"]').click(); await ownerPage.waitForFunction(() => !!window.AO?.user);
}
async function pageApi(page, route, method = "GET", body) {
  return page.evaluate(async ({route, method, body}) => { const headers = {Accept: "application/json"}; if (body !== undefined) { headers["content-type"] = "application/json"; headers["x-csrf-token"] = AO.csrf; } const response = await fetch(route, {method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body)}); return {status: response.status, body: await response.json().catch(() => ({}))}; }, {route, method, body});
}
async function openChat(page) { await page.evaluate(() => AO.navigate("chat")); await page.locator("#chatWorkspace").waitFor(); }
async function screenshot(page, name) { const file = path.join(out, name); await page.screenshot({path: file, fullPage: true}); report.screenshots.push(file); }
(async () => {
  try {
    await start();
    const ownerId = await ownerPage.evaluate(() => AO.user.id);
    const firstEmployee = (await pageApi(ownerPage, "/api/employees", "POST", {name: "مریم موسوی", englishName: "Maryam Mousavi", title: "معمار", role: "ARCHITECT", login: "maryam.mousavi", password, active: true})).body;
    const secondEmployee = (await pageApi(ownerPage, "/api/employees", "POST", {name: "رضا احمدی", englishName: "Reza Ahmadi", title: "طراح", role: "DRAFTER", login: "reza.ahmadi", password, active: true})).body;
    await check("owner can enable chat and retain settings dialog after Apply", async () => {
      await ownerPage.evaluate(() => AO.navigate("settings")); await ownerPage.locator('[data-action="settings-tab"][data-id="chat"]').click(); await ownerPage.locator('[data-action="chat-settings"]').click(); await ownerPage.locator("#editorForm").waitFor();
      await ownerPage.locator('[name="chatEnabled"]').check(); await ownerPage.locator('[name="chatAllowedUserIds"]').evaluateAll(nodes => nodes.filter(node => !node.disabled).forEach(node => { if (!node.checked) node.click(); }));
      await ownerPage.locator("[data-dialog-apply]").click(); await ownerPage.waitForTimeout(500); const applyError = await ownerPage.locator("#editorError").textContent(); const settingInputs = await ownerPage.locator("#editorForm input").evaluateAll(nodes => nodes.map(node => ({name: node.name, value: node.value, type: node.type, checked: node.checked}))); assert.equal(applyError?.trim() || "", "", JSON.stringify({applyError, settingInputs})); assert.equal(await ownerPage.locator("#editor").evaluate(el => el.open), true); assert.equal((await pageApi(ownerPage, "/api/chat/bootstrap")).body.enabled, true);
      await ownerPage.locator("[data-action=close-dialog]").first().click();
    });
    await check("directory supports search, surname sort, online filter and status", async () => {
      await openChat(ownerPage); assert.equal(await ownerPage.locator("#chatPeople").count(), 1); await ownerPage.locator("#chatPeopleSearch").fill("مریم"); assert.equal(await ownerPage.locator("[data-chat-peer]").count(), 1); await ownerPage.locator("#chatPeopleSearch").fill(""); await ownerPage.locator("#chatPeopleSort").selectOption("surname"); await ownerPage.locator("#chatOnlineOnly").check(); assert.equal(await ownerPage.locator("[data-chat-peer]").count(), 0); await ownerPage.locator("#chatStatus").selectOption("BUSY"); assert.equal((await pageApi(ownerPage, "/api/chat/directory")).body.self.status, "BUSY");
    });
    const workerContext = await browser.newContext({viewport: {width: 1365, height: 980}, reducedMotion: "reduce"}); workerPage = await workerContext.newPage(); workerPage.setDefaultTimeout(15000); workerPage.on("pageerror", e => report.pageErrors.push("worker: " + e.message)); workerPage.on("console", m => { if (m.type() === "error") report.consoleErrors.push("worker: " + m.text()); });
    await workerPage.goto(base); await workerPage.locator("#authForm").waitFor(); await workerPage.locator('[name="login"]').fill("maryam.mousavi"); await workerPage.locator('[name="password"]').fill(password); await workerPage.locator('#authForm [type="submit"]').click(); await workerPage.waitForFunction(() => !!AO.user);
    await check("employee only sees allowed colleague and private chat nav", async () => { await workerPage.evaluate(() => AO.navigate("chat")); await workerPage.locator("#chatWorkspace").waitFor(); assert.ok(await workerPage.locator("[data-chat-peer]").count() >= 1); assert.match(await workerPage.locator("main").innerText(), /گفت‌وگو|Conversations/); });
    await check("message styling, emoji, file upload and download work", async () => {
      await workerPage.locator(`[data-chat-peer="${ownerId}"]`).click(); await workerPage.locator('[data-chat-style="fontFamily"]').selectOption("tahoma"); await workerPage.locator('[data-chat-style="fontSize"]').selectOption("20"); await workerPage.locator('[data-chat-style="color"]').fill("#235da7"); await workerPage.locator("[data-chat-emoji-toggle]").click(); await workerPage.locator('[data-chat-emoji="😀"]').click(); await workerPage.locator("#chatText").fill("پیام آزمایشی");
      await workerPage.locator("#chatFileInput").setInputFiles({name: "chat-test.txt", mimeType: "text/plain", buffer: Buffer.from("chat test")}); await workerPage.locator("[data-chat-send]").click(); await workerPage.locator(".chat-message").first().waitFor(); assert.match(await workerPage.locator("#chatMessages").innerText(), /پیام آزمایشی/); const attachment = workerPage.locator(".chat-attachment a[download]").first(); assert.equal(await attachment.count(), 1); const download = workerPage.waitForEvent("download"); await attachment.click(); assert.equal((await download).suggestedFilename(), "chat-test.txt");
    });
    await check("sender edits message for both people while preserving their unsent draft", async () => {
      await ownerPage.evaluate(async peerId => { document.querySelector('.chat-new-message-dialog')?.close(); await AO.actions['chat-open'](peerId); }, firstEmployee.id);
      await ownerPage.locator('[data-chat-message-text]').filter({hasText: 'پیام آزمایشی'}).waitFor();
      const bubble = workerPage.locator('.chat-message').filter({hasText: 'پیام آزمایشی'});
      const messageId = await bubble.getAttribute('data-chat-message');
      assert.equal(await ownerPage.locator(`[data-chat-message="${messageId}"] [data-chat-edit]`).count(), 0);
      assert.equal(await ownerPage.locator(`[data-chat-message="${messageId}"] [data-chat-delete]`).count(), 0);
      await workerPage.locator('#chatText').fill('پیش‌نویس ارسال‌نشده');
      await bubble.locator('[data-chat-edit]').click();
      await workerPage.locator('[name="chatEditText"]').fill('پیام اصلاح‌شده <script>متن ساده</script>');
      await workerPage.locator('[name="chatEditSize"]').selectOption('18');
      await workerPage.locator('[name="chatEditColor"]').fill('#146b59');
      await workerPage.locator('#editorForm [type="submit"]').click();
      await workerPage.waitForFunction(() => !document.getElementById('editor').open);
      assert.equal(await workerPage.locator('#chatText').inputValue(), 'پیش‌نویس ارسال‌نشده');
      const receiver = ownerPage.locator(`[data-chat-message="${messageId}"]`);
      await receiver.locator('[data-chat-message-text]').filter({hasText: 'پیام اصلاح‌شده'}).waitFor();
      assert.equal(await receiver.locator('.chat-edited-label').textContent(), 'ویرایش‌شده');
      assert.equal(await receiver.locator('script').count(), 0);
      assert.equal(await receiver.locator('[data-chat-message-text]').evaluate(el => el.style.fontSize), '18px');
      assert.equal(await workerPage.locator(`[data-chat-message="${messageId}"] .chat-attachment a[download]`).count(), 1);
      await screenshot(workerPage, 'chat-message-actions.png');
    });
    await check("sender deletes for everyone and both attachment downloads are revoked", async () => {
      const bubble = workerPage.locator('.chat-message').filter({hasText: 'پیام اصلاح‌شده'});
      const messageId = await bubble.getAttribute('data-chat-message');
      const downloadUrl = await bubble.locator('.chat-attachment a[download]').getAttribute('href');
      workerPage.once('dialog', dialog => dialog.accept());
      await bubble.locator('[data-chat-delete]').click();
      await workerPage.locator(`[data-chat-message="${messageId}"] .chat-deleted-text`).waitFor();
      const received = ownerPage.locator(`[data-chat-message="${messageId}"]`);
      await received.locator('.chat-deleted-text').waitFor();
      assert.equal(await received.locator('[data-chat-message-text],.chat-attachment,[data-chat-edit],[data-chat-delete]').count(), 0);
      assert.equal((await workerPage.context().request.get(base + downloadUrl)).status(), 404);
      assert.equal((await ownerPage.context().request.get(base + downloadUrl)).status(), 404);
      await workerPage.locator('#chatText').fill('');
    });
    await check("drafts remain private to each selected conversation", async () => {
      await workerPage.locator('#chatText').fill('پیش‌نویس برای مدیر');
      await workerPage.locator(`[data-chat-peer="${secondEmployee.id}"]`).click();
      assert.equal(await workerPage.locator('#chatText').inputValue(), '');
      await workerPage.locator('#chatText').fill('پیش‌نویس برای رضا');
      await workerPage.locator(`[data-chat-peer="${ownerId}"]`).click();
      assert.equal(await workerPage.locator('#chatText').inputValue(), 'پیش‌نویس برای مدیر');
      await workerPage.locator('#chatText').fill('');
    });
    await check("offline worker receives unread notification after signing in", async () => {
      await pageApi(workerPage, '/api/logout', 'POST', {}); await workerPage.reload(); await workerPage.locator('#authForm').waitFor();
      await ownerPage.evaluate(async peerId => { await AO.actions['chat-open'](peerId); }, firstEmployee.id);
      await ownerPage.locator('#chatText').fill('پیام هنگام آفلاین'); await ownerPage.locator('[data-chat-send]').click();
      await ownerPage.locator('[data-chat-message-text]').filter({hasText: 'پیام هنگام آفلاین'}).waitFor();
      await workerPage.locator('[name="login"]').fill('maryam.mousavi'); await workerPage.locator('[name="password"]').fill(password);
      await workerPage.locator('#authForm [type="submit"]').click(); await workerPage.waitForFunction(() => !!AO.user);
      await workerPage.locator('.chat-new-message-dialog').waitFor();
    });
    await check("draft survives polling, mobile layout has no horizontal overflow and English remains usable", async () => {
      await workerPage.locator(".chat-new-message-dialog [data-chat-notice-peer]").click(); await workerPage.locator("#chatText").fill("draft that survives polling"); await workerPage.waitForTimeout(5500); assert.equal(await workerPage.locator("#chatText").inputValue(), "draft that survives polling"); await workerPage.setViewportSize({width: 375, height: 800}); await workerPage.evaluate(() => AO.navigate("chat")); await workerPage.locator("#chatWorkspace").waitFor(); const overflow = await workerPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(overflow <= 1, String(overflow)); await workerPage.selectOption("#languageSelect", "en"); await workerPage.waitForTimeout(300); assert.equal(await workerPage.locator("html").getAttribute("dir"), "ltr"); await screenshot(workerPage, "chat-mobile-en.png");
    });
    await check("microphone permission failures explain how to continue", async () => { await workerPage.locator("#chatRecordButton").click(); await workerPage.locator("#chatError:not([hidden])").waitFor({timeout: 5000}); assert.match(await workerPage.locator("#chatError").innerText(), /HTTPS|امن|secure|اجازه|permission/i); });
    assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.requestFailures, []); report.passed = true;
  } catch (error) { report.passed = false; report.failure = {message: error.message, stack: error.stack}; if (ownerPage) try { await screenshot(ownerPage, "chat-browser-failure.png"); } catch {} process.exitCode = 1; }
  finally { if (workerPage) await workerPage.context().close().catch(() => {}); if (browser) await browser.close().catch(() => {}); if (server) { server.kill(); await new Promise(resolve => { if (server.exitCode !== null) return resolve(); const timer = setTimeout(resolve, 3000); server.once("exit", () => { clearTimeout(timer); resolve(); }); }); } report.finishedAt = new Date().toISOString(); fs.writeFileSync(path.join(out, "chat-browser.json"), JSON.stringify(report, null, 2) + "\n"); console.log(JSON.stringify({passed: report.passed, checks: report.checks.length, failure: report.failure, pageErrors: report.pageErrors, consoleErrors: report.consoleErrors, requestFailures: report.requestFailures, screenshots: report.screenshots}, null, 2)); }
})();


