"use strict";
// Linux x64 offline installer, CLI supervisor, systemd service manager, and safe uninstaller.
// Preserves all office data (office.db, files, backups) across upgrades and uninstallation.
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

const APP_ID = "MohsenKarami.OfficeWorkspace";
const PRODUCT_NAME = "Architect\u2019s To-Do List";
const STATE_FORMAT = "office-workspace-linux-install";
const RELEASE_FORMAT = "office-workspace-linux-release";
const SETTINGS_FORMAT = "office-workspace-linux-settings";
const SERVICE_NAME = "archoffice.service";
const SYSTEM_ENV_FILE = "/etc/archoffice/env";
const SYSTEM_UNIT_FILE = "/etc/systemd/system/archoffice.service";
const SYSTEM_SYMLINK = "/usr/local/bin/archoffice";
const SYSTEM_ATD_SYMLINK = "/usr/local/bin/atd";
const LOGIN_PATTERN = /^[a-zA-Z0-9._-]{3,100}$/;

function isRootUser() {
  return typeof process.getuid === "function" && process.getuid() === 0;
}

function defaultInstallDir() {
  return isRootUser() ? "/opt/archoffice" : path.join(os.homedir(), ".local", "share", "archoffice", "app");
}

function defaultDataDir() {
  return isRootUser() ? "/var/lib/archoffice" : path.join(os.homedir(), ".local", "share", "archoffice", "data");
}

function defaultSymlinkPath() {
  return isRootUser() ? SYSTEM_SYMLINK : path.join(os.homedir(), ".local", "bin", "archoffice");
}

function defaultAtdSymlinkPath() {
  return isRootUser() ? SYSTEM_ATD_SYMLINK : path.join(os.homedir(), ".local", "bin", "atd");
}

function installSymlinkSafe(linkPath, targetFile, warnOnConflict = false) {
  if (!linkPath) return false;
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    const stat = fs.lstatSync(linkPath);
    if (!stat.isSymbolicLink()) {
      if (warnOnConflict) {
        console.warn(`Warning: ${linkPath} already exists as a non-symlink file; skipping symlink creation.`);
        return false;
      }
      throw new Error(`Refusing to overwrite non-symlink file at ${linkPath}`);
    }
    fs.unlinkSync(linkPath);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  fs.symlinkSync(targetFile, linkPath);
  return true;
}

function systemdBooted() {
  try {
    if (!fs.existsSync("/run/systemd/system")) return false;
    const comm = fs.readFileSync("/proc/1/comm", "utf8").trim();
    return comm === "systemd";
  } catch {
    return false;
  }
}

function canonicalPath(value) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new Error("An absolute local path is required.");
  }
  const trimmed = value.trim();
  if (!path.isAbsolute(trimmed)) throw new Error(`An absolute path is required: ${trimmed}`);
  const resolved = path.resolve(trimmed);
  if (resolved === "/" || resolved.length < 2) throw new Error("Installing directly at '/' is not allowed.");
  return resolved;
}

function isUnder(candidate, parent) {
  const rel = path.relative(canonicalPath(parent), canonicalPath(candidate));
  return !!rel && !rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel);
}

function equalPath(a, b) {
  return canonicalPath(a) === canonicalPath(b);
}

