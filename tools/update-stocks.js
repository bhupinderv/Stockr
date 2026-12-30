// Downloads Upstox's public list of NSE instruments and saves the part this app needs.
import { writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { pickCompanies } from './companies.js';

const response = await fetch('https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz');
if (!response.ok) throw new Error(`Upstox answered ${response.status}`);
const list = pickCompanies(JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer()))));
if (list.length < 1000) throw new Error(`Only ${list.length} companies found, so the old list was kept`);
const updated = new Date().toISOString().slice(0, 10);
await writeFile(new URL('../data/companies.json', import.meta.url), `{"updated":"${updated}","list":[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
console.log(`Saved ${list.length} companies`);
