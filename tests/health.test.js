import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, checkInstitutions, checkPromoters, checkResults, estimateMarketCap } from '../js/health.js';

const quarters = ['Sep 2026', 'Jun 2026', 'Mar 2026', 'Dec 2025'];
const line = (category, ...values) => ({ category, history: values.map((value, i) => ({ value, period: quarters[i] })) });

test('sales and profit', () => {
  assert.equal(checkResults([line('revenue', 110, 100, 100), line('net_profit', 5, 5, 5)]).state, 'pass');
  assert.equal(checkResults([line('revenue', 90, 100, 100), line('net_profit', 5, 5, 5)]).state, 'fail');
  assert.equal(checkResults([line('revenue', 110, 100, 100), line('net_profit', 5, -1, 5)]).state, 'fail');
  assert.equal(checkResults([line('revenue', 110, 100)]).state, 'unknown');
  assert.equal(checkResults(null).state, 'unknown');
});

test('periods are put in order whatever order they arrive in', () => {
  const rows = [{ category: 'promoters', history: [{ period: 'Mar 2026', value: 55 }, { period: 'Sep 2026', value: 50 }, { period: 'Jun 2026', value: 52 }] }];
  assert.equal(checkPromoters(rows).state, 'fail');
});

test('promoters', () => {
  assert.equal(checkPromoters([line('promoters', 50, 50, 50.5)]).state, 'pass');
  assert.equal(checkPromoters([line('promoters', 0, 0, 0)]).state, 'pass');
  assert.equal(checkPromoters([]).state, 'unknown');
});

test('FII and DII are compared over six months', () => {
  const holdings = (f) => [line('fii', ...f), line('mutual_funds', 9, 9, 9), line('other_dii', 5, 5, 5)];
  assert.equal(checkInstitutions(holdings([12, 11, 10])).state, 'pass');
  assert.equal(checkInstitutions(holdings([10, 11, 12])).state, 'fail');
  assert.equal(checkInstitutions([line('fii', 1, 1, 1)]).state, 'unknown');
});

test('market cap needs four profitable quarters and a P/E', () => {
  const income = [line('net_profit', 10, 10, 10, 10)];
  assert.equal(estimateMarketCap(income, [{ name: 'P/E', company_value: '20.5' }]), 820);
  assert.equal(estimateMarketCap(income, [{ name: 'P/E', company_value: '-' }]), null);
  assert.equal(estimateMarketCap(income, null), null);
});

test('missing data never counts as a pass', () => {
  assert.equal(assess({ income: null, holdings: null, ratios: null }).verdict, 'unknown');
});
