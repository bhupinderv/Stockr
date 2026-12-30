import test from 'node:test';
import assert from 'node:assert/strict';
import { buyVolumeShare, candlePattern, ema, rsi, vwap } from '../js/indicators.js';
import { analyse, buyingPressure, chooseStocks, pendingBuyShare, toBars, trend } from '../js/signals.js';
import { istNow, shiftDate } from '../js/time.js';
import { cleanSettings } from '../js/store.js';

const bar = (o, h, l, c, v = 100, minute = 555, date = '2026-12-30') => ({ date, minute, o, h, l, c, v });
const session = (step, close = 1) => Array.from({ length: 30 }, (_, i) => {
  const o = 100 + i * step;
  const c = o + step;
  const [h, l] = step > 0 ? [c + (1 - close), o] : [o, c - (1 - close)];
  return bar(o, h, l, c, 100, 555 + i * 5);
});

test('India time is used whatever the device time zone', () => {
  assert.deepEqual(istNow(Date.parse('2026-12-29T20:00:00Z')), { date: '2026-12-30', minute: 90, weekend: false });
  assert.equal(shiftDate('2027-01-03', -12), '2026-12-22');
});

test('indicators match hand-worked values', () => {
  assert.equal(ema([1, 2, 3, 4], 3), 3);
  assert.equal(ema([1, 2], 3), null);
  assert.equal(rsi(Array.from({ length: 20 }, (_, i) => i)), 100);
  assert.equal(rsi(Array(20).fill(5)), 50);
  assert.equal(vwap([bar(1, 12, 8, 10, 100), bar(1, 22, 18, 20, 300)]), 17.5);
  assert.equal(vwap([bar(1, 1, 1, 1, 0)]), null);
});

test('buying volume follows where candles close', () => {
  assert.equal(buyVolumeShare([bar(9, 10, 8, 10)]), 1);
  assert.equal(buyVolumeShare([bar(9, 10, 8, 8)]), 0);
  assert.equal(buyVolumeShare([bar(9, 9, 9, 9)]), 0.5);
  assert.equal(buyVolumeShare([]), null);
});

test('pressure is volume 60%, pending orders 40%, or volume alone', () => {
  assert.equal(pendingBuyShare({ totalBuy: 0, totalSell: 0 }), null);
  assert.ok(Math.abs(buyingPressure(0.7, 0.45) - 0.6) < 1e-9);
  assert.equal(buyingPressure(0.7, null), 0.7);
  assert.equal(buyingPressure(null, 0.9), null);
});

test('candle patterns', () => {
  assert.equal(candlePattern([bar(10, 10, 9, 9), bar(8.9, 10.3, 8.8, 10.2)]).name, 'Bullish engulfing');
  assert.equal(candlePattern([bar(9, 10, 9, 10), bar(10.1, 10.2, 8.7, 8.8)]).name, 'Bearish engulfing');
  assert.equal(candlePattern([bar(9, 9, 9, 9), bar(9, 9, 9, 9)]), null);
});

test('auctions and the unfinished candle are left out', () => {
  const at = (t) => [`2026-12-30T${t}:00+05:30`, 1, 1, 1, 1, 1, 0];
  const candles = [at('15:40'), at('15:30'), at('15:25'), at('10:05'), at('10:00'), at('09:15'), at('09:00')];
  assert.deepEqual(toBars(candles).map((b) => b.minute), [555, 600, 605, 925]);
  assert.deepEqual(toBars(candles, { date: '2026-12-30', minute: 609 }).map((b) => b.minute), [555, 600]);
  assert.deepEqual(toBars(candles, { date: '2026-12-30', minute: 610 }).map((b) => b.minute), [555, 600, 605]);
});

test('steady moves are scored in the right direction', () => {
  assert.equal(trend(session(1)).label, 'up');
  assert.equal(trend(session(-1)).label, 'down');
  assert.equal(trend(session(1).slice(0, 5)).label, 'early');
  assert.equal(trend([]).label, 'early');
});

test('a list needs both pressure and trend', () => {
  const even = { price: 100, totalBuy: 50, totalSell: 50 };
  const buyers = { price: 100, totalBuy: 80, totalSell: 20 };
  assert.equal(analyse({}, buyers, session(1), 0.6).list, 'buy');
  assert.equal(analyse({}, { price: 100, totalBuy: 20, totalSell: 80 }, session(-1), 0.6).list, 'sell');
  assert.equal(analyse({}, { price: 100, totalBuy: 0, totalSell: 100 }, session(1), 0.65).list, 'neutral');
  assert.equal(analyse({}, even, session(1).slice(0, 3), 0.6).list, 'neutral');
});

test('stocks are filtered by price and ranked by traded value', () => {
  const stock = (key) => ({ key });
  const q = (price, volume) => ({ price, average: price, volume });
  const quotes = new Map([['a', q(50, 10)], ['b', q(300, 10)], ['c', q(301, 999)], ['d', q(49.9, 999)], ['e', q(100, 0)], ['f', q(100, 20)]]);
  const chosen = chooseStocks(['a', 'b', 'c', 'd', 'e', 'f', 'missing'].map(stock), quotes, { min: 50, max: 300, count: 2 });
  assert.deepEqual(chosen.map((x) => x.stock.key), ['b', 'f']);
});

test('settings are kept within limits', () => {
  const s = cleanSettings({ min: 300, max: 50, count: 900, threshold: '' });
  assert.deepEqual([s.min, s.max, s.count, s.threshold], [50, 300, 100, 60]);
});
