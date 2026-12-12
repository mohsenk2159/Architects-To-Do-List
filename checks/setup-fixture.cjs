"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const storage = require("../storage.cjs");

function issueSetupToken(dataDir, options = {}) {
  const token = options.token || crypto.randomBytes(32).toString("hex");
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Test setup token must be 32 random bytes encoded as lowercase hex.");
  const expiresAt = options.expiresAt || new Date(Date.now() + 30 * 60 * 1000).toISOString();
  fs.mkdirSync(dataDir, {recursive: true});
  const file = path.join(dataDir, "setup-token.json");
  fs.writeFileSync(file, JSON.stringify({
    format: "office-workspace-setup-token",
    version: 1,
    hash: crypto.createHash("sha256").update(token, "utf8").digest("hex"),
    expiresAt
  }), {flag: "wx", mode: 0o600});
  return token;
}

function readTestState(dataDir) {
  const snap = storage.readSnapshot(dataDir);
  if (snap) return snap;
  const legacy = path.join(dataDir, "state.json");
  if (fs.existsSync(legacy)) return JSON.parse(fs.readFileSync(legacy, "utf8"));
  return null;
}

function writeTestState(dataDir, state) {
  storage.writeSnapshot(dataDir, state);
}

function updateTestState(dataDir, mutator) {
  const current = readTestState(dataDir);
  if (!current) throw new Error("No persisted state in " + dataDir);
  const next = mutator(current) || current;
  writeTestState(dataDir, next);
  return next;
}

function persistedSnapshot(dataDir) {
  const state = readTestState(dataDir);
  return state ? JSON.stringify(state) : "";
}

function rawStorageText(dataDir) {
  const chunks = [];
  for (const name of ["office.db", "office.db-wal", "setup-status.json", "state.json"]) {
    const file = path.join(dataDir, name);
    if (fs.existsSync(file)) chunks.push(fs.readFileSync(file, "utf8"));
  }
  return chunks.join("\n");
}

async function withDbWriteLock(dataDir, fn) {
  const dbPath = path.join(dataDir, "office.db");
  const lockDb = new DatabaseSync(dbPath);
  lockDb.exec("BEGIN EXCLUSIVE");
  try {
    return await fn();
  } finally {
    try { lockDb.exec("ROLLBACK"); } catch {}
    lockDb.close();
  }
}

module.exports = {
  issueSetupToken,
  readTestState,
  writeTestState,
  updateTestState,
  persistedSnapshot,
  rawStorageText,
  withDbWriteLock
};
