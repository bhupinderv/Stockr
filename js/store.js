// Everything is kept in this browser only. Failures (private mode, full storage) are not fatal.
// The app's first name. Changing it would lose tokens and settings already saved in browsers.
const PREFIX = 'nse-radar:';

export function load(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function forget(key) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* nothing stored */ }
}

export const DEFAULTS = { min: 50, max: 300, count: 100, threshold: 60, auto: true };

export function cleanSettings(raw) {
  const number = (value, low, high, fallback) => {
    const n = Number(value);
    return value !== '' && value !== null && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
  };
  const s = { ...DEFAULTS, ...raw };
  const min = number(s.min, 1, 100000, DEFAULTS.min);
  const max = number(s.max, 1, 100000, DEFAULTS.max);
  return {
    min: Math.min(min, max),
    max: Math.max(min, max),
    count: Math.round(number(s.count, 5, 100, DEFAULTS.count)),
    threshold: number(s.threshold, 51, 90, DEFAULTS.threshold),
    auto: Boolean(s.auto),
  };
}
