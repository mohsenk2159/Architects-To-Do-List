"use strict";
// Interactive Linux server console & CLI admin actions invoked via `atd` (or `archoffice menu`).
// Designed exclusively for headless Linux server terminal operations.
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { createTarGz } = require("./tar.cjs");

const DEFAULT_GITHUB_REPO = "mohsenk2159/Architects-To-Do-List";
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TAG_PATTERN = /^[A-Za-z0-9._-]+$/;
const ASSET_RUN_PATTERN = /^(Architects-To-Do-List-Setup-[A-Za-z0-9._-]+\.run)$/;
const MAX_UPGRADE_BYTES = 300 * 1024 * 1024;

const LOGIN_PATTERN = /^[a-zA-Z0-9._-]{3,100}$/;
const PASSWORD_PATTERN = /^[\x21-\x7e]{10,256}$/;

function scryptAsync(value, salt, length) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(value, salt, length, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

async function hashPassword(password) {
  assert.ok(PASSWORD_PATTERN.test(password), "Password must be 10 to 256 non-space ASCII characters.");
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function ensureRootIfSystemd(state) {
  if (state.useSystemd && typeof process.getuid === "function" && process.getuid() !== 0) {
    throw new Error("Root privileges are required for this action. Run: sudo atd");
  }
}

function isServiceActive(installDir, state, h) {
  if (state.useSystemd && h.systemdBooted()) {
    const res = h.runCommand("systemctl", ["is-active", "--quiet", h.SERVICE_NAME]);
    return { running: res.status === 0, mode: "systemd", pid: null };
  }
  const pidFile = path.join(state.dataDir, "server.pid");
  try {
    if (fs.existsSync(pidFile)) {
      const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0) {
        process.kill(pid, 0);
        return { running: true, mode: "detached", pid };
      }
    }
  } catch {}
  return { running: false, mode: state.useSystemd ? "systemd" : "detached", pid: null };
}

function ensureDataOwnership(state, settings, h) {
  if (state.useSystemd && h.isRootUser() && settings.serviceUser) {
    h.runCommand("chown", ["-R", `${settings.serviceUser}:${settings.serviceUser}`, state.dataDir]);
    h.runCommand("chmod", ["700", state.dataDir]);
  }
}

function syncSetupStatusDisk(dataDir, db) {
  const payload = JSON.stringify({
    format: "office-workspace-setup-status",
    version: 1,
    ownerExists: Array.isArray(db.employees) && db.employees.some(e => e.role === "OWNER" && !!e.passwordHash) || !!db.security?.setupCompletedAt,
    setupCompletedAt: db.security?.setupCompletedAt || null,
    setupToken: db.security?.setupToken || null
  });
  const tmp = path.join(dataDir, "setup-status.json.tmp");
  fs.writeFileSync(tmp, payload, { mode: 0o600 });
  fs.renameSync(tmp, path.join(dataDir, "setup-status.json"));
}

function createBackupArchiveList(dataDir) {
  const list = [];
  for (const name of ["office.db", "setup-status.json"]) {
    const full = path.join(dataDir, name);
    if (fs.existsSync(full) && fs.lstatSync(full).isFile()) {
      list.push({ path: name, bytes: fs.readFileSync(full), mode: 0o600 });
    }
  }
  const filesDir = path.join(dataDir, "files");
  if (fs.existsSync(filesDir)) {
    for (const name of fs.readdirSync(filesDir)) {
      const full = path.join(filesDir, name);
      if (fs.lstatSync(full).isFile()) {
        list.push({ path: `files/${name}`, bytes: fs.readFileSync(full), mode: 0o600 });
      }
    }
  }
  return list;
}

function inspectSummary(ctx) {
  const { installDir, state, settings, pointer, h } = ctx;
  const svc = isServiceActive(installDir, state, h);
  let dbSize = 0;
  let filesCount = 0;
  let backupsCount = 0;
  let freeBytes = null;
  let ownerSummary = "(Run with sudo for DB details)";
  let accessDenied = false;

  try {
    fs.accessSync(state.dataDir, fs.constants.R_OK);
    const dbPath = path.join(state.dataDir, "office.db");
    if (fs.existsSync(dbPath)) dbSize = fs.statSync(dbPath).size;
    const filesDir = path.join(state.dataDir, "files");
    if (fs.existsSync(filesDir)) filesCount = fs.readdirSync(filesDir).length;
    const backupsDir = path.join(state.dataDir, "backups");
    if (fs.existsSync(backupsDir)) backupsCount = fs.readdirSync(backupsDir).filter(f => f.endsWith(".tar.gz") || f.endsWith(".enc") || f.endsWith(".bak") || f.endsWith(".json")).length;
    const st = fs.statfsSync(state.dataDir, { bigint: true });
    freeBytes = Number(st.bavail * st.bsize);

    const tokenState = h.readSetupTokenState(state.dataDir);
    if (tokenState.ownerExists) {
      const storage = require(path.join(ctx.releaseDir, "app", "storage.cjs"));
      const snap = storage.readSnapshot(state.dataDir);
      const owner = snap?.employees?.find(e => e.role === "OWNER" && e.active) || snap?.employees?.find(e => e.role === "OWNER");
      ownerSummary = owner ? `${owner.login} (${owner.name})` : "Configured";
    } else if (tokenState.hasActiveToken) {
      const mins = Math.max(1, Math.ceil((tokenState.expiresAt.getTime() - Date.now()) / 60000));
      ownerSummary = `PENDING SETUP (token valid ~${mins} min)`;
    } else {
      ownerSummary = "PENDING SETUP (no active token)";
    }
  } catch (err) {
    if (err.code === "EACCES" || err.code === "EPERM") accessDenied = true;
    else ownerSummary = `Error reading DB (${err.message})`;
  }

  return { svc, dbSize, filesCount, backupsCount, freeBytes, ownerSummary, accessDenied, pointer, settings };
}

function renderBanner(ctx, summary) {
  const { installDir, state, settings, pointer } = ctx;
  const svcBadge = summary.svc.running
    ? `ACTIVE (${summary.svc.mode}${summary.svc.pid ? `, PID ${summary.svc.pid}` : ""})`
    : `STOPPED (${summary.svc.mode})`;
  const origins = settings.publicOrigins?.length ? settings.publicOrigins.join(", ") : "(none)";

  console.log("");
  console.log("========================================================================");
  console.log("  Architect's To-Do List (ArchOffice) -- Linux Server Console (atd)");
  console.log("========================================================================");
  console.log(`  Service     : ${svcBadge}  |  Version: ${pointer.version}`);
  console.log(`  Network     : Port ${settings.port}  |  Bind: ${settings.bind} (${settings.bind === "lan" ? "0.0.0.0" : "127.0.0.1"})`);
  console.log(`  Proxy       : Origins: ${origins}  |  Trust Proxy: ${settings.trustProxy ? "Yes" : "No"}`);
  console.log(`  Install Dir : ${installDir}`);
  console.log(`  Data Dir    : ${state.dataDir}`);
  if (!summary.accessDenied) {
    console.log(`  Storage     : office.db ${formatBytes(summary.dbSize)} | Files: ${summary.filesCount} | Backups: ${summary.backupsCount}${summary.freeBytes !== null ? ` | Free: ${formatBytes(summary.freeBytes)}` : ""}`);
  }
  console.log(`  Owner/Setup : ${summary.ownerSummary}`);
  console.log("========================================================================");
}

async function waitForWriterUnlock(dataDir, timeoutMs = 8000) {
  const lockPath = path.join(dataDir, "writer.lock");
  const deadline = Date.now() + timeoutMs;
  while (fs.existsSync(lockPath) && Date.now() < deadline) {
    let alive = false;
    try {
      const pid = Number(fs.readFileSync(lockPath, "utf8").trim());
      if (Number.isSafeInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); alive = true; } catch (err) { if (err.code === "EPERM") alive = true; }
      }
    } catch {}
    if (!alive) {
      try { fs.unlinkSync(lockPath); } catch {}
      return;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  if (fs.existsSync(lockPath)) {
    throw new Error("Server write lock is still held; stop the service completely before continuing.");
  }
}

async function runMenu(ctx) {
  if (!process.stdin.isTTY) {
    throw new Error("Interactive menu requires a TTY terminal. Run `atd status` or another CLI subcommand instead.");
  }

  while (true) {
    const loopRl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const askLine = p => ctx.h.askQuestion(loopRl, p);
    const askHidden = p => {
      loopRl.close();
      return ctx.h.askSecret(p);
    };

    try {
      const summary = inspectSummary(ctx);
      renderBanner(ctx, summary);
      console.log("  [1] Start / Stop / Restart service");
      console.log("  [2] Reconfigure port, LAN access & reverse proxy");
      console.log("  [3] Reset Owner (admin) username & password");
      console.log("  [4] Initial office setup / reissue 30-min Setup Token");
      console.log("  [5] View reachable URLs, SSH tunnel & recent logs");
      console.log("  [6] Create backup snapshot & view storage info");
      console.log("  [7] Firewall (UFW) & Nginx HTTPS config snippets");
      console.log("  [8] Upgrade from GitHub (preserve office data & settings)");
      console.log("  [9] Uninstall application (preserve data) / COMPLETE PURGE");
      console.log("  [0] Exit");
      console.log("------------------------------------------------------------------------");

      const choice = await askLine("Select option [0-9]: ");
      if (choice === "0" || choice.toLowerCase() === "q" || choice.toLowerCase() === "exit") {
        loopRl.close();
        return;
      }

      try {
        if (choice === "1") {
          const action = await askLine("  [1] Start   [2] Stop   [3] Restart   [Enter] Cancel: ");
          if (action === "1") await startService(ctx);
          else if (action === "2") await stopService(ctx);
          else if (action === "3") await restartService(ctx);
        } else if (choice === "2") {
          await reconfigureNetwork(ctx, askLine);
        } else if (choice === "3") {
          await resetAdminOffline(ctx, askLine, askHidden);
        } else if (choice === "4") {
          await handleInitialSetupMenu(ctx, askLine, askHidden);
        } else if (choice === "5") {
          showUrlsAndLogs(ctx);
        } else if (choice === "6") {
          await createSnapshotBackup(ctx);
        } else if (choice === "7") {
          showNetworkRecipes(ctx);
        } else if (choice === "8") {
          await upgradeFromGitHub(ctx, askLine);
        } else if (choice === "9") {
          const removeMode = await askLine("  [1] Uninstall app ONLY (keep database/files)   [2] COMPLETE PURGE (delete ALL data)   [Enter] Cancel: ");
          if (removeMode === "1") {
            const ok = (await askLine(`Uninstall app from ${ctx.installDir} while keeping ${ctx.state.dataDir}? [y/N]: `)).toLowerCase();
            if (ok === "y" || ok === "yes") {
              loopRl.close();
              await ctx.h.performUninstall(ctx.installDir, [], { skipPrompt: true });
              return;
            }
          } else if (removeMode === "2") {
            const purged = await performPurgeAll(ctx, askLine, false, false);
            if (purged) {
              loopRl.close();
              return;
            }
          }
        }
      } catch (err) {
        console.error(`\n[Error] ${err.message}`);
      }

      try {
        const afterRl = readline.createInterface({ input: process.stdin, output: process.stdout });
        await ctx.h.askQuestion(afterRl, "\nPress Enter to return to menu...");
        afterRl.close();
      } catch {}
    } finally {
      try { loopRl.close(); } catch {}
    }
  }
}

async function startService(ctx) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);
  if (state.useSystemd && h.systemdBooted()) {
    const res = h.runCommand("systemctl", ["start", h.SERVICE_NAME]);
    assert.equal(res.status, 0, res.stderr || "systemctl start failed");
  } else {
    await h.startDetachedService(installDir, state.dataDir, settings);
  }
  const ok = await h.waitForHealth(settings.port, 10000);
  console.log(ok ? `Service started and healthy on port ${settings.port}.` : "Service start requested; check logs if not ready.");
}

