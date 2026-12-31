import { candleChart } from './chart.js';
import { fill, h } from './dom.js';
import { assess } from './health.js';
import { sampleSource } from './sample.js';
import { cleanSettings, forget, load, save } from './store.js';
import { BAR_MIN, CLOSE_MIN, OPEN_MIN, clock, isMarketHours, istNow, niceDate } from './time.js';
import { TokenError, createSource } from './upstox.js';

const app = document.getElementById('app');
const detail = document.getElementById('detail');
const settingsBox = document.getElementById('settings');

const state = {
  token: load('token', ''),
  settings: cleanSettings(load('settings', {})),
  sample: false,
  tab: 'radar',
  rows: null,
  failed: 0,
  health: new Map(), // key -> assessment, or { error }
  busy: false,
  progress: '',
  error: '',
  tokenProblem: false,
  updated: null, // { ms, date, minute }
  open: null, // key of the stock being viewed
};
let tried = 0; // when the last update started
let run = 0; // increases when results in flight must be ignored

const rupees = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const crore = (n) => `₹${Math.round(n).toLocaleString('en-IN')} Cr`;
const percent = (share) => `${Math.round(share * 100)}%`;
const TREND = { up: ['▲', 'Rising'], down: ['▼', 'Falling'], flat: ['●', 'No clear trend'], early: ['●', 'Too early to say'] };
const HEALTH = { pass: ['✓', 'Pass'], fail: ['✕', 'Fail'], unknown: ['?', 'Not available'] };

const verdict = (row) => state.health.get(row.key)?.verdict;
const LISTS = {
  radar: { title: 'Radar', rows: () => pick('buy').filter((r) => verdict(r) === 'pass') },
  buy: { title: 'Buy side', rows: () => pick('buy') },
  sell: { title: 'Sell side', rows: () => pick('sell').reverse() },
  neutral: { title: 'Neutral', rows: () => pick('neutral') },
};
const strength = (r) => r.score / 100 + (r.pressure ?? 0.5) * 2 - 1;
const pick = (list) => (state.rows ?? []).filter((r) => r.list === list).sort((a, b) => strength(b) - strength(a));

// ---------- loading ----------

async function refresh() {
  if (state.busy || (!state.token && !state.sample)) return;
  const mine = ++run;
  tried = Date.now();
  const source = state.sample ? sampleSource : createSource(state.token);
  Object.assign(state, { busy: true, error: '', tokenProblem: false, progress: 'Starting…' });
  render();
  try {
    const result = await source.loadMarket(state.settings, (text) => {
      if (mine !== run) return;
      state.progress = text;
      const line = document.getElementById('progress');
      if (line) line.textContent = text;
    });
    if (mine !== run) return;
    Object.assign(state, { rows: result.rows, failed: result.failed, health: new Map(), updated: { ms: Date.now(), ...istNow() } });
    render();
    await checkHealth(source, mine);
  } catch (error) {
    if (mine !== run) return;
    state.error = error.message;
    state.tokenProblem = error instanceof TokenError;
  } finally {
    if (mine === run) {
      state.busy = false;
      state.progress = '';
      render();
    }
  }
}

async function checkHealth(source, mine) {
  const list = pick('buy');
  for (const [i, row] of list.entries()) {
    state.progress = `Checking company health: ${i + 1} of ${list.length}`;
    render();
    let result;
    try {
      result = assess(await source.loadHealth(row));
    } catch (error) {
      if (error instanceof TokenError) throw error;
      result = { error: error.message, verdict: 'unknown' };
    }
    if (mine !== run) return;
    state.health.set(row.key, result);
  }
}

function restart() {
  run += 1;
  Object.assign(state, { busy: false, rows: null, health: new Map(), error: '', tokenProblem: false, updated: null });
  render();
  refresh();
}

// While open during market hours, refresh shortly after each 5-minute candle closes.
function tick() {
  if (document.hidden || state.busy || state.sample || !state.settings.auto || !state.updated) return;
  if (state.tokenProblem || Date.now() - tried < 60000) return;
  const now = istNow();
  if (now.weekend || now.minute < OPEN_MIN || now.minute % BAR_MIN === 0) return; // give the candle a minute to arrive
  if (now.minute > CLOSE_MIN && state.updated.date === now.date && state.updated.minute > CLOSE_MIN) return;
  const slot = (t) => `${t.date} ${Math.floor(t.minute / BAR_MIN)}`;
  if (slot(now) !== slot(state.updated) || Date.now() - state.updated.ms > BAR_MIN * 60000) refresh();
}
setInterval(tick, 15000);
document.addEventListener('visibilitychange', tick);

