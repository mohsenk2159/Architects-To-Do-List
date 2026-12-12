"use strict";
// Install only into a new synthetic fixture. Never discovers the real installation,
// touches Windows integration, reads real office data, or removes any files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const os = require("node:os");
const {spawn} = require("node:child_process");
const {createInterface} = require("node:readline");
const {issueSetupToken,readTestState,rawStorageText}=require("./setup-fixture.cjs");

const source = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.equal(args.length, 2, "Usage: node checks/windows-release.cjs --release <absolute release folder>");
assert.equal(args[0], "--release");
assert.ok(path.isAbsolute(args[1]), "The release directory must be absolute");
assert.equal(process.platform, "win32", "Windows is required for the installer smoke check");
const release = path.resolve(args[1]);
const work = path.resolve(source, "../../work");
fs.mkdirSync(work, {recursive: true});
const fixture = fs.mkdtempSync(path.join(work, "win-release-"));
const install = path.join(fixture, "برنامه test install");
const data = path.join(fixture, "synthetic office data");
const reportPath = path.join(source, "verification", "windows-release.json");
const report = {
  synthetic: true, startedAt: new Date().toISOString(), fixture, release,
  actualOfficeDataTouched: false, windowsIntegrationChanged: false, checks: [],
  limitations: ["LAN checks run from the host itself; they do not establish access from another device or change firewall rules.", "This test does not install into or update the user's actual application directory."]
};
const digest = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const fileHash = file => digest(fs.readFileSync(file));
const jsonFile = file => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
let build, manifest, setup, port, host, base, identity;
const password = "Release-Test_" + crypto.randomBytes(16).toString("hex");
const setupToken=crypto.randomBytes(32).toString("hex");
const officeName = "دفتر آزمایشی بسته نصب " + crypto.randomUUID();

