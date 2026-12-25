/*
 * LibreBudget — core domain logic.
 *
 * Pure data structures and functions: no DOM, no network, no storage access.
 * Runs in the browser (window.LB) and in Node.js for tests (module.exports).
 * All monetary amounts are integer cents. All months are "YYYY-MM" strings.
 */
'use strict';

const LB = (() => {
  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = 'librebudget.data.v1';

  // ---------------------------------------------------------------- ids

  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  // -------------------------------------------------------------- dates

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** Accepts "YYYY-MM-DD" or "YYYY-MM"; returns "YYYY-MM" or null. */
  function monthKeyOf(dateStr) {
    const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(String(dateStr == null ? '' : dateStr).trim());
    if (!m) return null;
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return m[1] + '-' + m[2];
  }

  /** "2026-01" + (-14) -> "2024-11". */
  function shiftMonth(mk, delta) {
    const base = monthKeyOf(mk);
    if (!base) return null;
    const y = Number(base.slice(0, 4));
    const m = Number(base.slice(5, 7));
    const t = y * 12 + (m - 1) + delta;
    return String(Math.floor(t / 12)) + '-' + pad2((t % 12) + 1);
  }

  /** Months from a to b (b - a). */
  function monthDiff(a, b) {
    const ka = monthKeyOf(a);
    const kb = monthKeyOf(b);
    if (!ka || !kb) return null;
    return (Number(kb.slice(0, 4)) * 12 + Number(kb.slice(5, 7)))
         - (Number(ka.slice(0, 4)) * 12 + Number(ka.slice(5, 7)));
  }

  function monthLabel(mk) {
    const base = monthKeyOf(mk);
    if (!base) return '';
    return MONTH_NAMES[Number(base.slice(5, 7)) - 1] + ' ' + base.slice(0, 4);
  }

  /** Strict ISO calendar date check (rejects 2026-02-30, bad padding). */
  function isValidISODate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s).trim());
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  }

  /** Today's date in the user's local timezone as "YYYY-MM-DD". */
  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // -------------------------------------------------------------- money

  /**
   * Parse a user-entered money string into integer cents, or null if invalid.
   * Accepts an optional currency symbol/code, spaces, "-" or "(...)" for
   * negatives, and treats "," as decimal separator only when unambiguous
   * ("12,50" -> 1250; "1,234" -> 1234; "1,234.56" -> 123456; "1.234,56" -> 123456).
   */
  function parseAmount(raw) {
    if (raw == null) return null;
    let s = String(raw).trim();
    if (!s) return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
    s = s.replace(/[\s\u00A0]/g, '');
    s = s.replace(/^(USD|EUR|GBP|JPY|CNY|INR|CHF)/i, '').replace(/(USD|EUR|GBP|JPY|CNY|INR|CHF)$/i, '');
    s = s.replace(/^[$€£¥₹]/, '').replace(/[$€£¥₹]$/, '');
    if (/^[-+]/.test(s)) { neg = s[0] === '-' ? true : neg; s = s.slice(1); }
    s = s.replace(/^[$€£¥₹]/, '').replace(/[$€£¥₹]$/, ''); // symbol after sign, e.g. "-$5.00"
    if (!/^[0-9.,']+$/.test(s)) return null;
    s = s.replace(/'/g, '');
    const hasDot = s.indexOf('.') !== -1;
    const hasComma = s.indexOf(',') !== -1;
    if (hasDot && hasComma) {
      if (s.lastIndexOf('.') > s.lastIndexOf(',')) s = s.replace(/,/g, '');
      else s = s.replace(/\./g, '').replace(/,(\d\d)$/, '.$1').replace(/,/g, '');
    } else if (hasComma) {
      const parts = s.split(',');
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) s = parts[0] + '.' + parts[1];
      else s = s.replace(/,/g, '');
    }
    if (!/^\d*(\.\d*)?$/.test(s)) return null;
    const dot = s.indexOf('.');
    const intPart = dot === -1 ? s : s.slice(0, dot);
    const fracPart = dot === -1 ? '' : s.slice(dot + 1);
    if (fracPart.length > 2) return null;
    const cents = (intPart === '' ? 0 : parseInt(intPart, 10)) * 100
                + parseInt((fracPart + '00').slice(0, 2), 10);
    return neg ? -cents : cents;
  }

  /** Integer cents -> "$1,234.56" (negative: "-$1,234.56"). */
  function formatCents(cents, opts) {
    const o = opts || {};
    const symbol = o.symbol == null ? '$' : String(o.symbol);
    const dec = o.dec || '.';
    const group = o.group || ',';
    const n = Number(cents);
    if (!Number.isFinite(n)) return '';
    const neg = n < 0;
    const abs = Math.abs(Math.trunc(n));
    const whole = Math.floor(abs / 100);
    const frac = abs % 100;
    const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, group);
    const out = symbol + grouped + dec + pad2(frac);
    return neg ? '-' + out : out;
  }

  /** Format for an <input> (no symbol/grouping): "-1234.56". */
  function centsToInput(cents) {
    const n = Math.trunc(Number(cents) || 0);
    const neg = n < 0;
    const abs = Math.abs(n);
    return (neg ? '-' : '') + Math.floor(abs / 100) + '.' + pad2(abs % 100);
  }

  // --------------------------------------------------------------- model

  function emptyModel() {
    return {
      version: SCHEMA_VERSION,
      settings: { theme: 'light', currencySymbol: '$' },
      accounts: [],
      categoryGroups: [{
        id: uid(), name: 'Income', isIncome: true,
        categories: [{ id: uid(), name: 'Ready to Assign' }],
      }],
      transactions: [],
      budgets: {},
    };
  }

  // lookups -------------------------------------------------------------

  function findAccount(model, id) {
    return model.accounts.find((a) => a.id === id) || null;
  }

  function allCategories(model) {
    const out = [];
    for (const g of model.categoryGroups) for (const c of g.categories) out.push({ cat: c, group: g });
    return out;
  }

  function findCategory(model, id) {
    const hit = allCategories(model).find((x) => x.cat.id === id);
    return hit || null;
  }

  function incomeCategories(model) {
    return allCategories(model).filter((x) => x.group.isIncome).map((x) => x.cat);
  }

  function expenseCategories(model) {
    return allCategories(model).filter((x) => !x.group.isIncome).map((x) => x.cat);
  }

  function countTxnsByAccount(model, accountId) {
    return model.transactions.filter((t) => t.accountId === accountId || t.transferAccountId === accountId).length;
  }

  function countTxnsByCategory(model, categoryId) {
    return model.transactions.filter((t) => t.categoryId === categoryId).length;
  }

  // transaction validation ----------------------------------------------

  /**
   * Validate + normalize a transaction against the model.
   * Returns { ok:true, txn } or { ok:false, error }.
   */
  function normalizeTransaction(model, input) {
    if (!input || typeof input !== 'object') return { ok: false, error: 'Transaction must be an object.' };
    const t = {
      id: typeof input.id === 'string' && input.id ? input.id : uid(),
      date: String(input.date == null ? '' : input.date).trim(),
      accountId: input.accountId,
      transferAccountId: input.transferAccountId || null,
      payee: String(input.payee == null ? '' : input.payee).trim().slice(0, 200),
      categoryId: input.categoryId || null,
      memo: String(input.memo == null ? '' : input.memo).trim().slice(0, 500),
      outflowCents: input.outflowCents == null ? 0 : input.outflowCents,
      inflowCents: input.inflowCents == null ? 0 : input.inflowCents,
      cleared: input.cleared === false ? false : true,
    };
    if (!isValidISODate(t.date)) return { ok: false, error: 'Enter a valid date (YYYY-MM-DD).' };
    if (!findAccount(model, t.accountId)) return { ok: false, error: 'Choose a valid account.' };
    if (!Number.isInteger(t.outflowCents) || t.outflowCents < 0) return { ok: false, error: 'Outflow must be a non-negative amount.' };
    if (!Number.isInteger(t.inflowCents) || t.inflowCents < 0) return { ok: false, error: 'Inflow must be a non-negative amount.' };
    if (t.outflowCents > 0 && t.inflowCents > 0) return { ok: false, error: 'Fill in outflow or inflow, not both.' };
    if (t.outflowCents === 0 && t.inflowCents === 0) return { ok: false, error: 'Enter an amount.' };
    if (t.transferAccountId) {
      if (!findAccount(model, t.transferAccountId)) return { ok: false, error: 'Choose a valid transfer account.' };
      if (t.transferAccountId === t.accountId) return { ok: false, error: 'Transfer account must differ from the source account.' };
      if (t.categoryId) return { ok: false, error: 'Transfers cannot have a category.' };
      t.categoryId = null;
    } else {
      if (!t.categoryId) return { ok: false, error: 'Choose a category.' };
      if (!findCategory(model, t.categoryId)) return { ok: false, error: 'Choose a valid category.' };
    }
    return { ok: true, txn: t };
  }

  /** Same checks as normalizeTransaction but for data already in storage. */
  function checkStoredTransaction(model, t) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) return 'Transaction is missing an id.';
    if (!isValidISODate(t.date)) return 'Transaction ' + t.id + ' has an invalid date.';
    if (!findAccount(model, t.accountId)) return 'Transaction ' + t.id + ' references a missing account.';
    const out = t.outflowCents, inf = t.inflowCents;
    if (!Number.isInteger(out) || !Number.isInteger(inf) || out < 0 || inf < 0) return 'Transaction ' + t.id + ' has invalid amounts.';
    if (out > 0 && inf > 0) return 'Transaction ' + t.id + ' has both outflow and inflow.';
    if (t.transferAccountId) {
      if (t.transferAccountId === t.accountId || !findAccount(model, t.transferAccountId)) return 'Transaction ' + t.id + ' has an invalid transfer.';
      if (t.categoryId) return 'Transaction ' + t.id + ' is a transfer with a category.';
    } else if (!t.categoryId || !findCategory(model, t.categoryId)) {
      return 'Transaction ' + t.id + ' references a missing category.';
    }
    return null;
  }

  /** Structural validation of an untrusted parsed object. */
  function validateModel(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, error: 'Not a LibreBudget file.' };
    if (obj.version !== SCHEMA_VERSION) {
      return { ok: false, error: obj.version > SCHEMA_VERSION
        ? 'This file was created by a newer version of LibreBudget.'
        : 'This file uses an unsupported data version.' };
    }
    if (!obj.settings || typeof obj.settings !== 'object') return { ok: false, error: 'Missing settings.' };
    if (!Array.isArray(obj.accounts) || !Array.isArray(obj.categoryGroups) || !Array.isArray(obj.transactions)) {
      return { ok: false, error: 'Missing accounts, categories or transactions.' };
    }
    if (!obj.budgets || typeof obj.budgets !== 'object') return { ok: false, error: 'Missing budget data.' };
    for (const a of obj.accounts) {
      if (!a || typeof a.id !== 'string' || !a.id || typeof a.name !== 'string' || !a.name.trim()) {
        return { ok: false, error: 'An account is missing its id or name.' };
      }
    }
    const accountIds = new Set(obj.accounts.map((a) => a.id));
    if (accountIds.size !== obj.accounts.length) return { ok: false, error: 'Duplicate account ids.' };
    const categoryIds = new Set();
    for (const g of obj.categoryGroups) {
      if (!g || typeof g.id !== 'string' || !g.id || typeof g.name !== 'string' || !g.name.trim()) {
        return { ok: false, error: 'A category group is missing its id or name.' };
      }
      if (!Array.isArray(g.categories)) return { ok: false, error: 'A category group has no category list.' };
      for (const c of g.categories) {
        if (!c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name.trim()) {
          return { ok: false, error: 'A category is missing its id or name.' };
        }
        if (categoryIds.has(c.id)) return { ok: false, error: 'Duplicate category ids.' };
        categoryIds.add(c.id);
      }
    }
    for (const mk of Object.keys(obj.budgets)) {
      if (!monthKeyOf(mk)) return { ok: false, error: 'Budget data has an invalid month key: ' + mk + '.' };
      const monthBudgets = obj.budgets[mk];
      for (const cid of Object.keys(monthBudgets)) {
        const v = monthBudgets[cid];
        if (!Number.isInteger(v)) return { ok: false, error: 'Budget for ' + mk + ' has a non-integer amount.' };
      }
    }
    for (const t of obj.transactions) {
      const err = checkStoredTransaction(obj, t);
      if (err) return { ok: false, error: err };
    }
    return { ok: true };
  }

  function migrateModel(obj) {
    // v1 is the only version; future versions add migration steps here.
    return { ok: true, model: obj };
  }

  // mutations -------------------------------------------------------------

  function upsertTransaction(model, input) {
    const res = normalizeTransaction(model, input);
    if (!res.ok) return res;
    const i = model.transactions.findIndex((t) => t.id === res.txn.id);
    if (i === -1) model.transactions.push(res.txn);
    else model.transactions[i] = res.txn;
    return { ok: true };
  }

  function deleteTransaction(model, id) {
    const i = model.transactions.findIndex((t) => t.id === id);
    if (i === -1) return { ok: false, error: 'Transaction not found.' };
    model.transactions.splice(i, 1);
    return { ok: true };
  }

  function upsertAccount(model, input) {
    const name = String((input && input.name) == null ? '' : input.name).trim().slice(0, 80);
    if (!name) return { ok: false, error: 'Account name is required.' };
    const dup = model.accounts.find((a) => a.name.toLowerCase() === name.toLowerCase() && a.id !== input.id);
    if (dup) return { ok: false, error: 'An account with this name already exists.' };
    if (input.id) {
      const a = findAccount(model, input.id);
      if (!a) return { ok: false, error: 'Account not found.' };
      a.name = name;
      return { ok: true };
    }
    model.accounts.push({ id: uid(), name, onBudget: true });
    return { ok: true };
  }

  function deleteAccount(model, id) {
    const n = countTxnsByAccount(model, id);
    if (n > 0) return { ok: false, error: 'This account still has ' + n + ' transaction' + (n === 1 ? '' : 's') + '. Move or delete them first.' };
    const i = model.accounts.findIndex((a) => a.id === id);
    if (i === -1) return { ok: false, error: 'Account not found.' };
    model.accounts.splice(i, 1);
    return { ok: true };
  }

  /** Deletes the account and every transaction on it (after user confirm). */
  function deleteAccountCascade(model, id) {
    model.transactions = model.transactions.filter((t) => t.accountId !== id && t.transferAccountId !== id);
    return deleteAccount(model, id);
  }

  function upsertCategoryGroup(model, input) {
    const name = String((input && input.name) == null ? '' : input.name).trim().slice(0, 80);
    if (!name) return { ok: false, error: 'Group name is required.' };
    const dup = model.categoryGroups.find((g) => g.name.toLowerCase() === name.toLowerCase() && g.id !== input.id);
    if (dup) return { ok: false, error: 'A category group with this name already exists.' };
    if (input.id) {
      const g = model.categoryGroups.find((x) => x.id === input.id);
      if (!g) return { ok: false, error: 'Group not found.' };
      g.name = name;
      return { ok: true };
    }
    model.categoryGroups.push({ id: uid(), name, isIncome: !!input.isIncome, categories: [] });
    return { ok: true };
  }

  function deleteCategoryGroup(model, id) {
    const g = model.categoryGroups.find((x) => x.id === id);
    if (!g) return { ok: false, error: 'Group not found.' };
    let used = 0;
    for (const c of g.categories) used += countTxnsByCategory(model, c.id);
    if (used > 0) return { ok: false, error: 'This group still has ' + used + ' transaction' + (used === 1 ? '' : 's') + ' across its categories. Reassign them first.' };
    for (const c of g.categories) removeBudgetEntriesForCategory(model, c.id);
    model.categoryGroups = model.categoryGroups.filter((x) => x.id !== id);
    return { ok: true };
  }

  function upsertCategory(model, input) {
    const name = String((input && input.name) == null ? '' : input.name).trim().slice(0, 80);
    if (!name) return { ok: false, error: 'Category name is required.' };
    let groupId = input.groupId;
    if (!groupId && input.id) {
      const hit = findCategory(model, input.id);
      if (!hit) return { ok: false, error: 'Category not found.' };
      groupId = hit.group.id;
    }
    const g = model.categoryGroups.find((x) => x.id === groupId);
    if (!g) return { ok: false, error: 'Choose a group.' };
    const dup = allCategories(model).find((x) => x.cat.name.toLowerCase() === name.toLowerCase() && x.cat.id !== input.id);
    if (dup) return { ok: false, error: 'A category with this name already exists.' };
    if (input.id) {
      const hit = findCategory(model, input.id);
      if (!hit) return { ok: false, error: 'Category not found.' };
      hit.cat.name = name;
      return { ok: true };
    }
    g.categories.push({ id: uid(), name });
    return { ok: true };
  }

  function removeBudgetEntriesForCategory(model, categoryId) {
    for (const mk of Object.keys(model.budgets)) {
      if (model.budgets[mk] && categoryId in model.budgets[mk]) {
        delete model.budgets[mk][categoryId];
        if (Object.keys(model.budgets[mk]).length === 0) delete model.budgets[mk];
      }
    }
  }

  function deleteCategory(model, id) {
    const hit = findCategory(model, id);
    if (!hit) return { ok: false, error: 'Category not found.' };
    const n = countTxnsByCategory(model, id);
    if (n > 0) return { ok: false, error: 'This category still has ' + n + ' transaction' + (n === 1 ? '' : 's') + '. Reassign them first.' };
    removeBudgetEntriesForCategory(model, id);
    hit.group.categories = hit.group.categories.filter((c) => c.id !== id);
    return { ok: true };
  }

  /** Assign a monthly budget amount (integer cents, may be negative). */
  function setBudget(model, monthKey, categoryId, cents) {
    const mk = monthKeyOf(monthKey);
    if (!mk) return { ok: false, error: 'Invalid month.' };
    const hit = findCategory(model, categoryId);
    if (!hit) return { ok: false, error: 'Unknown category.' };
    if (hit.group.isIncome) return { ok: false, error: 'Income categories cannot be budgeted.' };
    if (!Number.isInteger(cents)) return { ok: false, error: 'Budget amount must be a whole number of cents.' };
    model.budgets[mk] = model.budgets[mk] || {};
    if (cents === 0) delete model.budgets[mk][categoryId];
    else model.budgets[mk][categoryId] = cents;
    if (Object.keys(model.budgets[mk]).length === 0) delete model.budgets[mk];
    return { ok: true };
  }

  /** Copy every expense-category budget from the previous month into mk. */
  function copyBudgetFromPreviousMonth(model, monthKey) {
    const mk = monthKeyOf(monthKey);
    const prev = model.budgets[shiftMonth(mk, -1)] || {};
    const expenseIds = new Set(expenseCategories(model).map((c) => c.id));
    model.budgets[mk] = model.budgets[mk] || {};
    let copied = 0;
    for (const cid of Object.keys(prev)) {
      if (expenseIds.has(cid)) { model.budgets[mk][cid] = prev[cid]; copied += 1; }
    }
    return { ok: true, copied };
  }

  // computations ----------------------------------------------------------

  /** Net activity (inflow - outflow) per category for a month. Transfers excluded. */
  function monthActivityByCategory(model, monthKey) {
    const act = {};
    for (const t of model.transactions) {
      if (t.transferAccountId) continue;
      if (monthKeyOf(t.date) !== monthKey) continue;
      act[t.categoryId] = (act[t.categoryId] || 0) + (t.inflowCents || 0) - (t.outflowCents || 0);
    }
    return act;
  }

  function accountBalance(model, accountId, opts) {
    let sum = 0;
    for (const t of model.transactions) {
      if (opts && opts.clearedOnly && !t.cleared) continue;
      if (t.accountId === accountId) sum += (t.inflowCents || 0) - (t.outflowCents || 0);
      else if (t.transferAccountId === accountId) sum += t.outflowCents || 0;
    }
    return sum;
  }

  /** Earliest month with any transaction or any non-empty budget. */
  function firstBudgetMonth(model) {
    let min = null;
    for (const t of model.transactions) {
      const mk = monthKeyOf(t.date);
      if (mk && (min === null || mk < min)) min = mk;
    }
    for (const mk of Object.keys(model.budgets)) {
      if (Object.keys(model.budgets[mk]).length > 0 && (min === null || mk < min)) min = mk;
    }
    return min;
  }

  /**
   * Envelope math for one month.
   *
   * Rules (YNAB-style, documented in README):
   *  R1 Category: available(m) = max(available(m-1), 0) + budgeted(m) + activity(m).
   *     Leftover money rolls forward; a negative balance does not — instead,
   *  R2 overspending (sum of negative category balances of m-1) is deducted
   *     from next month's ready-to-assign.
   *  R3 readyToAssign(m) = max(readyToAssign(m-1), 0) + income(m) + overspentCarry(m) - budgeted(m).
   *     Over-assignment stays visible in its own month and does not cascade.
   */
  function computeMonth(model, monthKey) {
    const mk = monthKeyOf(monthKey);
    const incCats = incomeCategories(model);
    const expCats = expenseCategories(model);
    const result = {
      month: mk,
      unassigned: 0,
      income: 0,
      overspentCarry: 0,
      groups: model.categoryGroups.map((g) => ({
        id: g.id,
        name: g.name,
        isIncome: !!g.isIncome,
        categories: g.categories.map((c) => ({ id: c.id, name: c.name, budgeted: 0, activity: 0, available: 0 })),
        totalBudgeted: 0, totalActivity: 0, totalAvailable: 0,
      })),
    };
    const start = firstBudgetMonth(model);
    if (!start || mk < start) return result;

    let prevAvail = {};
    let prevUnassigned = 0;
    let m = start;
    while (true) {
      const act = monthActivityByCategory(model, m);
      const bud = model.budgets[m] || {};
      let income = 0;
      for (const c of incCats) income += act[c.id] || 0;

      let overspentCarry = 0;
      for (const c of expCats) overspentCarry += Math.min(0, prevAvail[c.id] || 0);

      let budgetedTotal = 0;
      const avail = {};
      for (const c of expCats) {
        const b = bud[c.id] || 0;
        const a = act[c.id] || 0;
        const av = Math.max(prevAvail[c.id] || 0, 0) + b + a;
        budgetedTotal += b;
        avail[c.id] = av;
      }

      const unassigned = Math.max(prevUnassigned, 0) + income + overspentCarry - budgetedTotal;

      if (m === mk) {
        result.unassigned = unassigned;
        result.income = income;
        result.overspentCarry = overspentCarry;
        for (const g of result.groups) {
          let tb = 0, ta = 0, tav = 0;
          for (const row of g.categories) {
            if (g.isIncome) {
              row.budgeted = 0;
              row.activity = act[row.id] || 0;
              row.available = 0;
              ta += row.activity;
            } else {
              row.budgeted = bud[row.id] || 0;
              row.activity = act[row.id] || 0;
              row.available = avail[row.id] || 0;
              tb += row.budgeted; ta += row.activity; tav += row.available;
            }
          }
          g.totalBudgeted = tb; g.totalActivity = ta; g.totalAvailable = tav;
        }
        break;
      }
      prevAvail = avail;
      prevUnassigned = unassigned;
      m = shiftMonth(m, 1);
    }
    return result;
  }

  // csv --------------------------------------------------------------------

  /** RFC4180-ish CSV parser: quotes, escaped quotes, CRLF/CR/LF, quoted newlines. */
  function parseCsv(text) {
    const src = String(text == null ? '' : text);
    const rows = [];
    const errors = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (inQuotes) {
        if (c === '"') {
          if (src[i + 1] === '"') { field += '"'; i += 1; }
          else inQuotes = false;
        } else if (c === '\r') {
          if (src[i + 1] === '\n') i += 1;
          field += '\n';
        } else field += c;
      } else if (c === '"') {
        if (field === '') inQuotes = true;
        else field += c;
      } else if (c === ',') {
        row.push(field); field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && src[i + 1] === '\n') i += 1;
        row.push(field); field = '';
        rows.push(row); row = [];
      } else field += c;
    }
    if (inQuotes) errors.push('Unterminated quoted field at end of file.');
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return { rows: rows.filter((r) => !(r.length === 1 && r[0].trim() === '')), errors };
  }

  function csvEscape(value) {
    let s = String(value == null ? '' : value);
    if (/^[=+@]/.test(s)) s = "'" + s; // spreadsheet formula-injection guard
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(rows) {
    return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
  }

  /** Accepts ISO, M/D/YYYY (US), D.M.YYYY (EU), YYYY/MM/DD. */
  function parseFlexibleDate(raw) {
    const s = String(raw == null ? '' : raw).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return asDate(m[1], m[2], m[3]);
    m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
    if (m) return asDate(m[1], m[2], m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
    if (m) return asDate(expandYear(m[3]), m[1], m[2]); // US M/D/Y
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
    if (m) return asDate(expandYear(m[3]), m[2], m[1]); // EU D.M.Y
    return null;
  }

  function expandYear(y) {
    return y.length === 2 ? String(2000 + Number(y)) : y;
  }

  function asDate(y, m, d) {
    const iso = y + '-' + pad2(Number(m)) + '-' + pad2(Number(d));
    return isValidISODate(iso) ? iso : null;
  }

  /** Map a header row to CSV fields. Returns null when essentials are missing. */
  function detectCsvMapping(headerRow) {
    const ALIASES = {
      date: ['date', 'transactiondate', 'postingdate', 'posteddate', 'txdate', 'trandate', 'valuedate'],
      payee: ['payee', 'description', 'merchant', 'name', 'details', 'narrative', 'transaction'],
      outflow: ['outflow', 'out', 'debit', 'withdrawal', 'withdrawals', 'expense', 'paidout', 'amountout'],
      inflow: ['inflow', 'in', 'credit', 'deposit', 'deposits', 'income', 'received', 'amountin'],
      amount: ['amount', 'value', 'amt', 'transactionamount', 'amounteur', 'amountusd'],
      memo: ['memo', 'note', 'notes', 'comment', 'remarks'],
      category: ['category', 'categories', 'categoryname'],
      account: ['account', 'accountname'],
    };
    const norm = headerRow.map((h) => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''));
    const map = {};
    const used = new Set();
    for (const field of Object.keys(ALIASES)) {
      const i = norm.findIndex((h, idx) => !used.has(idx) && ALIASES[field].indexOf(h) !== -1);
      if (i !== -1) { map[field] = i; used.add(i); }
    }
    if (map.date == null || map.payee == null) return null;
    if (map.outflow == null && map.inflow == null && map.amount == null) return null;
    return map;
  }

  /**
   * Convert CSV data rows into transactions.
   * Returns { txns, errors, newAccounts, newCategories }; txns are plain
   * objects (id assigned later by normalizeTransaction at apply time).
   */
  function rowsToTransactions(model, rows, mapping, opts) {
    const o = opts || {};
    const errors = [];
    const txns = [];
    const newAccounts = [];
    const newCategories = [];
    const accountByName = new Map(model.accounts.map((a) => [a.name.toLowerCase(), a]));
    const catByName = new Map(allCategories(model).map((x) => [x.cat.name.toLowerCase(), x.cat]));
    const incomeCats = incomeCategories(model);

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const lineNo = r + 2; // +1 header, +1 one-based
      const get = (idx) => (idx == null || idx >= row.length ? '' : String(row[idx]).trim());

      const date = parseFlexibleDate(get(mapping.date));
      if (!date) { errors.push({ line: lineNo, message: 'Unrecognized date "' + get(mapping.date) + '".' }); continue; }

      const outRaw = mapping.outflow != null ? get(mapping.outflow) : '';
      const infRaw = mapping.inflow != null ? get(mapping.inflow) : '';
      let out = outRaw === '' ? 0 : parseAmount(outRaw);
      let inf = infRaw === '' ? 0 : parseAmount(infRaw);
      if (outRaw !== '' && out == null) { errors.push({ line: lineNo, message: 'Invalid outflow amount.' }); continue; }
      if (infRaw !== '' && inf == null) { errors.push({ line: lineNo, message: 'Invalid inflow amount.' }); continue; }
      if (mapping.amount != null) {
        const v = parseAmount(get(mapping.amount));
        if (v == null || v === 0) { errors.push({ line: lineNo, message: 'Invalid or zero amount.' }); continue; }
        if (v < 0) out = -v; else inf = v;
      }
      if ((out || 0) > 0 && (inf || 0) > 0) { errors.push({ line: lineNo, message: 'Row has both outflow and inflow.' }); continue; }
      if (!(out > 0 || inf > 0)) { errors.push({ line: lineNo, message: 'Missing amount.' }); continue; }

      let account = null;
      const accountName = get(mapping.account);
      if (accountName) {
        account = accountByName.get(accountName.toLowerCase());
        if (!account) {
          if (o.createMissingAccounts === false) { errors.push({ line: lineNo, message: 'Unknown account "' + accountName + '".' }); continue; }
          account = { id: uid(), name: accountName.slice(0, 80), onBudget: true };
          model.accounts.push(account);
          accountByName.set(accountName.toLowerCase(), account);
          newAccounts.push(account.name);
        }
      } else if (o.defaultAccountId && findAccount(model, o.defaultAccountId)) {
        account = findAccount(model, o.defaultAccountId);
      } else {
        errors.push({ line: lineNo, message: 'No account in row and no default account selected.' }); continue;
      }

      let categoryId = null;
      const catName = get(mapping.category);
      if (catName) {
        let cat = catByName.get(catName.toLowerCase());
        if (!cat) {
          if (o.createMissingCategories === false) { errors.push({ line: lineNo, message: 'Unknown category "' + catName + '".' }); continue; }
          cat = { id: uid(), name: catName.slice(0, 80) };
          let group = model.categoryGroups.find((g) => g.name === 'Imported' && !g.isIncome);
          if (!group) { group = { id: uid(), name: 'Imported', isIncome: false, categories: [] }; model.categoryGroups.push(group); }
          group.categories.push(cat);
          catByName.set(catName.toLowerCase(), cat);
          newCategories.push(cat.name);
        }
        categoryId = cat.id;
      } else if (inf > 0) {
        categoryId = incomeCats.length ? incomeCats[0].id : null;
        if (!categoryId) { errors.push({ line: lineNo, message: 'No income category exists for this inflow.' }); continue; }
      } else {
        let cat = catByName.get('uncategorized');
        if (!cat) {
          if (o.createMissingCategories === false) { errors.push({ line: lineNo, message: 'Missing category.' }); continue; }
          cat = { id: uid(), name: 'Uncategorized' };
          let group = model.categoryGroups.find((g) => g.name === 'Imported' && !g.isIncome);
          if (!group) { group = { id: uid(), name: 'Imported', isIncome: false, categories: [] }; model.categoryGroups.push(group); }
          group.categories.push(cat);
          catByName.set('uncategorized', cat);
          newCategories.push(cat.name);
        }
        categoryId = cat.id;
      }

      txns.push({
        date,
        accountId: account.id,
        payee: get(mapping.payee).slice(0, 200),
        categoryId,
        memo: get(mapping.memo).slice(0, 500),
        outflowCents: out > 0 ? out : 0,
        inflowCents: inf > 0 ? inf : 0,
        cleared: true,
      });
    }
    return { txns, errors, newAccounts, newCategories };
  }

  /** Transactions CSV export (LibreBudget's own round-trip format). */
  function transactionsToCsv(model) {
    const head = ['Date', 'Account', 'Payee', 'Category', 'Memo', 'Outflow', 'Inflow', 'Cleared'];
    const rows = [head];
    const txns = model.transactions.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    for (const t of txns) {
      rows.push([
        t.date,
        findAccount(model, t.accountId) ? findAccount(model, t.accountId).name : '',
        t.payee,
        t.categoryId && findCategory(model, t.categoryId) ? findCategory(model, t.categoryId).cat.name : '',
        t.memo,
        t.outflowCents ? centsToInput(t.outflowCents) : '',
        t.inflowCents ? centsToInput(t.inflowCents) : '',
        t.cleared ? 'y' : 'n',
      ]);
    }
    return toCsv(rows);
  }

  // persistence helpers -----------------------------------------------------

  function serializeModel(model) {
    return JSON.stringify(model);
  }

  function parseModelJson(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, error: 'Not valid JSON.' }; }
    const check = validateModel(obj);
    if (!check.ok) return check;
    return migrateModel(obj);
  }

  // sample data -------------------------------------------------------------

  function sampleModel(today) {
    const m = emptyModel();
    m.settings.currencySymbol = '$';
    m.accounts.push({ id: uid(), name: 'Checking', onBudget: true });
    m.accounts.push({ id: uid(), name: 'Cash', onBudget: true });
    const checking = m.accounts[0].id;
    const cash = m.accounts[1].id;

    const mkGroup = (name, catNames) => {
      const g = { id: uid(), name, isIncome: false, categories: catNames.map((n) => ({ id: uid(), name: n })) };
      m.categoryGroups.push(g);
      return g;
    };
    const essentials = mkGroup('Essentials', ['Rent', 'Groceries', 'Utilities', 'Transport']);
    const lifestyle = mkGroup('Lifestyle', ['Dining Out', 'Entertainment', 'Subscriptions']);
    const savings = mkGroup('Savings', ['Emergency Fund', 'Vacation']);
    const incomeCat = m.categoryGroups[0].categories[0];

    const thisMonth = monthKeyOf(today);
    const months = [shiftMonth(thisMonth, -2), shiftMonth(thisMonth, -1), thisMonth];
    const D = (mk, day) => mk + '-' + pad2(Math.min(Math.max(day, 1), 28));
    let seq = 0;
    const addTx = (mk, day, accountId, payee, catId, out, inf, memo) => {
      m.transactions.push({
        id: 'sample-' + (seq += 1),
        date: D(mk, day),
        accountId,
        transferAccountId: null,
        payee,
        categoryId: catId,
        memo: memo || '',
        outflowCents: out,
        inflowCents: inf,
        cleared: true,
      });
    };
    const budget = (mk, cat, cents) => { m.budgets[mk] = m.budgets[mk] || {}; m.budgets[mk][cat.id] = cents; };

    for (const mk of months) {
      budget(mk, essentials.categories[0], 95000);
      budget(mk, essentials.categories[1], 32000);
      budget(mk, essentials.categories[2], 9000);
      budget(mk, essentials.categories[3], 6000);
      budget(mk, lifestyle.categories[0], 12000);
      budget(mk, lifestyle.categories[1], 4000);
      budget(mk, lifestyle.categories[2], 3000);
      budget(mk, savings.categories[0], 15000);
      budget(mk, savings.categories[1], 5000);

      addTx(mk, 1, checking, 'Employer', incomeCat.id, 0, 240000, 'Salary');
      addTx(mk, 3, checking, 'Landlord', essentials.categories[0].id, 95000, 0, 'Rent');
      addTx(mk, 5, checking, 'Corner Market', essentials.categories[1].id, 5840, 0);
      addTx(mk, 12, checking, 'Corner Market', essentials.categories[1].id, 7625, 0);
      addTx(mk, 21, checking, 'Groco', essentials.categories[1].id, 4110, 0);
      addTx(mk, 8, checking, 'City Power', essentials.categories[2].id, 8820, 0);
      addTx(mk, 9, checking, 'Metro Fuel', essentials.categories[3].id, 4250, 0);
      addTx(mk, 14, checking, 'Noodle Bar', lifestyle.categories[0].id, 2375, 0);
      addTx(mk, 17, checking, 'Cineplex', lifestyle.categories[1].id, 1299, 0);
      addTx(mk, 2, checking, 'StreamService', lifestyle.categories[2].id, 999, 0);
      m.transactions.push({
        id: 'sample-' + (seq += 1),
        date: D(mk, 10),
        accountId: checking,
        transferAccountId: cash,
        payee: 'Transfer to Cash',
        categoryId: null,
        memo: '',
        outflowCents: 6000,
        inflowCents: 0,
        cleared: true,
      });
    }
    // a refund in the current month demonstrates inflow on an expense category
    addTx(thisMonth, 6, checking, 'Groco', essentials.categories[1].id, 0, 1250, 'Returned items');
    return m;
  }

  return {
    SCHEMA_VERSION, STORAGE_KEY, MONTH_NAMES,
    uid, monthKeyOf, shiftMonth, monthDiff, monthLabel, isValidISODate, todayISO,
    parseAmount, formatCents, centsToInput,
    emptyModel, validateModel, migrateModel, normalizeTransaction, checkStoredTransaction,
    upsertTransaction, deleteTransaction,
    upsertAccount, deleteAccount, deleteAccountCascade,
    upsertCategoryGroup, deleteCategoryGroup, upsertCategory, deleteCategory,
    setBudget, copyBudgetFromPreviousMonth,
    findAccount, findCategory, allCategories, incomeCategories, expenseCategories,
    countTxnsByAccount, countTxnsByCategory,
    monthActivityByCategory, accountBalance, firstBudgetMonth, computeMonth,
    parseCsv, csvEscape, toCsv, parseFlexibleDate, detectCsvMapping, rowsToTransactions, transactionsToCsv,
    serializeModel, parseModelJson, sampleModel,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LB;
if (typeof window === 'object') window.LB = LB;
