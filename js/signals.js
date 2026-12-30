import { atr, buyVolumeShare, candlePattern, ema, rsi, vwap } from './indicators.js';
import { BAR_MIN, CLOSE_MIN, OPEN_MIN, dateOf, minuteOf } from './time.js';

export const MIN_BARS = 6; // 30 minutes of trading before a trend is judged
export const TREND_LIMIT = 40; // score needed to call a trend up or down

// Upstox candles -> bars, oldest first. Drops the auctions and, while the market is open,
// the candle that is still forming.
export function toBars(candles, now) {
  const seen = new Map();
  for (const [stamp, o, h, l, c, v] of candles) {
    const date = dateOf(stamp);
    const minute = minuteOf(stamp);
    if (minute < OPEN_MIN || minute >= CLOSE_MIN) continue;
    if (now && date === now.date && minute + BAR_MIN > now.minute) continue;
    seen.set(`${date} ${minute}`, { date, minute, o, h, l, c, v });
  }
  return [...seen.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.minute - b.minute));
}

// Pending orders to buy as a share of all pending orders. Null when there are none.
export function pendingBuyShare(quote) {
  const total = quote.totalBuy + quote.totalSell;
  return total > 0 ? quote.totalBuy / total : null;
}

// Volume gets more weight than pending orders, which can be cancelled at any moment.
export function buyingPressure(volumeShare, pendingShare) {
  if (volumeShare === null) return null;
  return pendingShare === null ? volumeShare : volumeShare * 0.6 + pendingShare * 0.4;
}

function volumeRatio(today, earlier) {
  const recent = today.slice(-3);
  const slots = new Set(recent.map((b) => b.minute));
  const days = new Map();
  for (const b of earlier) if (slots.has(b.minute)) days.set(b.date, (days.get(b.date) ?? 0) + b.v);
  if (!days.size) return null;
  const usual = [...days.values()].reduce((a, b) => a + b, 0) / days.size;
  return usual ? recent.reduce((a, b) => a + b.v, 0) / usual : null;
}

// Rules add up to a score from -100 (falling) to +100 (rising).
export function trend(bars) {
  const session = bars.at(-1)?.date;
  const today = bars.filter((b) => b.date === session);
  const earlier = bars.filter((b) => b.date !== session);
  if (today.length < MIN_BARS) return { score: 0, label: 'early', reasons: [], today };

  const reasons = [];
  const add = (points, text) => reasons.push({ points, text });
  const closes = bars.map((b) => b.c);
  const last = today.at(-1).c;
  const f = (n) => n.toFixed(2);

  const average = vwap(today);
  if (average !== null && last !== average) {
    const up = last > average;
    add(up ? 20 : -20, `Price is ${up ? 'above' : 'below'} today's average (VWAP ₹${f(average)})`);
  }

  const fast = ema(closes, 9);
  const slow = ema(closes, 21);
  if (fast !== null && slow !== null && fast !== slow) {
    const up = fast > slow;
    add(up ? 20 : -20, `Short-term average is ${up ? 'above' : 'below'} the longer one (EMA 9 vs 21)`);
  }

  const range = atr(bars);
  const move = last - (today.at(-7)?.c ?? today[0].o);
  if (range && Math.abs(move) >= range) {
    add(move > 0 ? 15 : -15, `Price ${move > 0 ? 'rose' : 'fell'} ₹${f(Math.abs(move))} in the last 30 minutes`);
  }

  const opening = today.filter((b) => b.minute < OPEN_MIN + 15);
  if (opening.length && today.length > opening.length) {
    const high = Math.max(...opening.map((b) => b.h));
    const low = Math.min(...opening.map((b) => b.l));
    if (last > high) add(15, `Above the first 15 minutes' high (₹${f(high)})`);
    else if (last < low) add(-15, `Below the first 15 minutes' low (₹${f(low)})`);
  }

  const strength = rsi(closes);
  if (strength !== null) {
    const r = Math.round(strength);
    if (strength > 75) add(-5, `RSI ${r}: may have risen too fast`);
    else if (strength >= 55) add(10, `RSI ${r}: buyers have momentum`);
    else if (strength < 25) add(5, `RSI ${r}: may have fallen too fast`);
    else if (strength <= 45) add(-10, `RSI ${r}: sellers have momentum`);
  }

  const pattern = candlePattern(today);
  if (pattern) add(pattern.direction * 10, `${pattern.name} candle`);

  const ratio = volumeRatio(today, earlier);
  if (ratio !== null && ratio >= 1.5 && move !== 0) {
    add(move > 0 ? 10 : -10, `Volume is ${ratio.toFixed(1)}× usual for this time as price ${move > 0 ? 'rises' : 'falls'}`);
  }

  const score = Math.max(-100, Math.min(100, reasons.reduce((a, r) => a + r.points, 0)));
  const label = score >= TREND_LIMIT ? 'up' : score <= -TREND_LIMIT ? 'down' : 'flat';
  return { score, label, reasons, today };
}

export function analyse(stock, quote, bars, threshold) {
  const t = trend(bars);
  const volumeShare = buyVolumeShare(t.today.slice(-6));
  const pendingShare = pendingBuyShare(quote);
  const pressure = buyingPressure(volumeShare, pendingShare);
  const buying = pressure !== null && pressure >= threshold;
  const selling = pressure !== null && pressure <= 1 - threshold;
  let list = 'neutral';
  if (buying && t.label === 'up') list = 'buy';
  else if (selling && t.label === 'down') list = 'sell';
  return {
    ...stock, quote, today: t.today, score: t.score, label: t.label, reasons: t.reasons,
    volumeShare, pendingShare, pressure, buying, selling, list,
    lastBar: t.today.at(-1) ?? null,
  };
}

// Highest traded value today first.
export function chooseStocks(stocks, quotes, { min, max, count }) {
  return stocks
    .map((s) => ({ stock: s, quote: quotes.get(s.key) }))
    .filter(({ quote }) => quote && quote.price >= min && quote.price <= max && quote.volume > 0)
    .sort((a, b) => b.quote.volume * b.quote.average - a.quote.volume * a.quote.average)
    .slice(0, count);
}