function inside(root, relative) {
  assert.ok(typeof relative === "string" && relative && !path.isAbsolute(relative));
  const result = path.resolve(root, relative);
  assert.ok(result.startsWith(root + path.sep), "Path escaped the selected fixture or release");
  return result;
}
function snapshot(directory) {
  const result = {};
  if (!fs.existsSync(directory)) return result;
  function visit(current) {
    for (const item of fs.readdirSync(current, {withFileTypes: true})) {
      assert.ok(!item.isSymbolicLink(), "Fixture must not contain links");
      const full = path.join(current, item.name);
      if (item.isDirectory()) visit(full);
      else if (item.isFile()) result[path.relative(directory, full)] = fileHash(full);
      else throw Error("Unexpected fixture file type");
    }
  }
  visit(directory); return result;
}
async function check(name, action) {
  try { const details = await action(); report.checks.push({name, passed: true, ...(details || {})}); console.log("PASS " + name); }
  catch (error) { report.checks.push({name, passed: false, error: error.message}); throw error; }
}
async function bounded(promise, milliseconds, label) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(label + " timed out")), milliseconds); })]); }
  finally { clearTimeout(timer); }
}
async function command(executable, arguments_, timeout = 90000) {
  const child = spawn(executable, arguments_, {windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
  let stdout = "", stderr = "";
  child.stdout.on("data", bytes => { stdout += bytes; assert.ok(stdout.length < 131072, "Diagnostic output exceeded its bound"); });
  child.stderr.on("data", bytes => { stderr = (stderr + bytes).slice(-16384); });
  const completed = new Promise((resolve, reject) => { child.once("error", reject); child.once("close", (code, signal) => resolve({code, signal, stdout, stderr})); });
  try { return await bounded(completed, timeout, "Installer command"); }
  catch (error) { child.kill(); await bounded(completed.catch(() => {}), 10000, "Installer cleanup").catch(() => {}); throw error; }
}
function setupArgs(extra = []) {
  return ["--silent", "--diagnostics", "--no-shortcuts", "--no-registry", "--install-dir", install, "--data-dir", data, ...extra];
}
function installationResult(result) {
  assert.equal(result.code, 0, "Installer diagnostics failed: " + result.stdout.trim());
  const value = JSON.parse(result.stdout.trim());
  assert.equal(value.ok, true); assert.equal(value.action, "installed");
  assert.equal(value.version, build.version); assert.equal(value.port, port);
  // Windows diagnostic stdout may use the active OEM code page and render
  // non-ASCII path characters as question marks. The authoritative install
  // state is read from disk below; retain the reported value only for review.
  assert.equal(value.dataPreserved, true);
  return value;
}
async function reservePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => { listener.once("error", reject); listener.listen({host: "0.0.0.0", port: 0, exclusive: true}, resolve); });
  return listener;
}
async function closeListener(listener) { await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve())); }
function verifyInstalled() {
  const current = jsonFile(path.join(install, "current.json"));
  assert.equal(current.version, build.version); assert.equal(current.releaseId, build.releaseId);
  assert.equal(current.relativePath, "versions/" + build.releaseId);
  const installedRelease = inside(install, current.relativePath);
  assert.equal(fileHash(path.join(installedRelease, "release-manifest.json")), fileHash(path.join(release, "release-manifest.json")));
  let sourceFiles = 0;
  for (const entry of manifest.files) {
    const target = inside(["OfficeWorkspace.exe", "Uninstall.exe"].includes(entry.path) ? install : installedRelease, entry.path);
    const stat = fs.lstatSync(target);
    assert.ok(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(stat.size, entry.size, entry.path + " size"); assert.equal(fileHash(target), entry.sha256, entry.path + " hash");
    if (entry.path.startsWith("app/") && entry.path !== "app/package.json") {
      const relative = entry.path.slice(4);
      const original = relative === "desktop-entry.cjs" ? path.join(source, "desktop", relative) : inside(source, relative);
      assert.equal(fileHash(target), fileHash(original), "Packaged file is not the current source: " + relative); sourceFiles++;
    }
  }
  const app = path.join(installedRelease, "app");
  assert.equal(jsonFile(path.join(app, "package.json")).version, build.version);
  assert.equal(require(path.join(app, "about-integrity.cjs")).verifyAbout(app).valid, true);
  return {payloadFiles: manifest.files.length, currentSourceFiles: sourceFiles, aboutSignatureValid: true};
}
async function startHost() {
  const child = spawn(path.join(install, "OfficeWorkspace.exe"), ["--diagnostics", "--data-dir", data], {windowsHide: true, stdio: ["pipe", "pipe", "pipe"]});
  const observed = {child, lines: [], stderr: ""}; host = observed;
  observed.exit = new Promise((resolve, reject) => { child.once("error", reject); child.once("close", (code, signal) => resolve({code, signal})); });
  // Prevent a late process failure from becoming an unhandled rejection during cleanup.
  observed.exit.catch(() => {});
  child.stderr.on("data", bytes => { observed.stderr = (observed.stderr + bytes).slice(-16384); });
  child.stdin.on("error", () => {});
  const reader = createInterface({input: child.stdout});
  const ready = new Promise((resolve, reject) => {
    reader.on("line", line => {
      if (!line.startsWith("{")) return;
      try { const value = JSON.parse(line); observed.lines.push(value); if (value.event === "ready") resolve(value); else if (value.ok === false) reject(Error("Launcher rejected startup: " + (value.code || "unknown"))); }
      catch (error) { reject(error); }
    });
    observed.exit.then(value => reject(Error("Launcher exited before readiness: " + value.code)), reject);
  });
  const info = await bounded(ready, 35000, "Launcher startup");
  assert.equal(info.ok, true); assert.equal(info.version, build.version); assert.equal(info.port, port);
  assert.equal(path.resolve(info.dataDir), data); assert.equal(info.url, "http://127.0.0.1:" + port);
  base = info.url; observed.info = info; return info;
}
async function stopHost() {
  if (!host) return;
  const current = host; host = null;
  current.child.stdin.end("stop\n");
  let result;
  try { result = await bounded(current.exit, 20000, "Launcher shutdown"); }
  catch (error) { current.child.kill(); throw error; }
  assert.equal(result.code, 0, "Launcher did not exit cleanly");
  assert.ok(current.lines.some(line => line.ok && line.code === "STOPPED"), "Launcher did not report STOPPED");
}
async function request(route, method = "GET", body, authenticated = false, origin = base) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (authenticated) { headers.cookie = identity.cookie; headers["x-csrf-token"] = identity.csrf; }
  const response = await fetch(origin + route, {method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000)});
  const bytes = Buffer.from(await response.arrayBuffer());
  let value; try { value = JSON.parse(bytes.toString("utf8")); } catch {}
  return {status: response.status, headers: response.headers, bytes, value};
}