function ensureNoSymlinks(targetPath) {
  let cursor = canonicalPath(targetPath);
  while (cursor && cursor !== "/") {
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symbolic links are not allowed along installation or data path: ${cursor}`);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
}

function validateLayout(installDir, dataDir) {
  if (equalPath(installDir, dataDir) || isUnder(installDir, dataDir) || isUnder(dataDir, installDir)) {
    throw new Error("Application files and office data must use separate folders.");
  }
  ensureNoSymlinks(installDir);
  ensureNoSymlinks(dataDir);
}

function validRelativePath(value) {
  if (typeof value !== "string" || !value || value.length > 220) return false;
  if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(value)) return false;
  for (const part of value.split("/")) {
    if (part === "." || part === "..") return false;
  }
  return (
    value === "bin/archoffice" ||
    value === "bin/uninstall" ||
    value === "install.sh" ||
    value === "uninstall.sh" ||
    value === "runtime/node" ||
    value.startsWith("bin/") ||
    value.startsWith("app/") ||
    value.startsWith("licenses/")
  );
}

function isRootBootstrapPath(relative) {
  return relative === "bin/archoffice" || relative === "bin/uninstall" || relative === "bin/atd";
}

function isPackageEntryPath(relative) {
  return relative === "install.sh" || relative === "uninstall.sh";
}

function inside(root, relative) {
  if (!validRelativePath(relative)) throw new Error(`Invalid package relative path: ${relative}`);
  const target = path.resolve(root, relative);
  if (!isUnder(target, root)) throw new Error(`Package path escapes target folder: ${relative}`);
  ensureNoSymlinks(target);
  return target;
}

function installedReleaseDir(installDir, pointer) {
  assert.ok(validateReleaseId(pointer.releaseId), "Invalid releaseId in current.json.");
  assert.equal(pointer.relativePath, "versions/" + pointer.releaseId, "Invalid relativePath in current.json.");
  const target = path.resolve(installDir, "versions", pointer.releaseId);
  if (!isUnder(target, installDir)) throw new Error("Release folder escapes install directory.");
  ensureNoSymlinks(target);
  return target;
}

function sha256Bytes(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function atomicWrite(filePath, bytes, mode = 0o644) {
  ensureNoSymlinks(path.dirname(filePath));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.pending-${crypto.randomUUID()}`;
  try {
    const fd = fs.openSync(temp, "wx", mode);
    try {
      let offset = 0;
      while (offset < bytes.length) {
        offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(temp, mode);
    fs.renameSync(temp, filePath);
  } finally {
    if (fs.existsSync(temp)) {
      try { fs.unlinkSync(temp); } catch {}
    }
  }
}

function atomicJson(filePath, value, mode = 0o644) {
  atomicWrite(filePath, Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8"), mode);
}

function readIfExists(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
    return fs.readFileSync(filePath);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function restoreFile(filePath, beforeBytes, mode = 0o644) {
  if (beforeBytes !== null && beforeBytes !== undefined) {
    atomicWrite(filePath, beforeBytes, mode);
  } else if (fs.existsSync(filePath)) {
    ensureNoSymlinks(filePath);
    fs.unlinkSync(filePath);
  }
}

function readJsonBounded(filePath, maxBytes = 2 * 1024 * 1024) {
  ensureNoSymlinks(filePath);
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) {
    throw new Error(`Invalid metadata file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function validateReleaseId(value) {
  return typeof value === "string" && /^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{12,64}$/.test(value);
}

function readInstallState(installDir) {
  const statePath = path.join(installDir, "install-state.json");
  const state = readJsonBounded(statePath);
  if (state.format !== STATE_FORMAT || state.appId !== APP_ID || !equalPath(state.installDir, installDir)) {
    throw new Error(`This folder is not a valid ${PRODUCT_NAME} installation: ${installDir}`);
  }
  if (!Array.isArray(state.releases) || !state.releases.every(validateReleaseId)) {
    throw new Error("Invalid installed release list in install-state.json.");
  }
  return state;
}

function readCurrentPointer(installDir, releases) {
  const pointer = readJsonBounded(path.join(installDir, "current.json"));
  if (!validateReleaseId(pointer.releaseId) || !releases.includes(pointer.releaseId)) {
    throw new Error("Invalid active release pointer in current.json.");
  }
  if (pointer.relativePath !== "versions/" + pointer.releaseId) {
    throw new Error("Invalid relativePath in current.json.");
  }
  return pointer;
}

function readLinuxSettings(installDir) {
  const settingsPath = path.join(installDir, "linux-settings.json");
  if (!fs.existsSync(settingsPath)) return null;
  const settings = readJsonBounded(settingsPath);
  if (settings.format !== SETTINGS_FORMAT) throw new Error("Invalid linux-settings.json format.");
  const port = Number(settings.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid port in linux-settings.json.");
  const bind = settings.bind === "lan" ? "lan" : settings.bind === "loopback" ? "loopback" : "";
  if (!bind) throw new Error("Invalid bind in linux-settings.json.");
  return {
    port,
    bind,
    publicOrigins: Array.isArray(settings.publicOrigins) ? settings.publicOrigins : [],
    trustProxy: settings.trustProxy === true,
    useSystemd: settings.useSystemd === true,
    serviceUser: typeof settings.serviceUser === "string" ? settings.serviceUser : "",
    envFile: typeof settings.envFile === "string" ? settings.envFile : "",
    symlinkPath: typeof settings.symlinkPath === "string" ? settings.symlinkPath : ""
  };
}

function readSetupTokenState(dataDir) {
  const statusFile = path.join(dataDir, "setup-status.json");
  const result = { ownerExists: false, hasActiveToken: false, expiresAt: null };
  if (fs.existsSync(statusFile)) {
    const status = readJsonBounded(statusFile, 64 * 1024);
    if (status.ownerExists === true || (typeof status.setupCompletedAt === "string" && status.setupCompletedAt.trim())) {
      result.ownerExists = true;
    }
    const token = status.setupToken;
    if (token && typeof token.hash === "string" && /^[a-f0-9]{64}$/.test(token.hash) && typeof token.expiresAt === "string") {
      const exp = Date.parse(token.expiresAt);
      if (Number.isFinite(exp) && exp > Date.now()) {
        result.hasActiveToken = true;
        result.expiresAt = new Date(exp);
      }
    }
    return result;
  }
  const legacyFile = path.join(dataDir, "state.json");
  if (fs.existsSync(legacyFile)) {
    const state = readJsonBounded(legacyFile, 128 * 1024 * 1024);
    if (Array.isArray(state.employees) && state.employees.some(e => e?.role === "OWNER" && e?.passwordHash)) {
      result.ownerExists = true;
    }
    const sec = state.security;
    if (sec?.setupCompletedAt) result.ownerExists = true;
    if (sec?.setupToken && /^[a-f0-9]{64}$/.test(sec.setupToken.hash || "")) {
      const exp = Date.parse(sec.setupToken.expiresAt || "");
      if (Number.isFinite(exp) && exp > Date.now()) {
        result.hasActiveToken = true;
        result.expiresAt = new Date(exp);
      }
    }
  }
  return result;
}

function normalizePublicOrigins(raw) {
  if (!raw || !String(raw).trim()) return [];
  const items = [];
  for (const part of String(raw).split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const parsed = new URL(trimmed);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error(`Invalid public origin: ${trimmed} (example: https://office.example.com)`);
    }
    if (!items.includes(parsed.origin)) items.push(parsed.origin);
  }
  return items;
}

async function checkPortAvailable(port, bind) {
  const host = bind === "lan" ? "0.0.0.0" : "127.0.0.1";
  await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", err => {
      reject(new Error(`Port ${port} on ${host} is unavailable (${err.code || err.message}). Choose another port or stop the running service first.`));
    });
    srv.listen({ port, host, exclusive: true }, () => {
      srv.close(closeErr => (closeErr ? reject(closeErr) : resolve()));
    });
  });
}

function checkFreeDiskSpace(targetDir, requiredBytes) {
  let probe = canonicalPath(targetDir);
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  const stat = fs.statfsSync(probe, { bigint: true });
  const avail = stat.bavail * stat.bsize;
  if (avail <= BigInt(requiredBytes)) {
    throw new Error(`Not enough free disk space at ${probe} for a safe installation.`);
  }
}

function checkInstallDirWritable(installDir, hasPrevious) {
  ensureNoSymlinks(installDir);
  if (fs.existsSync(installDir)) {
    const entries = fs.readdirSync(installDir);
    if (entries.length > 0 && !hasPrevious) {
      throw new Error(`Selected installation folder (${installDir}) is not empty. Choose an empty or new directory.`);
    }
  } else {
    fs.mkdirSync(installDir, { recursive: true });
  }
  const probe = path.join(installDir, `.write-test-${crypto.randomUUID()}`);
  fs.writeFileSync(probe, "ok");
  fs.unlinkSync(probe);
}

function runCommand(cmd, args, options = {}) {
  const res = cp.spawnSync(cmd, args, { encoding: "utf8", ...options });
  if (res.error) throw res.error;
  return res;
}

function discoverExistingInstall() {
  const candidates = [];
  if (fs.existsSync(SYSTEM_ENV_FILE)) {
    try {
      const envText = fs.readFileSync(SYSTEM_ENV_FILE, "utf8");
      const line = envText.split(/\r?\n/).find(l => l.startsWith("ARCHOFFICE_INSTALL_DIR="));
      if (line) candidates.push(line.slice("ARCHOFFICE_INSTALL_DIR=".length).trim());
    } catch {}
  }
  const def = defaultInstallDir();
  if (!candidates.includes(def)) candidates.push(def);
  for (const dir of candidates) {
    if (dir && fs.existsSync(path.join(dir, "install-state.json"))) {
      try {
        return readInstallState(dir);
      } catch {}
    }
  }
  return null;
}

function parseInstallArgs(argv) {
  const opts = {
    packageDir: "",
    installDir: "",
    dataDir: "",
    port: 4174,
    bind: "loopback",
    publicOrigins: [],
    trustProxy: false,
    serviceUser: "archoffice",
    portSpecified: false,
    bindSpecified: false,
    dataSpecified: false,
    installSpecified: false,
    silent: false,
    diagnostics: false,
    noService: false,
    noSymlink: false,
    acceptSetupToken: false,
    bootstrapOwner: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--package-dir": opts.packageDir = argv[++i]; break;
      case "--install-dir": opts.installDir = argv[++i]; opts.installSpecified = true; break;
      case "--data-dir": opts.dataDir = argv[++i]; opts.dataSpecified = true; break;
      case "--port": {
        const raw = argv[++i], n = Number(raw);
        assert.ok(Number.isInteger(n) && n >= 1024 && n <= 65535, "Server port must be an integer between 1024 and 65535.");
        opts.port = n; opts.portSpecified = true; break;
      }
      case "--bind": {
        const b = argv[++i];
        assert.ok(b === "lan" || b === "loopback", "Server bind must be lan or loopback.");
        opts.bind = b; opts.bindSpecified = true; break;
      }
      case "--public-origins": opts.publicOrigins = normalizePublicOrigins(argv[++i]); break;
      case "--trust-proxy": opts.trustProxy = true; break;
      case "--user": opts.serviceUser = argv[++i]; break;
      case "--silent": opts.silent = true; break;
      case "--diagnostics": opts.diagnostics = true; break;
      case "--no-service": opts.noService = true; break;
      case "--no-symlink": opts.noSymlink = true; break;
      case "--accept-setup-token": opts.acceptSetupToken = true; break;
      case "--bootstrap-owner": opts.bootstrapOwner = true; break;
      default: throw new Error(`Unknown installer argument: ${arg}`);
    }
  }
  assert.ok(opts.packageDir, "Missing --package-dir");
  opts.packageDir = canonicalPath(opts.packageDir);
  if (opts.diagnostics) {
    opts.noService = true;
    opts.noSymlink = true;
    assert.ok(opts.installSpecified && opts.dataSpecified, "Diagnostics mode requires --install-dir and --data-dir.");
    assert.ok(!opts.silent || opts.portSpecified, "Silent diagnostic installation requires an explicit --port.");
  }
  const explicitStateFile = opts.installSpecified ? path.join(canonicalPath(opts.installDir), "install-state.json") : "";
  const existing = opts.diagnostics
    ? null
    : (explicitStateFile && fs.existsSync(explicitStateFile))
      ? readInstallState(canonicalPath(opts.installDir))
      : discoverExistingInstall();
  if (existing) {
    if (opts.installSpecified && !equalPath(opts.installDir, existing.installDir)) {
      throw new Error(`Updates must target the existing installation directory (${existing.installDir}).`);
    }
    opts.installDir = existing.installDir;
    opts.existingInstall = existing;
    if (opts.dataSpecified && !equalPath(opts.dataDir, existing.dataDir)) {
      throw new Error(`Office data directory does not match the existing installation (${existing.dataDir}).`);
    }
    opts.dataDir = existing.dataDir;
  } else {
    opts.installDir = canonicalPath(opts.installDir || defaultInstallDir());
    opts.dataDir = canonicalPath(opts.dataDir || defaultDataDir());
  }
  const saved = !opts.diagnostics && fs.existsSync(opts.installDir) ? readLinuxSettings(opts.installDir) : null;
  if (saved) {
    if (!opts.portSpecified) opts.port = saved.port;
    if (!opts.bindSpecified) opts.bind = saved.bind;
    if (!opts.publicOrigins.length && saved.publicOrigins.length) opts.publicOrigins = saved.publicOrigins;
    if (!opts.trustProxy && saved.trustProxy) opts.trustProxy = true;
  }
  validateLayout(opts.installDir, opts.dataDir);
  return opts;
}