async function stopService(ctx) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);
  const stopped = await h.stopRunningInstance(installDir, state.dataDir, settings);
  console.log(stopped ? "Service stopped cleanly." : "Service was already stopped.");
}

async function restartService(ctx) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);
  if (state.useSystemd && h.systemdBooted()) {
    const res = h.runCommand("systemctl", ["restart", h.SERVICE_NAME]);
    assert.equal(res.status, 0, res.stderr || "systemctl restart failed");
  } else {
    await h.stopRunningInstance(installDir, state.dataDir, settings);
    await h.startDetachedService(installDir, state.dataDir, settings);
  }
  const ok = await h.waitForHealth(settings.port, 10000);
  console.log(ok ? `Service restarted and healthy on port ${settings.port}.` : "Service restart requested; check logs.");
}

async function reconfigureNetwork(ctx, ask, cliOverrides = null) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);

  let nextPort = cliOverrides?.port ?? settings.port;
  let nextBind = cliOverrides?.bind ?? settings.bind;
  let nextOrigins = cliOverrides?.publicOrigins ?? [...(settings.publicOrigins || [])];
  let nextTrustProxy = cliOverrides?.trustProxy ?? !!settings.trustProxy;

  if (!cliOverrides) {
    const portStr = await ask(`New server port (1024-65535) [${nextPort}]: `);
    if (portStr) {
      const n = Number(portStr);
      if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error("Port must be an integer between 1024 and 65535.");
      nextPort = n;
    }
    const lanAns = (await ask(`Allow direct LAN / server IP access (0.0.0.0)? [${nextBind === "lan" ? "Y/n" : "y/N"}]: `)).toLowerCase();
    if (lanAns === "y" || lanAns === "yes") nextBind = "lan";
    else if (lanAns === "n" || lanAns === "no") nextBind = "loopback";

    const origPrompt = `Public reverse-proxy origins (comma-separated, '-' to clear)${nextOrigins.length ? ` [${nextOrigins.join(",")}]` : ""}: `;
    const origAns = await ask(origPrompt);
    if (origAns === "-") {
      nextOrigins = [];
      nextTrustProxy = false;
    } else if (origAns) {
      nextOrigins = h.normalizePublicOrigins(origAns);
      if (nextOrigins.some(o => o.startsWith("https://"))) {
        const tp = (await ask(`Trust forwarded HTTPS headers from local Nginx/Caddy? [${nextTrustProxy ? "Y/n" : "y/N"}]: `)).toLowerCase();
        nextTrustProxy = tp === "n" || tp === "no" ? false : tp === "y" || tp === "yes" ? true : nextTrustProxy || true;
      }
    }
  }

  const wasActive = isServiceActive(installDir, state, h).running;
  const previousSettings = { ...settings };
  if (wasActive) await h.stopRunningInstance(installDir, state.dataDir, settings);

  try {
    await h.checkPortAvailable(nextPort, nextBind);
    const updated = {
      ...settings,
      format: h.SETTINGS_FORMAT,
      version: 1,
      port: nextPort,
      bind: nextBind,
      publicOrigins: nextOrigins,
      trustProxy: nextTrustProxy
    };
    h.atomicJson(path.join(installDir, "linux-settings.json"), updated, 0o644);
    const envFile = settings.envFile || (state.useSystemd ? h.SYSTEM_ENV_FILE : path.join(installDir, "service.env"));
    const envBytes = Buffer.from(h.formatEnvFile(updated, installDir, state.dataDir), "utf8");
    if (state.useSystemd) {
      h.atomicWrite(envFile, envBytes, 0o640);
      h.runCommand("chown", [`root:${updated.serviceUser || "archoffice"}`, envFile]);
    } else {
      h.atomicWrite(envFile, envBytes, 0o600);
    }
    Object.assign(ctx.settings, updated);
    if (wasActive) await startService(ctx);
    else console.log(`Updated settings cleanly (Port: ${nextPort}, Bind: ${nextBind}). Start the service to apply.`);
  } catch (err) {
    Object.assign(ctx.settings, previousSettings);
    if (wasActive) {
      try { await startService(ctx); } catch {}
    }
    throw err;
  }
}

