"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const COLLECTIONS = [
  "employees", "clients", "contacts", "projects", "tasks",
  "timeEntries", "meetings", "files", "invoices", "receipts",
  "expenses", "paymentStages", "bankAccounts"
];
const OPERATIONS_SECTIONS = [
  "changeRequests", "baselines", "rates", "internalCosts",
  "costSnapshots", "timers", "meetingTasks"
];

function readDbSnapshotFrom(stmts) {
  if (!stmts.hasSchema.get()) return null;
  const metaRows = stmts.getMeta.all();
  const meta = new Map(metaRows.map(r => [r.key, r.value]));
  const db = {
    schemaVersion: JSON.parse(meta.get("schemaVersion")),
    office: JSON.parse(meta.get("office"))
  };
  if (meta.has("security")) db.security = JSON.parse(meta.get("security"));
  if (meta.has("history")) db.history = JSON.parse(meta.get("history"));
  if (meta.has("documentSequences")) db.documentSequences = JSON.parse(meta.get("documentSequences"));

  const colState = new Map();
  for (const c of COLLECTIONS) {
    const rows = stmts.readCol.all(c);
    db[c] = rows.map(r => JSON.parse(r.json));
    colState.set(c, { ids: rows.map(r => r.id), json: rows.map(r => r.json) });
  }
  const auditRows = stmts.readAudit.all();
  db.audit = auditRows.map(r => JSON.parse(r.json));
  const auditState = { ids: db.audit.map(r => r.id), json: auditRows.map(r => r.json) };

  let relMeta, trashState = null, periodState = null, finAuditState = null;
  if (meta.has("reliability_meta")) {
    relMeta = JSON.parse(meta.get("reliability_meta"));
    const tRows = stmts.readTrash.all(), pRows = stmts.readPeriods.all(), fRows = stmts.readFinAudit.all();
    const trash = tRows.map(r => JSON.parse(r.json));
    const periods = pRows.map(r => JSON.parse(r.json));
    const financialAudit = fRows.map(r => JSON.parse(r.json));
    db.reliability = {
      version: relMeta.version,
      ...(relMeta.restoreGeneration !== undefined ? { restoreGeneration: relMeta.restoreGeneration } : {}),
      trash, periods, financialAudit
    };
    trashState = { ids: trash.map(r => r.id), json: tRows.map(r => r.json) };
    periodState = { ids: periods.map(r => r.id), json: pRows.map(r => r.json) };
    finAuditState = { ids: financialAudit.map(r => r.id), json: fRows.map(r => r.json) };
  }

  const opsState = new Map();
  if (meta.has("operations_meta")) {
    const opsMeta = JSON.parse(meta.get("operations_meta"));
    db.operations = { version: opsMeta.version };
    for (const section of OPERATIONS_SECTIONS) {
      const rows = stmts.readOps.all(section);
      const parsed = rows.map(r => JSON.parse(r.json));
      db.operations[section] = parsed;
      opsState.set(section, {
        ids: parsed.map((r, idx) => section === "costSnapshots" ? r.timeEntryId : (r.id || String(idx))),
        json: rows.map(r => r.json)
      });
    }
  }

  let issueState = null, indexState = null;
  if (meta.has("designReview_meta")) {
    const drMeta = JSON.parse(meta.get("designReview_meta"));
    const iRows = stmts.readIssues.all(), xRows = stmts.readIndexes.all();
    const issues = iRows.map(r => JSON.parse(r.json)), indexes = xRows.map(r => JSON.parse(r.json));
    db.designReview = { version: drMeta.version, issues, indexes };
    issueState = { ids: issues.map(r => r.id), json: iRows.map(r => r.json) };
    indexState = { ids: indexes.map(r => r.fileId), json: xRows.map(r => r.json) };
  }

  let chatMsgState = null, chatAttState = null;
  if (meta.has("chat_meta")) {
    const cm = JSON.parse(meta.get("chat_meta"));
    const mRows = stmts.readChatMsgs.all(), aRows = stmts.readChatAtt.all();
    const messages = mRows.map(r => JSON.parse(r.json)), attachments = aRows.map(r => JSON.parse(r.json));
    db.chat = { version: cm.version, settings: cm.settings, preferences: cm.preferences, roots: cm.roots, attachments, messages };
    chatMsgState = { ids: messages.map(r => r.id), json: mRows.map(r => r.json) };
    chatAttState = { ids: attachments.map(r => r.id), json: aRows.map(r => r.json) };
  }

  let woState = null;
  if (meta.has("workOrders_meta")) {
    const wm = JSON.parse(meta.get("workOrders_meta"));
    const wRows = stmts.readWorkOrders.all();
    const orders = wRows.map(r => JSON.parse(r.json));
    db.workOrders = { version: wm.version, orders };
    woState = { ids: orders.map(r => r.id), json: wRows.map(r => r.json) };
  }

  return {
    db,
    trackers: {
      meta, collections: colState, audit: auditState, finAudit: finAuditState,
      trash: trashState, periods: periodState, operations: opsState,
      issues: issueState, indexes: indexState, chatMsgs: chatMsgState,
      chatAtts: chatAttState, workOrders: woState
    }
  };
}