function formatEnvFile(settings, installDir, dataDir) {
  const lines = [
    "# Managed by Architect's To-Do List Linux installer",
    "NODE_ENV=production",
    `ARCHOFFICE_INSTALL_DIR=${installDir}`,
    `ARCHOFFICE_DATA_DIR=${dataDir}`,
    `PORT=${settings.port}`,
    `ARCHOFFICE_BIND=${settings.bind}`,
    `ARCHOFFICE_TRUST_PROXY=${settings.trustProxy ? "1" : "0"}`,
    ...(settings.publicOrigins.length ? [`ARCHOFFICE_PUBLIC_ORIGINS=${settings.publicOrigins.join(",")}`] : ["# ARCHOFFICE_PUBLIC_ORIGINS="])
  ];
  return lines.join("\n") + "\n";
}

function buildSystemdUnit({ installDir, dataDir, envFile, serviceUser }) {
  const protectHome = dataDir.startsWith("/home/") || dataDir.startsWith("/root/") || installDir.startsWith("/home/") || installDir.startsWith("/root/")
    ? "false"
    : "read-only";
  return [
    "[Unit]",
    "Description=Architect's To-Do List (ArchOffice) Studio Server",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `User=${serviceUser}`,
    `Group=${serviceUser}`,
    `EnvironmentFile=${envFile}`,
    `WorkingDirectory=${installDir}`,
    `ExecStart=${path.join(installDir, "bin", "archoffice")} run-foreground`,
    "Restart=on-failure",
    "RestartSec=3",
    "TimeoutStopSec=15",
    "NoNewPrivileges=true",
    "PrivateTmp=true",
    "ProtectSystem=full",
    `ProtectHome=${protectHome}`,
    `ReadWritePaths=${dataDir}`,
    "StandardOutput=journal",
    "StandardError=journal",
    "SyslogIdentifier=archoffice",
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    ""
  ].join("\n");
}

function ensureSystemUser(userName) {
  if (!/^[a-z_][a-z0-9_-]{0,30}$/.test(userName)) {
    throw new Error(`Invalid service username: ${userName}`);
  }
  const check = runCommand("id", ["-u", userName]);
  if (check.status === 0) return;
  let create = runCommand("useradd", ["--system", "--no-create-home", "--shell", "/usr/sbin/nologin", "--user-group", userName]);
  if (create.status !== 0) {
    create = runCommand("adduser", ["--system", "--group", "--no-create-home", "--disabled-login", userName]);
  }
  if (create.status !== 0) {
    throw new Error(`Could not create system user (${userName}): ${create.stderr || create.stdout}`);
  }
}

async function stopRunningInstance(installDir, dataDir, settings) {
  if (settings?.useSystemd && isRootUser() && systemdBooted()) {
    const active = runCommand("systemctl", ["is-active", "--quiet", SERVICE_NAME]);
    if (active.status === 0) {
      runCommand("systemctl", ["stop", SERVICE_NAME]);
      return true;
    }
  }
  const pidFile = path.join(dataDir, "server.pid");
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, "SIGTERM");
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          try { process.kill(pid, 0); } catch { break; }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        try { fs.unlinkSync(pidFile); } catch {}
        return true;
      } catch {}
    }
  }
  return false;
}

function askQuestion(rl, promptText) {
  return new Promise(resolve => rl.question(promptText, answer => resolve(answer.trim())));
}