async function resetAdminOffline(ctx, ask, askSecret, options = {}) {
  const { installDir, state, settings, releaseDir, h } = ctx;
  ensureRootIfSystemd(state);
  const wasActive = isServiceActive(installDir, state, h).running;
  if (wasActive) {
    console.log("Stopping running server safely before editing office.db...");
    await h.stopRunningInstance(installDir, state.dataDir, settings);
  }
  await waitForWriterUnlock(state.dataDir);

  try {
    const storage = require(path.join(releaseDir, "app", "storage.cjs"));
    let db = storage.readSnapshot(state.dataDir);
    assert.ok(db, "No initialized office database found yet. Complete initial setup first (Menu option [4]).");

    const owner = db.employees.find(e => e.role === "OWNER" && e.active) || db.employees.find(e => e.role === "OWNER");
    assert.ok(owner, "No OWNER account exists yet. Complete initial setup first (Menu option [4]).");

    console.log(`Current Owner : ${owner.name} (username: ${owner.login || "<none>"})`);
    let nextLogin = owner.login || "";
    if (options.login !== undefined) {
      assert.ok(LOGIN_PATTERN.test(options.login), "Username must be 3-100 ASCII chars [a-zA-Z0-9._-].");
      nextLogin = options.login.toLowerCase();
    } else {
      const loginAns = await ask(`New owner username [Enter to keep "${nextLogin}"]: `);
      if (loginAns) {
        assert.ok(LOGIN_PATTERN.test(loginAns), "Username must be 3-100 ASCII chars [a-zA-Z0-9._-].");
        nextLogin = loginAns.toLowerCase();
      }
    }
    assert.ok(!db.employees.some(e => e.id !== owner.id && e.login === nextLogin), `Username "${nextLogin}" is already used by another employee.`);

    let nextPassword = options.password;
    if (!nextPassword) {
      let pw1 = "";
      while (!PASSWORD_PATTERN.test(pw1)) {
        pw1 = await askSecret("New owner password (10-256 non-space ASCII chars): ");
        if (!PASSWORD_PATTERN.test(pw1)) console.log("Invalid password format (10-256 non-space ASCII chars).");
      }
      const pw2 = await askSecret("Confirm new owner password: ");
      assert.equal(pw1, pw2, "Passwords do not match.");
      nextPassword = pw1;
    }

    const passwordHash = await hashPassword(nextPassword);
    const changed = [];
    if (owner.login !== nextLogin) {
      owner.login = nextLogin;
      changed.push("login");
    }
    owner.passwordHash = passwordHash;
    owner.active = true;
    owner.version = (Number(owner.version) || 1) + 1;
    owner.updatedAt = new Date().toISOString();
    changed.push("passwordHash");

    db.security = db.security || {};
    db.security.users = db.security.users || {};
    const sec = db.security.users[owner.id] || { recoveryCodes: [], recoveryCodesGeneratedAt: null, credentialVersion: 0, temporaryReset: null };
    sec.temporaryReset = null;
    sec.credentialVersion = (Number(sec.credentialVersion) || 0) + 1;
    db.security.users[owner.id] = sec;

    db.audit = Array.isArray(db.audit) ? db.audit : [];
    db.audit.push({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      userId: owner.id,
      actor: "Linux Terminal Admin (atd)",
      action: "ADMIN_TERMINAL_RESET",
      collection: "employees",
      recordId: owner.id,
      changedFields: ["login", "password"],
      summary: "Reset Owner credentials from Linux server console (atd)"
    });

    storage.writeSnapshot(state.dataDir, db);
    syncSetupStatusDisk(state.dataDir, db);
    ensureDataOwnership(state, settings, h);
    console.log(`Owner credentials updated cleanly (username: ${owner.login}). All active sessions are invalidated.`);
  } finally {
    ensureDataOwnership(state, settings, h);
    if (wasActive) await startService(ctx);
  }
}

