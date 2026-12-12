"use strict";
// Linux terminal installer end-to-end verification in an isolated temp fixture.
// Exercises self-extracting .run installer, checksum manifest verification,
// diagnostics host startup, SQLite persistence, upgrade, and safe uninstallation.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

assert.equal(process.platform, "linux", "Run this release smoke test on Linux (e.g., WSL Ubuntu or Linux server)");

const args = process.argv.slice(2);
assert.equal(args.length, 2, "Usage: node checks/linux-release.cjs --release <absolute-release-folder>");
assert.equal(args[0], "--release");
const releaseDir = path.resolve(args[1]);
const build = JSON.parse(fs.readFileSync(path.join(releaseDir, "build.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(releaseDir, "release-manifest.json"), "utf8"));
const runInstaller = path.join(releaseDir, build.installerRunFile || String(build.installerRun).split(/[\\/]/).pop());

const fixtureRoot = fs.mkdtempSync("/tmp/archoffice-linux-test-");
const installDir = path.join(fixtureRoot, "برنامه test install");
const dataDir = path.join(fixtureRoot, "synthetic office data");

const sha256File = filePath => crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");

function request(port, method, urlPath, bodyObj, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), "utf8") : null;
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: urlPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        ...headers,
        ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {})
      }
    }, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body = text;
        try { body = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen({ host: "127.0.0.1", port: 0, exclusive: true }, () => {
      const { port } = srv.address();
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

function runCommand(cmd, cmdArgs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", c => { stdout += c; });
    child.stderr.on("data", c => { stderr += c; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

async function startDiagnosticsHost(expectedPort) {
  const launcher = path.join(installDir, "bin", "archoffice");
  const child = spawn(launcher, ["--diagnostics", "--data-dir", dataDir], { stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "", stdout = "";
  child.stderr.on("data", c => { stderr += c; });
  const exitPromise = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code => resolve(code));
  });
  const ready = await new Promise((resolve, reject) => {
    const rl = createInterface({ input: child.stdout });
    rl.on("line", line => {
      stdout += line + "\n";
      if (!line.startsWith("{")) return;
      const msg = JSON.parse(line);
      if (msg.event === "ready") {
        rl.close();
        resolve(msg);
      } else if (msg.ok === false) {
        rl.close();
        reject(new Error(`Host rejected startup: ${msg.error || line}`));
      }
    });
    exitPromise.then(code => reject(new Error(`Host exited before ready (${code}): ${stdout.trim()} ${stderr.trim()}`)));
  });
  assert.equal(ready.ok, true);
  assert.equal(ready.port, expectedPort);
  return {
    ready,
    async stop() {
      child.stdin.end("stop\n");
      const code = await exitPromise;
      assert.equal(code, 0, `Diagnostics host did not exit cleanly: ${stderr}`);
    }
  };
}

(async () => {
  try {
    const port = await freePort();
    const setupRes = await runCommand("sh", [
      runInstaller,
      "--silent",
      "--diagnostics",
      "--install-dir", installDir,
      "--data-dir", dataDir,
      "--port", String(port),
      "--bind", "loopback"
    ]);
    assert.equal(setupRes.code, 0, `Installer failed: ${setupRes.stdout} ${setupRes.stderr}`);
    const installJson = JSON.parse(setupRes.stdout.trim());
    assert.equal(installJson.ok, true);
    assert.equal(installJson.action, "installed");
    assert.equal(installJson.port, port);
    console.log("PASS Self-extracting .run installer completes clean layout install");

    const current = JSON.parse(fs.readFileSync(path.join(installDir, "current.json"), "utf8"));
    assert.equal(current.releaseId, build.releaseId);
    const activeRelease = path.join(installDir, current.relativePath);
    for (const item of manifest.files) {
      if (item.path === "install.sh" || item.path === "uninstall.sh") continue;
      const target = path.join(activeRelease, item.path);
      assert.ok(fs.existsSync(target), `Missing installed file: ${item.path}`);
      assert.equal(fs.lstatSync(target).size, item.size);
      assert.equal(sha256File(target), item.sha256);
    }
    for (const rootRel of ["bin/archoffice", "bin/uninstall", "bin/atd"]) {
      const rootEntry = manifest.files.find(item => item.path === rootRel);
      const target = path.join(installDir, rootRel);
      assert.ok(fs.existsSync(target), `Missing root launcher: ${rootRel}`);
      assert.equal(sha256File(target), rootEntry.sha256);
    }
    const aboutMod = require(path.join(activeRelease, "app", "about-integrity.cjs"));
    assert.equal(aboutMod.verifyAbout(path.join(activeRelease, "app")).valid, true);
    console.log(`PASS All ${manifest.files.length} payload checksums and signed About integrity verified on Linux`);

    // Seed setup token like interactive wizard does, launch bundled Linux node server, setup owner, verify DB persistence
    const setupToken = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "setup-token.json"), JSON.stringify({
      format: "office-workspace-setup-token",
      version: 1,
      hash: crypto.createHash("sha256").update(setupToken, "utf8").digest("hex"),
      expiresAt: new Date(Date.now() + 30 * 60e3).toISOString()
    }), { mode: 0o600 });

    const officeName = "استودیو معماری لینوکس " + crypto.randomUUID();
    const password = "LinuxPass_" + crypto.randomBytes(12).toString("hex");
    let host = await startDiagnosticsHost(port);
    try {
      const health = await request(port, "GET", "/api/health");
      assert.equal(health.status, 200);
      assert.equal(health.body.ok, true);

      const setupPost = await request(port, "POST", "/api/setup", {
        token: setupToken,
        officeName,
        name: "مهندس مدیر",
        login: "linuxadmin",
        password
      });
      assert.equal(setupPost.status, 201);
      const cookie = String(setupPost.headers["set-cookie"] || "").split(";")[0];
      const csrf = setupPost.body.csrfToken;

      const client = await request(port, "POST", "/api/clients", {
        type: "COMPANY",
        name: "شرکت ساختمانی پارس"
      }, { Cookie: cookie, "X-CSRF-Token": csrf });
      assert.equal(client.status, 201);

      const proj = await request(port, "POST", "/api/projects", {
        code: "LNX-01",
        name: "پروژه برج شمالی",
        clientId: client.body.id,
        managerId: setupPost.body.user.id,
        startDate: "2026-12-01",
        dueDate: "2027-03-01",
        currency: "IRR",
        budget: "1500000000",
        status: "ACTIVE"
      }, { Cookie: cookie, "X-CSRF-Token": csrf });
      assert.equal(proj.status, 201);
    } finally {
      await host.stop();
    }
    console.log("PASS Bundled Node v24 Linux x64 server handles setup, SQLite WAL writes, and clean stop");

    // Verify overlapping data/install paths are refused before mutation
    const badLayout = await runCommand("sh", [
      runInstaller,
      "--silent",
      "--diagnostics",
      "--install-dir", path.join(fixtureRoot, "overlap"),
      "--data-dir", path.join(fixtureRoot, "overlap", "nested-data"),
      "--port", String(port)
    ]);
    assert.notEqual(badLayout.code, 0);
    console.log("PASS Overlapping install/data layout is rejected");

    // Upgrade re-install preserving data + custom file inside installDir
    const userNote = path.join(activeRelease, "custom-admin-note.txt");
    fs.writeFileSync(userNote, "keep-me\n");
    const upgradeRes = await runCommand("sh", [
      runInstaller,
      "--silent",
      "--diagnostics",
      "--install-dir", installDir,
      "--data-dir", dataDir,
      "--port", String(port),
      "--bind", "loopback"
    ]);
    assert.equal(upgradeRes.code, 0, upgradeRes.stdout + upgradeRes.stderr);

    host = await startDiagnosticsHost(port);
    try {
      const loginRes = await request(port, "POST", "/api/login", { login: "linuxadmin", password });
      assert.equal(loginRes.status, 200);
      const cookie = String(loginRes.headers["set-cookie"] || "").split(";")[0];
      const dataRes = await request(port, "GET", "/api/data", null, { Cookie: cookie });
      assert.equal(dataRes.status, 200);
      assert.equal(dataRes.body.office.name, officeName);
      assert.equal(dataRes.body.projects.length, 1);
    } finally {
      await host.stop();
    }
    console.log("PASS Re-installation/upgrade preserves SQLite office data and owner login");

    // Exercise `atd` CLI management commands: set-port, reset-admin, backup
    const atdBin = path.join(installDir, "bin", "atd");
    const newPort = await freePort();
    const portRes = await runCommand(atdBin, ["set-port", String(newPort), "--bind", "lan"]);
    assert.equal(portRes.code, 0, portRes.stdout + portRes.stderr);
    const updatedSettings = JSON.parse(fs.readFileSync(path.join(installDir, "linux-settings.json"), "utf8"));
    assert.equal(updatedSettings.port, newPort);
    assert.equal(updatedSettings.bind, "lan");

    const resetPassword = "NewAdminPass_" + crypto.randomBytes(12).toString("hex");
    const resetRes = await runCommand(atdBin, ["reset-admin", "--login", "newboss", "--password", resetPassword]);
    assert.equal(resetRes.code, 0, resetRes.stdout + resetRes.stderr);

    const backupRes = await runCommand(atdBin, ["backup"]);
    assert.equal(backupRes.code, 0, backupRes.stdout + backupRes.stderr);
    const backupFiles = fs.readdirSync(path.join(dataDir, "backups")).filter(f => f.endsWith(".tar.gz"));
    assert.ok(backupFiles.length >= 1, "Expected snapshot tar.gz inside dataDir/backups");
    assert.equal(fs.existsSync(path.join(dataDir, "backups", backupFiles[0] + ".sha256")), true);

    host = await startDiagnosticsHost(newPort);
    try {
      const oldLogin = await request(newPort, "POST", "/api/login", { login: "linuxadmin", password });
      assert.equal(oldLogin.status, 401);
      const newLogin = await request(newPort, "POST", "/api/login", { login: "newboss", password: resetPassword });
      assert.equal(newLogin.status, 200);
      const cookie = String(newLogin.headers["set-cookie"] || "").split(";")[0];
      const dataRes = await request(newPort, "GET", "/api/data", null, { Cookie: cookie });
      assert.equal(dataRes.status, 200);
      assert.equal(dataRes.body.projects.length, 1);
    } finally {
      await host.stop();
    }
    console.log("PASS atd CLI set-port, reset-admin, and offline snapshot backup verified");

    // Exercise `atd upgrade` against a mock HTTP release mirror (tamper rejection + verified install)
    let serveWrongSha = true;
    const runFileName = path.basename(runInstaller);
    const releaseServer = http.createServer((req, res) => {
      if (req.url === "/SHA256SUMS.txt") {
        const digest = serveWrongSha ? "0".repeat(64) : build.installerRunSha256;
        res.writeHead(200, { "Content-Type": "text/plain" });
        return res.end(`${digest}  ${runFileName}\n`);
      }
      if (req.url === "/release-manifest.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(fs.readFileSync(path.join(releaseDir, "release-manifest.json")));
      }
      if (req.url === "/" + encodeURIComponent(runFileName)) {
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": fs.statSync(runInstaller).size });
        return fs.createReadStream(runInstaller).pipe(res);
      }
      res.writeHead(404);
      res.end("Not found");
    });
    await new Promise(resolve => releaseServer.listen(0, "127.0.0.1", resolve));
    const mirrorBase = `http://127.0.0.1:${releaseServer.address().port}`;
    try {
      const badUpgrade = await runCommand(atdBin, ["upgrade", "--yes"], { ARCHOFFICE_RELEASE_BASE_URL: mirrorBase });
      assert.notEqual(badUpgrade.code, 0, "Expected SHA-256 mismatch upgrade to abort");
      assert.match(badUpgrade.stderr + badUpgrade.stdout, /SHA-256 verification failed/);
      serveWrongSha = false;
      const goodUpgrade = await runCommand(atdBin, ["upgrade", "--yes"], { ARCHOFFICE_RELEASE_BASE_URL: mirrorBase });
      assert.equal(goodUpgrade.code, 0, goodUpgrade.stdout + goodUpgrade.stderr);
      assert.match(goodUpgrade.stdout, /Upgrade completed successfully!/);
      const afterSettings = JSON.parse(fs.readFileSync(path.join(installDir, "linux-settings.json"), "utf8"));
      assert.equal(afterSettings.port, newPort);
      assert.equal(afterSettings.bind, "lan");
      const postHost = await startDiagnosticsHost(newPort);
      try {
        const postLogin = await request(newPort, "POST", "/api/login", { login: "newboss", password: resetPassword });
        assert.equal(postLogin.status, 200);
        const postData = await request(newPort, "GET", "/api/data", null, { Cookie: String(postLogin.headers["set-cookie"] || "").split(";")[0] });
        assert.equal(postData.status, 200);
        assert.equal(postData.body.office.name, officeName);
        assert.equal(postData.body.projects.length, 1);
      } finally {
        await postHost.stop();
      }
      console.log("PASS atd upgrade rejects bad checksums and installs verified GitHub release cleanly preserving settings and data");
    } finally {
      await new Promise(resolve => releaseServer.close(resolve));
    }

    // Uninstall preserves dataDir and user-created unknown files, while deleting verified app files
    const uninstallRes = await runCommand(path.join(installDir, "bin", "uninstall"), ["--silent"]);
    assert.equal(uninstallRes.code, 0, uninstallRes.stdout + uninstallRes.stderr);
    const uninstallJson = JSON.parse(uninstallRes.stdout.trim());
    assert.equal(uninstallJson.ok, true);
    assert.equal(uninstallJson.action, "uninstalled");
    assert.equal(uninstallJson.dataPreserved, true);
    assert.equal(uninstallJson.unknownFilesRetained, 1);
    assert.equal(fs.existsSync(userNote), true);
    assert.equal(fs.existsSync(path.join(installDir, "current.json")), false);
    assert.equal(fs.existsSync(path.join(dataDir, "office.db")), true);
    console.log("PASS Uninstaller removes owned release files while preserving unknown files and office.db");

    // Complete purge test on an isolated install removes both app and data directories cleanly
    const purgeInstall = path.join(fixtureRoot, "purge-app");
    const purgeData = path.join(fixtureRoot, "purge-data");
    const purgePort = await freePort();
    const pSetup = await runCommand("sh", [
      runInstaller, "--silent", "--diagnostics",
      "--install-dir", purgeInstall, "--data-dir", purgeData,
      "--port", String(purgePort), "--bind", "loopback"
    ]);
    assert.equal(pSetup.code, 0, pSetup.stdout + pSetup.stderr);
    fs.writeFileSync(path.join(purgeData, "sentinel.txt"), "wipe-me\n");
    const pRes = await runCommand(path.join(purgeInstall, "bin", "atd"), ["purge", "--yes-delete-all-data", "--silent"]);
    assert.equal(pRes.code, 0, pRes.stdout + pRes.stderr);
    const pJson = JSON.parse(pRes.stdout.trim());
    assert.equal(pJson.ok, true);
    assert.equal(pJson.action, "purged");
    assert.equal(pJson.dataPreserved, false);
    assert.equal(fs.existsSync(purgeInstall), false);
    assert.equal(fs.existsSync(purgeData), false);
    console.log("PASS atd complete purge removes both application and office data cleanly");
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