function askSecret(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error("TTY required for secret input"));
    process.stdout.write(promptText);
    const stdin = process.stdin;
    const prevRaw = stdin.isRaw;
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    function onData(chunk) {
      const text = chunk.toString("utf8");
      for (const ch of text) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Cancelled."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        value += ch;
        process.stdout.write("*");
      }
    }
    function cleanup() {
      stdin.removeListener("data", onData);
      stdin.setRawMode(!!prevRaw);
      stdin.pause();
    }
    stdin.on("data", onData);
  });
}

async function interactiveWizard(opts, isUpgrade) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("");
    console.log("=================================================================");
    console.log("  Architect's To-Do List -- Linux Server Installer");
    console.log("  Office database, documents, and backups stay in a separate folder.");
    console.log("=================================================================");
    if (isUpgrade) {
      console.log(`Existing installation detected; upgrading in place:\n  Install dir : ${opts.installDir}\n  Data dir    : ${opts.dataDir}`);
    } else {
      const dirAns = await askQuestion(rl, `Application install folder [${opts.installDir}]: `);
      if (dirAns) opts.installDir = canonicalPath(dirAns);
      const dataAns = await askQuestion(rl, `Office data folder (kept separate) [${opts.dataDir}]: `);
      if (dataAns) opts.dataDir = canonicalPath(dataAns);
      validateLayout(opts.installDir, opts.dataDir);
    }

    const portAns = await askQuestion(rl, `Server port (1024-65535) [${opts.port}]: `);
    if (portAns) {
      const parsedPort = Number(portAns);
      if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
        throw new Error("Server port must be an integer between 1024 and 65535.");
      }
      opts.port = parsedPort;
      opts.portSpecified = true;
    }

    const lanDefault = opts.bind === "lan" ? "y" : "n";
    const lanAns = (await askQuestion(rl, `Allow LAN / direct server IP access (bind 0.0.0.0)? [${lanDefault === "y" ? "Y/n" : "y/N"}]: `)).toLowerCase();
    if (lanAns === "y" || lanAns === "yes") opts.bind = "lan";
    else if (lanAns === "n" || lanAns === "no") opts.bind = "loopback";

    const origDefault = opts.publicOrigins.join(",");
    const origAns = await askQuestion(rl, `Public domain / Reverse Proxy origin (optional, e.g. https://office.example.com; Enter to skip)${origDefault ? ` [${origDefault}]` : ""}: `);
    if (origAns) {
      opts.publicOrigins = normalizePublicOrigins(origAns);
      if (opts.publicOrigins.some(o => o.startsWith("https://"))) {
        const tp = (await askQuestion(rl, "Trust forwarded HTTPS headers from local Nginx/Caddy proxy? (TRUST_PROXY) [Y/n]: ")).toLowerCase();
        opts.trustProxy = tp !== "n" && tp !== "no";
      }
    }
    return opts;
  } finally {
    rl.close();
  }
}

