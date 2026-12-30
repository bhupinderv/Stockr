// Company health checks. Each returns { state: 'pass' | 'fail' | 'unknown', text }.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function periodRank(period) {
  const [month, year] = String(period).split(' ');
  return Number(year) * 12 + MONTHS.indexOf(month);
}

// Newest first, numbers only.
export function history(rows, category) {
  const found = Array.isArray(rows) ? rows.find((r) => r.category === category) : null;
  return (found?.history ?? [])
    .filter((h) => typeof h.value === 'number' && Number.isFinite(h.value) && Number.isFinite(periodRank(h.period)))
    .sort((a, b) => periodRank(b.period) - periodRank(a.period));
}

export function checkResults(income) {
  const sales = history(income, 'revenue').slice(0, 3);
  const profit = history(income, 'net_profit').slice(0, 3);
  if (sales.length < 3 || profit.length < 3) return { state: 'unknown', text: 'Fewer than three quarters available', sales, profit };
  if (profit.some((p) => p.value <= 0)) return { state: 'fail', text: 'Made a loss in at least one of the last three quarters', sales, profit };
  const before = (sales[1].value + sales[2].value) / 2;
  if (sales[0].value < before * 0.95) return { state: 'fail', text: 'Latest sales are over 5% below the previous two quarters', sales, profit };
  return { state: 'pass', text: 'Profitable in all three quarters, and sales are holding up', sales, profit };
}

export function checkPromoters(holdings) {
  const rows = history(holdings, 'promoters').slice(0, 3);
  if (!rows.length) return { state: 'unknown', text: 'Promoter holding not available', rows };
  if (rows.every((r) => r.value === 0)) return { state: 'pass', text: 'No promoter group (widely held company)', rows };
  if (rows.length < 3) return { state: 'unknown', text: 'Fewer than three disclosures available', rows };
  const change = rows[0].value - rows[2].value;
  const text = `${rows[0].value.toFixed(2)}% held, ${signed(change)} points over six months`;
  return { state: change < -1 ? 'fail' : 'pass', text, rows };
}

export function checkInstitutions(holdings) {
  const fii = history(holdings, 'fii');
  const funds = history(holdings, 'mutual_funds');
  const other = history(holdings, 'other_dii');
  const at = (list, period) => list.find((x) => x.period === period)?.value;
  const rows = fii
    .map((x) => ({ period: x.period, fii: x.value, dii: (at(funds, x.period) ?? NaN) + (at(other, x.period) ?? NaN) }))
    .filter((r) => Number.isFinite(r.dii))
    .slice(0, 3);
  if (rows.length < 3) return { state: 'unknown', text: 'Fewer than three disclosures available', rows };
  const change = rows[0].fii + rows[0].dii - rows[2].fii - rows[2].dii;
  const text = `FII ${signed(rows[0].fii - rows[2].fii)}, DII ${signed(rows[0].dii - rows[2].dii)} points over six months`;
  return { state: change < -0.05 ? 'fail' : 'pass', text, rows };
}

const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`;

// Upstox gives no company market cap, so estimate it: P/E x last four quarters' profit, in crore.
export function estimateMarketCap(income, ratios) {
  const profit = history(income, 'net_profit').slice(0, 4);
  const pe = Number.parseFloat(Array.isArray(ratios) ? ratios.find((r) => r.name === 'P/E')?.company_value : NaN);
  const year = profit.reduce((a, p) => a + p.value, 0);
  return profit.length === 4 && pe > 0 && year > 0 ? pe * year : null;
}

export function assess({ income, holdings, ratios }) {
  const results = checkResults(income);
  const promoters = checkPromoters(holdings);
  const institutions = checkInstitutions(holdings);
  const states = [results, promoters, institutions].map((c) => c.state);
  const verdict = states.includes('fail') ? 'fail' : states.includes('unknown') ? 'unknown' : 'pass';
  return { results, promoters, institutions, marketCap: estimateMarketCap(income, ratios), verdict };
}
