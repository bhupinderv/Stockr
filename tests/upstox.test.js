import test from 'node:test';
import assert from 'node:assert/strict';
import { TokenError, createSource, readQuotes } from '../js/upstox.js';
import { pickCompanies } from '../tools/companies.js';
import { DEFAULTS } from '../js/store.js';
import { istNow, shiftDate } from '../js/time.js';

const share = (symbol, extra) => ({ segment: 'NSE_EQ', instrument_type: 'EQ', security_type: 'NORMAL', isin: `INE${symbol}`, instrument_key: `NSE_EQ|INE${symbol}`, trading_symbol: symbol, name: symbol, ...extra });
const quote = (symbol, price) => ({ instrument_token: `NSE_EQ|INE${symbol}`, last_price: price, average_price: price, volume: 1000, prev_close_price: price, total_buy_quantity: 80, total_sell_quantity: 20 });
const day = shiftDate(istNow().date, -1);
const candles = Array.from({ length: 20 }, (_, i) => {
  const m = 555 + i * 5;
  return [`${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00+05:30`, 100 + i, 101 + i, 100 + i, 101 + i, 500, 0];
}).reverse();
const ok = (data) => new Response(JSON.stringify({ status: 'success', data }));

test('only ordinary company shares are kept', () => {
  const list = pickCompanies([share('A'), share('ETF', { isin: 'INF1' }), share('SME', { instrument_type: 'SM' }), share('IPO', { security_type: 'IPO' })]);
  assert.deepEqual(list, [['A', 'INEA', 'A']]);
});

test('quotes are matched by instrument, and empty ones skipped', () => {
  const quotes = readQuotes({ 'NSE_EQ:A': quote('A', 76.5), 'NSE_EQ:B': { instrument_token: 'x', last_price: 0 }, C: null });
  assert.equal(quotes.size, 1);
  assert.equal(quotes.get('NSE_EQ|INEA').totalBuy, 80);
});

test('a full load works, sends the token only where needed, and avoids old cached data', async (t) => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push({ url, options });
    if (url.includes('companies.json')) return new Response(JSON.stringify({ list: ['A', 'B', 'DEAR'].map((x) => [x, `INE${x}`, x]) }));
    if (url.includes('/quotes')) return ok({ a: quote('A', 120), b: quote('B', 130), c: quote('DEAR', 5000) });
    if (url.includes('/intraday/')) return url.includes('INEB') ? new Response('{}', { status: 500 }) : ok({ candles: [] });
    return ok({ candles });
  });
  const { rows, failed } = await createSource('secret').loadMarket(DEFAULTS, () => {});
  assert.deepEqual(rows.map((r) => r.symbol), ['A']);
  assert.equal(rows[0].list, 'buy');
  assert.equal(rows[0].today.length, 20); // falls back to the last session when today is empty
  assert.equal(failed, 1);
  for (const { url, options } of sent.filter((x) => x.url.includes('api.upstox.com'))) {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, url.includes('/quotes') ? 'Bearer secret' : undefined);
    assert.ok(!url.includes('secret'));
  }
});

test('a rejected token is reported as such', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => (url.includes('companies.json')
    ? new Response(JSON.stringify({ list: [['A', 'INEA', 'A']] })) : new Response('{}', { status: 401 })));
  await assert.rejects(createSource('old').loadMarket(DEFAULTS, () => {}), TokenError);
});

test('companies without group results use their own', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('type=consolidated')) return ok({ income_statement: [] });
    if (url.includes('type=standalone')) return ok({ income_statement: [{ category: 'revenue', history: [{ value: 1, period: 'Mar 2026' }] }] });
    return ok([]);
  });
  const { income } = await createSource('t').loadHealth({ isin: 'INE1' });
  assert.equal(income[0].category, 'revenue');
});