async function performInstall(argv) {
  const opts = parseInstallArgs(argv);
  const manifestPath = path.join(opts.packageDir, "release-manifest.json");
  const manifest = readJsonBounded(manifestPath);
  if (manifest.format !== RELEASE_FORMAT || !Array.isArray(manifest.files)) {
    throw new Error("Invalid release-manifest.json format.");
  }
  const manifestBytes = fs.readFileSync(manifestPath);
  const files = new Map();
  let totalSize = 0;
  for (const item of manifest.files) {
    assert.ok(validRelativePath(item.path) && !files.has(item.path), `Invalid manifest entry: ${item.path}`);
    assert.ok(Number.isSafeInteger(item.size) && item.size >= 0 && /^[a-f0-9]{64}$/.test(item.sha256));
    files.set(item.path, item);
    totalSize += item.size;
  }
  assert.ok(validateReleaseId(manifest.releaseId), "Invalid releaseId in manifest.");

  if (!opts.silent) {
    if (!process.stdin.isTTY) {
      throw new Error("Interactive installation requires a TTY terminal. Pass --silent with explicit flags for automated runs.");
    }
    await interactiveWizard(opts, !!opts.existingInstall);
  } else if (!opts.diagnostics && !opts.existingInstall && !opts.acceptSetupToken) {
    throw new Error("First-time installation must run interactively to copy and confirm the one-time setup token (or pass --accept-setup-token for automation).");
  }

  const useSystemd = !opts.diagnostics && !opts.noService && isRootUser() && systemdBooted();
  const envFile = useSystemd ? SYSTEM_ENV_FILE : path.join(opts.installDir, "service.env");
  const symlinkPath = opts.diagnostics || opts.noSymlink ? "" : defaultSymlinkPath();
  const atdSymlinkPath = opts.diagnostics || opts.noSymlink ? "" : defaultAtdSymlinkPath();

  const previousSettings = fs.existsSync(opts.installDir) ? readLinuxSettings(opts.installDir) : null;
  let wasRunning = false;
  if (!opts.diagnostics && opts.existingInstall) {
    wasRunning = await stopRunningInstance(opts.installDir, opts.dataDir, previousSettings);
  }

  checkFreeDiskSpace(opts.installDir, totalSize * 2 + 32 * 1024 * 1024);
  await checkPortAvailable(opts.port, opts.bind);

  let previousState = null;
  let existingReleases = [];
  const hasPreviousEntries = fs.existsSync(opts.installDir) && fs.readdirSync(opts.installDir).length > 0;
  checkInstallDirWritable(opts.installDir, hasPreviousEntries);
  if (hasPreviousEntries) {
    previousState = readInstallState(opts.installDir);
    assert.ok(equalPath(previousState.dataDir, opts.dataDir), "Data directory mismatch with existing installation.");
    existingReleases = [...previousState.releases];
    readCurrentPointer(opts.installDir, existingReleases);
  }

  const beforeCurrent = readIfExists(path.join(opts.installDir, "current.json"));
  const beforeState = readIfExists(path.join(opts.installDir, "install-state.json"));
  const beforeSettings = readIfExists(path.join(opts.installDir, "linux-settings.json"));
  const beforeEnv = readIfExists(envFile);
  const rootBefore = new Map();
  for (const rel of ["bin/archoffice", "bin/uninstall", "bin/atd"]) {
    rootBefore.set(rel, readIfExists(path.join(opts.installDir, rel)));
  }

  const setupStatus = readSetupTokenState(opts.dataDir);
  let plainToken = null;
  let tokenExpiresAt = null;
  if (!setupStatus.ownerExists && !setupStatus.hasActiveToken) {
    plainToken = crypto.randomBytes(32).toString("hex");
    tokenExpiresAt = new Date(Date.now() + 30 * 60e3);
  } else if (setupStatus.hasActiveToken) {
    tokenExpiresAt = setupStatus.expiresAt;
  }

  const stageDir = path.join(opts.installDir, `.install-${crypto.randomUUID()}`);
  const releaseDir = path.join(opts.installDir, "versions", manifest.releaseId);
  let newReleaseCreated = false;
  let beforeSetupToken = null;
  let setupTokenChanged = false;
  const seedFile = path.join(opts.dataDir, "setup-token.json");

  try {
    fs.mkdirSync(stageDir, { recursive: true });
    for (const [rel, expected] of files) {
      const src = inside(opts.packageDir, rel);
      const stat = fs.lstatSync(src);
      assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size === expected.size, `Package size mismatch: ${rel}`);
      assert.equal(sha256File(src), expected.sha256, `Package SHA-256 mismatch: ${rel}`);
      const dest = inside(stageDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      const mode = expected.executable ? 0o755 : 0o644;
      fs.chmodSync(dest, mode);
    }

    fs.mkdirSync(path.join(opts.installDir, "versions"), { recursive: true });
    if (fs.existsSync(releaseDir)) {
      const existingManifest = fs.readFileSync(path.join(releaseDir, "release-manifest.json"));
      assert.ok(existingManifest.equals(manifestBytes), "Existing release manifest differs; installation aborted.");
      for (const [rel, expected] of files) {
        if (isPackageEntryPath(rel)) continue;
        const target = inside(releaseDir, rel);
        assert.equal(sha256File(target), expected.sha256, `Installed release checksum mismatch: ${rel}`);
      }
    } else {
      const releaseStage = path.join(opts.installDir, `.release-${crypto.randomUUID()}`);
      fs.mkdirSync(releaseStage, { recursive: true });
      try {
        for (const sub of ["app", "bin", "runtime", "licenses"]) {
          const from = path.join(stageDir, sub);
          if (fs.existsSync(from)) fs.renameSync(from, path.join(releaseStage, sub));
        }
        atomicWrite(path.join(releaseStage, "release-manifest.json"), manifestBytes, 0o644);
        fs.renameSync(releaseStage, releaseDir);
        newReleaseCreated = true;
      } catch (err) {
        try { fs.rmSync(releaseStage, { recursive: true, force: true }); } catch {}
        throw err;
      }
    }

    for (const [rel, targetRel] of [["bin/archoffice", "bin/archoffice"], ["bin/uninstall", "bin/uninstall"], ["bin/atd", "bin/atd"]]) {
      const sourceFile = path.join(releaseDir, rel);
      const destFile = inside(opts.installDir, targetRel);
      atomicWrite(destFile, fs.readFileSync(sourceFile), 0o755);
    }

    const installedSymlinks = [];
    if (installSymlinkSafe(symlinkPath, path.join(opts.installDir, "bin", "archoffice"), false)) {
      installedSymlinks.push(symlinkPath);
    }
    if (installSymlinkSafe(atdSymlinkPath, path.join(opts.installDir, "bin", "atd"), true)) {
      installedSymlinks.push(atdSymlinkPath);
    }

    const nextSettings = {
      format: SETTINGS_FORMAT,
      version: 1,
      port: opts.port,
      bind: opts.bind,
      publicOrigins: opts.publicOrigins,
      trustProxy: opts.trustProxy,
      useSystemd,
      serviceUser: useSystemd ? opts.serviceUser : "",
      envFile,
      symlinkPath,
      symlinkPaths: installedSymlinks
    };
    const allReleases = [...new Set([...existingReleases, manifest.releaseId])];
    const installState = {
      format: STATE_FORMAT,
      appId: APP_ID,
      installDir: opts.installDir,
      dataDir: opts.dataDir,
      releases: allReleases,
      symlinkPath,
      symlinkPaths: installedSymlinks,
      useSystemd,
      serviceName: useSystemd ? SERVICE_NAME : "",
      envFile,
      rootFiles: [...files.values()].filter(f => isRootBootstrapPath(f.path)).map(f => ({ path: f.path, size: f.size, sha256: f.sha256 }))
    };

    atomicJson(path.join(opts.installDir, "linux-settings.json"), nextSettings, 0o644);
    atomicJson(path.join(opts.installDir, "install-state.json"), installState, 0o644);

    ensureNoSymlinks(opts.dataDir);
    fs.mkdirSync(opts.dataDir, { recursive: true });
    if (plainToken) {
      beforeSetupToken = readIfExists(seedFile);
      atomicJson(seedFile, {
        format: "office-workspace-setup-token",
        version: 1,
        hash: sha256Bytes(Buffer.from(plainToken, "utf8")),
        expiresAt: tokenExpiresAt.toISOString()
      }, 0o600);
      setupTokenChanged = true;
    }

    atomicJson(path.join(opts.installDir, "current.json"), {
      version: manifest.version,
      relativePath: "versions/" + manifest.releaseId,
      releaseId: manifest.releaseId
    }, 0o644);

    const envBytes = Buffer.from(formatEnvFile(nextSettings, opts.installDir, opts.dataDir), "utf8");
    if (useSystemd) {
      ensureSystemUser(opts.serviceUser);
      atomicWrite(envFile, envBytes, 0o640);
      runCommand("chown", ["root:" + opts.serviceUser, envFile]);
      runCommand("chmod", ["755", opts.installDir]);
      runCommand("chown", ["-R", `${opts.serviceUser}:${opts.serviceUser}`, opts.dataDir]);
      runCommand("chmod", ["700", opts.dataDir]);
      atomicWrite(SYSTEM_UNIT_FILE, Buffer.from(buildSystemdUnit({
        installDir: opts.installDir,
        dataDir: opts.dataDir,
        envFile,
        serviceUser: opts.serviceUser
      }), "utf8"), 0o644);
      const reload = runCommand("systemctl", ["daemon-reload"]);
      assert.equal(reload.status, 0, "systemctl daemon-reload failed: " + reload.stderr);
      const enable = runCommand("systemctl", ["enable", "--now", SERVICE_NAME]);
      assert.equal(enable.status, 0, "systemctl enable --now failed: " + enable.stderr);
    } else if (!opts.diagnostics) {
      atomicWrite(envFile, envBytes, 0o600);
      fs.chmodSync(opts.dataDir, 0o700);
      if (wasRunning || !opts.silent) {
        await startDetachedService(opts.installDir, opts.dataDir, nextSettings);
      }
    }
  } catch (error) {
    if (setupTokenChanged) restoreFile(seedFile, beforeSetupToken, 0o600);
    restoreFile(envFile, beforeEnv, 0o640);
    restoreFile(path.join(opts.installDir, "current.json"), beforeCurrent, 0o644);
    restoreFile(path.join(opts.installDir, "linux-settings.json"), beforeSettings, 0o644);
    restoreFile(path.join(opts.installDir, "install-state.json"), beforeState, 0o644);
    for (const [rel, before] of rootBefore) restoreFile(path.join(opts.installDir, rel), before, 0o755);
    if (newReleaseCreated && fs.existsSync(releaseDir)) {
      try { fs.rmSync(releaseDir, { recursive: true, force: true }); } catch {}
    }
    throw error;
  } finally {
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
  }

  if (opts.diagnostics) {
    console.log(JSON.stringify({
      ok: true,
      action: "installed",
      version: manifest.version,
      releaseId: manifest.releaseId,
      port: opts.port,
      installDir: opts.installDir,
      dataDir: opts.dataDir,
      dataPreserved: true,
      restartRequired: false
    }));
    return;
  }

  if (opts.silent) {
    console.log(JSON.stringify({
      ok: true,
      action: "installed",
      version: manifest.version,
      releaseId: manifest.releaseId,
      port: opts.port,
      bind: opts.bind,
      installDir: opts.installDir,
      dataDir: opts.dataDir,
      systemd: useSystemd,
      ...(plainToken ? { setupToken: plainToken, setupTokenExpiresAt: tokenExpiresAt.toISOString() } : {})
    }));
    return;
  }

  await postInstallInteractiveSummary(opts, plainToken, tokenExpiresAt, setupStatus, useSystemd, !opts.noSymlink && fs.existsSync(atdSymlinkPath));
}

