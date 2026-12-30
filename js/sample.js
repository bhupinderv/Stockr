// Invented companies and numbers, for trying the app without a token.
import { analyse, chooseStocks } from './signals.js';
import { BAR_MIN, CLOSE_MIN, OPEN_MIN, istNow, shiftDate } from './time.js';

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TRADES = ['Steel', 'Power', 'Foods', 'Textiles', 'Pharma', 'Cement', 'Finance', 'Cables', 'Paper', 'Motors'];
const round = (n) => Math.round(n * 100) / 100;

function sessions(count) {
  const days = [];
  for (let d = shiftDate(istNow().date, -1); days.length < count; d = shiftDate(d, -1)) {
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.unshift(d);
  }
  return days;
}

function makeStock(index, days) {
  const next = random(index * 7919 + 17);
  const lean = [1, -1, 0, 0.4, -0.4][index % 5]; // rising, falling, flat, slightly up, slightly down
  let price = 60 + next() * 220;
  const bars = [];
  for (const date of days) {
    const pull = date === days.at(-1) ? lean : 0;
    for (let minute = OPEN_MIN; minute < CLOSE_MIN; minute += BAR_MIN) {
      const o = price;
      const c = o * (1 + (next() - 0.5) * 0.004 + pull * 0.0006);
      const spread = o * 0.0012;
      const h = Math.max(o, c) + spread * next() * (pull > 0.5 ? 0.35 : 1);
      const l = Math.min(o, c) - spread * next() * (pull < -0.5 ? 0.35 : 1);
      const late = date === days.at(-1) && minute > CLOSE_MIN - 20 ? 1.8 : 1;
      bars.push({ date, minute, o: round(o), h: round(h), l: round(l), c: round(c), v: Math.round((20000 + next() * 60000) * late * (1 + index % 7)) });
      price = c;
    }
  }
  const today = bars.filter((b) => b.date === days.at(-1));
  const volume = today.reduce((a, b) => a + b.v, 0);
  const share = Math.min(0.85, Math.max(0.15, 0.5 + lean * 0.2 + (next() - 0.5) * 0.2));
  const id = String(index + 1).padStart(3, '0');
  return {
    stock: { key: `SAMPLE|${id}`, symbol: `SAMPLE${id}`, name: `Sample ${TRADES[index % 10]} ${id}`, isin: `SAMPLE${id}`, index },
    quote: {
      price: today.at(-1).c, average: today.at(-1).c, volume,
      previous: bars.filter((b) => b.date === days.at(-2)).at(-1).c,
      totalBuy: Math.round(500000 * share), totalSell: Math.round(500000 * (1 - share)),
    },
    bars,
  };
}

export const sampleSource = {
  async loadMarket(settings) {
    const days = sessions(6);
    const made = Array.from({ length: 120 }, (_, i) => makeStock(i, days));
    const quotes = new Map(made.map((m) => [m.stock.key, m.quote]));
    const bars = new Map(made.map((m) => [m.stock.key, m.bars]));
    const rows = chooseStocks(made.map((m) => m.stock), quotes, settings)
      .map(({ stock, quote }) => analyse(stock, quote, bars.get(stock.key), settings.threshold / 100));
    return { rows, failed: 0 };
  },
  async loadHealth(stock) {
    const next = random(stock.index * 31 + 5);
    const quarters = ['Sep 2026', 'Jun 2026', 'Mar 2026', 'Dec 2025'];
    const line = (category, base, step) => ({
      category, history: quarters.map((period, i) => ({ period, value: Math.round((base - i * step) * 100) / 100 })),
    });
    const sales = 400 + next() * 3000;
    const good = next() > 0.35;
    return {
      income: [line('revenue', sales, sales * (good ? 0.03 : -0.08)), line('net_profit', sales * 0.09, sales * 0.003)],
      holdings: [
        line('promoters', 40 + next() * 25, 0.1), line('fii', 8 + next() * 10, next() > 0.25 ? 0.3 : -0.6),
        line('mutual_funds', 6 + next() * 6, 0.1), line('other_dii', 3 + next() * 4, 0),
      ],
      ratios: [{ name: 'P/E', company_value: (12 + next() * 20).toFixed(2) }],
    };
  },
};