async function handleInitialSetupMenu(ctx, ask, askSecret) {
  const { installDir, state, settings, releaseDir, h } = ctx;
  ensureRootIfSystemd(state);
  const tokenState = h.readSetupTokenState(state.dataDir);
  if (tokenState.ownerExists) {
    console.log("Office setup is already completed. Use menu option [3] to reset the Owner username or password.");
    return;
  }

  console.log("");
  console.log("Initial Setup Options:");
  console.log("  1) Complete office & owner setup right now in terminal");
  console.log("  2) Issue a fresh 30-minute one-time Setup Token (invalidates any unused token)");
  console.log("  0) Back");
  const choice = await ask("Select [1/2/0]: ");
  if (choice !== "1" && choice !== "2") return;

  const freshToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 30 * 60e3);
  const hashHex = h.sha256Bytes(Buffer.from(freshToken, "utf8"));

  const wasActive = isServiceActive(installDir, state, h).running;
  if (wasActive) await h.stopRunningInstance(installDir, state.dataDir, settings);
  await waitForWriterUnlock(state.dataDir);

  let officeName = "", ownerName = "", login = "", password = "";
  if (choice === "1") {
    while (!officeName || officeName.length > 160) officeName = await ask("Office / Studio name: ");
    while (!ownerName || ownerName.length > 160) ownerName = await ask("Owner full name: ");
    while (!LOGIN_PATTERN.test(login)) login = await ask("Owner username (3-100 ASCII chars [a-zA-Z0-9._-]): ");
    while (!PASSWORD_PATTERN.test(password)) {
      password = await askSecret("Owner password (10-256 non-space ASCII chars): ");
      if (!PASSWORD_PATTERN.test(password)) console.log("Password must be 10-256 non-space ASCII characters.");
    }
  }

  try {
    const createStorage = require(path.join(releaseDir, "app", "storage.cjs"));
    const store = createStorage({ dataDir: state.dataDir });
    let db;
    try {
      db = store.load();
      if (db) {
        db.security = db.security || {};
        assert.ok(!db.security.setupCompletedAt && !db.employees.some(e => e.role === "OWNER" && e.passwordHash), "Setup is already completed.");
        db.security.setupToken = { hash: hashHex, expiresAt: expiresAt.toISOString() };
        store.commitSync(db);
        syncSetupStatusDisk(state.dataDir, db);
        const staleSeed = path.join(state.dataDir, "setup-token.json");
        if (fs.existsSync(staleSeed)) fs.unlinkSync(staleSeed);
      } else {
        h.atomicJson(path.join(state.dataDir, "setup-token.json"), {
          format: "office-workspace-setup-token",
          version: 1,
          hash: hashHex,
          expiresAt: expiresAt.toISOString()
        }, 0o600);
      }
    } finally {
      store.close();
    }
    ensureDataOwnership(state, settings, h);
  } catch (err) {
    ensureDataOwnership(state, settings, h);
    if (wasActive) await startService(ctx);
    throw err;
  }

  await startService(ctx);
  if (choice === "2") {
    console.log("");
    console.log("=================== Fresh One-Time Setup Token ==================");
    console.log(`  TOKEN   : ${freshToken}`);
    console.log(`  Expires : ${expiresAt.toISOString()} (valid for 30 minutes)`);
    console.log("=================================================================");
    return;
  }

  const res = await h.localHttpRequest(settings.port, "POST", "/api/setup", {
    token: freshToken,
    officeName,
    name: ownerName,
    login,
    password
  });
  if (res.status === 201) {
    console.log(`Office "${officeName}" and owner "${login}" created successfully!`);
  } else {
    throw new Error(`Setup HTTP ${res.status}: ${res.body?.error || JSON.stringify(res.body)}`);
  }
}