async function waitForHealth(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const body = await localHttpRequest(port, "GET", "/api/health");
      if (body.status === 200) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

function localHttpRequest(port, method, urlPath, bodyObj) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), "utf8") : null;
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: urlPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {})
      }
    }, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed = text;
        try { parsed = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function lanUrlsForPort(port) {
  const urls = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const item of entries || []) {
      if (!item || item.internal || !(item.family === "IPv4" || item.family === 4)) continue;
      if (net.isIP(item.address) === 4) urls.push(`http://${item.address}:${port}`);
    }
  }
  return [...new Set(urls)];
}

async function postInstallInteractiveSummary(opts, plainToken, tokenExpiresAt, setupStatus, useSystemd, hasAtdSymlink = false) {
  const healthy = await waitForHealth(opts.port, 12000);
  console.log("");
  console.log("-----------------------------------------------------------------");
  console.log(`Installation completed! (${healthy ? "Server is active and healthy" : "Service registered"})`);
  console.log(`  Install directory : ${opts.installDir}`);
  console.log(`  Data directory    : ${opts.dataDir}`);
  console.log(`  Local URL         : http://127.0.0.1:${opts.port}`);
  if (opts.bind === "lan") {
    for (const url of lanUrlsForPort(opts.port)) console.log(`  LAN / Server URL  : ${url}`);
  }
  for (const origin of opts.publicOrigins) console.log(`  Public Origin     : ${origin}`);
  console.log(`  Server Console    : ${hasAtdSymlink ? (isRootUser() ? "sudo atd  (menu) | atd status | atd --help" : "atd  (menu) | atd status | atd --help") : path.join(opts.installDir, "bin", "atd")}`);
  console.log(`  Service CLI       : ${useSystemd ? "sudo systemctl status archoffice | archoffice status" : `${path.join(opts.installDir, "bin", "archoffice")} status`}`);
  console.log("-----------------------------------------------------------------");

  if (plainToken) {
    console.log("");
    console.log("=================== One-Time Owner Setup Token ==================");
    console.log(`  TOKEN   : ${plainToken}`);
    console.log(`  Expires : ${tokenExpiresAt.toISOString()} (valid for 30 minutes)`);
    console.log("  Note    : Shown once only; plaintext is never stored on disk.");
    console.log("=================================================================");
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let wantBootstrap = false;
    let officeName = "", ownerName = "", login = "";
    try {
      while (true) {
        const confirm = (await askQuestion(rl, "Have you copied and saved the setup token above? [y/N]: ")).toLowerCase();
        if (confirm === "y" || confirm === "yes") break;
      }
      if (healthy) {
        const nowAns = (await askQuestion(rl, "Complete initial office & owner setup in terminal now? (Recommended for headless servers) [y/N]: ")).toLowerCase();
        if (nowAns === "y" || nowAns === "yes") {
          wantBootstrap = true;
          while (!officeName || officeName.length > 160) {
            officeName = await askQuestion(rl, "Office / Studio name: ");
          }
          while (!ownerName || ownerName.length > 160) {
            ownerName = await askQuestion(rl, "Owner full name: ");
          }
          while (!LOGIN_PATTERN.test(login)) {
            login = await askQuestion(rl, "Owner username (3-100 ASCII chars [a-zA-Z0-9._-]): ");
          }
        } else {
          printBrowserHint(opts.port);
        }
      }
    } finally {
      rl.close();
    }
    if (wantBootstrap) {
      let password = "";
      while (!/^[\x21-\x7e]{10,256}$/.test(password)) {
        password = await askSecret("Owner password (10-256 non-space ASCII chars): ");
        if (!/^[\x21-\x7e]{10,256}$/.test(password)) {
          console.log("Password must be 10 to 256 non-space ASCII characters.");
        }
      }
      const res = await localHttpRequest(opts.port, "POST", "/api/setup", {
        token: plainToken,
        officeName,
        name: ownerName,
        login,
        password
      });
      if (res.status === 201) {
        console.log("Office and owner account created successfully!");
      } else {
        console.error(`Setup error (${res.body?.error || res.status}) -- you can still complete setup in a browser using the token above.`);
      }
    }
  } else if (setupStatus.hasActiveToken) {
    const minsLeft = Math.max(1, Math.ceil((tokenExpiresAt.getTime() - Date.now()) / 60000));
    console.log(`Existing unused setup token remains valid for ~${minsLeft} minute(s) (until ${tokenExpiresAt.toISOString()}).`);
    printBrowserHint(opts.port);
  } else if (setupStatus.ownerExists) {
    console.log("Owner account already exists; all existing office data has been preserved.");
  }
}

function printBrowserHint(port) {
  console.log("To complete initial setup in a browser (initial setup is restricted to loopback):");
  console.log(`  - Locally on this server : http://127.0.0.1:${port}`);
  console.log(`  - Remote via SSH tunnel  : ssh -N -L ${port}:127.0.0.1:${port} <user>@<server-ip>`);
}

function envForRuntime(installDir, dataDir, settings) {
  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(process.env.PORT || settings.port),
    ARCHOFFICE_BIND: process.env.ARCHOFFICE_BIND || settings.bind,
    ARCHOFFICE_DATA_DIR: dataDir,
    ARCHOFFICE_TRUST_PROXY: process.env.ARCHOFFICE_TRUST_PROXY || (settings.trustProxy ? "1" : "0")
  };
  const origins = process.env.ARCHOFFICE_PUBLIC_ORIGINS || settings.publicOrigins.join(",");
  if (origins) env.ARCHOFFICE_PUBLIC_ORIGINS = origins;
  return env;
}

