/* Model validation, serialization round-trips, sample data integrity. */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const LB = require('../src/logic.js');

function setup() {
  const m = LB.emptyModel();
  m.accounts.push({ id: 'A1', name: 'Checking', onBudget: true });
  m.categoryGroups.push({ id: 'G1', name: 'Everyday', isIncome: false, categories: [{ id: 'CG', name: 'Groceries' }] });
  const income = m.categoryGroups[0].categories[0].id;
  m.transactions.push({ id: 'T1', date: '2026-01-01', accountId: 'A1', transferAccountId: null, payee: 'Employer', categoryId: income, memo: '', outflowCents: 0, inflowCents: 100000, cleared: true });
  m.transactions.push({ id: 'T2', date: '2026-01-02', accountId: 'A1', transferAccountId: null, payee: 'Market', categoryId: 'CG', memo: '', outflowCents: 5000, inflowCents: 0, cleared: false });
  m.budgets['2026-01'] = { CG: 20000 };
  return m;
}

test('valid model passes validation', () => {
  assert.deepStrictEqual(LB.validateModel(setup()), { ok: true });
});

test('validateModel rejects corrupted data', () => {
  const cases = [];
  const bad1 = setup(); bad1.version = 99; cases.push(bad1);
  const bad2 = setup(); delete bad2.transactions; cases.push(bad2);
  const bad3 = setup(); bad3.accounts = []; cases.push(bad3);              // dangling account refs
  const bad4 = setup(); bad4.transactions[1].categoryId = 'ZZ'; cases.push(bad4); // dangling category
  const bad5 = setup(); bad5.budgets['2026-01'].CG = 1.5; cases.push(bad5);        // non-integer budget
  const bad6 = setup(); bad6.categoryGroups[1].categories.push({ id: 'CG', name: 'Dup' }); cases.push(bad6);
  const bad7 = setup(); bad7.transactions[0].date = '2026-02-31'; cases.push(bad7);
  const bad8 = setup(); bad8.transactions[0].outflowCents = 5; bad8.transactions[0].inflowCents = 5; cases.push(bad8);
  for (const [i, m] of cases.entries()) {
    const res = LB.validateModel(m);
    assert.strictEqual(res.ok, false, 'case ' + i + ' should fail');
    assert.strictEqual(typeof res.error, 'string');
  }
  assert.strictEqual(LB.validateModel(null).ok, false);
  assert.strictEqual(LB.validateModel('nope').ok, false);
  assert.strictEqual(LB.validateModel([]).ok, false);
});

test('serialize -> parse round-trip preserves everything', () => {
  const m = setup();
  const back = LB.parseModelJson(LB.serializeModel(m));
  assert.strictEqual(back.ok, true);
  assert.deepStrictEqual(back.model, m);
});

test('parseModelJson rejects malformed input', () => {
  assert.strictEqual(LB.parseModelJson('not json {').ok, false);
  assert.strictEqual(LB.parseModelJson('42').ok, false);
  assert.strictEqual(LB.parseModelJson('{"version":99}').ok, false);
});

test('emptyModel is valid and self-consistent', () => {
  const m = LB.emptyModel();
  assert.deepStrictEqual(LB.validateModel(m), { ok: true });
  assert.strictEqual(m.categoryGroups.length, 1);
  assert.strictEqual(m.categoryGroups[0].isIncome, true);
  assert.strictEqual(LB.incomeCategories(m).length, 1);
});

test('sampleModel: valid, balanced, demonstrates all features', () => {
  const m = LB.sampleModel('2026-12-24');
  assert.deepStrictEqual(LB.validateModel(m), { ok: true });
  assert.strictEqual(m.accounts.length, 2);
  assert.ok(m.transactions.length >= 30, 'sample should be substantial');
  assert.ok(Object.keys(m.budgets).length >= 3, 'three budgeted months');

  // Hand-computed balances (per month: 2400.00 in; 950+58.40+76.25+41.10+88.20+42.50+23.75+12.99+9.99+60.00 out)
  assert.strictEqual(LB.accountBalance(m, m.accounts[0].id), 312296); // Checking incl. current-month refund
  assert.strictEqual(LB.accountBalance(m, m.accounts[1].id), 18000);  // Cash: 3 x 60.00 transfers

  const thisMonth = LB.monthKeyOf('2026-12-24');
  const calc = LB.computeMonth(m, thisMonth);
  assert.strictEqual(calc.income, 240000);
  assert.strictEqual(calc.unassigned > 0, true);
  // every expense category was budgeted in the current month
  for (const g of calc.groups) {
    if (!g.isIncome) assert.strictEqual(g.totalBudgeted > 0, true);
  }
});

test('sampleModel computes consistently for an arbitrary month', () => {
  const m = LB.sampleModel('2026-12-24');
  const calc = LB.computeMonth(m, '2026-11'); // second month with data
  assert.strictEqual(calc.income, 240000);
  // unassigned accumulates (income - budgeted) each month: 2 x 59000
  assert.strictEqual(calc.unassigned, 2 * (240000 - 181000));
});
