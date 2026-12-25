/* Money parsing/formatting and date/month utilities. */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const LB = require('../src/logic.js');

test('parseAmount: common formats', () => {
  const cases = [
    ['1234.56', 123456],
    ['$1,234.56', 123456],
    ['1,234.56', 123456],
    ['1.234,56', 123456],
    ['12,50', 1250],
    ['1,50', 150],
    ['1,234', 123400],
    ['1,234.5', 123450],
    ['1,2,3,4', 123400],     // >2 trailing digits -> thousands grouping
    ['1,2345', 1234500],     // same rule for unusual grouping
    ['0.5', 50],
    ['.50', 50],
    ['1.', 100],
    ['-10.00', -1000],
    ['-10', -1000],
    ['(5)', -500],
    ['USD 20', 2000],
    ['20 CHF', 2000],
    ['€12.34', 1234],
    ['$ 1 234,56', 123456],
  ];
  for (const [input, expected] of cases) {
    assert.strictEqual(LB.parseAmount(input), expected, 'parseAmount(' + JSON.stringify(input) + ')');
  }
});

test('parseAmount: rejects invalid input', () => {
  for (const bad of ['', '   ', 'abc', '1.2.3', '1.234', '--5', '1e5', null]) {
    assert.strictEqual(LB.parseAmount(bad), null, 'parseAmount(' + JSON.stringify(bad) + ') should be null');
  }
});

test('formatCents: grouping, symbol, negatives', () => {
  const o = { symbol: '$' };
  assert.strictEqual(LB.formatCents(123456, o), '$1,234.56');
  assert.strictEqual(LB.formatCents(5, o), '$0.05');
  assert.strictEqual(LB.formatCents(0, o), '$0.00');
  assert.strictEqual(LB.formatCents(-123456, o), '-$1,234.56');
  assert.strictEqual(LB.formatCents(1000000000, o), '$10,000,000.00');
  assert.strictEqual(LB.formatCents(123456, { symbol: '€' }), '€1,234.56');
});

test('formatCents/parseAmount round-trip', () => {
  const values = [0, 1, 5, 99, 100, 999, 1000, 123456, -1, -123456, -99999999, 1234567890];
  for (const v of values) {
    assert.strictEqual(LB.parseAmount(LB.formatCents(v, { symbol: '$' })), v, 'round-trip ' + v);
  }
});

test('centsToInput', () => {
  assert.strictEqual(LB.centsToInput(123456), '1234.56');
  assert.strictEqual(LB.centsToInput(-123456), '-1234.56');
  assert.strictEqual(LB.centsToInput(5), '0.05');
  assert.strictEqual(LB.centsToInput(0), '0.00');
});

test('month utilities', () => {
  assert.strictEqual(LB.shiftMonth('2025-12', 1), '2026-01');
  assert.strictEqual(LB.shiftMonth('2026-01', -1), '2025-12');
  assert.strictEqual(LB.shiftMonth('2026-03', -14), '2025-01');
  assert.strictEqual(LB.shiftMonth('2026-11', 2), '2027-01');
  assert.strictEqual(LB.monthDiff('2025-11', '2026-02'), 3);
  assert.strictEqual(LB.monthDiff('2026-02', '2026-02'), 0);
  assert.strictEqual(LB.monthLabel('2026-03'), 'March 2026');
  assert.strictEqual(LB.monthKeyOf('2026-03-15'), '2026-03');
  assert.strictEqual(LB.monthKeyOf('2026-03'), '2026-03');
  assert.strictEqual(LB.monthKeyOf('2026-13-01'), null);
  assert.strictEqual(LB.monthKeyOf('garbage'), null);
});

test('isValidISODate rejects impossible dates', () => {
  assert.strictEqual(LB.isValidISODate('2026-02-30'), false);
  assert.strictEqual(LB.isValidISODate('2026-13-01'), false);
  assert.strictEqual(LB.isValidISODate('2026-1-5'), false);
  assert.strictEqual(LB.isValidISODate('2024-02-29'), true);
  assert.strictEqual(LB.isValidISODate('2026-12-24'), true);
});
