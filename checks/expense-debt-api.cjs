"use strict";
/* Isolated debt-only expense regression. Never opens or mutates office data. */
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, ".."), workRoot = path.resolve(root, "../../work");
const scratch = path.join(workRoot, "expense-debt-api-" + crypto.randomUUID());
const { issueSetupToken, readTestState, updateTestState, persistedSnapshot } = require("./setup-fixture.cjs");
const setupToken = issueSetupToken(scratch);
const report = { startedAt: new Date().toISOString(), mode: "isolated debt-only expense API", checks: [] };
let child, base, current, owner, stderr = "";
async function start() {
  let output = "";
  child = spawn(process.execPath, [path.join(root, "server.cjs")], {
    env: { ...process.env, PORT: "0", ARCHOFFICE_DATA_DIR: scratch },
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true
  });
  child.stderr.on("data", bytes => { stderr += bytes; });
  base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("isolated server timeout")), 10000);
    child.once("exit", code => { clearTimeout(timer); reject(Error("isolated server exit " + code + stderr)); });
    child.stdout.on("data", bytes => {
      output += bytes;
      const line = output.split(/\r?\n/).find(value => value.startsWith('{"url"'));
      if (line) { clearTimeout(timer); resolve(JSON.parse(line).url); }
    });
  });
}
async function stop() {
  if (child?.exitCode === null) await new Promise(resolve => { child.once("exit", resolve); child.kill("SIGTERM"); });
}
async function req(route, method = "GET", body, auth = current) {
  const headers = {};
  if (auth) { headers.cookie = auth.cookie; headers["x-csrf-token"] = auth.csrf; }
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(base + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text(); let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data, text, headers: response.headers };
}
const session = result => ({ cookie: result.headers.get("set-cookie").split(";")[0], csrf: result.data.csrfToken, user: result.data.user });
const raw = () => readTestState(scratch);
const savedRow = (collection, id) => raw()[collection].find(row => row.id === id);
async function create(collection, body) {
  const result = await req("/api/" + collection, "POST", body);
  assert.equal(result.status, 201, result.text); return result.data;
}
async function patch(collection, row, changes) {
  const result = await req("/api/" + collection + "/" + row.id, "PATCH", { version: row.version, ...changes });
  assert.equal(result.status, 200, result.text); return result.data;
}
async function check(name, run) { await run(); report.checks.push({ name, passed: true }); }
const paymentKeys = ["method", "reference", "fromAccountId", "toAccountId", "payerName", "payeeName", "chequeNumber", "chequeDate"];
const assertDebtOnly = row => {
  for (const key of paymentKeys) assert.equal(Object.hasOwn(row, key), false, key);
  assert.equal(row.settlementStatus, "CLEARED");
};
const projectBody = (clientId, code) => ({ code, name: "پروژه آزمون بدهی", clientId, managerId: owner.user.id, startDate: "2026-12-07", dueDate: "2027-01-30", currency: "IRR", budget: "1000" });
(async () => {
  try {
    fs.mkdirSync(scratch, { recursive: true }); await start();
    const setup = await req("/api/setup", "POST", { token: setupToken, officeName: "Expense debt QA", name: "مدیر آزمون", login: "owner", password: "Account-password-123" }, null);
    assert.equal(setup.status, 201, setup.text); current = owner = session(setup);
    const client = await create("clients", { name: "کارفرمای آزمون" });
    const project = await create("projects", projectBody(client.id, "EXPENSE-DEBT"));
    const source = await create("bankAccounts", { kind: "SOURCE", clientId: client.id, label: "حساب مشتری", holder: client.name, bank: "ملی", accountNumber: "123456789" });
    const destination = await create("bankAccounts", { kind: "DESTINATION", label: "حساب دفتر", holder: "دفتر", bank: "ملی", accountNumber: "987654321" });
    const cost = (amount, extra = {}) => ({ projectId: project.id, title: "هزینه اجرای پروژه", category: "سایر", date: "2026-12-07", currency: "IRR", amount, description: "بدهی جدید مشتری بابت هزینه دفتر", ...extra });
    const receipt = (amount, extra = {}) => ({ projectId: project.id, date: "2026-12-07", currency: "IRR", amount, method: "CARD", settlementStatus: "CLEARED", fromAccountId: source.id, toAccountId: destination.id, ...extra });
    const schedule = amount => ({ projectId: project.id, title: "مرحله پرداخت", dueDate: "2026-12-20", currency: "IRR", amount, status: "PLANNED" });
    const banksBefore = raw().bankAccounts;
    let expense, ignoredExpense;
    await check("Expense creation accepts debt details without any money-receipt or payment fields", async () => {
      expense = await create("expenses", cost("200")); assertDebtOnly(expense);
      assert.equal(expense.amount, "200"); assert.equal(raw().receipts.length, 0);
      assert.deepEqual(raw().bankAccounts, banksBefore);
    });
    await check("Legacy or forged transaction input on a new expense is ignored and cannot create money movement", async () => {
      ignoredExpense = await create("expenses", cost("50", { method: "CHEQUE", settlementStatus: "CANCELLED", reference: "REF-1", fromAccountId: "invalid-bank", toAccountId: source.id, payerName: "پرداخت‌کننده", payeeName: "دریافت‌کننده", chequeNumber: "1234", chequeDate: "2026-12-20", invoiceId: "invalid-invoice", paymentStageId: "invalid-stage", receipts: [{ amount: "50" }] }));
      assertDebtOnly(ignoredExpense); assert.equal(raw().receipts.length, 0);
      assert.deepEqual(raw().bankAccounts, banksBefore);
    });
    await check("Ordinary expense editing changes debt only and keeps receipt totals and bank rows unchanged", async () => {
      expense = await patch("expenses", expense, { amount: "300", description: "شرح اصلاح‌شده", method: "CARD", fromAccountId: destination.id, toAccountId: source.id });
      assertDebtOnly(expense); assert.equal(expense.amount, "300"); assert.equal(raw().receipts.length, 0);
      assert.deepEqual(raw().bankAccounts, banksBefore);
    });
    await check("Invalid amounts currency dates and stale versions fail atomically", async () => {
      const before = persistedSnapshot(scratch);
      for (const changes of [{ amount: "0" }, { amount: "-1" }, { amount: "1.2" }, { currency: "USD" }, { date: "2026-02-31" }]) {
        const result = await req("/api/expenses/" + expense.id, "PATCH", { version: expense.version, ...changes });
        assert.equal(result.status, 400, result.text);
      }
      assert.equal((await req("/api/expenses/" + expense.id, "PATCH", { version: expense.version - 1, amount: "299" })).status, 409);
      assert.equal(persistedSnapshot(scratch), before);
    });
    const employee = await create("employees", { name: "کارمند آزمون", role: "ARCHITECT", active: true, financeAccess: false, capacityHours: 8, login: "member", password: "Account-password-123" });
    const memberLogin = await req("/api/login", "POST", { login: "member", password: "Account-password-123" }, null);
    assert.equal(memberLogin.status, 200, memberLogin.text); const member = session(memberLogin);
    await check("Financial write permission and owner-only expense deletion remain enforced", async () => {
      const before = persistedSnapshot(scratch);
      assert.equal((await req("/api/expenses", "POST", cost("1"), member)).status, 403);
      assert.equal((await req("/api/expenses/" + expense.id, "DELETE", { version: expense.version }, member)).status, 403);
      assert.equal(persistedSnapshot(scratch), before); assert.ok(savedRow("employees", employee.id));
    });
    // Seed old-format rows only while this independent fixture's writer is stopped.
    await stop(); const timestamp = new Date().toISOString();
    const pendingLegacy = { ...cost("75"), id: crypto.randomUUID(), version: 1, createdAt: timestamp, updatedAt: timestamp, method: "CHEQUE", settlementStatus: "PENDING", fromAccountId: destination.id, toAccountId: source.id, payerName: "دفتر", payeeName: "پیمانکار", reference: "legacy-ref", chequeNumber: "LEGACY-123", chequeDate: "2026-12-20" };
    const cancelledLegacy = { ...cost("999"), id: crypto.randomUUID(), version: 1, createdAt: timestamp, updatedAt: timestamp, method: "CASH", settlementStatus: "CANCELLED", reference: "old-cancelled" };
    updateTestState(scratch, seeded => { seeded.expenses.push(pendingLegacy, cancelledLegacy); });
    await start(); const login = await req("/api/login", "POST", { login: "owner", password: "Account-password-123" }, null); assert.equal(login.status, 200, login.text); current = owner = session(login);
    await check("Legacy expense editing preserves all transaction metadata and historical cancellation status", async () => {
      for (const legacy of [pendingLegacy, cancelledLegacy]) {
        const edited = await patch("expenses", legacy, { description: "ویرایش شرح سابقه قدیمی", method: "TRANSFER", settlementStatus: "CLEARED", reference: "REPLACE", fromAccountId: "replace", chequeDate: "invalid" });
        for (const key of [...paymentKeys, "settlementStatus"]) assert.equal(edited[key], legacy[key], key);
      }
      assert.equal(raw().receipts.length, 0); assert.deepEqual(raw().bankAccounts, banksBefore);
    });
    let received, stage;
    await check("Only the receipts endpoint records received money; cost debts allow its exact capacity", async () => {
      // Contract 1000 + recorded costs 300 + 50 + old pending 75 = 1425.
      received = await create("receipts", receipt("425"));
      assert.equal(raw().receipts.length, 1); assert.equal(received.amount, "425");
      stage = await create("paymentStages", schedule("1000"));
      assert.equal((await req("/api/receipts", "POST", receipt("1"))).status, 400);
      assert.equal((await req("/api/paymentStages", "POST", schedule("1"))).status, 400);
      assert.deepEqual(raw().bankAccounts, banksBefore);
    });
    await check("Receipts linked to a payment stage are counted once and cancelled legacy expense adds no capacity", async () => {
      await create("receipts", receipt("600", { paymentStageId: stage.id }));
      assert.equal(raw().receipts.length, 2);
      assert.equal((await req("/api/receipts", "POST", receipt("1"))).status, 400);
      assert.equal(raw().receipts.reduce((sum, row) => sum + Number(row.amount), 0), 1025);
    });
    await check("Expense reduction or deletion cannot reduce debt below receipts and reserved stages", async () => {
      const before = persistedSnapshot(scratch);
      assert.equal((await req("/api/expenses/" + expense.id, "PATCH", { version: expense.version, amount: "299" })).status, 400);
      assert.equal((await req("/api/expenses/" + expense.id, "DELETE", { version: expense.version })).status, 400);
      assert.equal((await req("/api/expenses/" + pendingLegacy.id, "PATCH", { version: savedRow("expenses", pendingLegacy.id).version, amount: "74" })).status, 400);
      assert.equal(persistedSnapshot(scratch), before);
    });
    await check("Adding cost after allocation increases debt without automatically adding any receipt", async () => {
      const before = raw().receipts;
      expense = await patch("expenses", expense, { amount: "310" });
      assert.deepEqual(raw().receipts, before); assertDebtOnly(expense);
      await create("receipts", receipt("10"));
      assert.equal((await req("/api/receipts", "POST", receipt("1"))).status, 400);
    });
    await check("Competing receipts stay serialized at contract plus debt-only expense ceiling", async () => {
      const another = await create("projects", projectBody(client.id, "EXPENSE-CONCURRENT"));
      await create("expenses", cost("100", { projectId: another.id }));
      const results = await Promise.all(["600", "600"].map(amount => req("/api/receipts", "POST", receipt(amount, { projectId: another.id, method: "CASH" }))));
      assert.deepEqual(results.map(value => value.status).sort(), [201, 400]);
      assert.equal(raw().receipts.filter(row => row.projectId === another.id).length, 1);
    });
    assert.equal(stderr, ""); report.passed = true;
  } catch (error) {
    report.passed = false; report.failure = { message: error.message, stack: error.stack, stderr }; process.exitCode = 1;
  } finally {
    await stop(); report.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.join(root, "verification"), { recursive: true });
    fs.writeFileSync(path.join(root, "verification/expense-debt-api.json"), JSON.stringify(report, null, 2));
    if (scratch.startsWith(workRoot + path.sep)) fs.rmSync(scratch, { recursive: true, force: true });
    console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, failure: report.failure }, null, 2));
  }
})();
