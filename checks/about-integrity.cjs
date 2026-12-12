"use strict";
// Run only against an allowlisted application copy and a new synthetic office.
// No real office records or developer signing keys are read by these checks.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {spawn, spawnSync} = require("node:child_process");
const {issueSetupToken, persistedSnapshot} = require("./setup-fixture.cjs");

const root = path.resolve(__dirname, ".."), work = path.resolve(root, "../../work");
fs.mkdirSync(work, {recursive: true});
const scratch = fs.mkdtempSync(path.join(work, "about-integrity-"));
const app = path.join(scratch, "app"), office = path.join(scratch, "office");
const password = "About-integrity-test-123!", marker = "UNSIGNED_ABOUT_TEST_CONTENT_" + crypto.randomUUID();
const setupToken = issueSetupToken(office);
const report = {synthetic: true, startedAt: new Date().toISOString(), checks: []};
const expectedFiles = ["ui/modules/about.js", "ui/about.css", "ui/assets/creator-logo.png"];
let integrity, originals, manifest, child, base, owner, stderr = "";
const digest = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const snapshot = () => digest(Buffer.from(persistedSnapshot(office), "utf8"));

function copyFile(relative) {
  const source = path.join(root, relative), target = path.join(app, relative);
  const stat = fs.lstatSync(source);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), "Only regular application files may be copied: " + relative);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
}
function copyUi(relative = "ui") {
  for (const item of fs.readdirSync(path.join(root, relative), {withFileTypes: true})) {
    const entry = path.join(relative, item.name);
    assert.ok(!item.isSymbolicLink(), "UI copy must not traverse symbolic links");
    if (item.isDirectory()) copyUi(entry);
    else if (/\.(?:js|css|html|png|jpe?g|webp|gif|svg|woff2?|txt)$/i.test(item.name)) copyFile(entry);
  }
}
function restore() {
  for (const [relative, bytes] of originals) fs.writeFileSync(path.join(app, relative), bytes);
  fs.writeFileSync(path.join(app, integrity.MANIFEST_FILE), manifest);
}
async function request(route, method = "GET", body, identity = owner) {
  const headers = {};
  if (identity) { headers.cookie = identity.cookie; headers["x-csrf-token"] = identity.csrf; }
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(base + route, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  const bytes = Buffer.from(await response.arrayBuffer());
  let data; try { data = JSON.parse(bytes.toString("utf8")); } catch {}
  return {status: response.status, headers: response.headers, bytes, data};
}
function session(response) {
  assert.ok([200, 201].includes(response.status), JSON.stringify(response.data));
  return {cookie: response.headers.get("set-cookie").split(";")[0], csrf: response.data.csrfToken, user: response.data.user};
}
async function check(name, fn) {
  await fn(); report.checks.push({name, passed: true}); console.log("PASS " + name);
}
async function start() {
  child = spawn(process.execPath, [path.join(app, "server.cjs")], {
    cwd: app, env: {...process.env, PORT: "0", ARCHOFFICE_BIND: "loopback", ARCHOFFICE_DATA_DIR: office},
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
  });
  child.stderr.on("data", bytes => { stderr += bytes; });
  base = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(Error("Synthetic server startup timed out: " + stderr)), 15000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(Error("Synthetic server exit " + code + ": " + stderr)); });
    child.stdout.on("data", bytes => {
      output += bytes;
      const line = output.split(/\r?\n/).find(value => value.startsWith('{"url"'));
      if (line) { clearTimeout(timer); resolve(JSON.parse(line).url); }
    });
  });
}
async function normalApplicationUnchanged(before) {
  assert.equal(child.exitCode, null, "About failure stopped the server");
  const health = await request("/api/health", "GET", undefined, null);
  assert.equal(health.status, 200); assert.equal(health.data.ok, true);
  const html = await request("/", "GET", undefined, null);
  assert.equal(html.status, 200); assert.match(html.bytes.toString("utf8"), /appShell/);
  const login = session(await request("/api/login", "POST", {login: "integrity-owner", password}, null));
  assert.equal(login.user.id, owner.user.id);
  const data = await request("/api/data", "GET", undefined, login);
  assert.equal(data.status, 200);
  assert.equal(data.data.office.name, "دفتر آزمایشی امضای سازنده");
  assert.ok(data.data.clients.some(row => row.name === "کارفرمای محفوظ آزمون"));
  const logout = await request("/api/logout", "POST", {}, login);
  assert.equal(logout.status, 200);
  assert.equal(snapshot(), before, "About checking or fallback changed office data");
}
async function safeFallback() {
  const before = snapshot(), status = integrity.verifyAbout(app);
  assert.equal(status.valid, false, "Unsigned content was accepted");
  assert.equal(typeof status.code, "string");
  assert.equal(status.files, undefined, "Invalid result exposed protected bytes");
  const routes = [["/modules/about.js", "javascript"], ["/about.css", "css"], ["/assets/creator-logo.png", "svg"], ["/modules/ABOUT.js", "javascript"], ["/ABOUT.css", "css"], ["/assets/CREATOR-LOGO.png", "svg"]];
  for (const [route, type] of routes) {
    const response = await request(route, "GET", undefined, null);
    assert.equal(response.status, 200, "Fallback failed for " + route);
    assert.match(response.headers.get("content-type") || "", new RegExp(type));
    assert.equal(response.bytes.includes(Buffer.from(marker)), false, "Unsigned bytes escaped through " + route);
    if (type === "javascript") assert.match(response.bytes.toString("utf8"), /ABOUT_INTEGRITY_INVALID/);
    if (type === "css") assert.equal(response.bytes.length, 0);
    if (type === "svg") {
      assert.match(response.bytes.toString("utf8"), /<svg\b/);
      assert.notDeepEqual(response.bytes, originals.get("ui/assets/creator-logo.png"));
    }
    const head = await request(route, "HEAD", undefined, null);
    assert.equal(head.status, 200); assert.equal(head.bytes.length, 0);
    assert.equal(head.headers.get("content-type"), response.headers.get("content-type"));
    assert.equal(head.headers.get("content-length"), response.headers.get("content-length"));
  }
  await normalApplicationUnchanged(before);
}
async function validServing() {
  const status = integrity.verifyAbout(app);
  assert.equal(status.valid, true); assert.ok(status.files instanceof Map);
  assert.deepEqual([...status.files.keys()].sort(), [...expectedFiles].sort());
  for (const [relative, bytes] of originals) {
    assert.deepEqual(status.files.get(relative), bytes);
    const route = "/" + relative.slice(3), response = await request(route, "GET", undefined, null);
    assert.equal(response.status, 200); assert.deepEqual(response.bytes, bytes);
    const head = await request(route, "HEAD", undefined, null);
    assert.equal(head.status, 200); assert.equal(head.bytes.length, 0);
    assert.equal(Number(head.headers.get("content-length")), bytes.length);
  }
}
function cli(args) {
  return spawnSync(process.execPath, [path.join(app, "tools/about-author.cjs"), ...args], {
    cwd: app, encoding: "utf8", windowsHide: true, timeout: 15000,
    env: {...process.env, ARCHOFFICE_DATA_DIR: office}
  });
}