// ---------- main screen ----------

function render() {
  if (!state.token && !state.sample) return fill(app, welcome());
  const focused = document.activeElement?.id;
  fill(app, header(), ...notices(), state.rows ? results() : loading());
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  if (state.open && detail.open) fillHealth();
}

function header() {
  return h('header', {},
    h('div', {}, h('h1', {}, 'Stockr'), h('p', { class: 'muted' }, statusLine())),
    h('div', { class: 'actions' },
      h('button', { id: 'refresh', type: 'button', disabled: state.busy, onclick: refresh }, state.busy ? 'Updating…' : 'Refresh'),
      h('button', { id: 'open-settings', type: 'button', onclick: openSettings }, 'Settings')));
}

const latestBar = () => (state.rows ?? []).map((r) => r.lastBar).filter(Boolean)
  .reduce((a, b) => (!a || b.date > a.date || (b.date === a.date && b.minute > a.minute) ? b : a), null);

function statusLine() {
  const bar = latestBar();
  if (!bar) return state.sample ? 'Sample data' : isMarketHours(istNow()) ? 'Market hours' : 'Outside market hours';
  return `${isMarketHours(istNow()) && !state.sample ? 'Candles to' : 'Last session,'} ${niceDate(bar.date)} ${clock(bar.minute + BAR_MIN)}`;
}