function showUrlsAndLogs(ctx) {
  const { state, settings, h } = ctx;
  console.log("");
  console.log("Reachable URLs:");
  console.log(`  Localhost : http://127.0.0.1:${settings.port}`);
  if (settings.bind === "lan") {
    for (const u of h.lanUrlsForPort(settings.port)) console.log(`  LAN / IP  : ${u}`);
  }
  for (const o of settings.publicOrigins || []) console.log(`  Public    : ${o}`);
  if (settings.bind === "loopback") {
    console.log(`  SSH Tunnel: ssh -N -L ${settings.port}:127.0.0.1:${settings.port} <user>@<server-ip>`);
  }
  console.log("");
  console.log("Recent Server Logs:");
  if (state.useSystemd && h.systemdBooted()) {
    cp.spawnSync("journalctl", ["-u", h.SERVICE_NAME, "-n", "40", "--no-pager"], { stdio: "inherit" });
  } else {
    const logFile = path.join(state.dataDir, "server.log");
    if (fs.existsSync(logFile)) console.log(fs.readFileSync(logFile, "utf8").split(/\r?\n/).slice(-40).join("\n"));
    else console.log("(No log file yet)");
  }
}

async function createSnapshotBackup(ctx) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);
  const wasActive = isServiceActive(installDir, state, h).running;
  if (wasActive) await h.stopRunningInstance(installDir, state.dataDir, settings);
  await waitForWriterUnlock(state.dataDir);

  let outFile, digest, entriesCount;
  try {
    const entries = createBackupArchiveList(state.dataDir);
    assert.ok(entries.length > 0, "No database or files found to back up yet.");
    const tarGz = createTarGz(entries);
    const backupsDir = path.join(state.dataDir, "backups");
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    outFile = path.join(backupsDir, `archoffice-snapshot-${stamp}.tar.gz`);
    h.atomicWrite(outFile, tarGz, 0o600);
    digest = h.sha256Bytes(tarGz);
    h.atomicWrite(`${outFile}.sha256`, Buffer.from(`${digest}  ${path.basename(outFile)}\n`, "utf8"), 0o600);
    entriesCount = entries.length;
    ensureDataOwnership(state, settings, h);
  } finally {
    if (wasActive) await startService(ctx);
  }
  console.log("");
  console.log("Snapshot backup saved cleanly:");
  console.log(`  File   : ${outFile}`);
  console.log(`  Items  : ${entriesCount}`);
  console.log(`  SHA256 : ${digest}`);
}

function showNetworkRecipes(ctx) {
  const { settings } = ctx;
  const domain = settings.publicOrigins?.[0] ? new URL(settings.publicOrigins[0]).hostname : "office.example.com";
  console.log("");
  console.log("--- Firewall (UFW) for Direct LAN/Server IP Access ---");
  console.log(`  sudo ufw allow ${settings.port}/tcp`);
  console.log("");
  console.log("--- Nginx Reverse Proxy (HTTPS + SSE Real-Time Chat) ---");
  console.log("server {");
  console.log("    listen 443 ssl http2;");
  console.log(`    server_name ${domain};`);
  console.log("    location / {");
  console.log(`        proxy_pass http://127.0.0.1:${settings.port};`);
  console.log("        proxy_http_version 1.1;");
  console.log("        proxy_set_header Host $http_host;");
  console.log("        proxy_set_header X-Forwarded-Proto $scheme;");
  console.log("        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;");
  console.log("        proxy_buffering off;");
  console.log("        proxy_read_timeout 3600s;");
  console.log("    }");
  console.log("}");
}