(async () => {
  try {
    integrity = require(path.join(root, "about-integrity.cjs"));
    assert.deepEqual(integrity.PROTECTED_FILES, expectedFiles);
    assert.equal(integrity.MANIFEST_FILE, "about.signature.json");
    assert.match(integrity.PUBLIC_KEY, /BEGIN PUBLIC KEY/);
    assert.equal(crypto.createPublicKey(integrity.PUBLIC_KEY).asymmetricKeyType, "ed25519");
    fs.mkdirSync(app, {recursive: true});
    for (const relative of ["server.cjs", "storage.cjs", "file-policy.cjs", "login-rate.cjs", "auth-events.cjs", "reliability.cjs", "documents.cjs", "operations.cjs", "design-review.cjs", "chat.cjs", "work-orders.cjs", "about-integrity.cjs", "package.json", integrity.MANIFEST_FILE, "tools/about-author.cjs"]) copyFile(relative);
    copyUi();
    originals = new Map(expectedFiles.map(relative => [relative, fs.readFileSync(path.join(app, relative))]));
    manifest = fs.readFileSync(path.join(app, integrity.MANIFEST_FILE));

    await check("Release accepts exactly the pinned Ed25519 key and complete protected file set", () => {
      const result = integrity.verifyAbout(app);
      assert.equal(result.valid, true); assert.ok(result.files instanceof Map);
      assert.deepEqual(result.manifestBytes, manifest, "Release snapshot must contain the exact verified signature envelope");
      assert.deepEqual([...result.files.keys()].sort(), [...expectedFiles].sort());
    });
    // Start with a damaged About asset to prove that failure never gates startup/setup.
    fs.appendFileSync(path.join(app, expectedFiles[0]), "\n// " + marker + "\n");
    await start();
    await check("A damaged About does not prevent startup, office setup or business record creation", async () => {
      const health = await request("/api/health", "GET", undefined, null);
      assert.equal(health.status, 200); assert.equal(health.data.ok, true);
      owner = session(await request("/api/setup", "POST", {token: setupToken, officeName: "دفتر آزمایشی امضای سازنده", name: "مدیر آزمون", login: "integrity-owner", password}, null));
      const client = await request("/api/clients", "POST", {name: "کارفرمای محفوظ آزمون", type: "PERSON"});
      assert.equal(client.status, 201, JSON.stringify(client.data));
      await safeFallback();
    });
    restore();
    await check("Restoring original signed About recovers verified assets without restarting", validServing);

    for (const relative of expectedFiles) {
      await check("Tampering " + relative + " affects only About and leaves all office data intact", async () => {
        restore(); fs.appendFileSync(path.join(app, relative), "\n" + marker);
        await safeFallback(); restore(); await validServing();
      });
      await check("Missing " + relative + " fails safely and recovers without restarting", async () => {
        restore(); fs.unlinkSync(path.join(app, relative));
        await safeFallback(); restore(); await validServing();
      });
    }
    for (const [name, mutate] of [
      ["Missing signed manifest", () => fs.unlinkSync(path.join(app, integrity.MANIFEST_FILE))],
      ["Malformed signed manifest", () => fs.writeFileSync(path.join(app, integrity.MANIFEST_FILE), '{"broken":')],
      ["A manifest altered without the author key", () => {
        const envelope = JSON.parse(manifest.toString("utf8")); envelope.unsignedExtra = marker;
        // An unrelated signature/structure cannot replace the signed envelope.
        fs.writeFileSync(path.join(app, integrity.MANIFEST_FILE), JSON.stringify({version: 1, signature: "A".repeat(88), payload: envelope}));
      }]
    ]) await check(name + " preserves login, application and office data", async () => {
      restore(); mutate(); await safeFallback(); restore(); await validServing();
    });

    const forged = crypto.generateKeyPairSync("ed25519");
    await check("A self-signed replacement using a different Ed25519 key is rejected", async () => {
      restore();
      assert.throws(() => integrity.createManifest(app, forged.privateKey), /does not belong/);
      const payload = Buffer.from(JSON.parse(manifest.toString("utf8")).payload, "base64");
      const envelope = {version: 1, payload: payload.toString("base64"), signature: crypto.sign(null, payload, forged.privateKey).toString("base64")};
      fs.writeFileSync(path.join(app, integrity.MANIFEST_FILE), JSON.stringify(envelope));
      await safeFallback(); restore(); await validServing();
    });
    await check("Public static routes never expose signing manifests, verifier source or author tools", async () => {
      const before = snapshot();
      for (const route of ["/about.signature.json", "/about-integrity.cjs", "/tools/about-author.cjs", "/about-public-key.pem", "/about-private-key.pem", "/keys/about-private-key.pem"]) {
        const response = await request(route, "GET", undefined, null);
        assert.equal(response.status, 404, route);
        assert.equal(response.bytes.includes(manifest), false);
        assert.doesNotMatch(response.bytes.toString("utf8"), /BEGIN (?:ENCRYPTED )?PRIVATE KEY/);
      }
      assert.equal(snapshot(), before);
    });
    await check("Author verification command validates the shipped About without a private key", () => {
      const before = fs.readFileSync(path.join(app, integrity.MANIFEST_FILE)), result = cli(["verify"]);
      assert.equal(result.status, 0, (result.stderr || "") + (result.stdout || "") + (result.error?.message || ""));
      assert.deepEqual(fs.readFileSync(path.join(app, integrity.MANIFEST_FILE)), before);
    });
    await check("Signing with an unrelated private key fails without replacing the valid manifest", () => {
      const keys = path.join(scratch, "synthetic-keys"); fs.mkdirSync(keys);
      const keyFile = path.join(keys, "wrong-private-key.pem"), secretFile = path.join(keys, "passphrase.txt");
      const secret = crypto.randomBytes(32).toString("base64url");
      fs.writeFileSync(keyFile, forged.privateKey.export({format: "pem", type: "pkcs8", cipher: "aes-256-cbc", passphrase: secret}), {mode: 0o600});
      fs.writeFileSync(secretFile, secret, {mode: 0o600});
      const before = fs.readFileSync(path.join(app, integrity.MANIFEST_FILE));
      const result = cli(["sign", "--key", keyFile, "--passphrase-file", secretFile]);
      assert.equal(result.error, undefined, result.error?.message);
      assert.notEqual(result.status, 0, "Unrelated signing key was accepted");
      assert.deepEqual(fs.readFileSync(path.join(app, integrity.MANIFEST_FILE)), before);
      assert.equal(integrity.verifyAbout(app).valid, true);
      assert.equal((result.stdout || "").includes(secret), false); assert.equal((result.stderr || "").includes(secret), false);
    });
    await check("A verification failure produces a nonzero author command result without modifying files", () => {
      fs.appendFileSync(path.join(app, expectedFiles[0]), "\n// " + marker);
      const before = fs.readFileSync(path.join(app, integrity.MANIFEST_FILE)), result = cli(["verify"]);
      assert.equal(result.error, undefined, result.error?.message); assert.notEqual(result.status, 0);
      assert.deepEqual(fs.readFileSync(path.join(app, integrity.MANIFEST_FILE)), before);
      restore();
    });
    await check("Final restoration serves original About while all original office records remain available", async () => {
      const before = snapshot(); await validServing(); await normalApplicationUnchanged(before);
    });
    report.passed = true;
  } catch (error) {
    report.passed = false; report.failure = {message: error.message, stack: error.stack, stderr};
    console.error(error.stack); process.exitCode = 1;
  } finally {
    if (child && child.exitCode === null) await new Promise(resolve => { child.once("exit", resolve); child.kill("SIGTERM"); });
    report.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.join(root, "verification"), {recursive: true});
    fs.writeFileSync(path.join(root, "verification/about-integrity.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({passed: report.passed, checks: report.checks.length, failure: report.failure}, null, 2));
  }
})();