function readQueries(sql) {
  return {
    hasSchema: sql.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'"),
    getMeta: sql.prepare("SELECT key, value FROM meta"),
    readCol: sql.prepare("SELECT id, json FROM collection_rows WHERE collection = ? ORDER BY sort_order ASC"),
    readAudit: sql.prepare("SELECT json FROM audit_rows ORDER BY seq ASC"),
    readChatMsgs: sql.prepare("SELECT json FROM chat_messages ORDER BY seq ASC"),
    readChatAtt: sql.prepare("SELECT json FROM chat_attachments ORDER BY seq ASC"),
    readOps: sql.prepare("SELECT json FROM operations_rows WHERE section = ? ORDER BY sort_order ASC"),
    readIssues: sql.prepare("SELECT json FROM design_issues ORDER BY seq ASC"),
    readIndexes: sql.prepare("SELECT json FROM design_indexes ORDER BY seq ASC"),
    readWorkOrders: sql.prepare("SELECT json FROM work_orders ORDER BY seq ASC"),
    readTrash: sql.prepare("SELECT json FROM reliability_trash ORDER BY seq ASC"),
    readPeriods: sql.prepare("SELECT json FROM reliability_periods ORDER BY seq ASC"),
    readFinAudit: sql.prepare("SELECT json FROM reliability_financial_audit ORDER BY seq ASC")
  };
}

