import { analyse, chooseStocks, toBars } from './signals.js';
import { istNow, shiftDate } from './time.js';
import { load, save } from './store.js';

const API = 'https://api.upstox.com';
const PER_MINUTE = 450; // Upstox allows 500 a minute and 2,000 per 30 minutes
const PER_HALF_HOUR = 1800;
const SESSIONS = 5; // earlier days kept for averages and usual volume

export class TokenError extends Error {}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Counts requests by minute and remembers them across reloads, so the limits hold.
let calls = null;
let nextStart = 0;
async function takeTurn() {
  for (;;) {
    const minute = Math.floor(Date.now() / 60000);
    calls ??= new Map(load('calls', []));
    for (const m of calls.keys()) if (m <= minute - 30) calls.delete(m);
    const total = [...calls.values()].reduce((a, b) => a + b, 0);
    if (total >= PER_HALF_HOUR) throw new Error('Upstox\'s request limit is close. Wait a few minutes, then refresh.');
    if ((calls.get(minute) ?? 0) + (calls.get(minute - 1) ?? 0) < PER_MINUTE) {
      calls.set(minute, (calls.get(minute) ?? 0) + 1);
      break;
    }
    await wait(1000);
  }
  const start = Math.max(Date.now(), nextStart);
  nextStart = start + 30;
  if (start > Date.now()) await wait(start - Date.now());
}

async function get(path, token) {
  await takeTurn();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    // no-store matters: Upstox lets browsers keep candles for four hours.
    response = await fetch(API + path, { headers, cache: 'no-store', signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('Could not reach Upstox. Check your internet connection.');
  }
  if (response.status === 401 || response.status === 403) {
    throw new TokenError('Upstox did not accept the token. It may have expired or been replaced.');
  }
  if (response.status === 429) throw new Error('Upstox is limiting requests. Wait a minute, then refresh.');
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== 'success') {
    throw new Error(`Upstox returned an error (${body?.errors?.[0]?.message ?? response.status}).`);
  }
  return body.data;
}

async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

// The list ships with the app because Upstox does not let web pages download it reliably.
// `npm run update-stocks` makes a new one.
async function companies() {
  try {
    const response = await fetch('data/companies.json', { cache: 'no-cache' });
    const { list } = await response.json();
    return list.map(([symbol, isin, name]) => ({ key: `NSE_EQ|${isin}`, symbol, isin, name }));
  } catch {
    throw new Error('Could not load the list of NSE companies. Check your connection and try again.');
  }
}

export function readQuotes(data) {
  const quotes = new Map();
  for (const q of Object.values(data ?? {})) {
    if (!q?.instrument_token || !(q.last_price > 0)) continue;
    quotes.set(q.instrument_token, {
      price: q.last_price,
      average: q.average_price > 0 ? q.average_price : q.last_price,
      volume: q.volume ?? 0,
      previous: q.prev_close_price > 0 ? q.prev_close_price : null,
      totalBuy: q.total_buy_quantity ?? 0,
      totalSell: q.total_sell_quantity ?? 0,
    });
  }
  return quotes;
}

const pack = (bars) => bars.map((b) => [b.date, b.minute, b.o, b.h, b.l, b.c, b.v]);
const unpack = (rows) => rows.map(([date, minute, o, h, l, c, v]) => ({ date, minute, o, h, l, c, v }));

// Candles load without a token today, which halves the requests a browser makes. Use the token
// only if Upstox starts asking for one.
async function candles(path, token) {
  try {
    return (await get(path))?.candles ?? [];
  } catch (error) {
    if (!(error instanceof TokenError)) throw error;
    return (await get(path, token))?.candles ?? [];
  }
}

export function createSource(token) {
  return {
    async loadMarket(settings, progress) {
      const now = istNow();
      progress('Loading the list of NSE companies…');
      const all = await companies();

      progress('Getting current prices…');
      const quotes = new Map();
      for (let i = 0; i < all.length; i += 500) {
        const keys = all.slice(i, i + 500).map((s) => encodeURIComponent(s.key)).join(',');
        for (const [k, q] of readQuotes(await get(`/v3/market-quote/quotes?instrument_key=${keys}`, token))) quotes.set(k, q);
      }
      const chosen = chooseStocks(all, quotes, settings);
      if (!chosen.length) return { rows: [], failed: 0 };

      const saved = load('earlier');
      const earlier = saved?.date === now.date ? saved.bars : {};
      const kept = {};
      const rows = [];
      let failed = 0;
      let done = 0;
      let problem = null;
      await pool(chosen, 6, async ({ stock, quote }) => {
        try {
          const path = '/v3/historical-candle';
          const key = encodeURIComponent(stock.key);
          if (!earlier[stock.key]) {
            const bars = toBars(await candles(`${path}/${key}/minutes/5/${now.date}/${shiftDate(now.date, -12)}`, token), now);
            const days = [...new Set(bars.map((b) => b.date))].slice(-SESSIONS - 1);
            earlier[stock.key] = pack(bars.filter((b) => days.includes(b.date)));
          }
          kept[stock.key] = earlier[stock.key];
          const today = toBars(await candles(`${path}/intraday/${key}/minutes/5`, token), now);
          const dates = new Set(today.map((b) => b.date));
          const bars = [...unpack(earlier[stock.key]).filter((b) => !dates.has(b.date)), ...today];
          if (!bars.length) throw new Error('No candles');
          rows.push(analyse(stock, quote, bars, settings.threshold / 100));
        } catch (error) {
          failed += 1;
          problem = error;
        }
        done += 1;
        progress(`Reading candles: ${done} of ${chosen.length}`);
      });
      save('earlier', { date: now.date, bars: kept });
      if (failed > chosen.length / 2) throw problem;
      return { rows, failed };
    },

    async loadHealth(stock) {
      const today = istNow().date;
      const cached = load('health', {});
      const store = cached.date === today ? cached : { date: today, items: {} };
      if (store.items[stock.isin]) return store.items[stock.isin];
      const base = `/v2/fundamentals/${encodeURIComponent(stock.isin)}`;
      const [income, holdings, ratios] = await Promise.all([
        get(`${base}/income-statement?type=consolidated&time_period=quarterly`, token),
        get(`${base}/share-holdings`, token),
        get(`${base}/key-ratios`, token).catch((e) => { if (e instanceof TokenError) throw e; return null; }),
      ]);
      let statement = income?.income_statement;
      if (!statement?.some((r) => r.history?.length)) {
        // Companies without subsidiaries only publish standalone results.
        statement = (await get(`${base}/income-statement?type=standalone&time_period=quarterly`, token))?.income_statement;
      }
      const raw = { income: statement ?? null, holdings, ratios };
      if (!statement?.length || !holdings?.length) return raw; // nothing worth keeping, so ask again next time
      const latest = load('health', {});
      const target = latest.date === today ? latest : { date: today, items: {} };
      target.items[stock.isin] = raw;
      save('health', target);
      return raw;
    },
  };
}
