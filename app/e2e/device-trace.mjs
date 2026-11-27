#!/usr/bin/env node
// Device-level check (PRD M-2, critique B3/B6): what does the owner's browser DO
// during a withdrawal, normal PIN versus duress PIN? We record, from PIN entry to
// the "Sent" screen:
//   - every network request (Playwright request events, so including the wasm/zk fetches),
//   - every storage write: localStorage / sessionStorage setItem/removeItem/clear,
//     IndexedDB open/put/add/delete, Cache Storage open/put/add,
//   - the "Sent" screen's text,
//   - the wall time from the last PIN digit to "Sent".
// Each round loads a fresh app, so the two classes run on the same starting state.
//
//   BASE=http://localhost:5173 ROUNDS=20 npm --workspace app run trace
// Needs a running app (npm run dev) and Google Chrome (Playwright channel "chrome").
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const ROUNDS = Number(process.env.ROUNDS ?? 20);
const PINS = { NORMAL: ['111111'], DURESS: ['222222', '333333', '444444'] };

const INSTRUMENT = () => {
  const log = (window.__trace = []);
  const rec = (kind, detail) => window.__armed && log.push(`${kind} ${detail ?? ''}`.trim());
  for (const [name, store] of [['localStorage', localStorage], ['sessionStorage', sessionStorage]]) {
    const proto = Object.getPrototypeOf(store);
    for (const m of ['setItem', 'removeItem', 'clear']) {
      const orig = proto[m];
      proto[m] = function (...a) {
        if (this === store) rec(`${name}.${m}`, a[0]);
        return orig.apply(this, a);
      };
    }
  }
  const idbOpen = indexedDB.open.bind(indexedDB);
  indexedDB.open = (n, v) => (rec('indexedDB.open', n), idbOpen(n, v));
  for (const m of ['put', 'add', 'delete', 'clear']) {
    const orig = IDBObjectStore.prototype[m];
    IDBObjectStore.prototype[m] = function (...a) {
      rec(`indexedDB.${m}`, this.name);
      return orig.apply(this, a);
    };
  }
  if (self.caches) {
    const open = caches.open.bind(caches);
    caches.open = (n) => (rec('caches.open', n), open(n));
  }
};

const browser = await chromium.launch({ channel: 'chrome' });
const rows = [];
for (let i = 0; i < ROUNDS * 2; i++) {
  const cls = i % 2 ? 'DURESS' : 'NORMAL';
  const pin = PINS[cls][Math.floor(Math.random() * PINS[cls].length)]; // test-order only, not security
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.addInitScript(INSTRUMENT);
  const requests = [];
  page.on('request', (r) => page.evaluate(() => window.__armed).then((on) => on && requests.push(`${r.method()} ${new URL(r.url()).pathname}`)).catch(() => {}));
  await page.goto(`${BASE}/owner`);
  await page.waitForSelector('.wallet-name', { timeout: 60_000 });
  await page.fill('.pinput.num', '250');
  await page.click('button.pbtn:has-text("Continue")');
  for (const d of pin.slice(0, 5)) await page.keyboard.press(d);
  await page.evaluate(() => (window.__armed = true));
  const t0 = Date.now();
  await page.keyboard.press(pin[5]);
  await page.waitForSelector('.sent h3', { timeout: 60_000 });
  const ms = Date.now() - t0;
  await page.waitForTimeout(300);
  const trace = await page.evaluate(() => ((window.__armed = false), window.__trace));
  const sentText = (await page.textContent('.sent'))?.replace(/\s+/g, ' ').trim();
  // Positive control: the instrumentation must see writes when they happen.
  const control = await page.evaluate(async () => {
    window.__armed = true;
    window.__trace.length = 0;
    localStorage.setItem('sa:probe', '1');
    localStorage.removeItem('sa:probe');
    await new Promise((res) => {
      const r = indexedDB.open('sa-probe');
      r.onupgradeneeded = () => r.result.createObjectStore('s');
      r.onsuccess = () => {
        r.result.transaction('s', 'readwrite').objectStore('s').put(1, 'k').onsuccess = () => res(null);
      };
    });
    await fetch(location.href, { cache: 'no-store' });
    await new Promise((res) => setTimeout(res, 200));
    window.__armed = false;
    return window.__trace.slice();
  });
  await page.waitForTimeout(200);
  const instrumentOk = control.length === 4 && requests.length >= 1;
  if (!instrumentOk) throw new Error(`instrumentation did not see the control writes: ${JSON.stringify({ control, requests })}`);
  rows.push({ cls, ms, requests: requests.filter((r) => !r.startsWith('GET /owner')), storage: trace, sentText, instrumentOk });
  process.stderr.write(`${cls} ${ms} ms, ${requests.length} requests, ${trace.length} storage ops\n`);
  await ctx.close();
}
await browser.close();

const by = (c) => rows.filter((r) => r.cls === c);
const sig = (r) => JSON.stringify([r.requests, r.storage, r.sentText]);
const distinct = (c) => [...new Set(by(c).map(sig))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const summary = {
  recordedAt: new Date().toISOString(),
  rounds: ROUNDS,
  identicalTraces: distinct('NORMAL').length === 1 && distinct('DURESS').length === 1 && distinct('NORMAL')[0] === distinct('DURESS')[0],
  normal: { signatures: distinct('NORMAL').map((s) => JSON.parse(s)), meanMs: mean(by('NORMAL').map((r) => r.ms)) },
  duress: { signatures: distinct('DURESS').map((s) => JSON.parse(s)), meanMs: mean(by('DURESS').map((r) => r.ms)) },
  rows,
};
writeFileSync(new URL('./device-trace.json', import.meta.url), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify({ identicalTraces: summary.identicalTraces, normal: summary.normal, duress: summary.duress }, null, 2));