function createStorage({ dataDir }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "office.db");
  const legacyPath = path.join(dataDir, "state.json");
  const sql = new DatabaseSync(dbPath);
  sql.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 0;
  `);
  sql.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS collection_rows (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      json TEXT NOT NULL,
      PRIMARY KEY (collection, id)
    );
    CREATE INDEX IF NOT EXISTS idx_collection_rows_order ON collection_rows (collection, sort_order);
    CREATE TABLE IF NOT EXISTS audit_rows (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_attachments (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS operations_rows (
      section TEXT NOT NULL,
      id TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      json TEXT NOT NULL,
      PRIMARY KEY (section, id)
    );
    CREATE INDEX IF NOT EXISTS idx_operations_rows_order ON operations_rows (section, sort_order);
    CREATE TABLE IF NOT EXISTS design_issues (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS design_indexes (
      seq INTEGER PRIMARY KEY,
      file_id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS work_orders (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reliability_trash (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reliability_periods (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reliability_financial_audit (
      seq INTEGER PRIMARY KEY,
      id TEXT UNIQUE NOT NULL,
      json TEXT NOT NULL
    );
    COMMIT;
  `);

  const stmtGetMeta = sql.prepare("SELECT key, value FROM meta");
  const stmtHasSchema = sql.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'");
  const stmtUpsertMeta = sql.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");
  const stmtDeleteMeta = sql.prepare("DELETE FROM meta WHERE key = ?");
  const stmtClearMeta = sql.prepare("DELETE FROM meta");

  const stmtReadCol = sql.prepare("SELECT id, json FROM collection_rows WHERE collection = ? ORDER BY sort_order ASC");
  const stmtClearCol = sql.prepare("DELETE FROM collection_rows WHERE collection = ?");
  const stmtInsertCol = sql.prepare("INSERT OR REPLACE INTO collection_rows (collection, id, sort_order, json) VALUES (?, ?, ?, ?)");
  const stmtDeleteColRow = sql.prepare("DELETE FROM collection_rows WHERE collection = ? AND id = ?");

  const stmtReadAudit = sql.prepare("SELECT json FROM audit_rows ORDER BY seq ASC");
  const stmtClearAudit = sql.prepare("DELETE FROM audit_rows");
  const stmtInsertAudit = sql.prepare("INSERT INTO audit_rows (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadChatMsgs = sql.prepare("SELECT json FROM chat_messages ORDER BY seq ASC");
  const stmtClearChatMsgs = sql.prepare("DELETE FROM chat_messages");
  const stmtInsertChatMsg = sql.prepare("INSERT OR REPLACE INTO chat_messages (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadChatAtt = sql.prepare("SELECT json FROM chat_attachments ORDER BY seq ASC");
  const stmtClearChatAtt = sql.prepare("DELETE FROM chat_attachments");
  const stmtInsertChatAtt = sql.prepare("INSERT OR REPLACE INTO chat_attachments (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadOps = sql.prepare("SELECT json FROM operations_rows WHERE section = ? ORDER BY sort_order ASC");
  const stmtClearOps = sql.prepare("DELETE FROM operations_rows WHERE section = ?");
  const stmtInsertOps = sql.prepare("INSERT OR REPLACE INTO operations_rows (section, id, sort_order, json) VALUES (?, ?, ?, ?)");

  const stmtReadIssues = sql.prepare("SELECT json FROM design_issues ORDER BY seq ASC");
  const stmtClearIssues = sql.prepare("DELETE FROM design_issues");
  const stmtInsertIssue = sql.prepare("INSERT OR REPLACE INTO design_issues (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadIndexes = sql.prepare("SELECT json FROM design_indexes ORDER BY seq ASC");
  const stmtClearIndexes = sql.prepare("DELETE FROM design_indexes");
  const stmtInsertIndex = sql.prepare("INSERT OR REPLACE INTO design_indexes (seq, file_id, json) VALUES (?, ?, ?)");

  const stmtReadWorkOrders = sql.prepare("SELECT json FROM work_orders ORDER BY seq ASC");
  const stmtClearWorkOrders = sql.prepare("DELETE FROM work_orders");
  const stmtInsertWorkOrder = sql.prepare("INSERT OR REPLACE INTO work_orders (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadTrash = sql.prepare("SELECT json FROM reliability_trash ORDER BY seq ASC");
  const stmtClearTrash = sql.prepare("DELETE FROM reliability_trash");
  const stmtInsertTrash = sql.prepare("INSERT OR REPLACE INTO reliability_trash (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadPeriods = sql.prepare("SELECT json FROM reliability_periods ORDER BY seq ASC");
  const stmtClearPeriods = sql.prepare("DELETE FROM reliability_periods");
  const stmtInsertPeriod = sql.prepare("INSERT OR REPLACE INTO reliability_periods (seq, id, json) VALUES (?, ?, ?)");

  const stmtReadFinAudit = sql.prepare("SELECT json FROM reliability_financial_audit ORDER BY seq ASC");
  const stmtClearFinAudit = sql.prepare("DELETE FROM reliability_financial_audit");
  const stmtInsertFinAudit = sql.prepare("INSERT INTO reliability_financial_audit (seq, id, json) VALUES (?, ?, ?)");

  let committed = null;

  function resetTrackers() {
    committed = null;
  }

  function buildMetaSnapshot(db) {
    const meta = new Map();
    meta.set("schemaVersion", JSON.stringify(db.schemaVersion));
    meta.set("office", JSON.stringify(db.office));
    if (db.security !== undefined) meta.set("security", JSON.stringify(db.security));
    if (db.history !== undefined) meta.set("history", JSON.stringify(db.history));
    if (db.documentSequences !== undefined) meta.set("documentSequences", JSON.stringify(db.documentSequences));
    if (db.reliability !== undefined) {
      meta.set("reliability_meta", JSON.stringify({
        version: db.reliability.version ?? 1,
        ...(db.reliability.restoreGeneration !== undefined ? { restoreGeneration: db.reliability.restoreGeneration } : {})
      }));
    }
    if (db.operations !== undefined) {
      meta.set("operations_meta", JSON.stringify({ version: db.operations.version ?? 1 }));
    }
    if (db.designReview !== undefined) {
      meta.set("designReview_meta", JSON.stringify({ version: db.designReview.version ?? 1 }));
    }
    if (db.chat !== undefined) {
      meta.set("chat_meta", JSON.stringify({
        version: db.chat.version ?? 1,
        settings: db.chat.settings,
        preferences: db.chat.preferences,
        roots: db.chat.roots
      }));
    }
    if (db.workOrders !== undefined) {
      meta.set("workOrders_meta", JSON.stringify({ version: db.workOrders.version ?? 1 }));
    }
    return meta;
  }

  function syncAppendTable(keyFn, clearStmt, insertStmt, prevList, incomingList) {
    const nextSerialized = incomingList.map(item => JSON.stringify(item));
    const nextIds = incomingList.map(keyFn);
    if (
      prevList &&
      incomingList.length >= prevList.ids.length &&
      prevList.ids.every((idValue, index) => idValue === nextIds[index] && prevList.json[index] === nextSerialized[index])
    ) {
      for (let i = prevList.ids.length; i < incomingList.length; i++) {
        insertStmt.run(i + 1, nextIds[i], nextSerialized[i]);
      }
      return { ids: nextIds, json: nextSerialized };
    }
    if (prevList && incomingList.length === prevList.ids.length &&
        prevList.json.every((j, idx) => j === nextSerialized[idx] && prevList.ids[idx] === nextIds[idx])) {
      return prevList;
    }
    clearStmt.run();
    for (let i = 0; i < incomingList.length; i++) {
      insertStmt.run(i + 1, nextIds[i], nextSerialized[i]);
    }
    return { ids: nextIds, json: nextSerialized };
  }

  function syncIndexedArray(clearStmt, insertStmt, prev, rows, idFn) {
    const nextJson = rows.map(r => JSON.stringify(r));
    const nextIds = rows.map(idFn);
    if (prev && prev.ids.length === nextIds.length && prev.json.every((j, i) => j === nextJson[i] && prev.ids[i] === nextIds[i])) {
      return prev;
    }
    if (
      prev &&
      nextIds.length >= prev.ids.length &&
      prev.ids.every((idValue, idx) => idValue === nextIds[idx])
    ) {
      for (let i = 0; i < nextIds.length; i++) {
        if (i >= prev.ids.length || prev.json[i] !== nextJson[i]) {
          insertStmt.run(i + 1, nextIds[i], nextJson[i]);
        }
      }
      return { ids: nextIds, json: nextJson };
    }
    clearStmt.run();
    for (let i = 0; i < rows.length; i++) {
      insertStmt.run(i + 1, nextIds[i], nextJson[i]);
    }
    return { ids: nextIds, json: nextJson };
  }

  function writeSqlTransaction(db) {
    const nextMeta = buildMetaSnapshot(db);
    const nextCols = new Map();
    for (const c of COLLECTIONS) {
      const rows = db[c] || [];
      nextCols.set(c, {
        ids: rows.map(r => r.id),
        json: rows.map(r => JSON.stringify(r))
      });
    }
    const nextOps = new Map();
    if (db.operations) {
      for (const section of OPERATIONS_SECTIONS) {
        const rows = db.operations[section] || [];
        nextOps.set(section, {
          ids: rows.map((r, idx) => section === "costSnapshots" ? r.timeEntryId : (r.id || String(idx))),
          json: rows.map(r => JSON.stringify(r))
        });
      }
    }

    sql.exec("BEGIN IMMEDIATE");
    try {
      // Meta slice
      if (!committed) stmtClearMeta.run();
      const prevMeta = committed?.meta || new Map();
      for (const [k, v] of nextMeta) {
        if (!committed || prevMeta.get(k) !== v) stmtUpsertMeta.run(k, v);
      }
      if (committed) {
        for (const k of prevMeta.keys()) {
          if (!nextMeta.has(k)) stmtDeleteMeta.run(k);
        }
      }

      // Core 13 collections (incremental row-level diff)
      for (const c of COLLECTIONS) {
        const prev = committed?.collections?.get(c);
        const next = nextCols.get(c);
        if (!prev) {
          stmtClearCol.run(c);
          for (let i = 0; i < next.ids.length; i++) stmtInsertCol.run(c, next.ids[i], i, next.json[i]);
          continue;
        }
        const sameLength = prev.ids.length === next.ids.length;
        if (sameLength && prev.ids.every((idValue, i) => idValue === next.ids[i] && prev.json[i] === next.json[i])) {
          continue;
        }
        const prevById = new Map();
        for (let i = 0; i < prev.ids.length; i++) prevById.set(prev.ids[i], { order: i, json: prev.json[i] });
        const nextIdSet = new Set(next.ids);
        for (const idValue of prevById.keys()) {
          if (!nextIdSet.has(idValue)) stmtDeleteColRow.run(c, idValue);
        }
        for (let i = 0; i < next.ids.length; i++) {
          const old = prevById.get(next.ids[i]);
          if (!old || old.order !== i || old.json !== next.json[i]) {
            stmtInsertCol.run(c, next.ids[i], i, next.json[i]);
          }
        }
      }

      // Append logs
      const nextAudit = syncAppendTable(r => r.id, stmtClearAudit, stmtInsertAudit, committed?.audit, db.audit || []);
      const nextFinAudit = db.reliability
        ? syncAppendTable(r => r.id, stmtClearFinAudit, stmtInsertFinAudit, committed?.finAudit, db.reliability.financialAudit || [])
        : null;
      if (!db.reliability && (!committed || committed.finAudit?.ids?.length)) stmtClearFinAudit.run();

      // Reliability trash & periods
      const nextTrash = db.reliability
        ? syncIndexedArray(stmtClearTrash, stmtInsertTrash, committed?.trash, db.reliability.trash || [], r => r.id)
        : null;
      if (!db.reliability && (!committed || committed.trash?.ids?.length)) stmtClearTrash.run();
      const nextPeriods = db.reliability
        ? syncIndexedArray(stmtClearPeriods, stmtInsertPeriod, committed?.periods, db.reliability.periods || [], r => r.id)
        : null;
      if (!db.reliability && (!committed || committed.periods?.ids?.length)) stmtClearPeriods.run();

      // Operations sections
      for (const section of OPERATIONS_SECTIONS) {
        const prev = committed?.operations?.get(section);
        const next = nextOps.get(section);
        if (!next) {
          if (prev?.ids?.length || !committed) stmtClearOps.run(section);
          continue;
        }
        if (prev && prev.ids.length === next.ids.length && prev.ids.every((v, i) => v === next.ids[i] && prev.json[i] === next.json[i])) {
          continue;
        }
        stmtClearOps.run(section);
        for (let i = 0; i < next.ids.length; i++) stmtInsertOps.run(section, next.ids[i], i, next.json[i]);
      }

      // Design review
      const nextIssues = db.designReview
        ? syncIndexedArray(stmtClearIssues, stmtInsertIssue, committed?.issues, db.designReview.issues || [], r => r.id)
        : null;
      if (!db.designReview && (!committed || committed.issues?.ids?.length)) stmtClearIssues.run();
      const nextIndexes = db.designReview
        ? syncIndexedArray(stmtClearIndexes, stmtInsertIndex, committed?.indexes, db.designReview.indexes || [], r => r.fileId)
        : null;
      if (!db.designReview && (!committed || committed.indexes?.ids?.length)) stmtClearIndexes.run();

      // Chat
      const nextChatMsgs = db.chat
        ? syncIndexedArray(stmtClearChatMsgs, stmtInsertChatMsg, committed?.chatMsgs, db.chat.messages || [], r => r.id)
        : null;
      if (!db.chat && (!committed || committed.chatMsgs?.ids?.length)) stmtClearChatMsgs.run();
      const nextChatAtts = db.chat
        ? syncIndexedArray(stmtClearChatAtt, stmtInsertChatAtt, committed?.chatAtts, db.chat.attachments || [], r => r.id)
        : null;
      if (!db.chat && (!committed || committed.chatAtts?.ids?.length)) stmtClearChatAtt.run();

      // Work orders
      const nextWorkOrders = db.workOrders
        ? syncIndexedArray(stmtClearWorkOrders, stmtInsertWorkOrder, committed?.workOrders, db.workOrders.orders || [], r => r.id)
        : null;
      if (!db.workOrders && (!committed || committed.workOrders?.ids?.length)) stmtClearWorkOrders.run();

      sql.exec("COMMIT");
      committed = {
        meta: nextMeta,
        collections: nextCols,
        audit: nextAudit,
        finAudit: nextFinAudit,
        trash: nextTrash,
        periods: nextPeriods,
        operations: nextOps,
        issues: nextIssues,
        indexes: nextIndexes,
        chatMsgs: nextChatMsgs,
        chatAtts: nextChatAtts,
        workOrders: nextWorkOrders
      };
    } catch (error) {
      try { sql.exec("ROLLBACK"); } catch {}
      throw error;
    }
  }

  function hasData() {
    return !!stmtHasSchema.get();
  }

  function loadFromSql() {
    const snap = readDbSnapshotFrom({
      hasSchema: stmtHasSchema,
      getMeta: stmtGetMeta,
      readCol: stmtReadCol,
      readAudit: stmtReadAudit,
      readChatMsgs: stmtReadChatMsgs,
      readChatAtt: stmtReadChatAtt,
      readOps: stmtReadOps,
      readIssues: stmtReadIssues,
      readIndexes: stmtReadIndexes,
      readWorkOrders: stmtReadWorkOrders,
      readTrash: stmtReadTrash,
      readPeriods: stmtReadPeriods,
      readFinAudit: stmtReadFinAudit
    });
    if (!snap) return null;
    committed = snap.trackers;
    return snap.db;
  }

  function load() {
    if (!hasData() && fs.existsSync(legacyPath)) {
      const parsed = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
      if (parsed.schemaVersion !== 1 || !COLLECTIONS.every(c => Array.isArray(parsed[c])) || !Array.isArray(parsed.audit) || !parsed.office) {
        throw new Error("Unsupported or damaged state file; restore a verified backup.");
      }
      resetTrackers();
      writeSqlTransaction(parsed);
      const backupPath = path.join(dataDir, `state.json.pre-sqlite-${Date.now()}.bak`);
      try { fs.renameSync(legacyPath, backupPath); } catch {}
    }
    return loadFromSql();
  }

  function commitSync(db) {
    writeSqlTransaction(db);
  }

  async function commit(db) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        writeSqlTransaction(db);
        return;
      } catch (error) {
        const transient = error.errcode === 5 || (error.code === "ERR_SQLITE_ERROR" && /locked|busy/i.test(error.message)) || ["EPERM", "EACCES", "EBUSY"].includes(error.code);
        if (attempt === 3 || !transient) throw error;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    }
  }

  function close() {
    try { sql.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch {}
    try { sql.close(); } catch {}
  }

  return { dbPath, load, commit, commitSync, resetTrackers, close };
}

function readSnapshot(dataDir) {
  const dbPath = path.join(dataDir, "office.db");
  if (!fs.existsSync(dbPath)) return null;
  const sql = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const ready = sql.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('meta', 'collection_rows', 'audit_rows', 'chat_messages', 'chat_attachments', 'operations_rows', 'design_issues', 'design_indexes', 'work_orders', 'reliability_trash', 'reliability_periods', 'reliability_financial_audit')").get();
    if (!ready || ready.count < 12) return null;
    const snap = readDbSnapshotFrom(readQueries(sql));
    return snap ? snap.db : null;
  } finally {
    sql.close();
  }
}

function writeSnapshot(dataDir, next) {
  const storage = createStorage({ dataDir });
  try {
    storage.commitSync(next);
  } finally {
    storage.close();
  }
}

module.exports = createStorage;
module.exports.readSnapshot = readSnapshot;
module.exports.writeSnapshot = writeSnapshot;
