"use strict";
(() => {
  const A = window.AO;
  const e = value => A.esc(String(value ?? ""));
  const l = (fa, en) => A.l(fa, en);
  const rows = name => A.data[name] || [];
  const find = (name, id) => rows(name).find(item => item.id === id);
  const today = () => A.today();
  const digits = value => {
    const text = String(value ?? "").trim();
    return A.latinDigits ? A.latinDigits(text) : text.replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/٬/g, ",").replace(/٫/g, ".");
  };
  const currencyLabel = currency => A.currencyLabel ? A.currencyLabel(currency) : ({ IRR: l("ریال", "IRR"), EUR: l("یورو", "EUR"), USD: l("دلار", "USD") })[currency] || currency;
  const localNumber = value => A.localDigits ? A.localDigits(value) : A.state.lang === "fa" ? String(value).replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]).replace(/,/g, "٬").replace(/\./g, "٫") : String(value);
  const scale = amount => {
    const text = digits(amount || "0");
    if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return 0n;
    const negative = text.startsWith("-");
    const [whole, fraction = ""] = text.replace(/^-/, "").split(".");
    const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    return negative ? -result : result;
  };
  const decimal = amount => `${amount < 0n ? "-" : ""}${(amount < 0n ? -amount : amount) / 100n}.${String((amount < 0n ? -amount : amount) % 100n).padStart(2, "0")}`;
  const sum = items => items.reduce((total, item) => total + scale(item.amount), 0n);
  const amountLabel = (value, currency = "IRR") => {
    const numeric = typeof value === "bigint" ? decimal(value) : digits(value || "0");
    const [whole, fraction = ""] = numeric.split(".");
    const formatted = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (currency === "IRR" || !fraction || /^0+$/.test(fraction) ? "" : `.${fraction.padEnd(2, "0").slice(0, 2)}`);
    return `${localNumber(formatted)} ${currencyLabel(currency)}`;
  };
  // Use the ledger's formatter and bidi wrapper for every displayed amount.
  // The fallback supports standalone finance fixtures without the locale module.
  const amountText = (value, currency = "IRR") => `<bdi class="money">${A.money ? A.money(typeof value === "bigint" ? decimal(value) : digits(value || "0"), currency) : e(amountLabel(value, currency))}</bdi>`;
  const displayName = item => A.displayName ? A.displayName(item) : item?.name || item?.title || "";
  const projects = () => [...rows("projects"), ...(A.data.history?.projects || [])];
  const projectById = id => projects().find(item => item.id === id);
  const projectName = id => {
    const project = projectById(id);
    return project ? displayName(project) + (project.deletedAt || project.archived ? l(" (حذف‌شده؛ سوابق محفوظ)", " (deleted; history retained)") : "") : l("پروژه نامشخص", "Unknown project");
  };
  const accountName = id => {
    const account = find("bankAccounts", id);
    return account ? `${account.label} · ${account.holder || ""} · ${account.iban || account.accountNumber || account.cardNumber || ""}` : "—";
  };
  const financialKinds = ["expenses", "receipts", "paymentStages"];
  const names = () => ({ receipts: l("دریافت‌ها", "Receipts"), expenses: l("هزینه‌ها", "Expenses"), paymentStages: l("مراحل پرداخت", "Payment schedule"), bankAccounts: l("حساب‌های بانکی", "Bank accounts") });
  const methodName = value => ({ CASH: l("نقدی", "Cash"), TRANSFER: l("انتقال بانکی", "Bank transfer"), CARD: l("کارت", "Card"), CHEQUE: l("چک", "Cheque") })[value] || value;
  const settlement = item => item.settlementStatus || (item.method === "CHEQUE" ? "PENDING" : "CLEARED");
  const settlementName = value => ({ PENDING: l("در انتظار وصول", "Pending clearance"), CLEARED: l("وصول / پرداخت تأییدشده", "Cleared / confirmed"), CANCELLED: l("لغوشده", "Cancelled") })[value] || value;
  const statusName = value => ({ DRAFT: l("پیش‌نویس", "Draft"), ISSUED: l("صادرشده", "Issued"), CANCELLED: l("باطل‌شده", "Cancelled"), PLANNED: l("برنامه‌ریزی‌شده", "Planned"), DUE: l("سررسید", "Due"), PAID: l("تسویه‌شده", "Paid"), PARTIAL: l("دریافت جزئی", "Part paid") })[value] || value;
  const invoicePaid = id => id ? sum(rows("receipts").filter(item => item.invoiceId === id && settlement(item) === "CLEARED")) : 0n;
  const stagePaid = id => id ? sum(rows("receipts").filter(item => item.paymentStageId === id && settlement(item) === "CLEARED")) : 0n;
  const allocated = (field, id) => id ? sum(rows("receipts").filter(item => item[field] === id && settlement(item) !== "CANCELLED")) : 0n;
  const financialTotals = (projectId, currency, replacementCollection = "", replacement = null, oldId = "") => {
    const source = collection => rows(collection).filter(item => !(collection === replacementCollection && item.id === oldId)).concat(collection === replacementCollection && replacement ? [replacement] : []).filter(item => item.projectId === projectId && item.currency === currency);
    const project = projectById(projectId);
    const expenses = source("expenses").filter(item => settlement(item) !== "CANCELLED");
    const receipts = source("receipts").filter(item => settlement(item) !== "CANCELLED");
    const stages = source("paymentStages").filter(item => item.status !== "CANCELLED");
    const obligation = (project?.currency === currency ? scale(project.budget) : 0n) + sum(expenses);
    const received = sum(receipts);
    const reserved = stages.reduce((total, stage) => {
      const remaining = scale(stage.amount) - (stage.id ? sum(receipts.filter(item => item.paymentStageId === stage.id)) : 0n);
      return total + (remaining > 0n ? remaining : 0n);
    }, 0n);
    return { obligation, received, cleared: sum(receipts.filter(item => settlement(item) === "CLEARED")), pending: sum(receipts.filter(item => settlement(item) === "PENDING")), reserved, allocation: received + reserved };
  };
  const nonnegative = value => value > 0n ? value : 0n;
  const receiptBalance = (projectId, currency, stageId = "", oldId = "") => {
    const before = financialTotals(projectId, currency);
    const ledger = financialTotals(projectId, currency, "receipts", null, oldId);
    const previousExcess = nonnegative(before.allocation - before.obligation);
    let available = nonnegative(ledger.obligation + previousExcess - ledger.allocation);
    const stage = find("paymentStages", stageId);
    if (stage && stage.projectId === projectId && stage.currency === currency && stage.status !== "CANCELLED") {
      const stageRemaining = nonnegative(scale(stage.amount) - sum(rows("receipts").filter(item => item.id !== oldId && item.projectId === projectId && item.currency === currency && item.paymentStageId === stageId && settlement(item) !== "CANCELLED")));
      available = available + stageRemaining > stageRemaining ? stageRemaining : available + stageRemaining;
    }
    const old = find("receipts", oldId), invoice = find("invoices", old?.invoiceId);
    if (invoice) {
      const invoiceRemaining = nonnegative(scale(invoice.amount) - sum(rows("receipts").filter(item => item.id !== oldId && item.invoiceId === invoice.id && settlement(item) !== "CANCELLED")));
      if (available > invoiceRemaining) available = invoiceRemaining;
    }
    return { ...ledger, debt: nonnegative(ledger.obligation - ledger.cleared), available };
  };
  const receiptLimitMessage = (record, old) => {
    const totals = receiptBalance(record.projectId, record.currency, record.paymentStageId, old.id || "");
    return l("کل بدهی ایجادشده: ", "Total obligation: ") + amountLabel(totals.obligation, record.currency) + l("؛ دریافت‌های وصول‌شده قبلی: ", "; previous cleared receipts: ") + amountLabel(totals.cleared, record.currency) + l("؛ مانده بدهی پس از وصول: ", "; debt after cleared receipts: ") + amountLabel(totals.debt, record.currency) + (totals.pending ? l("؛ دریافت در انتظار وصول: ", "; pending receipts: ") + amountLabel(totals.pending, record.currency) : "") + (totals.reserved ? l("؛ تعهد باقی‌مانده مراحل: ", "; unfunded schedule: ") + amountLabel(totals.reserved, record.currency) : "") + l("؛ حداکثر مبلغ قابل ثبت برای این دریافت: ", "; maximum amount for this receipt: ") + amountLabel(totals.available, record.currency) + (old.id ? l(". این محاسبه بدون احتساب دریافت در حال ویرایش است.", ". This calculation excludes the receipt being edited.") : ".");
  };
  function receiptBalanceContent(projectId, currency = "", stageId = "", oldId = "", value = "", status = "") {
    const project = projectById(projectId);
    if (!project) return `<p class="mini-note">${l("برای نمایش مانده قابل دریافت، پروژه را انتخاب کنید.", "Choose a project to see the amount available to receive.")}</p>`;
    currency ||= project.currency;
    if (currency !== project.currency) return `<p class="mini-note">${l("ارز دریافت باید با ارز پروژه یکسان باشد.", "Receipt currency must match the project currency.")}</p>`;
    const totals = receiptBalance(projectId, currency, stageId, oldId);
    const attempted = digits(value).replace(/,/g, ""), over = status !== "CANCELLED" && /^\d+(?:\.\d{1,2})?$/.test(attempted) && scale(attempted) > totals.available;
    return `${status === "CANCELLED" ? `<p class="mini-note">${l("این دریافت لغوشده است و اثری بر بدهی یا ظرفیت دریافت ندارد. سقف زیر فقط در صورت فعال‌کردن دریافت اعمال می‌شود.", "This receipt is cancelled and has no debt or capacity effect. The limit below applies only if the receipt is reactivated.")}</p>` : ""}<h3>${l("مانده قابل دریافت پروژه", "Amount available to receive")}</h3><p>${l("جمع قرارداد و هزینه‌ها (پیش از دریافت‌ها): ", "Contract plus expenses (before receipts): ")}${amountText(totals.obligation, currency)}</p><p>${l("دریافت‌های وصول‌شده قبلی: ", "Previous cleared receipts: ")}${amountText(totals.cleared, currency)} · ${l("مانده بدهی پس از وصول: ", "Debt after cleared receipts: ")}${amountText(totals.debt, currency)}</p>${totals.pending ? `<p>${l("دریافت در انتظار وصول: ", "Pending receipts: ")}${amountText(totals.pending, currency)}</p>` : ""}${totals.reserved ? `<p>${l("تعهد باقی‌مانده مراحل پرداخت: ", "Unfunded payment schedule: ")}${amountText(totals.reserved, currency)}</p>` : ""}<p><strong>${status === "CANCELLED" ? l("حداکثر مبلغ در صورت فعال‌کردن دریافت: ", "Maximum if this receipt is reactivated: ") : l("حداکثر مبلغ قابل ثبت برای این دریافت: ", "Maximum amount for this receipt: ")}<span data-receipt-available>${amountText(totals.available, currency)}</span></strong></p>${oldId ? `<p class="mini-note">${l("در محاسبه بالا، دریافت در حال ویرایش کنار گذاشته شده تا مبلغ جدید جایگزین آن شود.", "The receipt being edited is excluded above so its new amount replaces the old one.")}</p>` : ""}${totals.pending || totals.reserved ? `<p class="mini-note">${l("دریافت‌های در انتظار وصول و تعهد مراحل، سقف ثبت را رزرو می‌کنند؛ دریافت مرتبط با مرحله دوباره شمرده نمی‌شود.", "Pending receipts and scheduled commitments reserve entry capacity; a receipt linked to a stage is counted once.")}</p>` : ""}${over ? `<p class="input-warning" role="status">${l("مبلغ واردشده از سقف مجاز این دریافت بیشتر است.", "The entered amount exceeds the maximum for this receipt.")}</p>` : ""}`;
  }
  function refreshReceiptBalance(form) {
    const panel = form?.querySelector?.("[data-receipt-balance]");
    if (!panel) return;
    const value = name => form.elements[name]?.value || "";
    panel.innerHTML = receiptBalanceContent(value("projectId"), value("currency"), value("paymentStageId"), panel.dataset.receiptId || "", value("amount"), value("settlementStatus"));
  }
  const validateDebtLimit = (collection, record, old) => {
    for (const [projectId, currency] of new Map([[`${record.projectId}:${record.currency}`, [record.projectId, record.currency]], ...(old.id ? [[`${old.projectId}:${old.currency}`, [old.projectId, old.currency]]] : [])]).values()) {
      const before = financialTotals(projectId, currency), after = financialTotals(projectId, currency, collection, record, old.id || "");
      const previousExcess = before.allocation > before.obligation ? before.allocation - before.obligation : 0n;
      if (after.allocation > after.obligation && after.allocation - after.obligation > previousExcess) throw new Error(collection === "receipts" ? l("مبلغ این دریافت از مانده قابل ثبت بیشتر است. ", "This receipt exceeds the amount available to record. ") + receiptLimitMessage(record, old) : l("جمع دریافت‌ها و مانده مراحل پرداخت نباید از مبلغ قرارداد به‌علاوه هزینه‌های ثبت‌شده پروژه بیشتر شود. دریافت مرتبط با یک مرحله فقط یک‌بار محاسبه می‌شود.", "Receipts plus the unfunded payment schedule must not exceed the contract plus recorded project expenses. A receipt linked to a stage is counted only once."));
    }
  };
  const stat = (title, value, currency, note) => {
    // Finance totals are scaled by 100; convert before formatting, and remove
    // an all-zero fraction so A.n retains exact BigInt formatting for integers.
    const number = (typeof value === "bigint" ? decimal(value) : digits(value || "0")).replace(/\.0+$/, "");
    return A.kpi(title, A.n(number), currencyLabel(currency), note);
  };
  const table = (headers, content) => `<article class="panel"><div class="table-wrap"><table><thead><tr>${headers.map(value => `<th>${e(value)}</th>`).join("")}</tr></thead><tbody>${content.length ? content.join("") : `<tr><td colspan="${headers.length}"><div class="empty-inline">${l("هنوز اطلاعاتی ثبت نشده است.", "No records yet.")}</div></td></tr>`}</tbody></table></div></article>`;
  const cell = text => `<td>${text}</td>`;
  const editButton = (collection, id) => A.btn(l("مشاهده و ویرایش", "View & edit"), "finance-edit", `${collection}:${id}`);
  const deleteButton = (collection, id) => A.canDelete?.() ? A.btn(l("حذف", "Delete"), "finance-delete", `${collection}:${id}`, "danger") : "";
  const permissionNotice = () => `<div class="notice">${l("دسترسی این بخش فقط برای مدیر دفتر و کارکنانی است که مجوز امور مالی به آن‌ها داده شده است.", "Only the office owner and staff explicitly granted financial access may use this area.")}</div>`;
  const financeProject = () => {
    const id = A.state.view === "project" && A.state.projectTab === "finance" ? A.state.projectId : A.state.financeProjectId;
    return projectById(id) ? id : "";
  };
  const selectedRows = collection => rows(collection).filter(item => !financeProject() || item.projectId === financeProject());
  const belongsToProject = (account, project) => !!account && !!project && account.kind === "SOURCE" && (account.clientId ? account.clientId === project.clientId : account.projectId === project.id);

  function summary() {
    const selectedProjects = projects().filter(item => !financeProject() || item.id === financeProject());
    const currencies = [...new Set(selectedProjects.map(item => item.currency).concat(selectedRows("paymentStages").map(item => item.currency), selectedRows("receipts").map(item => item.currency), selectedRows("expenses").map(item => item.currency)))];
    if (!currencies.length) currencies.push(A.data.office?.currency || "IRR");
    return currencies.map(currency => {
      const stages = selectedRows("paymentStages").filter(item => item.currency === currency && item.status !== "CANCELLED");
      const receipts = selectedRows("receipts").filter(item => item.currency === currency && settlement(item) === "CLEARED");
      const chargeableExpenses = selectedRows("expenses").filter(item => item.currency === currency && settlement(item) !== "CANCELLED");
      const pending = sum(selectedRows("receipts").filter(item => item.currency === currency && settlement(item) === "PENDING"));
      const outstanding = stages.reduce((total, stage) => total + (scale(stage.amount) - stagePaid(stage.id)), 0n);
      const contract = selectedProjects.filter(project => project.currency === currency).reduce((total, project) => total + scale(project.budget), 0n);
      const obligation = contract + sum(chargeableExpenses), cleared = sum(receipts), balance = cleared - obligation;
      const ledgers = selectedProjects.map(project => financialTotals(project.id, currency));
      const allocation = ledgers.reduce((total, ledger) => total + ledger.allocation, 0n);
      const available = ledgers.reduce((total, ledger) => total + (ledger.obligation > ledger.allocation ? ledger.obligation - ledger.allocation : 0n), 0n);
      const legacyExcess = ledgers.some(ledger => ledger.allocation > ledger.obligation);
      const balanceNote = balance < 0n ? l("بدهی باقی‌مانده کارفرما به دفتر", "Remaining client debt to the office") : balance > 0n ? l("مازاد دریافت قدیمی؛ نیازمند اصلاح سوابق", "Historical excess receipt; correct the records") : l("تسویه کامل مالی پروژه؛ وضعیت اجرایی تغییر نمی‌کند", "Financially settled; execution status is unchanged");
      return `<section aria-label="${e(currencyLabel(currency))}"><div class="section-kicker">${e(currencyLabel(currency))} · ${l("هر پروژه و هر ارز مستقل محاسبه می‌شود", "Each project and currency is calculated separately")}</div><div class="kpi-grid">${stat(l("مانده آغازین قرارداد", "Opening contract balance"), -contract, currency, l("مبلغ قرارداد با علامت منفی", "Contract amount entered as a negative balance"))}${stat(l("هزینه افزوده به بدهی", "Expenses added to client debt"), sum(chargeableExpenses), currency, l("تمام هزینه‌های ثبت‌شده به‌جز لغوشده", "All recorded expenses except cancelled entries"))}${stat(l("کل بدهی ایجادشده", "Total client obligation"), -obligation, currency, l("مبلغ قرارداد + هزینه‌ها؛ پیش از کسر دریافت‌های قبلی", "Contract plus expenses, before deducting previous receipts"))}${stat(l("دریافت وصول‌شده", "Cleared receipts"), cleared, currency, l("در انتظار وصول: ", "Pending clearance: ") + amountLabel(pending, currency))}${stat(l("مانده بدهی کارفرما", "Client debt balance"), balance, currency, balanceNote)}${stat(l("تعهد باقی‌مانده مراحل پرداخت", "Unfunded payment schedule"), ledgers.reduce((total, ledger) => total + ledger.reserved, 0n), currency, l("پس از کسر دریافت‌های مرتبط؛ بدون ثبت دریافت جدید", "After linked receipts; no new receipt is recorded"))}</div><p class="mini-note">${l("مانده مالی = دریافت وصول‌شده − (مبلغ قرارداد + هزینه‌های ثبت‌شده غیرلغوشده). جمع مراحل پرداخت: ", "Financial balance = cleared receipts − (contract + non-cancelled recorded expenses). Payment schedule total: ")}${amountText(sum(stages), currency)} · ${l("مانده مراحل: ", "Schedule balance: ")}${amountText(outstanding, currency)} · ${l("دریافت و تعهد بدون تکرار: ", "Receipts and commitments counted once: ")}${amountText(allocation, currency)} · ${l("ظرفیت دریافت یا مرحله جدید: ", "Available for a new receipt or stage: ")}${amountText(available, currency)}</p>${legacyExcess ? `<div class="notice">${l("در سوابق قبلی مبلغی بیش از بدهی ثبت شده است؛ فقط اصلاحی که این مازاد را بیشتر نکند پذیرفته می‌شود.", "Existing records exceed the client obligation. Only corrections that do not increase that excess are allowed.")}</div>` : ""}</section>`;
    }).join("");
  }

  function expensesTable() {
    return table([l("عنوان هزینه / پروژه", "Expense / project"), l("دسته هزینه", "Category"), l("تاریخ هزینه", "Expense date"), l("مبلغ افزوده به بدهی", "Amount added to debt"), l("توضیحات", "Description"), l("پیوست / اقدام", "Files / action")], selectedRows("expenses").map(item => {
      const files = rows("files").filter(file => file.scope === "FINANCE" && file.financeType === "expenses" && file.financeId === item.id);
      const cancelled = settlement(item) === "CANCELLED";
      return `<tr>${cell(`<strong>${e(item.title)}</strong><div class="cell-meta">${e(projectName(item.projectId))}</div>`)}${cell(e(item.category || "—"))}${cell(A.date(item.date))}${cell(`${amountText(item.amount, item.currency)}<div>${A.badge(cancelled ? l("لغوشده؛ بدون اثر بر بدهی", "Cancelled; no debt effect") : l("افزوده به بدهی پروژه", "Added to project debt"), cancelled ? "gray" : "amber")}</div>`)}${cell(e(item.description || "—"))}${cell(`${A.badge(`${A.n(files.length)} ${l("سند خصوصی", "private files")}`, "gray")}<div class="inline-actions">${editButton("expenses", item.id)}${deleteButton("expenses", item.id)}</div>`)}</tr>`;
    }));
  }

  function moneyMovementTable(collection) {
    return table([l("شرح / پروژه", "Description / project"), l("تاریخ / مبلغ", "Date / amount"), l("نحوه پرداخت / مرجع", "Method / reference"), l("از حساب", "From account"), l("به حساب", "To account"), l("پیوست / اقدام", "Files / action")], selectedRows(collection).map(item => {
      const stage = find("paymentStages", item.paymentStageId);
      const associated = stage?.title || "";
      const files = rows("files").filter(file => file.scope === "FINANCE" && file.financeType === collection && file.financeId === item.id);
      return `<tr>${cell(`<strong>${e(item.title || item.description || associated || methodName(item.method))}</strong><div class="cell-meta">${e(projectName(item.projectId))}${associated ? ` · ${e(associated)}` : ""}</div>`)}${cell(`${A.date(item.date)}<div>${amountText(item.amount, item.currency)}</div>${A.badge(settlementName(settlement(item)), settlement(item) === "CLEARED" ? "" : settlement(item) === "CANCELLED" ? "gray" : "amber")}`)}${cell(`${e(methodName(item.method))}<div class="cell-meta">${e(item.reference || "—")}</div>${item.method === "CHEQUE" ? `<div class="cell-meta">${e(item.chequeNumber)} · ${A.date(item.chequeDate)}</div>` : ""}`)}${cell(`<div>${e(accountName(item.fromAccountId))}</div><div class="cell-meta">${e(item.payerName)}</div>`)}${cell(`<div>${e(accountName(item.toAccountId))}</div><div class="cell-meta">${e(item.payeeName)}</div>`)}${cell(`${A.badge(`${A.n(files.length)} ${l("سند خصوصی", "private files")}`, "gray")}<div class="inline-actions">${editButton(collection, item.id)}${deleteButton(collection, item.id)}</div>`)}</tr>`;
    }));
  }

  function stagesTable() {
    return table([l("مرحله / پروژه", "Stage / project"), l("سررسید", "Due date"), l("مبلغ برنامه", "Scheduled amount"), l("دریافت مرتبط", "Linked receipts"), l("مانده", "Balance"), l("وضعیت محاسبه‌شده", "Calculated status"), l("اقدام", "Action")], selectedRows("paymentStages").map(item => {
      const paid = stagePaid(item.id), balance = scale(item.amount) - paid;
      const status = balance <= 0n ? "PAID" : paid > 0n ? "PARTIAL" : item.dueDate < today() ? "DUE" : "PLANNED";
      return `<tr>${cell(`<strong>${e(item.title)}</strong><div class="cell-meta">${e(projectName(item.projectId))}</div>`)}${cell(A.date(item.dueDate))}${cell(amountText(item.amount, item.currency))}${cell(amountText(paid, item.currency))}${cell(amountText(balance, item.currency))}${cell(A.badge(statusName(status), status === "DUE" ? "red" : status === "PAID" ? "" : "amber"))}${cell(`<div class="inline-actions">${editButton("paymentStages", item.id)}${deleteButton("paymentStages", item.id)}</div>`)}</tr>`;
    }));
  }

  A.views.finance = () => {
    if (!A.canFinance()) return permissionNotice();
    const tab = financialKinds.includes(A.state.financeTab) ? A.state.financeTab : "expenses";
    const tabNames = names();
    const buttonText = { receipts: l("ثبت دریافت", "New receipt"), expenses: l("ثبت هزینه", "New expense"), paymentStages: l("مرحله پرداخت جدید", "New payment stage") };
    const content = tab === "paymentStages" ? stagesTable() : tab === "expenses" ? expensesTable() : moneyMovementTable(tab);
    const projectFilter = A.state.view === "project" && A.state.projectTab === "finance" ? `<strong>${e(projectName(financeProject()))}</strong>` : A.select("financeProject", l("پروژه", "Project"), [["", l("همه پروژه‌ها", "All projects")], ...projects().map(project => [project.id, `${project.code} · ${projectName(project.id)}`])], financeProject(), 'data-finance-project="true"');
    return A.heading(l("امور مالی پروژه‌ها", "Project finance"), l("دریافت، هزینه و مسیر هر پرداخت؛ با پیوست خصوصی و سابقه ویرایش", "Cash flow and payment trails with private files and edit history"), A.btn(buttonText[tab], "finance-new", tab, "primary")) + `<div class="toolbar finance-toolbar"><div class="filter-group">${projectFilter}</div>${A.badge(l("دسترسی مالی تأییدشده", "Financial access granted"))}</div>${summary()}<div class="tabs" role="tablist" aria-label="${l("بخش مالی", "Finance sections")}">${financialKinds.map(kind => `<button type="button" role="tab" aria-selected="${kind === tab}" class="${kind === tab ? "active" : ""}" data-action="finance-tab" data-id="${kind}">${e(tabNames[kind])}</button>`).join("")}</div>${content}<p class="mini-note">${l("اطلاعات قابل ثبت و ویرایش است و هر تغییر در سابقه ثبت می‌شود. این دفتر مالی عملیاتی جای دفتر کل رسمی، محاسبه مالیات یا تأیید بانک را نمی‌گیرد.", "Entries can be created and edited, with changes recorded in the audit history. This operational finance register does not replace a statutory general ledger, tax calculation or bank confirmation.")}</p>`;
  };

  function projectsField(value, locked) {
    if (locked) return `<div class="full finance-project-context"><span>${l("ثبت برای پروژه", "Recording for project")}</span><strong>${e(projectName(value))}</strong><input type="hidden" name="projectId" value="${e(value)}"></div>`;
    return A.select("projectId", l("پروژه", "Project"), [["", "-------"], ...rows("projects").map(project => [project.id, `${project.code} · ${displayName(project)}`])], value, "required data-finance-form-project");
  }
  function currencyField(value, projectId) {
    return A.select("currency", l("واحد پول", "Currency"), [["", "-------"], ...["IRR", "EUR", "USD"].map(currency => [currency, currencyLabel(currency)])], value || "", "required data-finance-currency");
  }
  function amountField(value) {
    return A.field("amount", l("مبلغ", "Amount"), value || "", "text", `required inputmode="decimal" dir="ltr" maxlength="28" data-money placeholder="${localNumber("15,000,000")}"`);
  }
  function accountOptions(kind, projectId) {
    const project = projectById(projectId);
    return [["", "-------"], ...rows("bankAccounts").filter(account => account.kind === kind && (kind === "DESTINATION" || belongsToProject(account, project))).map(account => [account.id, accountName(account.id)])];
  }
  function accountFields(item, projectId) {
    const source = accountOptions("SOURCE", projectId), destination = accountOptions("DESTINATION", "");
    return A.select("fromAccountId", l("واریز از حساب طرف پروژه", "Receive from project party account"), source, item.fromAccountId || "") + A.select("toAccountId", l("واریز به حساب دفتر", "Receive into office account"), destination, item.toAccountId || "") + A.field("payerName", l("نام پرداخت‌کننده", "Payer name"), item.payerName || "", "text", "maxlength=160") + A.field("payeeName", l("نام دریافت‌کننده", "Payee name"), item.payeeName || "", "text", "maxlength=160") + `<p class="mini-note full">${l("حساب‌های ثبت‌شده کارفرما در فهرست قابل انتخاب‌اند. حساب‌های مقصد دفتر در تنظیمات مدیریت می‌شوند.", "The client's saved accounts are available in the list. Manage office destination accounts in Settings.")}</p>`;
  }
  function privateFiles(collection, item) {
    return `<div class="full"><h3>${l("اسناد خصوصی مالی", "Private financial documents")}</h3><p class="mini-note">${collection === "expenses" ? l("فاکتور و مدارک هزینه فقط برای کاربران مجاز مالی نمایش داده می‌شوند. افزودن سند، دریافت پول ثبت نمی‌کند.", "Expense invoices and supporting documents are visible only to authorized finance users. Attaching a file does not record a receipt.") : l("فاکتور، رسید بانکی یا تصویر چک فقط در همین بخش برای کاربران مجاز نمایش داده می‌شود.", "Invoices, bank receipts and cheque images are visible only to authorized finance users.")}</p>${item.id ? A.filesList({ scope: "FINANCE", financeType: collection, financeId: item.id }) : ""}${A.fileInput("attachments", l("افزودن اسناد مالی", "Add financial attachments"))}</div>`;
  }
  function referenceFields(item, projectId) {
    const stages = rows("paymentStages").filter(stage => stage.projectId === projectId);
    return A.select("paymentStageId", l("مرحله پرداخت (اختیاری)", "Payment stage (optional)"), [["", "-------"], ...stages.filter(stage => stage.status !== "CANCELLED").map(stage => [stage.id, stage.title])], item.paymentStageId || "", "data-finance-stage");
  }

  function formMarkup(collection, item) {
    const projectId = item.projectId || financeProject() || "";
    let html = projectsField(projectId, !!projectId);
    if (collection === "paymentStages") {
      html += A.field("title", l("عنوان مرحله پرداخت", "Payment stage title"), item.title || "", "text", "required maxlength=200") + A.field("dueDate", l("سررسید مرحله", "Stage due date"), item.dueDate || today(), "date", "required") + amountField(item.amount) + currencyField(item.currency, projectId) + A.area("notes", l("شرایط و توضیحات پرداخت", "Payment terms and notes"), item.notes || "");
    } else if (collection === "expenses") {
      const categories = [l("خدمات تخصصی", "Consultants"), l("چاپ و مدارک", "Printing"), l("بازدید و رفت‌وآمد", "Travel & site visits"), l("خرید مصالح", "Materials"), l("مجوز و عوارض", "Permits"), l("سایر", "Other")];
      if (item.category && !categories.includes(item.category)) categories.push(item.category);
      html += A.field("title", l("عنوان هزینه", "Expense title"), item.title || "", "text", "required maxlength=200") + A.select("category", l("دسته هزینه", "Expense category"), [["", "-------"], ...categories.map(category => [category, category])], item.category || "", "required");
      html += A.field("date", l("تاریخ هزینه", "Expense date"), item.date || today(), "date", "required") + amountField(item.amount) + currencyField(item.currency, projectId) + A.area("description", l("شرح هزینه و توضیحات", "Expense description and notes"), item.description || "") + `<p class="mini-note full">${settlement(item) === "CANCELLED" ? l("این هزینه در سوابق لغوشده است و در بدهی پروژه محاسبه نمی‌شود.", "This historical expense is cancelled and is excluded from project debt.") : l("این مبلغ فقط به بدهی کارفرما در همین پروژه اضافه می‌شود. ثبت پول دریافتی فقط از بخش دریافت‌ها انجام می‌شود.", "This amount only increases the client's debt on this project. Record money received in Receipts only.")}</p>`;
    } else {
      html += referenceFields(item, projectId);
      html += A.field("date", l("تاریخ دریافت", "Receipt date"), item.date || today(), "date", "required") + amountField(item.amount) + currencyField(item.currency, projectId) + A.select("method", l("نحوه پرداخت", "Payment method"), [["", "-------"], ...["TRANSFER", "CARD", "CHEQUE", "CASH"].map(method => [method, methodName(method)])], item.method || "", "required data-finance-method") + A.select("settlementStatus", l("وضعیت وصول / پرداخت", "Settlement status"), [["", "-------"], ...["PENDING", "CLEARED", "CANCELLED"].map(status => [status, settlementName(status)])], item.id ? settlement(item) : "", "required") + A.field("reference", l("شماره پیگیری / مرجع", "Tracking / reference"), item.reference || "", "text", 'dir="ltr" maxlength="120"') + accountFields(item, projectId) + A.field("chequeNumber", l("شماره چک / شناسه صیادی", "Cheque number / identifier"), item.chequeNumber || "", "text", 'dir="ltr" maxlength="80"') + A.field("chequeDate", l("سررسید چک", "Cheque maturity date"), item.chequeDate || "", "date") + A.area("description", l("شرح دریافت و توضیحات", "Receipt description and notes"), item.description || "");
    }
    const balance = collection === "receipts" ? `<aside class="notice full" data-receipt-balance data-receipt-id="${e(item.id || "")}" aria-label="${e(l("خلاصه مانده دریافت", "Receipt balance summary"))}">${receiptBalanceContent(projectId, item.currency || "", item.paymentStageId || "", item.id || "", item.amount || "", item.id ? settlement(item) : "")}</aside>` : "";
    return `<div class="form-grid" data-finance-collection="${collection}">${balance}${html}${privateFiles(collection, item)}</div>`;
  }

  function assertMoney(value, currency) {
    const raw = digits(value);
    if (raw.includes(",") && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(raw)) throw new Error(l("جداکننده‌های مبلغ صحیح نیست.", "The amount separators are invalid."));
    const amount = raw.replace(/,/g, "");
    const pattern = currency === "IRR" ? /^\d{1,18}$/ : /^\d{1,18}(\.\d{1,2})?$/;
    if (!pattern.test(amount) || scale(amount) <= 0n) throw new Error(l("مبلغ باید مثبت و بدون جداکننده باشد؛ ریال بدون اعشار و سایر ارزها حداکثر دو رقم اعشار.", "Enter a positive amount without separators: no decimals for IRR, up to two for other currencies."));
    return amount.replace(/^0+(?=\d)/, "");
  }

  function validatedRecord(collection, old, fd, lockedProjectId = "") {
    const record = old.id ? { id: old.id, version: old.version } : {};
    const read = key => String(fd.get(key) || "").trim();
    if (collection === "bankAccounts") {
      for (const key of ["label", "holder", "bank", "accountNumber", "iban", "cardNumber", "notes"]) record[key] = read(key);
      record.accountNumber = digits(record.accountNumber).replace(/[ -]/g, "");
      record.iban = digits(record.iban).replace(/\s/g, "").toUpperCase();
      record.cardNumber = digits(record.cardNumber).replace(/[ -]/g, "");
      if (record.accountNumber && !/^\d{1,40}$/.test(record.accountNumber)) throw new Error(l("شماره حساب را فقط با ارقام انگلیسی 0 تا 9 وارد کنید.", "Use English digits 0 to 9 for the account number."));
      if (!record.accountNumber && !record.iban && !record.cardNumber) throw new Error(l("حداقل شماره حساب، شبا یا شماره کارت را وارد کنید.", "Enter at least an account number, IBAN or card number."));
      if (record.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(record.iban)) throw new Error(l("ساختار شبا / IBAN صحیح نیست.", "The IBAN format is invalid."));
      if (record.cardNumber && !/^\d{12,19}$/.test(record.cardNumber)) throw new Error(l("شماره کارت باید ۱۲ تا ۱۹ رقم باشد.", "Card number must contain 12 to 19 digits."));
      return record;
    }
    record.projectId = read("projectId");
    if (lockedProjectId && record.projectId !== lockedProjectId) throw new Error(l("پروژه این فرم قابل تغییر نیست؛ فرم پروژه موردنظر را باز کنید.", "This form's project is fixed. Open the intended project's form."));
    const project = old.id ? projectById(record.projectId) : find("projects", record.projectId);
    if (!project) throw new Error(l("یک پروژه معتبر انتخاب کنید.", "Choose a valid project."));
    record.currency = read("currency");
    if (!record.currency) throw new Error(l("واحد پول را انتخاب کنید.", "Choose a currency."));
    if (record.currency !== project.currency) throw new Error(l("ارز سند باید با ارز پروژه یکسان باشد.", "The entry currency must match the project currency."));
    record.amount = assertMoney(read("amount"), record.currency);
    if (collection === "paymentStages") {
      for (const key of ["title", "dueDate", "notes"]) record[key] = read(key);
      const paid = allocated("paymentStageId", old.id);
      if (paid > 0n && (scale(record.amount) < paid || old.projectId !== record.projectId || old.currency !== record.currency)) throw new Error(l("این مرحله دارای دریافت است؛ پروژه، ارز و حداقل مبلغ دریافت‌شده باید حفظ شود.", "This stage has receipts: preserve its project, currency and at least the received amount."));
      record.status = paid >= scale(record.amount) ? "PAID" : record.dueDate < today() ? "DUE" : "PLANNED";
    } else if (collection === "expenses") {
      for (const key of ["title", "category", "date", "description"]) record[key] = read(key);
      if (!record.category) throw new Error(l("دسته هزینه را انتخاب کنید.", "Choose an expense category."));
    } else {
      for (const key of ["date", "method", "settlementStatus", "reference", "fromAccountId", "toAccountId", "payerName", "payeeName", "chequeNumber", "chequeDate", "description"]) record[key] = read(key);
      if (!["TRANSFER", "CARD", "CHEQUE", "CASH"].includes(record.method)) throw new Error(l("نحوه پرداخت را انتخاب کنید.", "Choose a payment method."));
      if (record.method === "CASH") {
        record.settlementStatus = "CLEARED";
        for (const key of ["reference", "fromAccountId", "toAccountId", "chequeNumber", "chequeDate"]) record[key] = "";
      } else {
        if (!record.fromAccountId || !record.toAccountId) throw new Error(l("برای پرداخت غیرنقدی حساب طرف پروژه و حساب دفتر را انتخاب کنید.", "Select both a project party account and an office account for non-cash payments."));
        const from = find("bankAccounts", record.fromAccountId), to = find("bankAccounts", record.toAccountId);
        if (!from || !to || from.kind !== "SOURCE" || to.kind !== "DESTINATION" || !belongsToProject(from, project)) throw new Error(l("نوع حساب یا کارفرمای حساب انتخاب‌شده صحیح نیست.", "The selected account type or client is invalid."));
      }
      if (record.fromAccountId && record.fromAccountId === record.toAccountId) throw new Error(l("حساب مبدأ و مقصد باید متفاوت باشند.", "Source and destination accounts must differ."));
      if (record.method === "CHEQUE" && (!record.chequeNumber || !record.chequeDate)) throw new Error(l("شماره و سررسید چک الزامی است.", "A cheque number and maturity date are required."));
      if (record.method !== "CHEQUE") { record.chequeNumber = ""; record.chequeDate = ""; }
      if (record.method === "CHEQUE") record.reference = "";
      if (record.method === "CARD") record.payeeName = "";
      if (!["PENDING", "CLEARED", "CANCELLED"].includes(record.settlementStatus)) throw new Error(l("وضعیت وصول / پرداخت را انتخاب کنید.", "Choose the settlement status."));
      for (const key of ["reference", "chequeNumber"]) if (record[key] && !/^[A-Za-z0-9 _\-/]+$/.test(record[key])) throw new Error(l("شماره پیگیری و شماره چک باید با حروف یا ارقام انگلیسی وارد شوند.", "Use English letters or digits for references and cheque numbers."));
      record.invoiceId = old.invoiceId || ""; record.paymentStageId = read("paymentStageId");
      for (const [reference, source, field] of [[record.invoiceId, "invoices", "invoiceId"], [record.paymentStageId, "paymentStages", "paymentStageId"]]) {
        if (!reference) continue;
        const linked = find(source, reference);
        if (!linked || linked.projectId !== record.projectId || linked.currency !== record.currency || (source === "invoices" && linked.status !== "ISSUED")) throw new Error(l("فاکتور یا مرحله پرداخت با پروژه، ارز یا وضعیت سند سازگار نیست.", "The selected invoice or payment stage does not match the project, currency or entry status."));
        const otherPayments = sum(rows("receipts").filter(item => item.id !== old.id && item[field] === reference && settlement(item) !== "CANCELLED"));
        if (record.settlementStatus !== "CANCELLED" && otherPayments + scale(record.amount) > scale(linked.amount)) throw new Error(l("جمع دریافت‌ها از مبلغ فاکتور یا مرحله پرداخت بیشتر می‌شود.", "Total receipts would exceed the invoice or payment stage amount."));
      }
    }
    validateDebtLimit(collection, collection === "expenses" ? { ...record, settlementStatus: old.settlementStatus || "CLEARED" } : record, old);
    return record;
  }

  const accountKey = (kind, projectId = "", id = "") => encodeURIComponent(JSON.stringify([kind, projectId, id]));
  const parseAccountKey = key => { try { return JSON.parse(decodeURIComponent(key)); } catch { return []; } };
  const accountHeading = kind => kind === "SOURCE" ? l("حساب‌های طرف پروژه", "Project party accounts") : l("حساب‌های مقصد دفتر", "Office destination accounts");
  const closeAccountDialog = () => document.querySelector("dialog[open]")?.close();

  function accountsPanel(kind, projectId = "") {
    if (!A.canFinance()) return "";
    if (!["SOURCE", "DESTINATION"].includes(kind)) return "";
    if (kind === "SOURCE" && !find("projects", projectId)) return `<p class="mini-note">${l("ابتدا پروژه را ذخیره کنید؛ سپس حساب‌های طرف پروژه را اضافه کنید.", "Save the project before adding project party accounts.")}</p>`;
    const project = kind === "SOURCE" ? find("projects", projectId) : null;
    const accounts = rows("bankAccounts").filter(item => item.kind === kind && (kind === "DESTINATION" || belongsToProject(item, project)));
    const canAdd = A.canManage() && (kind !== "SOURCE" || rows("bankAccounts").filter(item => item.kind === "SOURCE" && item.clientId === project?.clientId).length < 5);
    const body = accounts.map(item => `<tr>${cell(`<strong>${e(item.label)}</strong>${project?.sourceAccountId === item.id ? `<div>${A.badge(l("حساب پیش‌فرض پروژه", "Project default"))}</div>` : ""}${item.clientId ? `<div class="cell-meta">${l("حساب ذخیره‌شده کارفرما", "Saved client account")}</div>` : ""}`)}${cell(`${e(item.holder)}<div class="cell-meta">${e(item.bank)}</div>`)}${cell(`<bdi dir="ltr">${e(item.accountNumber || "—")}</bdi>`)}${cell(`<bdi dir="ltr">${e(item.iban || "—")}</bdi>`)}${cell(`<bdi dir="ltr">${e(item.cardNumber || "—")}</bdi>`)}${cell(`<div class="inline-actions">${A.canManage()?A.btn(l("ویرایش", "Edit"), "finance-account-edit", accountKey(kind, projectId, item.id)):""}${kind === "SOURCE" && A.canPlan(projectId) && project?.sourceAccountId !== item.id ? A.btn(l("انتخاب پیش‌فرض", "Set default"), "finance-account-default", accountKey(kind, projectId, item.id)) : ""}${A.canDelete?.() ? A.btn(l("حذف", "Delete"), "finance-account-delete", item.id, "danger") : ""}</div>`)}</tr>`);
    return `<section class="account-management"><div class="panel-header"><div><h2>${e(accountHeading(kind))}</h2><p>${kind === "SOURCE" ? l("حساب‌های کارفرما در تمام پروژه‌های همان کارفرما قابل استفاده‌اند؛ حساب‌های قدیمی پروژه نیز حفظ شده‌اند.", "Client accounts can be reused across that client's projects; legacy project accounts are retained.") : l("حساب‌های دفتر در تمام پروژه‌ها قابل انتخاب‌اند.", "Office accounts can be selected across projects.")}</p></div>${canAdd ? A.btn(l("حساب جدید", "New account"), "finance-account-new", accountKey(kind, projectId), "primary") : (A.canManage()?A.badge(l("سقف ۵ حساب کارفرما", "Client limit: 5 accounts"), "gray"):A.badge(l("مشاهده حساب‌های مجاز", "Authorized accounts · view only"), "gray"))}</div>${table([l("عنوان", "Label"), l("صاحب حساب / بانک", "Holder / bank"), l("شماره حساب", "Account number"), l("شبا", "IBAN"), l("شماره کارت", "Card number"), l("اقدام", "Action")], body)}</section>`;
  }

  function openAccounts(kind, projectId = "") {
    if (!A.canFinance()) return;
    closeAccountDialog();
    A.openDialog(accountHeading(kind), accountsPanel(kind, projectId), async () => {});
    const submit = document.querySelector('dialog[open] button[type="submit"]');
    if (submit) submit.hidden = true;
  }

  function openAccountForm(kind, projectId = "", id = "") {
    if (!A.canManage() || !["SOURCE", "DESTINATION"].includes(kind)) return;
    if (kind === "SOURCE" && !find("projects", projectId)) { A.toast(l("ابتدا پروژه را ذخیره کنید.", "Save the project first.")); return; }
    const project = find("projects", projectId);
    const item = id ? find("bankAccounts", id) : {};
    if (!item || (id && (item.kind !== kind || (kind === "SOURCE" && !belongsToProject(item, project))))) return;
    if (!id && kind === "SOURCE" && rows("bankAccounts").filter(account => account.kind === "SOURCE" && account.clientId === project?.clientId).length >= 5) { A.toast(l("برای هر کارفرما حداکثر ۵ حساب بانکی قابل ثبت است.", "Each client can have up to 5 bank accounts.")); return; }
    const html = `<div class="form-grid">${A.field("label", l("عنوان حساب", "Account label"), item.label || "", "text", "required maxlength=120")}${A.field("holder", l("نام کامل صاحب حساب", "Full account holder name"), item.holder || "", "text", "required maxlength=160")}${A.field("bank", l("نام بانک", "Bank name"), item.bank || "", "text", "required maxlength=120")}${A.field("accountNumber", l("شماره حساب", "Account number"), item.accountNumber || "", "text", 'dir="ltr" inputmode="numeric" maxlength="40"')}${A.field("iban", l("شماره شبا / IBAN", "IBAN"), item.iban || "", "text", 'dir="ltr" maxlength="34"')}${A.field("cardNumber", l("شماره کارت", "Card number"), item.cardNumber || "", "text", 'dir="ltr" inputmode="numeric" maxlength="23"')}${A.area("notes", l("یادداشت حساب", "Account notes"), item.notes || "")}</div><p class="mini-note">${kind === "SOURCE" ? l("حساب کارفرما یا طرف مالی همین پروژه؛ با ارقام انگلیسی وارد شود.", "A client or financial counterparty account for this project. Use English digits.") : l("حساب بانکی دفتر؛ در تمام پروژه‌ها قابل استفاده است. با ارقام انگلیسی وارد شود.", "An office bank account available across projects. Use English digits.")}</p>`;
    closeAccountDialog();
    A.openDialog(`${id ? l("ویرایش", "Edit") : l("افزودن", "Add")} · ${accountHeading(kind)}`, html, async fd => {
      const owner = kind === "SOURCE" ? item.id ? item.clientId ? { clientId: item.clientId, projectId: "" } : { projectId: item.projectId || projectId, clientId: "" } : { clientId: project.clientId, projectId: "" } : { projectId: "", clientId: "" };
      const record = { ...validatedRecord("bankAccounts", item, fd), kind, ...owner };
      await A.api(`/api/bankAccounts${id ? `/${encodeURIComponent(id)}` : ""}`, { method: id ? "PATCH" : "POST", body: record });
      await A.reload(); A.render(); A.toast(l("حساب بانکی ذخیره شد.", "Bank account saved."));
    });
  }

  function deleteAccount(id) {
    if (!A.canDelete?.()) return;
    const item = find("bankAccounts", id); if (!item) return;
    closeAccountDialog();
    return A.deleteRecord("bankAccounts", id);
  }

  function applyMethod(form, changed = false) {
    if (!form?.elements?.method) return;
    const method = form.elements.method.value;
    const disabled = new Set(!method ? ["reference", "fromAccountId", "toAccountId", "payerName", "payeeName", "chequeNumber", "chequeDate"] : method === "CASH" ? ["reference", "fromAccountId", "toAccountId", "chequeNumber", "chequeDate"] : method === "CARD" ? ["chequeDate", "payeeName", "chequeNumber"] : method === "CHEQUE" ? ["reference"] : ["chequeNumber", "chequeDate"]);
    for (const name of ["reference", "fromAccountId", "toAccountId", "payerName", "payeeName", "chequeNumber", "chequeDate"]) {
      const field = form.elements[name], visibleDate = form.elements[`${name}__display`];
      if (field) field.disabled = disabled.has(name);
      if (visibleDate) visibleDate.disabled = disabled.has(name);
    }
    const status = form.elements.settlementStatus;
    if (status) {
      const previous = status.value;
      status.innerHTML = method === "CASH" ? `<option value="CLEARED">${l("تایید پرداخت", "Confirm payment")}</option>` : `<option value="">-------</option>` + ["PENDING", "CLEARED", "CANCELLED"].map(value => `<option value="${value}">${e(settlementName(value))}</option>`).join("");
      status.value = method === "CASH" ? "CLEARED" : changed ? "" : ["PENDING", "CLEARED", "CANCELLED"].includes(previous) ? previous : "";
      status.disabled = !method;
    }
  }

  function openForm(collection, id = "") {
    if (!A.canFinance() || !financialKinds.includes(collection)) return;
    const item = id ? find(collection, id) : {};
    if (!item) return;
    if (!item.id && (!rows("projects").length || (financeProject() && !find("projects", financeProject())))) { A.toast(l("برای ثبت جدید یک پروژه موجود انتخاب کنید؛ سوابق پروژه حذف‌شده قابل مشاهده و ویرایش‌اند.", "Choose an existing project for a new entry. Deleted-project history can be viewed and edited.")); return; }
    const lockedProjectId = item.projectId || financeProject();
    const title = `${id ? l("ویرایش", "Edit") : l("ثبت", "Create")} · ${names()[collection]}`;
    A.openDialog(title, formMarkup(collection, item), async (fd, form) => {
      let savedId = form.dataset.savedRecordId || item.id || "";
      if (!form.dataset.recordCommitted) {
        const record = validatedRecord(collection, item, fd, lockedProjectId);
        const saved = await A.api(`/api/${collection}${item.id ? `/${encodeURIComponent(item.id)}` : ""}`, { method: item.id ? "PATCH" : "POST", body: record });
        savedId = saved.id || saved.record?.id || saved.item?.id;
        if (!savedId) { await A.reload(); throw new Error(l("رکورد ذخیره شد ولی شناسه پاسخ قابل تشخیص نیست؛ فهرست را بررسی کنید.", "The entry was saved but no record ID was returned. Check the list before retrying.")); }
        form.dataset.savedRecordId = savedId; form.dataset.recordCommitted = "true";
        form.dataset.savedProjectId = record.projectId || "";
        form.dataset.attachmentDescription = String(fd.get("attachmentDescription") || "");
        for (const input of form.querySelectorAll("input:not([type=file]),select,textarea")) input.disabled = true;
      }
      if (collection !== "bankAccounts") {
        const files = form.elements.attachments?.files;
        const completed = Number(form.dataset.uploadedCount || "0");
        const pending = Array.from(files || []).slice(completed);
        for (const file of pending) {
          await A.upload([file], { scope: "FINANCE", projectId: form.dataset.savedProjectId || item.projectId || "", financeType: collection, financeId: savedId, description: form.dataset.attachmentDescription || "" });
          form.dataset.uploadedCount = String(Number(form.dataset.uploadedCount || "0") + 1);
        }
      }
      await A.reload(); A.render(); A.toast(l("اطلاعات مالی ذخیره شد.", "Financial entry saved."));
    });
    const form = document.querySelector("dialog[open] form");
    applyMethod(form);
    refreshReceiptBalance(form);
  }

  A.actions["finance-new"] = collection => openForm(collection);
  A.actions["finance-edit"] = key => { const split = key.indexOf(":"); if (split > 0) openForm(key.slice(0, split), key.slice(split + 1)); };
  A.actions["finance-delete"] = key => { if (!A.canDelete?.()) return; const split = key.indexOf(":"), collection = key.slice(0, split), id = key.slice(split + 1); if (split > 0 && financialKinds.includes(collection) && find(collection, id)) return A.deleteRecord(collection, id); };
  A.actions["finance-tab"] = tab => { if (financialKinds.includes(tab)) { A.state.financeTab = tab; A.render(); } };
  A.actions["new-receipt"] = () => openForm("receipts");
  A.actions["new-expense"] = () => openForm("expenses");
  A.actions["finance-accounts"] = key => {
    const values = parseAccountKey(key || "");
    if (values.length) openAccounts(values[0], values[1]);
    else if (key === "DESTINATION") openAccounts("DESTINATION");
    else openAccounts("SOURCE", key || A.state.projectId || "");
  };
  A.actions["finance-account-new"] = key => openAccountForm(...parseAccountKey(key));
  A.actions["finance-account-edit"] = key => openAccountForm(...parseAccountKey(key));
  A.actions["finance-account-delete"] = key => { const values = parseAccountKey(key || ""); deleteAccount(values[2] || key); };
  A.actions["finance-account-default"] = async key => {
    if (!A.canFinance()) return;
    const values = parseAccountKey(key || ""), account = find("bankAccounts", values[2] || key), project = find("projects", values[1] || account?.projectId);
    if (!belongsToProject(account, project)) return;
    await A.api(`/api/projects/${encodeURIComponent(project.id)}`, { method: "PATCH", body: { version: project.version, sourceAccountId: account.id } });
    closeAccountDialog(); await A.reload(); A.render(); A.toast(l("حساب پیش‌فرض پروژه تعیین شد.", "Project default account updated."));
  };

  document.addEventListener("change", event => {
    const target = event.target;
    if (target.matches("[data-finance-project]")) { A.state.financeProjectId = target.value; A.render(); return; }
    if (target.matches("[data-finance-method]")) { const form = target.closest("form"); applyMethod(form, true); refreshReceiptBalance(form); return; }
    if (target.matches('[name="currency"],[name="paymentStageId"],[name="settlementStatus"]')) refreshReceiptBalance(target.closest("form"));
    if (!target.matches("[data-finance-form-project]")) return;
    const form = target.closest("form"); if (!form) return;
    const projectId = target.value;
    if (form.elements.currency) form.elements.currency.value = "";
    const stage = form.elements.paymentStageId;
    if (stage) stage.innerHTML = `<option value="">-------</option>${rows("paymentStages").filter(item => item.projectId === projectId && item.status !== "CANCELLED").map(item => `<option value="${e(item.id)}">${e(item.title)}</option>`).join("")}`;
    for (const [name, kind] of [["fromAccountId", "SOURCE"], ["toAccountId", "DESTINATION"]]) {
      const select = form.elements[name]; if (!select) continue;
      const options = accountOptions(kind, projectId);
      select.innerHTML = options.map(([value, label]) => `<option value="${e(value)}">${e(label)}</option>`).join("");
      select.value = "";
    }
    applyMethod(form);
    refreshReceiptBalance(form);
  });
  document.addEventListener("input", event => { if (event.target.matches('[name="amount"]')) refreshReceiptBalance(event.target.closest("form")); });
  A.finance = { openForm, openAccounts, openAccountForm, accountsPanel, amountText, scale, decimal, sum, invoicePaid, stagePaid, applyMethod };
})();
