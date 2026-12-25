/* CSV parser, header mapping, import conversion, export round-trip. */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const LB = require('../src/logic.js');

function setup() {
  const m = LB.emptyModel();
  m.accounts.push({ id: 'A1', name: 'Checking', onBudget: true });
  m.categoryGroups.push({
    id: 'GE', name: 'Everyday', isIncome: false,
    categories: [{ id: 'CG', name: 'Groceries' }],
  });
  return m;
}

test('parseCsv: quotes, escaped quotes, CRLF, quoted newlines', () => {
  assert.deepStrictEqual(LB.parseCsv('a,b,c').rows, [['a', 'b', 'c']]);
  assert.deepStrictEqual(LB.parseCsv('a,b\r\nc,d').rows, [['a', 'b'], ['c', 'd']]);
  assert.deepStrictEqual(LB.parseCsv('a,b\nc,d').rows, [['a', 'b'], ['c', 'd']]);
  assert.deepStrictEqual(LB.parseCsv('"1,2","x""y""",z').rows, [['1,2', 'x"y"', 'z']]);
  assert.deepStrictEqual(LB.parseCsv('"multi\nline",b').rows, [['multi\nline', 'b']]);
  assert.deepStrictEqual(LB.parseCsv('a,,c').rows, [['a', '', 'c']]);      // keep empty fields
  assert.deepStrictEqual(LB.parseCsv('a,b\n\n\nc,d').rows, [['a', 'b'], ['c', 'd']]); // skip blank lines
  assert.deepStrictEqual(LB.parseCsv('a,b\n').rows, [['a', 'b']]);         // no trailing empty row
  assert.deepStrictEqual(LB.parseCsv('').rows, []);
  const res = LB.parseCsv('a,"unterminated');
  assert.strictEqual(res.errors.length, 1);
});

test('detectCsvMapping: common bank export headers', () => {
  assert.deepStrictEqual(
    LB.detectCsvMapping(['Date', 'Description', 'Category', 'Memo', 'Amount']),
    { date: 0, payee: 1, category: 2, memo: 3, amount: 4 }
  );
  assert.deepStrictEqual(
    LB.detectCsvMapping(['Posting Date', 'Debit', 'Credit', 'Payee']),
    { date: 0, payee: 3, outflow: 1, inflow: 2 }
  );
  assert.strictEqual(LB.detectCsvMapping(['Foo', 'Bar']), null);          // essentials missing
  assert.strictEqual(LB.detectCsvMapping(['Date', 'Payee']), null);        // no amount column
});

test('parseFlexibleDate formats', () => {
  assert.strictEqual(LB.parseFlexibleDate('2026-01-05'), '2026-01-05');
  assert.strictEqual(LB.parseFlexibleDate('2026/02/03'), '2026-02-03');
  assert.strictEqual(LB.parseFlexibleDate('1/5/2026'), '2026-01-05');       // US M/D/Y
  assert.strictEqual(LB.parseFlexibleDate('5.1.26'), '2026-01-05');         // EU D.M.Y
  assert.strictEqual(LB.parseFlexibleDate('2026-02-30'), null);
  assert.strictEqual(LB.parseFlexibleDate('garbage'), null);
  assert.strictEqual(LB.parseFlexibleDate(''), null);
});

