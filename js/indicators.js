// Small, pure calculations. A bar is { date, minute, o, h, l, c, v }, oldest first.

export function ema(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let value = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (const x of values.slice(period)) value = x * k + value * (1 - k);
  return value;
}

// Wilder's RSI
export function rsi(values, period = 14) {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (gain === 0 && loss === 0) return 50;
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

export function vwap(bars) {
  let value = 0;
  let volume = 0;
  for (const b of bars) {
    value += ((b.h + b.l + b.c) / 3) * b.v;
    volume += b.v;
  }
  return volume ? value / volume : null;
}

// Average true range over the last `period` bars.
export function atr(bars, period = 14) {
  if (bars.length <= period) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i++) {
    const prev = bars[i - 1].c;
    sum += Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - prev), Math.abs(bars[i].l - prev));
  }
  return sum / period;
}

// Share of volume that looks like buying, 0 to 1. The exchange does not publish this. A close
// near the candle's high is read as mostly buying, and near its low as mostly selling.
export function buyVolumeShare(bars) {
  let buy = 0;
  let total = 0;
  for (const b of bars) {
    const range = b.h - b.l;
    buy += b.v * (range > 0 ? (b.c - b.l) / range : 0.5);
    total += b.v;
  }
  return total ? buy / total : null;
}

// Returns { name, direction } for the latest bar, or null.
export function candlePattern(bars) {
  if (bars.length < 2) return null;
  const a = bars.at(-2);
  const b = bars.at(-1);
  const range = b.h - b.l;
  if (range <= 0) return null;
  const body = Math.abs(b.c - b.o);
  const upper = b.h - Math.max(b.o, b.c);
  const lower = Math.min(b.o, b.c) - b.l;
  const engulfs = body > Math.abs(a.c - a.o);
  if (engulfs && a.c < a.o && b.c > b.o && b.c >= a.o && b.o <= a.c) return { name: 'Bullish engulfing', direction: 1 };
  if (engulfs && a.c > a.o && b.c < b.o && b.c <= a.o && b.o >= a.c) return { name: 'Bearish engulfing', direction: -1 };
  if (body > 0 && body <= range * 0.35) {
    // These are reversal shapes, so they only count after a move the other way.
    const before = bars.slice(-7, -1);
    const move = before.at(-1).c - before[0].o;
    if (lower >= body * 2 && upper <= body && move < 0) return { name: 'Hammer', direction: 1 };
    if (upper >= body * 2 && lower <= body && move > 0) return { name: 'Shooting star', direction: -1 };
  }
  return null;
}