async function startDetachedService(installDir, dataDir, settings) {
  const pidFile = path.join(dataDir, "server.pid");
  if (fs.existsSync(pidFile)) {
    const oldPid = Number(fs.readFileSync(pidFile, "utf8").trim());
    if (Number.isInteger(oldPid) && oldPid > 0) {
      try {
        process.kill(oldPid, 0);
        return oldPid;
      } catch {}
    }
  }
  const logFile = path.join(dataDir, "server.log");
  fs.mkdirSync(dataDir, { recursive: true });
  const outFd = fs.openSync(logFile, "a", 0o600);
  const child = cp.spawn(path.join(installDir, "bin", "archoffice"), ["run-foreground"], {
    detached: true,
    stdio: ["ignore", outFd, outFd],
    cwd: installDir,
    env: envForRuntime(installDir, dataDir, settings)
  });
  child.unref();
  fs.closeSync(outFd);
  atomicWrite(pidFile, Buffer.from(String(child.pid) + "\n", "utf8"), 0o600);
  return child.pid;
}

function runDiagnosticsHost(installDir, extraArgs) {
  let overrideData = null;
  for (let i = 0; i < extraArgs.length; i++) {
    if (extraArgs[i] === "--data-dir") overrideData = canonicalPath(extraArgs[++i]);
  }
  const state = readInstallState(installDir);
  const pointer = readCurrentPointer(installDir, state.releases);
  const settings = readLinuxSettings(installDir) || { port: 4174, bind: "loopback", publicOrigins: [], trustProxy: false };
  const dataDir = overrideData || state.dataDir;
  ensureNoSymlinks(dataDir);
  fs.mkdirSync(dataDir, { recursive: true });
  const releaseDir = installedReleaseDir(installDir, pointer);
  const entryFile = path.join(releaseDir, "app", "desktop-entry.cjs");
  const child = cp.spawn(process.execPath, [entryFile], {
    stdio: ["pipe", "pipe", "pipe"],
    cwd: path.join(releaseDir, "app"),
    env: envForRuntime(installDir, dataDir, settings)
  });
  let readyLine = "";
  let stopRequested = false;
  let exited = false;
  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", line => {
    if (!readyLine && line.startsWith("{")) {
      try {
        const info = JSON.parse(line);
        readyLine = line;
        console.log(JSON.stringify({
          ok: true,
          event: "ready",
          url: info.url,
          port: Number(new URL(info.url).port),
          pid: child.pid,
          version: pointer.version,
          dataDir
        }));
      } catch {}
    }
  });
  child.stderr.on("data", chunk => process.stderr.write(chunk));
  const stopChild = () => {
    if (stopRequested || exited) return;
    stopRequested = true;
    try { child.stdin.end("stop\n"); } catch {}
  };
  const stdinRl = readline.createInterface({ input: process.stdin });
  stdinRl.on("line", line => { if (line.trim() === "stop") stopChild(); });
  stdinRl.on("close", stopChild);
  process.on("SIGTERM", stopChild);
  process.on("SIGINT", stopChild);
  child.on("close", (code) => {
    exited = true;
    rl.close();
    stdinRl.close();
    const clean = stopRequested && code === 0;
    console.log(JSON.stringify({ ok: clean, event: "stopped", code: clean ? "STOPPED" : "RUNTIME_EXITED" }));
    process.exit(clean ? 0 : 12);
  });
}

function runForeground(installDir) {
  const state = readInstallState(installDir);
  const pointer = readCurrentPointer(installDir, state.releases);
  const settings = readLinuxSettings(installDir) || { port: 4174, bind: "loopback", publicOrigins: [], trustProxy: false };
  const releaseDir = installedReleaseDir(installDir, pointer);
  const entry = path.join(releaseDir, "app", "server.cjs");
  const dataDir = canonicalPath(process.env.ARCHOFFICE_DATA_DIR || state.dataDir);
  ensureNoSymlinks(dataDir);
  Object.assign(process.env, envForRuntime(installDir, dataDir, settings));
  require(entry);
}

function inventoryFiles(root) {
  ensureNoSymlinks(root);
  const list = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) list.push(...inventoryFiles(full));
    else if (entry.isFile()) list.push(full);
  }
  return list;
}

function removeEmptyDirs(root) {
  if (!fs.existsSync(root)) return;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    removeEmptyDirs(path.join(root, entry.name));
  }
  if (fs.readdirSync(root).length === 0) fs.rmdirSync(root);
}

async function performUninstall(installDir, extraArgs, options = {}) {
  const silent = extraArgs.includes("--silent");
  const skipPrompt = options.skipPrompt === true;
  const suppressOutput = options.suppressOutput === true;
  const state = readInstallState(installDir);
  const settings = readLinuxSettings(installDir);
  if (!silent && !skipPrompt && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const ans = (await askQuestion(rl, `Remove ${PRODUCT_NAME} from ${installDir}? All office data in ${state.dataDir} will be preserved. Continue? [y/N]: `)).toLowerCase();
      if (ans !== "y" && ans !== "yes") return;
    } finally {
      rl.close();
    }
  }

  await stopRunningInstance(installDir, state.dataDir, settings);
  if (state.useSystemd && isRootUser() && systemdBooted()) {
    runCommand("systemctl", ["disable", SERVICE_NAME]);
    if (fs.existsSync(SYSTEM_UNIT_FILE)) fs.unlinkSync(SYSTEM_UNIT_FILE);
    runCommand("systemctl", ["daemon-reload"]);
  }

  const ownedDelete = [];
  let changedRetained = 0, unknownRetained = 0;
  for (const relId of state.releases) {
    const relRoot = path.join(installDir, "versions", relId);
    if (!fs.existsSync(relRoot)) continue;
    const mPath = path.join(relRoot, "release-manifest.json");
    const manifest = readJsonBounded(mPath);
    assert.equal(manifest.releaseId, relId);
    const recognized = new Set([canonicalPath(mPath)]);
    for (const f of manifest.files) {
      if (isPackageEntryPath(f.path)) continue;
      const target = inside(relRoot, f.path);
      recognized.add(target);
      if (!fs.existsSync(target)) continue;
      if (fs.lstatSync(target).size === f.size && sha256File(target) === f.sha256) ownedDelete.push(target);
      else changedRetained++;
    }
    for (const file of inventoryFiles(relRoot)) {
      if (!recognized.has(canonicalPath(file))) unknownRetained++;
    }
    ownedDelete.push(mPath);
  }
  for (const item of state.rootFiles || []) {
    assert.ok(isRootBootstrapPath(item.path));
    const target = inside(installDir, item.path);
    if (!fs.existsSync(target)) continue;
    if (fs.lstatSync(target).size === item.size && sha256File(target) === item.sha256) ownedDelete.push(target);
    else changedRetained++;
  }
  for (const f of ownedDelete) assert.ok(isUnder(f, installDir), "Refused deletion outside installDir");
  for (const f of ownedDelete) { if (fs.existsSync(f)) fs.unlinkSync(f); }
  for (const meta of ["linux-settings.json", "install-state.json", "current.json", "service.env"]) {
    const p = path.join(installDir, meta);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  if (state.envFile && state.envFile === SYSTEM_ENV_FILE && fs.existsSync(SYSTEM_ENV_FILE)) {
    fs.unlinkSync(SYSTEM_ENV_FILE);
    try { fs.rmdirSync(path.dirname(SYSTEM_ENV_FILE)); } catch {}
  }
  const linkCandidates = Array.isArray(state.symlinkPaths)
    ? state.symlinkPaths
    : state.symlinkPath
      ? [state.symlinkPath]
      : [];
  for (const linkFile of linkCandidates) {
    if (!linkFile) continue;
    try {
      const lstat = fs.lstatSync(linkFile);
      if (lstat.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(linkFile);
        const resolved = path.resolve(path.dirname(linkFile), linkTarget);
        if (isUnder(resolved, installDir)) {
          fs.unlinkSync(linkFile);
        }
      }
    } catch {}
  }
  removeEmptyDirs(installDir);

  const payload = { ok: true, action: "uninstalled", dataPreserved: true, dataDir: state.dataDir, changedFilesRetained: changedRetained, unknownFilesRetained: unknownRetained };
  if (!suppressOutput) {
    if (silent) console.log(JSON.stringify(payload));
    else console.log(`Application removed successfully. Office data preserved in: ${state.dataDir}`);
  }
}

