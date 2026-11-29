// The /judges evidence page, filmed headless at 1920x1080 (zoom 1.25): the tiles, then the harness table.
import { chromium } from '/home/mdlog/Project-MDlabs/midnight/silent-alarm/node_modules/playwright/index.mjs';
import { renameSync, readdirSync, mkdirSync } from 'node:fs';
const exe = '/home/mdlog/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const dir = new URL('./out/judges/', import.meta.url).pathname; mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: exe });
const warm = await b.newPage(); await warm.goto('http://localhost:5173/judges', { waitUntil: 'load' }); await warm.waitForTimeout(2500); await warm.close();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir, size: { width: 1920, height: 1080 } } });
const p = await ctx.newPage();
const t0 = Date.now();
await p.goto('http://localhost:5173/judges', { waitUntil: 'load' });
await p.addStyleTag({ content: 'body{zoom:1.25}' });
await p.waitForTimeout(1500);
const loaded = Date.now() - t0;
await p.waitForTimeout(3500);
const target = await p.evaluate(() => { const h = [...document.querySelectorAll('h2,h3')].find((x) => /Can an observer tell/i.test(x.textContent)); return h ? h.getBoundingClientRect().top + window.scrollY - 30 : 900; });
const scrollAt = Date.now() - t0;
const steps = 90;
for (let i = 1; i <= steps; i++) { await p.evaluate((y) => window.scrollTo(0, y), Math.round((target * (1 - Math.cos((Math.PI * i) / steps))) / 2)); await p.waitForTimeout(22); }
const scrolled = Date.now() - t0;
await p.waitForTimeout(9000);
await ctx.close(); await b.close();
const f = readdirSync(dir).filter((x) => x.endsWith('.webm') && x !== 'judges.webm')[0];
renameSync(dir + f, dir + 'judges.webm');
console.log(JSON.stringify({ loaded, scrollAt, scrolled, target }));
