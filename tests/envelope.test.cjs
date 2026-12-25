/* Envelope budget math (computeMonth), transactions and model mutations. */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const LB = require('../src/logic.js');

function setup() {
  const m = LB.emptyModel();
  m.accounts.push({ id: 'A1', name: 'Checking', onBudget: true });
  const income = m.categoryGroups[0].categories[0].id; // "Ready to Assign"
  m.categoryGroups.push({
    id: 'G1', name: 'Everyday', isIncome: false,
    categories: [{ id: 'CG', name: 'Groceries' }, { id: 'CR', name: 'Rent' }, { id: 'CF', name: 'Fun' }],
  });
  return { m, income };
}

function addTx(m, t) {
  const res = LB.upsertTransaction(m, t);
  assert.strictEqual(res.ok, true, 'addTx should succeed: ' + (res.error || ''));
  return res;
}

function rowOf(month, catId) {
  for (const g of month.groups) {
    const hit = g.categories.find((c) => c.id === catId);
    if (hit) return hit;
  }
  return null;
}

test('envelope math: first month, overspending, rollover, carry', () => {
  const { m, income } = setup();

  // January 2026: earn 2000, budget 1600, spend 1200 rent + 320 groceries
  LB.setBudget(m, '2026-01', 'CG', 30000);
  LB.setBudget(m, '2026-01', 'CR', 120000);
  LB.setBudget(m, '2026-01', 'CF', 10000);
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 200000 });
  addTx(m, { date: '2026-01-03', accountId: 'A1', payee: 'Landlord', categoryId: 'CR', outflowCents: 120000 });
  addTx(m, { date: '2026-01-05', accountId: 'A1', payee: 'Market', categoryId: 'CG', outflowCents: 32000 });

  const jan = LB.computeMonth(m, '2026-01');
  assert.strictEqual(jan.unassigned, 40000);      // 2000 earned - 1600 budgeted
  assert.strictEqual(jan.income, 200000);
  assert.strictEqual(jan.overspentCarry, 0);
  assert.strictEqual(rowOf(jan, 'CG').available, -2000); // 300 - 320 overspent
  assert.strictEqual(rowOf(jan, 'CR').available, 0);
  assert.strictEqual(rowOf(jan, 'CF').available, 10000);
  const everyday = jan.groups.find((g) => g.id === 'G1');
  assert.strictEqual(everyday.totalBudgeted, 160000);
  assert.strictEqual(everyday.totalActivity, -152000);
  assert.strictEqual(everyday.totalAvailable, 8000);

  // February 2026: nothing budgeted, nothing spent.
  // Groceries' -20 does NOT roll over; it is deducted from Ready to Assign (R2).
  const feb = LB.computeMonth(m, '2026-02');
  assert.strictEqual(feb.unassigned, 38000);      // 400 left over - 20 overspent
  assert.strictEqual(feb.overspentCarry, -2000);
  assert.strictEqual(rowOf(feb, 'CG').available, 0);
  assert.strictEqual(rowOf(feb, 'CR').available, 0);
  assert.strictEqual(rowOf(feb, 'CF').available, 10000); // unused budget rolls over

  // March 2026: earn 2000 again, budget 300 groceries.
  LB.setBudget(m, '2026-03', 'CG', 30000);
  addTx(m, { date: '2026-03-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 200000 });
  const mar = LB.computeMonth(m, '2026-03');
  assert.strictEqual(mar.unassigned, 208000);     // 380 carry + 2000 - 300
  assert.strictEqual(mar.overspentCarry, 0);
  assert.strictEqual(rowOf(mar, 'CG').available, 30000);
});

test('copy last month budget', () => {
  const { m, income } = setup();
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 200000 });
  LB.setBudget(m, '2026-01', 'CG', 30000);
  LB.setBudget(m, '2026-01', 'CR', 120000);
  LB.setBudget(m, '2026-01', 'CF', 10000);
  const res = LB.copyBudgetFromPreviousMonth(m, '2026-02');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.copied, 3);
  assert.deepStrictEqual(m.budgets['2026-02'], { CG: 30000, CR: 120000, CF: 10000 });
  // With 400 unassigned from January, over-assigning February shows a
  // negative Ready to Assign that stays in February (R3).
  const feb = LB.computeMonth(m, '2026-02');
  assert.strictEqual(feb.unassigned, -120000); // 400 leftover - 1600 copied budgets (no spending in this test)
  assert.strictEqual(LB.computeMonth(m, '2026-03').unassigned, 0); // debt does not cascade
});

test('refunds offset category activity', () => {
  const { m, income } = setup();
  LB.setBudget(m, '2026-01', 'CG', 10000);
  addTx(m, { date: '2026-01-02', accountId: 'A1', payee: 'Market', categoryId: 'CG', outflowCents: 8000 });
  addTx(m, { date: '2026-01-09', accountId: 'A1', payee: 'Market', categoryId: 'CG', inflowCents: 3000, memo: 'refund' });
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 50000 });
  const jan = LB.computeMonth(m, '2026-01');
  assert.strictEqual(rowOf(jan, 'CG').activity, -5000);
  assert.strictEqual(rowOf(jan, 'CG').available, 5000);
});

test('months before first activity are all zeros', () => {
  const { m } = setup();
  const jan = LB.computeMonth(m, '2026-01');
  assert.strictEqual(jan.unassigned, 0);
  assert.strictEqual(jan.groups.every((g) => g.totalBudgeted === 0 && g.totalActivity === 0), true);
});