function notices() {
  const list = [];
  const note = (kind, ...content) => list.push(h('div', { class: `notice ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, content));
  if (state.sample) {
    note('info', h('span', {}, 'Sample data: these companies and numbers are invented.'),
      h('button', { type: 'button', onclick: () => { run += 1; Object.assign(state, { sample: false, rows: null, busy: false, error: '' }); render(); refresh(); } }, 'Stop sample'));
  }
  if (state.error) {
    note('bad', h('span', {}, state.error, state.rows ? ' The lists below are from the last successful update.' : ''),
      state.tokenProblem ? h('button', { type: 'button', onclick: openSettings }, 'Update token') : null);
  }
  const now = istNow();
  const bar = latestBar();
  if (bar && !state.sample && !state.busy && isMarketHours(now) && now.minute > 9 * 60 + 30) {
    const late = bar.date !== now.date ? 'Upstox has no candles for today yet, so these signals are from an earlier session. The market may be on holiday.'
      : now.minute - (bar.minute + BAR_MIN) > 12 ? 'These candles are more than 12 minutes old. Refresh before relying on them.' : '';
    if (late) note('warn', h('span', {}, late));
  }
  if (state.failed) note('warn', h('span', {}, `${state.failed} ${state.failed === 1 ? 'stock' : 'stocks'} could not be loaded and ${state.failed === 1 ? 'is' : 'are'} missing from the lists.`));
  if (state.busy) list.push(h('p', { id: 'progress', class: 'progress', role: 'status' }, state.progress));
  return list;
}

const loading = () => (state.busy
  ? h('div', { class: 'empty' }, h('p', {}, 'The first load of the day takes a little longer.'))
  : h('div', { class: 'empty' }, h('p', {}, state.error ? 'Nothing to show yet.' : 'Tap Refresh to load the market.')));

function results() {
  const { rows, settings } = state;
  if (!rows.length) {
    return h('div', { class: 'empty' }, h('p', {}, `No traded stocks found between ₹${settings.min} and ₹${settings.max}. Before 9:15 there may be no volume yet.`));
  }
  const buying = rows.filter((r) => r.buying).length;
  const radar = LISTS.radar.rows();
  const summary = h('p', { class: 'summary' }, `Of ${rows.length} stocks, `, h('b', {}, String(buying)), ` have buying at ${settings.threshold}% or more. `,
    h('b', {}, String(pick('buy').length)), ' of those are also rising, and ', h('b', {}, String(radar.length)), ' of them pass the health checks.');
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, Object.entries(LISTS).map(([id, list]) => h('button', {
    id: `tab-${id}`, type: 'button', role: 'tab', 'aria-selected': String(state.tab === id), 'aria-controls': 'list',
    onclick: () => { state.tab = id; render(); },
  }, list.title, h('span', {}, String(list.rows().length)))));
  return h('div', {}, summary, tabs, h('section', { id: 'list', role: 'tabpanel', 'aria-labelledby': `tab-${state.tab}` }, listBody()),
    h('p', { class: 'foot' }, 'A shortlist for your own research, not advice to buy or sell. Buying and selling volume is estimated from candles, and the trend score has not been backtested.'));
}

function listBody() {
  const rows = LISTS[state.tab].rows();
  if (state.tab === 'radar') {
    const others = pick('buy').filter((r) => state.health.has(r.key) && verdict(r) !== 'pass');
    const waiting = pick('buy').length - state.health.size;
    return [
      rows.length ? h('ul', { class: 'rows' }, rows.map(row)) : h('p', { class: 'empty' }, waiting > 0 ? 'Company health checks are still running.' : 'No stock meets every condition right now.'),
      others.length ? [h('h2', {}, 'Close, but not on Radar'), h('ul', { class: 'rows' }, others.map(row))] : null,
    ];
  }
  const empty = { buy: 'No stock has both strong buying and a rising trend right now.', sell: 'No stock has both strong selling and a falling trend right now.', neutral: 'No neutral stocks.' };
  return rows.length ? h('ul', { class: 'rows' }, rows.map(row)) : h('p', { class: 'empty' }, empty[state.tab]);
}

function changeOf(r) {
  return r.quote.previous ? (r.quote.price / r.quote.previous - 1) * 100 : null;
}

function changeText(r) {
  const c = changeOf(r);
  return c === null ? '' : `${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(2)}%`;
}

function trendTag(r) {
  const [icon, text] = TREND[r.label];
  return h('span', { class: `trend ${r.label}` }, h('i', { 'aria-hidden': 'true' }, icon), text);
}

function meter(share) {
  if (share === null) return null;
  const bar = h('span', { class: 'meter', 'aria-hidden': 'true' }, h('span', {}), h('span', {}));
  bar.children[0].style.flexGrow = share;
  bar.children[1].style.flexGrow = 1 - share;
  return bar;
}

function whyNot(r) {
  const health = state.health.get(r.key);
  if (r.list !== 'buy' || !health) return null;
  if (health.error) return 'Health checks could not be loaded';
  const named = [['results', 'sales and profit'], ['promoters', 'promoter holding'], ['institutions', 'FII and DII']];
  const of = (s) => named.filter(([k]) => health[k].state === s).map(([, n]) => n);
  if (of('fail').length) return `Fails: ${of('fail').join(', ')}`;
  if (of('unknown').length) return `No data: ${of('unknown').join(', ')}`;
  return 'Passes all health checks';
}

function row(r) {
  return h('li', {}, h('button', { id: `row-${r.symbol}`, type: 'button', class: 'row', onclick: () => openDetail(r.key) },
    h('span', { class: 'who' }, h('b', {}, r.symbol), h('span', { class: 'muted name' }, r.name)),
    h('span', { class: 'cost' }, h('b', {}, rupees(r.quote.price)), h('span', { class: 'muted' }, changeText(r))),
    h('span', { class: 'flow' }, meter(r.pressure), h('span', { class: 'muted' }, r.pressure === null ? 'Buying unknown' : `Buying ${percent(r.pressure)}`)),
    trendTag(r),
    whyNot(r) ? h('span', { class: 'why muted' }, whyNot(r)) : null));
}

// ---------- one stock ----------

function openDetail(key) {
  const r = state.rows.find((x) => x.key === key);
  if (!r) return;
  state.open = key;
  const share = (v) => (v === null ? 'Not available' : `${percent(v)} buying, ${percent(1 - v)} selling`);
  fill(detail,
    h('div', { class: 'top' }, h('div', {}, h('h2', { id: 'detail-title' }, r.symbol), h('p', { class: 'muted' }, r.name)),
      h('button', { type: 'button', onclick: () => detail.close() }, 'Close')),
    h('p', { class: 'big' }, rupees(r.quote.price), ' ', h('span', { class: 'muted' }, changeText(r) ? `${changeText(r)} since previous close` : '')),
    // Normally 09:15. Later only if nothing traded in the first five minutes, so the time is always shown.
    r.today.length ? h('p', { class: 'day-open' }, 'Day open ', h('b', {}, rupees(r.today[0].o)), ` at ${clock(r.today[0].minute)}`) : null,
    state.sample ? h('p', { class: 'muted' }, 'Sample data, not a real company.') : null,
    r.today.length ? candleChart(r.today) : null,
    h('h3', {}, 'Buying and selling'),
    meter(r.pressure),
    h('dl', {},
      h('dt', {}, 'Combined'), h('dd', {}, share(r.pressure)),
      h('dt', {}, 'Volume, last 30 minutes (estimated)'), h('dd', {}, share(r.volumeShare)),
      h('dt', {}, 'Pending orders right now'), h('dd', {}, share(r.pendingShare))),
    h('h3', {}, 'Trend'),
    h('p', {}, trendTag(r), h('span', { class: 'score' }, `Score ${r.score > 0 ? '+' : r.score < 0 ? '−' : ''}${Math.abs(r.score)}, from −100 to +100`)),
    r.reasons.length ? h('ul', { class: 'reasons' }, r.reasons.map((x) => h('li', {}, h('span', {}, `${x.points > 0 ? '+' : '−'}${Math.abs(x.points)}`), x.text)))
      : h('p', { class: 'muted' }, r.label === 'early' ? 'The trend needs at least 30 minutes of trading.' : 'None of the trend rules apply.'),
    h('h3', {}, 'Company health'),
    h('div', { id: 'health' }),
    state.sample ? null : h('p', { class: 'links' },
      h('a', { href: `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(r.symbol)}`, target: '_blank', rel: 'noopener noreferrer' }, 'NSE page'),
      h('a', { href: `https://www.nseindia.com/companies-listing/corporate-filings-announcements?symbol=${encodeURIComponent(r.symbol)}`, target: '_blank', rel: 'noopener noreferrer' }, 'NSE announcements')));
  fillHealth();
  detail.showModal();
  detail.scrollTop = 0;
}

async function loadOneHealth(r) {
  const mine = run;
  const box = document.getElementById('health');
  fill(box, h('p', { class: 'muted' }, 'Loading…'));
  let result;
  try {
    result = assess(await (state.sample ? sampleSource : createSource(state.token)).loadHealth(r));
  } catch (error) {
    result = { error: error.message, verdict: 'unknown' };
  }
  if (mine !== run) return;
  state.health.set(r.key, result);
  if (state.open === r.key) fillHealth();
}

let shown = null; // avoids redrawing while the order book box is being used
function fillHealth() {
  const box = document.getElementById('health');
  const r = state.rows?.find((x) => x.key === state.open);
  if (!box || !r) return;
  const health = state.health.get(r.key);
  if (box.childElementCount && shown === health) return;
  shown = health;
  if (!health) {
    if (r.list === 'buy') return fill(box, h('p', { class: 'muted' }, 'Waiting for its turn…'));
    return fill(box, h('p', { class: 'muted' }, 'Only checked automatically for the Buy side.'),
      h('button', { type: 'button', onclick: () => loadOneHealth(r) }, 'Check this company'));
  }
  if (health.error) {
    return fill(box, h('p', {}, `Could not load: ${health.error}`), h('button', { type: 'button', onclick: () => loadOneHealth(r) }, 'Try again'));
  }
  const check = (title, c, table) => h('div', { class: 'check' },
    h('p', {}, h('span', { class: `state ${c.state}` }, h('i', { 'aria-hidden': 'true' }, HEALTH[c.state][0]), HEALTH[c.state][1]), h('b', {}, title)),
    h('p', { class: 'muted' }, c.text), table);
  const table = (periods, lines) => (periods.length ? h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}), periods.map((p) => h('th', { scope: 'col' }, p)))),
    h('tbody', {}, lines.map(([name, values]) => h('tr', {}, h('th', { scope: 'row' }, name), values.map((v) => h('td', {}, v))))))) : null);
  const old = (list) => [...list].reverse();
  const n = (v) => Math.round(v).toLocaleString('en-IN');
  const p = (v) => `${v.toFixed(2)}%`;
  const { results: res, promoters: pro, institutions: ins } = health;
  fill(box,
    check('Sales and profit, last three quarters', res, res.sales.length === res.profit.length
      ? table(old(res.sales).map((x) => x.period), [['Sales, ₹ Cr', old(res.sales).map((x) => n(x.value))], ['Profit, ₹ Cr', old(res.profit).map((x) => n(x.value))]]) : null),
    check('Promoter holding', pro, table(old(pro.rows).map((x) => x.period), [['Promoters', old(pro.rows).map((x) => p(x.value))]])),
    check('FII and DII holding, last six months', ins, table(old(ins.rows).map((x) => x.period), [['FII', old(ins.rows).map((x) => p(x.fii))], ['DII', old(ins.rows).map((x) => p(x.dii))]])),
    orderBook(r, health.marketCap),
    h('p', { class: 'muted' }, 'Monthly sales are not available from Upstox. Where a company publishes them, look in its NSE announcements.'));
}