test('rowsToTransactions: conversion, auto-created accounts and categories', () => {
  const m = setup();
  const mapping = { date: 0, payee: 1, amount: 2, account: 3, category: 4, memo: 5 };
  const rows = [
    ['01/15/2026', 'Coffee Shop', '-4.50', 'Checking', '', 'latte'],
    ['2026-01-20', 'Employer', '2400.00', 'Checking', '', 'salary'],
    ['2026-01-25', 'Corner Market', '-1,234.56', 'First Bank', 'Cafe', 'bulk buy'],
    ['not-a-date', 'X', '-5', 'Checking', '', ''],
    ['2026-01-31', 'X', '0', 'Checking', '', ''],
    ['2026-01-31', 'X', '-10.00', 'Checking', 'Nonexistent Yet', ''],
  ];
  const res = LB.rowsToTransactions(m, rows, mapping, {});
  assert.strictEqual(res.txns.length, 4);
  assert.strictEqual(res.errors.length, 2);
  assert.deepStrictEqual(res.newAccounts, ['First Bank']);
  assert.deepStrictEqual(res.newCategories, ['Uncategorized', 'Cafe', 'Nonexistent Yet']);

  const [coffee, salary, market, latest] = res.txns;
  assert.strictEqual(coffee.date, '2026-01-15');
  assert.strictEqual(coffee.outflowCents, 450);
  assert.strictEqual(coffee.inflowCents, 0);
  assert.strictEqual(salary.inflowCents, 240000);
  assert.strictEqual(market.outflowCents, 123456);
  assert.strictEqual(market.accountId, m.accounts.find((a) => a.name === 'First Bank').id);
  // inflow rows land on the built-in income category, outflows on created ones
  const incomeCat = LB.incomeCategories(m)[0];
  assert.strictEqual(salary.categoryId, incomeCat.id);
  assert.strictEqual(coffee.categoryId, LB.expenseCategories(m).find((c) => c.name === 'Uncategorized').id);
  assert.strictEqual(latest.categoryId, LB.expenseCategories(m).find((c) => c.name === 'Nonexistent Yet').id);
  assert.strictEqual(latest.memo, '');
});

test('rowsToTransactions: default account, strict mode', () => {
  const rows = [['2026-01-05', 'X', '-5', '', 'Groceries']];
  const mapping = { date: 0, payee: 1, amount: 2, account: 3, category: 4 };
  const lenient = LB.rowsToTransactions(setup(), rows, mapping, { defaultAccountId: 'A1' });
  assert.strictEqual(lenient.txns.length, 1);
  assert.strictEqual(lenient.txns[0].accountId, 'A1');
  assert.strictEqual(lenient.errors.length, 0);

  const strict = LB.rowsToTransactions(setup(), rows.map((r) => ['2026-01-05', 'X', '-5', 'Ghost Bank', 'Groceries']),
    mapping, { createMissingAccounts: false, createMissingCategories: false });
  assert.strictEqual(strict.txns.length, 0);
  assert.strictEqual(strict.errors.length, 1);
  assert.ok(/Unknown account/.test(strict.errors[0].message));
});

test('transactionsToCsv round-trips through the importer', () => {
  const m = LB.sampleModel(LB.todayISO());
  m.transactions = m.transactions.filter((t) => !t.transferAccountId); // CSV carries no transfer column
  const csv = LB.transactionsToCsv(m);
  const parsed = LB.parseCsv(csv);
  assert.strictEqual(parsed.errors.length, 0);
  const mapping = LB.detectCsvMapping(parsed.rows[0]);
  assert.notStrictEqual(mapping, null);
  const res = LB.rowsToTransactions(setup(), parsed.rows.slice(1), mapping, {});
  assert.strictEqual(res.errors.length, 0, JSON.stringify(res.errors.slice(0, 3)));
  assert.strictEqual(res.txns.length, m.transactions.length);
  const sumA = (list) => list.reduce((s, t) => s + t.outflowCents - t.inflowCents, 0);
  assert.strictEqual(sumA(res.txns), sumA(m.transactions));
});

test('csvEscape guards spreadsheet formulas and quotes properly', () => {
  assert.strictEqual(LB.csvEscape('=cmd'), "'=cmd");
  assert.strictEqual(LB.csvEscape('-4.50'), '-4.50');       // negatives untouched
  assert.strictEqual(LB.csvEscape('a,b'), '"a,b"');
  assert.strictEqual(LB.csvEscape('say "hi"'), '"say ""hi"""');
  assert.strictEqual(LB.csvEscape('plain'), 'plain');
});