test('transaction validation', () => {
  const { m, income } = setup();
  const bad = [
    { date: '2026-02-30', accountId: 'A1', categoryId: 'CG', outflowCents: 100 },   // impossible date
    { date: '2026-01-01', accountId: 'X', categoryId: 'CG', outflowCents: 100 },    // unknown account
    { date: '2026-01-01', accountId: 'A1', categoryId: 'ZZ', outflowCents: 100 },   // unknown category
    { date: '2026-01-01', accountId: 'A1', categoryId: 'CG', outflowCents: 100, inflowCents: 100 }, // both
    { date: '2026-01-01', accountId: 'A1', categoryId: 'CG' },                      // no amount
    { date: '2026-01-01', accountId: 'A1', categoryId: 'CG', outflowCents: -5 },    // negative
    { date: '2026-01-01', accountId: 'A1', outflowCents: 100 },                     // missing category
    { date: '2026-01-01', accountId: 'A1', categoryId: 'CG', transferAccountId: 'A1', outflowCents: 100 }, // self-transfer
    { date: '2026-01-01', accountId: 'A1', categoryId: 'CG', transferAccountId: 'A2', outflowCents: 100 }, // transfer + category
  ];
  for (const t of bad) {
    assert.strictEqual(LB.normalizeTransaction(m, t).ok, false, 'should reject ' + JSON.stringify(t));
  }
  const ok = LB.normalizeTransaction(m, { date: '2026-01-01', accountId: 'A1', categoryId: income, inflowCents: 1000 });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(typeof ok.txn.id, 'string');
  // income (refund) on an expense category is allowed
  assert.strictEqual(LB.normalizeTransaction(m, { date: '2026-01-02', accountId: 'A1', categoryId: 'CG', inflowCents: 500 }).ok, true);
});

test('transfers move money between accounts without touching budgets', () => {
  const { m, income } = setup();
  m.accounts.push({ id: 'A2', name: 'Cash', onBudget: true });
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 100000 });
  addTx(m, { date: '2026-01-02', accountId: 'A1', transferAccountId: 'A2', payee: 'ATM', outflowCents: 20000 });
  assert.strictEqual(LB.accountBalance(m, 'A1'), 80000);
  assert.strictEqual(LB.accountBalance(m, 'A2'), 20000);
  const jan = LB.computeMonth(m, '2026-01');
  assert.strictEqual(jan.unassigned, 100000);   // transfer is invisible to budgets
  assert.strictEqual(jan.income, 100000);
});

test('account and category mutation guards', () => {
  const { m, income } = setup();
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 100000 });
  addTx(m, { date: '2026-01-02', accountId: 'A1', payee: 'Market', categoryId: 'CG', outflowCents: 5000 });

  assert.strictEqual(LB.upsertAccount(m, { name: 'checking' }).ok, false); // duplicate (case-insensitive)
  assert.strictEqual(LB.deleteAccount(m, 'A1').ok, false);                 // still has transactions
  assert.strictEqual(LB.deleteCategory(m, 'CG').ok, false);                // still has transactions

  // fresh category: budget entry is removed together with the category
  assert.strictEqual(LB.upsertCategory(m, { name: 'Pets', groupId: 'G1' }).ok, true);
  const pets = LB.expenseCategories(m).find((c) => c.name === 'Pets');
  assert.strictEqual(LB.setBudget(m, '2026-01', pets.id, 2500).ok, true);
  assert.strictEqual(LB.deleteCategory(m, pets.id).ok, true);
  assert.strictEqual('2026-01' in m.budgets, false); // key pruned once emptied

  assert.strictEqual(LB.upsertCategory(m, { name: 'groceries', groupId: 'G1' }).ok, false); // duplicate
  assert.strictEqual(LB.setBudget(m, '2026-01', income, 5000).ok, false);  // income category
  assert.strictEqual(LB.setBudget(m, '2026-01', 'CG', 12.5).ok, false);    // non-integer cents
});

test('account cascade delete removes its transactions including transfer side', () => {
  const { m, income } = setup();
  m.accounts.push({ id: 'A2', name: 'Cash', onBudget: true });
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 100000 });
  addTx(m, { date: '2026-01-02', accountId: 'A1', transferAccountId: 'A2', payee: 'ATM', outflowCents: 20000 });
  assert.strictEqual(LB.deleteAccountCascade(m, 'A2').ok, true);
  assert.strictEqual(m.transactions.length, 1);
  assert.strictEqual(LB.accountBalance(m, 'A1'), 100000);
  assert.strictEqual(LB.findAccount(m, 'A2'), null); // cascade removed the account too
});

test('editing and deleting transactions', () => {
  const { m, income } = setup();
  addTx(m, { date: '2026-01-01', accountId: 'A1', payee: 'Employer', categoryId: income, inflowCents: 100000 });
  const res = addTx(m, { date: '2026-01-02', accountId: 'A1', payee: 'Market', categoryId: 'CG', outflowCents: 5000 });
  const id = m.transactions[1].id;
  assert.strictEqual(LB.upsertTransaction(m, { id, date: '2026-01-02', accountId: 'A1', payee: 'Market', categoryId: 'CG', outflowCents: 6000 }).ok, true);
  assert.strictEqual(LB.accountBalance(m, 'A1'), 94000);
  assert.strictEqual(LB.deleteTransaction(m, id).ok, true);
  assert.strictEqual(LB.accountBalance(m, 'A1'), 100000);
  assert.strictEqual(LB.deleteTransaction(m, 'missing-id').ok, false);
});