// Order books are only published in company filings, so the figure is typed in by hand.
function orderBook(r, marketCap) {
  const books = load('orderBooks', {});
  const out = h('p', { class: 'muted' });
  const describe = (value) => {
    const cap = marketCap ? `Market cap is roughly ${crore(marketCap)} (estimated from P/E and profit).` : 'Market cap could not be estimated.';
    out.textContent = value && marketCap ? `${cap} The order book is ${percent(value / marketCap)} of it.` : cap;
  };
  const input = h('input', {
    id: 'order-book', type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: books[r.isin] ?? '', placeholder: 'From company filings',
    onchange: () => {
      const latest = load('orderBooks', {});
      const value = Number(input.value);
      if (value > 0) latest[r.isin] = value; else delete latest[r.isin];
      if (!state.sample) save('orderBooks', latest);
      describe(value > 0 ? value : null);
    },
  });
  describe(books[r.isin] ?? null);
  return h('div', { class: 'check' }, h('p', {}, h('b', {}, 'Market cap and order book')), out,
    h('label', { for: 'order-book' }, 'Order book, ₹ crore'), input);
}

detail.addEventListener('close', () => { state.open = null; shown = null; });
for (const box of [detail, settingsBox]) box.addEventListener('click', (e) => { if (e.target === box) box.close(); });