function parseSha256SumsForRun(text) {
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = /^\s*([a-f0-9]{64})\s+\*?([^\s/\\]+)\s*$/i.exec(line);
    if (match && ASSET_RUN_PATTERN.test(match[2])) {
      return { sha256: match[1].toLowerCase(), assetName: match[2] };
    }
  }
  return null;
}

function validateDownloadUrl(rawUrl, allowLocalHttp) {
  const parsed = new URL(rawUrl);
  const okProto = parsed.protocol === "https:" || (allowLocalHttp && parsed.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsed.hostname));
  assert.ok(okProto, `Refusing insecure release URL: ${parsed.protocol}//${parsed.hostname}`);
  return parsed.toString();
}

async function fetchReleaseText(url, allowLocalHttp, headers = {}) {
  const res = await fetch(validateDownloadUrl(url, allowLocalHttp), {
    headers: { "user-agent": "archoffice-atd-updater/1.0", ...headers },
    signal: AbortSignal.timeout(20000)
  });
  validateDownloadUrl(res.url || url, allowLocalHttp);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function resolveLatestGitHubRelease(repo) {
  const overrideBase = String(process.env.ARCHOFFICE_RELEASE_BASE_URL || "").trim().replace(/\/+$/, "");
  if (overrideBase) {
    const allowLocal = true;
    const sumsText = await fetchReleaseText(`${overrideBase}/SHA256SUMS.txt`, allowLocal);
    const parsed = parseSha256SumsForRun(sumsText);
    assert.ok(parsed, "No Linux .run installer checksum entry found in SHA256SUMS.txt.");
    let manifest = null;
    try {
      manifest = JSON.parse(await fetchReleaseText(`${overrideBase}/release-manifest.json`, allowLocal));
    } catch {}
    return {
      tag: manifest?.version ? `v${manifest.version}` : "custom-source",
      assetName: parsed.assetName,
      sha256: parsed.sha256,
      downloadUrl: `${overrideBase}/${encodeURIComponent(parsed.assetName)}`,
      manifest,
      allowLocal
    };
  }

  assert.ok(REPO_PATTERN.test(repo), `Invalid GitHub repository slug: ${repo}`);
  let tag = "", apiData = null;

  try {
    const redirectRes = await fetch(`https://github.com/${repo}/releases/latest`, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": "archoffice-atd-updater/1.0" },
      signal: AbortSignal.timeout(15000)
    });
    const loc = redirectRes.headers.get("location") || "";
    const tagMatch = /\/releases\/tag\/([^/?#]+)$/.exec(loc);
    if (tagMatch) tag = decodeURIComponent(tagMatch[1]);
    await redirectRes.body?.cancel?.().catch(() => {});
  } catch {}

  if (!tag) {
    const jsonText = await fetchReleaseText(`https://api.github.com/repos/${repo}/releases/latest`, false, { accept: "application/vnd.github+json" });
    apiData = JSON.parse(jsonText);
    tag = String(apiData?.tag_name || "");
  }
  assert.ok(TAG_PATTERN.test(tag), "Could not resolve latest release tag from GitHub.");

  const baseDownload = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;
  const sumsText = await fetchReleaseText(`${baseDownload}/SHA256SUMS.txt`, false);
  const parsed = parseSha256SumsForRun(sumsText);
  assert.ok(parsed, `Release ${tag} does not include a Linux x64 .run installer checksum in SHA256SUMS.txt.`);

  let manifest = null;
  try {
    manifest = JSON.parse(await fetchReleaseText(`${baseDownload}/release-manifest.json`, false));
  } catch {}

  const apiAsset = Array.isArray(apiData?.assets) ? apiData.assets.find(a => a?.name === parsed.assetName) : null;
  return {
    tag,
    assetName: parsed.assetName,
    sha256: parsed.sha256,
    downloadUrl: apiAsset?.browser_download_url || `${baseDownload}/${encodeURIComponent(parsed.assetName)}`,
    size: Number(apiAsset?.size) || null,
    manifest,
    allowLocal: false
  };
}

async function downloadVerifiedInstaller(url, destFile, expectedSha256, allowLocal) {
  const res = await fetch(validateDownloadUrl(url, allowLocal), {
    headers: { "user-agent": "archoffice-atd-updater/1.0" },
    signal: AbortSignal.timeout(180000)
  });
  validateDownloadUrl(res.url || url, allowLocal);
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
  const declared = Number(res.headers.get("content-length")) || 0;
  assert.ok(declared <= MAX_UPGRADE_BYTES, "Remote package exceeds safe size limit.");

  const hasher = crypto.createHash("sha256");
  const fd = fs.openSync(destFile, "wx", 0o600);
  let received = 0, lastReport = 0;
  try {
    const reader = res.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      assert.ok(received <= MAX_UPGRADE_BYTES, "Downloaded package exceeds safe size limit.");
      hasher.update(chunk);
      fs.writeSync(fd, chunk);
      const nowMs = Date.now();
      if (process.stdout.isTTY && nowMs - lastReport >= 300) {
        lastReport = nowMs;
        const pct = declared > 0 ? ` (${Math.min(100, Math.round((received / declared) * 100))}%)` : "";
        process.stdout.write(`\r  Downloading: ${formatBytes(received)}${declared > 0 ? ` / ${formatBytes(declared)}` : ""}${pct}   `);
      }
    }
  } finally {
    fs.closeSync(fd);
    if (process.stdout.isTTY) process.stdout.write("\n");
  }
  const actualSha = hasher.digest("hex");
  assert.equal(actualSha, expectedSha256, `SHA-256 verification failed! Expected ${expectedSha256}, got ${actualSha}`);
  fs.chmodSync(destFile, 0o700);
  return { bytes: received, sha256: actualSha };
}

function createPreUpgradeSnapshotQuiet(ctx) {
  const { state, settings, h } = ctx;
  if (!fs.existsSync(path.join(state.dataDir, "office.db"))) return null;
  const entries = createBackupArchiveList(state.dataDir);
  if (!entries.length) return null;
  const tarGz = createTarGz(entries);
  const backupsDir = path.join(state.dataDir, "backups");
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outFile = path.join(backupsDir, `pre-upgrade-${ctx.pointer.releaseId}-${stamp}.tar.gz`);
  h.atomicWrite(outFile, tarGz, 0o600);
  ensureDataOwnership(state, settings, h);
  return outFile;
}

function reloadContextFromDisk(ctx) {
  const statePath = path.join(ctx.installDir, "install-state.json");
  const curPath = path.join(ctx.installDir, "current.json");
  const setPath = path.join(ctx.installDir, "linux-settings.json");
  ctx.state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  ctx.pointer = JSON.parse(fs.readFileSync(curPath, "utf8"));
  ctx.releaseDir = path.join(ctx.installDir, ctx.pointer.relativePath);
  if (fs.existsSync(setPath)) ctx.settings = JSON.parse(fs.readFileSync(setPath, "utf8"));
}

async function upgradeFromGitHub(ctx, ask, options = {}) {
  const { installDir, state, settings, pointer, h } = ctx;
  ensureRootIfSystemd(state);
  const repo = options.repo || process.env.ARCHOFFICE_GITHUB_REPO || DEFAULT_GITHUB_REPO;

  console.log("");
  console.log(`Checking GitHub for updates (${repo})...`);
  const rel = await resolveLatestGitHubRelease(repo);
  const sameRelease = Boolean(rel.manifest?.releaseId && rel.manifest.releaseId === pointer.releaseId);

  console.log(`  Installed version : v${pointer.version} (release ${pointer.releaseId})`);
  console.log(`  GitHub latest tag : ${rel.tag}`);
  console.log(`  Package           : ${rel.assetName}${rel.size ? ` (${formatBytes(rel.size)})` : ""}`);
  console.log(`  Expected SHA-256  : ${rel.sha256}`);
  if (rel.manifest?.releaseId) {
    console.log(`  Remote release ID : ${rel.manifest.releaseId}${sameRelease ? "  [ALREADY INSTALLED]" : ""}`);
  }

  if (!options.yes) {
    if (sameRelease) {
      const repair = (await ask("\nThis exact release is already installed. Reinstall/verify files anyway? [y/N]: ")).toLowerCase();
      if (repair !== "y" && repair !== "yes") {
        console.log("Upgrade skipped; already up to date.");
        return { updated: false, alreadyUpToDate: true, tag: rel.tag };
      }
    } else {
      const proceed = (await ask("\nDownload & install update now (office database, files & settings stay intact)? [Y/n]: ")).toLowerCase();
      if (proceed === "n" || proceed === "no") {
        console.log("Upgrade cancelled.");
        return { updated: false, cancelled: true, tag: rel.tag };
      }
    }
  }

  const wasActive = isServiceActive(installDir, state, h).running;
  const tmpDir = fs.mkdtempSync("/tmp/archoffice-upgrade-");
  fs.chmodSync(tmpDir, 0o700);
  try {
    const tmpRun = path.join(tmpDir, rel.assetName);
    console.log("Downloading verified Linux installer...");
    await downloadVerifiedInstaller(rel.downloadUrl, tmpRun, rel.sha256, rel.allowLocal);
    console.log("SHA-256 checksum verified.");

    if (wasActive) {
      console.log("Stopping server safely before upgrading...");
      await h.stopRunningInstance(installDir, state.dataDir, settings);
      await waitForWriterUnlock(state.dataDir);
    }

    const snapFile = createPreUpgradeSnapshotQuiet(ctx);
    if (snapFile) console.log(`Pre-upgrade safety backup saved: ${snapFile}`);

    console.log("Installing update cleanly (preserving data & settings)...");
    const installArgs = [
      tmpRun,
      "--silent",
      "--install-dir", installDir,
      "--data-dir", state.dataDir,
      "--port", String(settings.port),
      "--bind", settings.bind,
      ...(settings.publicOrigins?.length ? ["--public-origins", settings.publicOrigins.join(",")] : []),
      ...(settings.trustProxy ? ["--trust-proxy"] : []),
      ...(settings.serviceUser ? ["--user", settings.serviceUser] : []),
      ...(state.useSystemd ? [] : ["--no-service"]),
      ...(state.symlinkPath ? [] : ["--no-symlink"])
    ];
    const runRes = cp.spawnSync("sh", installArgs, { encoding: "utf8", stdio: "pipe" });
    if (runRes.status !== 0) {
      if (wasActive) {
        try { await startService(ctx); } catch {}
      }
      throw new Error(`Installer upgrade failed (exit ${runRes.status}): ${runRes.stderr || runRes.stdout}`);
    }

    reloadContextFromDisk(ctx);
    if (!ctx.state.useSystemd && wasActive && !isServiceActive(ctx.installDir, ctx.state, ctx.h).running) {
      await startService(ctx);
    }
    console.log("");
    console.log("------------------------------------------------------------------------");
    console.log(`Upgrade completed successfully! Now running v${ctx.pointer.version} (${ctx.pointer.releaseId})`);
    console.log("Tip: If you updated console tools, exit [0] and run `sudo atd` to load new menu code.");
    console.log("------------------------------------------------------------------------");
    return { updated: true, releaseId: ctx.pointer.releaseId, version: ctx.pointer.version, tag: rel.tag };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

async function performPurgeAll(ctx, ask, forceConfirm = false, silent = false) {
  const { installDir, state, settings, h } = ctx;
  ensureRootIfSystemd(state);
  if (!forceConfirm) {
    console.log("");
    console.log("!!!!!!!!!!!!!!!!!!!!!!!!!! WARNING !!!!!!!!!!!!!!!!!!!!!!!!!!");
    console.log("COMPLETE REMOVAL will PERMANENTLY DELETE:");
    console.log(`  - Program files : ${installDir}`);
    console.log(`  - Office DB     : ${state.dataDir} (database, uploaded files, backups)`);
    console.log(`  - Systemd unit  : ${state.useSystemd ? `${h.SERVICE_NAME} + ${h.SYSTEM_ENV_FILE}` : "(none)"}`);
    if (state.useSystemd && settings.serviceUser) {
      console.log(`  - Service user  : ${settings.serviceUser}`);
    }
    console.log("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
    const confirm = await ask('Type "DELETE ALL DATA" to confirm permanent purge: ');
    if (confirm !== "DELETE ALL DATA") {
      console.log("Purge cancelled. Nothing was deleted.");
      return false;
    }
  }

  await h.performUninstall(installDir, ["--silent"], { suppressOutput: true });
  h.ensureNoSymlinks(state.dataDir);
  if (fs.existsSync(state.dataDir)) fs.rmSync(state.dataDir, { recursive: true, force: true });
  if (fs.existsSync("/etc/archoffice")) fs.rmSync("/etc/archoffice", { recursive: true, force: true });
  if (state.useSystemd && h.isRootUser() && settings.serviceUser && /^[a-z_][a-z0-9_-]{0,30}$/.test(settings.serviceUser)) {
    h.runCommand("userdel", [settings.serviceUser]);
  }
  const out = { ok: true, action: "purged", dataPreserved: false, installDir, dataDir: state.dataDir };
  if (silent) console.log(JSON.stringify(out));
  else console.log("Complete removal finished cleanly (application, service, and office data removed).");
  return true;
}

async function runCliAction(ctx, sub, extra) {
  if (sub === "menu") return runMenu(ctx);
  if (sub === "backup") return createSnapshotBackup(ctx);
  if (sub === "upgrade") {
    const yes = extra.includes("--yes") || extra.includes("-y");
    const rIdx = extra.indexOf("--repo");
    const repoArg = rIdx >= 0 ? extra[rIdx + 1] : undefined;
    if (rIdx >= 0) assert.ok(REPO_PATTERN.test(repoArg || ""), "Usage: atd upgrade [--yes] [--repo owner/name]");
    const rl = yes ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      await upgradeFromGitHub(ctx, p => ctx.h.askQuestion(rl, p), { yes, ...(repoArg ? { repo: repoArg } : {}) });
    } finally {
      if (rl) rl.close();
    }
    return;
  }
  if (sub === "set-port") {
    const portVal = Number(extra[0]);
    assert.ok(Number.isInteger(portVal) && portVal >= 1024 && portVal <= 65535, "Usage: atd set-port <1024-65535> [--bind loopback|lan]");
    let bindVal = ctx.settings.bind;
    const bIdx = extra.indexOf("--bind");
    if (bIdx >= 0 && extra[bIdx + 1]) {
      assert.ok(extra[bIdx + 1] === "lan" || extra[bIdx + 1] === "loopback", "--bind must be loopback or lan");
      bindVal = extra[bIdx + 1];
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      await reconfigureNetwork(ctx, p => ctx.h.askQuestion(rl, p), { port: portVal, bind: bindVal });
    } finally {
      rl.close();
    }
    return;
  }
  if (sub === "reset-admin") {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let loginArg, passwordArg;
    for (let i = 0; i < extra.length; i++) {
      if (extra[i] === "--login") loginArg = extra[++i];
      else if (extra[i] === "--password") passwordArg = extra[++i];
    }
    try {
      await resetAdminOffline(
        ctx,
        p => ctx.h.askQuestion(rl, p),
        p => { rl.close(); return ctx.h.askSecret(p); },
        { ...(loginArg !== undefined ? { login: loginArg } : {}), ...(passwordArg !== undefined ? { password: passwordArg } : {}) }
      );
    } finally {
      try { rl.close(); } catch {}
    }
    return;
  }
  if (sub === "purge") {
    const confirmed = extra.includes("--yes-delete-all-data");
    const silent = extra.includes("--silent");
    if (silent) assert.ok(confirmed, "--silent purge requires --yes-delete-all-data");
    const rl = confirmed ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      await performPurgeAll(ctx, p => ctx.h.askQuestion(rl, p), confirmed, silent);
    } finally {
      if (rl) rl.close();
    }
    return;
  }
  return false;
}

module.exports = { runMenu, runCliAction };