(async () => {
  try {
    await check("release checksum and safe payload inventory", async () => {
      build = jsonFile(path.join(release, "build.json")); manifest = jsonFile(path.join(release, "release-manifest.json"));
      assert.equal(build.version, require(path.join(source, "package.json")).version);
      assert.equal(build.version, manifest.version); assert.equal(build.releaseId, manifest.releaseId);
      setup = inside(release, path.basename(build.setup));
      assert.equal(fs.statSync(setup).size, build.bytes); assert.equal(fileHash(setup), build.sha256);
      assert.equal(build.bundledOfficeData, false); assert.equal(manifest.files.length, build.payloadFiles);
      assert.equal(new Set(manifest.files.map(file => file.path)).size, manifest.files.length);
      assert.ok(!manifest.files.some(file => /(?:^|\/)(?:state\.json|local\.key|writer\.lock|node_modules|backups|files)(?:\/|$)|private|passphrase|about-author/i.test(file.path)));
      report.version = build.version; report.releaseId = build.releaseId; report.setupSha256 = build.sha256; report.signed = build.signed;
      return {payloadFiles: manifest.files.length, diagnosticInstallDir: null};
    });
    const reservation = await reservePort(); port = reservation.address().port; await closeListener(reservation);
    fs.mkdirSync(data); fs.writeFileSync(path.join(data, "synthetic-sentinel.txt"), "preserve-synthetic-data\n", {flag: "wx"});
    await check("fresh install supports a Persian folder with spaces and selected LAN port", async () => {
      installationResult(await command(setup, setupArgs(["--port", String(port), "--bind", "lan"])));
      const settings = jsonFile(path.join(install, "desktop-settings.json")); assert.equal(settings.port, port); assert.equal(settings.bind, "lan");
    });
    await check("installed payload hashes, latest source and signed About verify", async () => verifyInstalled());
    await check("packaged launcher starts the selected version and LAN runtime", async () => {
      await startHost(); const health = await request("/api/health");
      assert.equal(health.status, 200); assert.equal(health.value.ok, true); assert.equal(health.value.version, build.version); assert.equal(health.value.bind, "lan");
    });
    await check("served caption editor and temporary-media policy match latest source", async () => {
      for (const relative of ["login-motion.js", "login-motion.css", "modules/people.js", "upgrade.css"]) {
        const response = await request("/" + relative); assert.equal(response.status, 200); assert.equal(digest(response.bytes), fileHash(path.join(source, "ui", relative)));
      }
      const html = await request("/"); assert.equal(html.status, 200);
      assert.match(html.headers.get("content-security-policy"), /media-src 'self' blob:/);
      assert.match(html.bytes.toString("utf8"), /media-src 'self' blob:/);
    });
    await check("synthetic office and customer can be saved through packaged API", async () => {
      issueSetupToken(data,{token:setupToken});
      const session = await request("/api/session"); assert.equal(session.value.setupRequired, true);
      assert.equal(session.value.setupAvailable,true);
      const created = await request("/api/setup", "POST", {officeName, name: "مدیر آزمایشی", login: "release-test-owner", password,token:setupToken});
      assert.equal(created.status, 201); identity = {cookie: created.headers.get("set-cookie").split(";")[0], csrf: created.value.csrfToken};
      const setupState=readTestState(data);assert.equal(setupState.security.setupToken,null);assert.ok(setupState.security.setupCompletedAt);assert.doesNotMatch(rawStorageText(data),new RegExp(setupToken));
      const client = await request("/api/clients", "POST", {name: "مشتری آزمایشی بسته نصب", type: "PERSON", notes: "Synthetic release verification"}, true);
      assert.equal(client.status, 201); assert.ok(client.value.id); report.syntheticClientCreated = true;
    });
    const address = Object.values(os.networkInterfaces()).flat().find(item => !item.internal && item.family === "IPv4" && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.address));
    if (address) {
      await check("host LAN adapter answers on the selected port", async () => {
        const response = await request("/api/health", "GET", undefined, false, "http://" + address.address + ":" + port);
        assert.equal(response.status, 200); assert.equal(response.value.version, build.version); assert.equal(response.value.bind, "lan");
      });
    } else report.limitations.push("No private IPv4 adapter was available; LAN binding was verified through runtime health only.");
    await check("packaged runtime stops cleanly", stopHost);
    const savedData = snapshot(data);
    await check("reinstall preserves synthetic records and inherits LAN binding", async () => {
      // Silent diagnostics requires an explicit port; omit only --bind to test inheritance.
      installationResult(await command(setup, setupArgs(["--port", String(port)])));
      assert.deepEqual(snapshot(data), savedData); const settings = jsonFile(path.join(install, "desktop-settings.json"));
      assert.equal(settings.port, port); assert.equal(settings.bind, "lan"); verifyInstalled();
    });
    await check("restarted packaged runtime restores the synthetic office", async () => {
      await startHost(); const session = await request("/api/session");
      assert.equal(session.status, 200); assert.equal(session.value.setupRequired, false); assert.equal(session.value.officeName, officeName);
      assert.equal((await request("/api/setup","POST",{officeName,name:"Second owner",login:"release-second-owner",password,token:setupToken})).status,409);
      const login = await request("/api/login", "POST", {login: "release-test-owner", password}); assert.equal(login.status, 200);
      identity = {cookie: login.headers.get("set-cookie").split(";")[0], csrf: login.value.csrfToken};
      const records = await request("/api/data", "GET", undefined, true); assert.equal(records.status, 200); assert.equal(records.value.clients.length, 1);
      await stopHost();
    });
    await check("occupied port rejects reinstall before changing install or office files", async () => {
      const beforeInstall = snapshot(install), beforeData = snapshot(data), blocker = net.createServer();
      await new Promise((resolve, reject) => { blocker.once("error", reject); blocker.listen({host: "0.0.0.0", port, exclusive: true}, resolve); });
      try {
        const result = await command(setup, setupArgs(["--port", String(port), "--bind", "lan"]));
        assert.notEqual(result.code, 0); const failure = JSON.parse(result.stdout.trim()); assert.equal(failure.ok, false); assert.match(failure.error, /unavailable|در دسترس نیست/i);
        assert.deepEqual(snapshot(install), beforeInstall); assert.deepEqual(snapshot(data), beforeData);
      } finally { await closeListener(blocker); }
    });
    report.passed = true;
  } catch (error) { report.passed = false; report.error = error.message; process.exitCode = 1; }
  finally {
    if (host) { try { await stopHost(); } catch (error) { report.passed = false; report.cleanupError = error.message; process.exitCode = 1; } }
    report.finishedAt = new Date().toISOString(); report.count = report.checks.length;
    fs.mkdirSync(path.dirname(reportPath), {recursive: true}); fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({passed: report.passed, count: report.count, report: reportPath, fixture, error: report.error}));
  }
})();