// ---------- token and settings ----------

function readToken(input, error) {
  const token = input.value.trim().replace(/^Bearer\s+/i, '');
  if (token && !/^[\w.~+/=-]{20,}$/.test(token)) {
    error.textContent = 'That does not look like a token. Copy the whole line from Upstox, with no spaces.';
    input.focus();
    return null;
  }
  return token;
}

const tokenField = (id) => h('input', { id, type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Paste your Analytics token' });

function keepToken(token) {
  state.token = token;
  state.sample = false;
  if (!save('token', token)) alert('This browser is blocking storage, so you will need to paste the token again next time.');
  restart();
}

function welcome() {
  const input = tokenField('first-token');
  const error = h('p', { class: 'error', role: 'alert' });
  return h('div', { class: 'welcome' },
    h('h1', {}, 'Stockr'),
    h('p', {}, 'Find NSE shares with strong buying and a rising trend, then check the company behind them.'),
    h('form', { onsubmit: (e) => { e.preventDefault(); const t = readToken(input, error); if (t) keepToken(t); else if (t === '') error.textContent = 'Paste your token first.'; } },
      h('label', { for: 'first-token' }, 'Upstox Analytics token'), input, error,
      h('p', { class: 'muted' }, 'Use the read-only Analytics token, not a trading token. It is saved in this browser and sent only to Upstox. Do not enter it on a shared device.'),
      h('button', { class: 'primary', type: 'submit' }, 'Load the market')),
    h('p', {}, h('a', { href: 'https://account.upstox.com/developer/apps#analytics', target: '_blank', rel: 'noopener noreferrer' }, 'Get a token from Upstox')),
    h('button', { type: 'button', onclick: () => { state.sample = true; restart(); } }, 'Try with sample data'));
}

function openSettings() {
  const { settings } = state;
  const token = tokenField('new-token');
  const error = h('p', { class: 'error', role: 'alert' });
  const field = (id, label, value, min, max) => {
    const input = h('input', { id, type: 'number', inputmode: 'numeric', value, min, max, step: 1, required: true });
    return { input, node: h('div', {}, h('label', { for: id }, label), input) };
  };
  const min = field('min', 'Lowest price, ₹', settings.min, 1, 100000);
  const max = field('max', 'Highest price, ₹', settings.max, 1, 100000);
  const count = field('count', 'Stocks to check', settings.count, 5, 100);
  const threshold = field('threshold', 'Buying needed, %', settings.threshold, 51, 90);
  const auto = h('input', { id: 'auto', type: 'checkbox', checked: settings.auto });
  fill(settingsBox,
    h('div', { class: 'top' }, h('h2', { id: 'settings-title' }, 'Settings'), h('button', { type: 'button', onclick: () => settingsBox.close() }, 'Close')),
    h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        const fresh = readToken(token, error);
        if (fresh === null) return;
        state.settings = cleanSettings({ min: min.input.value, max: max.input.value, count: count.input.value, threshold: threshold.input.value, auto: auto.checked });
        save('settings', state.settings);
        settingsBox.close();
        if (fresh) keepToken(fresh); else restart();
      },
    },
    h('div', { class: 'pair' }, min.node, max.node, count.node, threshold.node),
    h('p', { class: 'muted' }, 'Buying needed is the share of buying in all buying and selling. 60% means 1.5 times as much buying as selling.'),
    h('label', { class: 'tick' }, auto, 'Refresh every 5 minutes while open'),
    h('label', { for: 'new-token' }, state.token ? 'Replace Upstox token' : 'Upstox Analytics token'), token, error,
    h('button', { class: 'primary', type: 'submit' }, 'Save')),
    state.token ? h('button', { type: 'button', class: 'danger', onclick: () => { forget('token'); state.token = ''; state.sample = false; settingsBox.close(); restart(); } }, 'Remove token from this device') : null);
  settingsBox.showModal();
}

render();
refresh();
