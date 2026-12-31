import { h, s } from './dom.js';
import { vwap } from './indicators.js';
import { BAR_MIN, CLOSE_MIN, OPEN_MIN, clock } from './time.js';

const W = 360;
const H = 210;
const RIGHT = 46;
const BOTTOM = 20;
const TOP = 8;
const price = (n) => n.toFixed(2);

export function candleChart(bars) {
  const averages = bars.map((_, i) => vwap(bars.slice(0, i + 1)));
  const known = averages.filter((a) => a !== null);
  let low = Math.min(...bars.map((b) => b.l), ...known);
  let high = Math.max(...bars.map((b) => b.h), ...known);
  if (high === low) { high *= 1.001; low *= 0.999; }
  const slots = (CLOSE_MIN - OPEN_MIN) / BAR_MIN;
  const step = (W - RIGHT) / slots;
  const x = (minute) => ((minute - OPEN_MIN) / BAR_MIN + 0.5) * step;
  const y = (p) => TOP + ((high - p) / (high - low)) * (H - TOP - BOTTOM);

  const svg = s('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', tabindex: 0,
    'aria-label': `5-minute candles. Low ${price(low)}, high ${price(high)}, last ${price(bars.at(-1).c)}. Use the left and right arrow keys to read each one.`,
  });
  for (let i = 0; i <= 3; i++) {
    const p = low + ((high - low) * i) / 3;
    svg.append(
      s('line', { x1: 0, x2: W - RIGHT, y1: y(p), y2: y(p), class: 'grid' }),
      s('text', { x: W - RIGHT + 6, y: y(p) + 4, class: 'tick' }, price(p)),
    );
  }
  for (const m of [600, 720, 840]) svg.append(s('text', { x: x(m), y: H - 4, class: 'tick', 'text-anchor': 'middle' }, clock(m)));

  const width = step * 0.62;
  for (const b of bars) {
    const top = y(Math.max(b.o, b.c));
    const bottom = y(Math.min(b.o, b.c));
    svg.append(s('g', { class: b.c >= b.o ? 'bar up' : 'bar down' },
      s('line', { x1: x(b.minute), x2: x(b.minute), y1: y(b.h), y2: top }),
      s('line', { x1: x(b.minute), x2: x(b.minute), y1: bottom, y2: y(b.l) }),
      s('rect', { x: x(b.minute) - width / 2, width, y: top, height: Math.max(1, bottom - top) })));
  }
  const line = bars.map((b, i) => (averages[i] === null ? null : `${x(b.minute).toFixed(1)},${y(averages[i]).toFixed(1)}`)).filter(Boolean);
  svg.append(s('polyline', { points: line.join(' '), class: 'vwap' }));
  const cursor = s('line', { y1: TOP, y2: H - BOTTOM, class: 'cursor', visibility: 'hidden' });
  svg.append(cursor);

  const readout = h('p', { class: 'readout', 'aria-live': 'polite' });
  let index = bars.length - 1;
  const show = (i, mark) => {
    index = Math.max(0, Math.min(bars.length - 1, i));
    const b = bars[index];
    readout.replaceChildren(h('b', {}, clock(b.minute)),
      ` 5-min open ${price(b.o)} · High ${price(b.h)} · Low ${price(b.l)} · Close ${price(b.c)}`);
    cursor.setAttribute('x1', x(b.minute));
    cursor.setAttribute('x2', x(b.minute));
    cursor.setAttribute('visibility', mark ? 'visible' : 'hidden');
  };
  const follow = (event) => {
    const box = svg.getBoundingClientRect();
    const minute = OPEN_MIN + (((event.clientX - box.left) / box.width) * W / step - 0.5) * BAR_MIN;
    let best = 0;
    bars.forEach((b, i) => { if (Math.abs(b.minute - minute) < Math.abs(bars[best].minute - minute)) best = i; });
    show(best, true);
  };
  svg.addEventListener('pointermove', follow);
  svg.addEventListener('pointerdown', follow);
  svg.addEventListener('pointerleave', () => show(bars.length - 1, false));
  svg.addEventListener('keydown', (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by) { event.preventDefault(); show(index + by, true); }
  });
  show(index, false);

  const table = h('details', {}, h('summary', {}, 'Show candles as a table'),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Time', 'Open', 'High', 'Low', 'Close', 'Volume'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, [...bars].reverse().map((b) => h('tr', {},
        [clock(b.minute), price(b.o), price(b.h), price(b.l), price(b.c), b.v.toLocaleString('en-IN')].map((t) => h('td', {}, t))))))));
  return h('div', {}, readout, svg,
    h('p', { class: 'key' }, [['up', 'Closed higher'], ['down', 'Closed lower'], ['line', 'Average price (VWAP)']]
      .map(([kind, text]) => h('span', {}, h('i', { class: `swatch ${kind}` }), text))),
    table);
}