function consoleHelpers() {
  return {
    SERVICE_NAME,
    SETTINGS_FORMAT,
    SYSTEM_ENV_FILE,
    isRootUser,
    systemdBooted,
    runCommand,
    stopRunningInstance,
    startDetachedService,
    waitForHealth,
    checkPortAvailable,
    normalizePublicOrigins,
    atomicWrite,
    atomicJson,
    formatEnvFile,
    readSetupTokenState,
    sha256Bytes,
    localHttpRequest,
    lanUrlsForPort,
    ensureNoSymlinks,
    performUninstall,
    askQuestion,
    askSecret
  };
}

function printCliHelp() {
  console.log([
    `${PRODUCT_NAME} -- Linux Server CLI (atd / archoffice)`,
    "",
    "Usage:",
    "  sudo atd                                  Open interactive Server Control Console",
    "  sudo atd status | start | stop | restart  Manage server service",
    "  sudo atd set-port <port> [--bind loopback|lan]  Change listening port & bind",
    "  sudo atd reset-admin                      Reset Owner username & password",
    "  sudo atd upgrade [--yes]                  Upgrade cleanly from GitHub latest release",
    "  sudo atd backup                           Create verified snapshot archive",
    "  sudo atd logs                             Show recent server logs",
    "  atd url                                   Print reachable URLs",
    "  sudo atd uninstall [--silent]             Remove app (preserve office data)",
    "  sudo atd purge [--yes-delete-all-data]    Remove app AND all office data/backups"
  ].join("\n"));
}

async function handleCtl(argv) {
  assert.equal(argv[0], "--install-dir");
  const installDir = canonicalPath(argv[1]);
  const rest = argv.slice(2);
  if (rest.includes("--diagnostics")) {
    return runDiagnosticsHost(installDir, rest);
  }
  const sub = rest[0] || "status";
  const extra = rest.slice(1);
  if (sub === "help" || sub === "--help" || sub === "-h") return printCliHelp();
  if (sub === "run-foreground") return runForeground(installDir);
  if (sub === "uninstall") return performUninstall(installDir, extra);

  const state = readInstallState(installDir);
  const pointer = readCurrentPointer(installDir, state.releases);
  const releaseDir = installedReleaseDir(installDir, pointer);
  const settings = readLinuxSettings(installDir) || { port: 4174, bind: "loopback", publicOrigins: [], trustProxy: false };

  if (["menu", "set-port", "reset-admin", "backup", "upgrade", "purge"].includes(sub)) {
    const atdConsole = require("./atd-console.cjs");
    const handled = await atdConsole.runCliAction({
      installDir,
      state,
      settings,
      pointer,
      releaseDir,
      h: consoleHelpers()
    }, sub, extra);
    if (handled !== false) {
      await new Promise(resolve => process.stdout.write("", resolve));
      process.exit(process.exitCode || 0);
    }
  }

  if (sub === "url") {
    console.log(`http://127.0.0.1:${settings.port}`);
    if (settings.bind === "lan") for (const u of lanUrlsForPort(settings.port)) console.log(u);
    for (const u of settings.publicOrigins || []) console.log(u);
    return;
  }
  if (state.useSystemd && systemdBooted()) {
    if (sub === "logs") {
      cp.spawnSync("journalctl", ["-u", SERVICE_NAME, "-n", "100", "--no-pager", ...extra], { stdio: "inherit" });
      return;
    }
    if (["start", "stop", "restart", "status"].includes(sub)) {
      const res = cp.spawnSync("systemctl", [sub, SERVICE_NAME, "--no-pager"], { stdio: "inherit" });
      process.exitCode = res.status || 0;
      return;
    }
  }
  const pidFile = path.join(state.dataDir, "server.pid");
  const logFile = path.join(state.dataDir, "server.log");
  if (sub === "start") {
    const pid = await startDetachedService(installDir, state.dataDir, settings);
    await waitForHealth(settings.port, 10000);
    console.log(`Started PID ${pid} on port ${settings.port}`);
    return;
  }
  if (sub === "stop") {
    const stopped = await stopRunningInstance(installDir, state.dataDir, settings);
    console.log(stopped ? "Stopped." : "Not running.");
    return;
  }
  if (sub === "restart") {
    await stopRunningInstance(installDir, state.dataDir, settings);
    const pid = await startDetachedService(installDir, state.dataDir, settings);
    await waitForHealth(settings.port, 10000);
    console.log(`Restarted PID ${pid} on port ${settings.port}`);
    return;
  }
  if (sub === "logs") {
    if (fs.existsSync(logFile)) console.log(fs.readFileSync(logFile, "utf8").split(/\r?\n/).slice(-100).join("\n"));
    return;
  }
  if (sub === "status") {
    let alive = false, pid = null;
    if (fs.existsSync(pidFile)) {
      pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); alive = true; } catch {}
      }
    }
    const tokenState = readSetupTokenState(state.dataDir);
    console.log(JSON.stringify({
      running: alive,
      pid: alive ? pid : null,
      port: settings.port,
      bind: settings.bind,
      installDir,
      dataDir: state.dataDir,
      ownerExists: tokenState.ownerExists,
      hasActiveSetupToken: tokenState.hasActiveToken
    }, null, 2));
    return;
  }
  throw new Error(`Unknown command: ${sub}. Expected: start | stop | restart | status | logs | url | uninstall`);
}

(async () => {
  const mode = process.argv[2];
  const rest = process.argv.slice(3);
  if (mode === "install") await performInstall(rest);
  else if (mode === "ctl") await handleCtl(rest);
  else throw new Error("Expected mode: install | ctl");
})().catch(error => {
  if (process.argv.includes("--silent") || process.argv.includes("--diagnostics")) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
  } else {
    console.error("Error:", error.message);
  }
  process.exit(1);
});
