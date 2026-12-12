"use strict";
// Static UI contract checks; no browser, network, account or real office data is used.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "ui/modules/chat.js"), "utf8");
const html = fs.readFileSync(path.join(root, "ui/workspace.html"), "utf8");
const css = fs.readFileSync(path.join(root, "ui/chat.css"), "utf8");
const checks = [];
function check(name, fn) { fn(); checks.push({ name, passed: true }); console.log("PASS " + name); }
check("Navigation and settings are wired through the chat module", () => {
  assert.match(source, /A\.views\.chat/); assert.match(source, /chat-settings/); assert.match(source, /chat-nav-count/);
  assert.match(html, /\/chat\.css/); assert.match(html, /\/modules\/chat\.js/);
});
check("Directory offers search, sorting, online-only filter and presence states", () => {
  for (const token of ["chatPeopleSearch", "chatPeopleSort", "chatOnlineOnly", "ONLINE", "BUSY", "DND", "AWAY", "OFFLINE", "presence"]) assert.match(source, new RegExp(token));
});
check("Composer supports plain text, emoji, styles, attachments and microphone recording", () => {
  for (const token of ["chatText", "chatEmoji", "data-chat-style", "chatFileInput", "MediaRecorder", "data-chat-record", "/attachments"]) assert.match(source, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(source, /e\(message\.text\)/);
});
check("Unread notifications and responsive presentation are present", () => {
  assert.match(source, /notifications/); assert.match(source, /chat-new-message-dialog/);
  assert.match(css, /@media/); assert.match(css, /chat-people/); assert.match(css, /chat-composer/);
});
const report = { synthetic: true, passed: true, checks, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() };
fs.mkdirSync(path.join(root, "verification"), { recursive: true });
fs.writeFileSync(path.join(root, "verification/chat-ui.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ passed: true, checks: checks.length }, null, 2));
