// Stills for the video, rendered by the same browser engine at 1920x1080: the hook and end cards, the split-screen
// frame the two recorded windows sit in, and the "what the chain sees" cards built from out/chainview.json (real
// public ledger data read from the Preview indexer by chainview.mjs). Nothing here is mocked.
import { chromium } from '/home/mdlog/Project-MDlabs/midnight/silent-alarm/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const font = (f) => `url(data:font/woff2;base64,${readFileSync(f).toString('base64')})`;

const exe = '/home/mdlog/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const NM = '/home/mdlog/Project-MDlabs/midnight/silent-alarm/node_modules';
const OUT = new URL('./out/', import.meta.url).pathname;
const chain = JSON.parse(readFileSync(OUT + 'chainview.json', 'utf8'));
const txs = JSON.parse(readFileSync(OUT + 'txs.json', 'utf8'));
const short = (h, a = 8, b = 6) => `${h.slice(0, a)}…${h.slice(-b)}`;

const css = `
@font-face{font-family:Newsreader;src:${font(`${NM}/@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2`)}}
@font-face{font-family:Newsreader;font-style:italic;src:${font(`${NM}/@fontsource-variable/newsreader/files/newsreader-latin-opsz-italic.woff2`)}}
@font-face{font-family:'DM Sans';src:${font(`${NM}/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2`)}}
@font-face{font-family:'DM Mono';src:${font(`${NM}/@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2`)}}
@font-face{font-family:'DM Mono';font-weight:500;src:${font(`${NM}/@fontsource/dm-mono/files/dm-mono-latin-500-normal.woff2`)}}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1920px;height:1080px;overflow:hidden}
body{background:#20241f;color:#f4f2ec;font-family:'DM Sans',sans-serif}
.mono{font-family:'DM Mono',monospace;letter-spacing:.08em;text-transform:uppercase}
.serif{font-family:Newsreader,Georgia,serif}
.red{color:#ff5a4e}
`;

const pinChips = `<div style="display:flex;gap:18px;margin-top:56px">
  ${['Normal', 'Duress', 'Duress', 'Duress'].map((l) => `<div style="border:1.5px solid ${l === 'Normal' ? '#9aa592' : '#ff5a4e'};border-radius:14px;padding:18px 26px;min-width:190px">
    <div style="font:500 30px 'DM Mono';letter-spacing:.35em">••••••</div>
    <div class="mono" style="font-size:17px;margin-top:10px;color:${l === 'Normal' ? '#c9d1c2' : '#ff5a4e'}">${l}</div></div>`).join('')}
</div>`;

const hook = `<div style="padding:150px 160px">
  <div class="mono" style="font-size:22px;color:#9aa592">Silent Alarm · on Midnight</div>
  <h1 class="serif" style="font-size:118px;font-weight:400;line-height:1.02;margin-top:34px;letter-spacing:-2px">Four PINs.<br><i style="color:#ff5a4e">One of them is a cry for help.</i></h1>
  ${pinChips}
  <div style="font-size:30px;color:#c9cbc2;margin-top:58px;max-width:1600px;line-height:1.4">The invisible duress signal for time-locked vaults. Recorded on Midnight Preview, 29 Nov 2026.</div>
</div>`;

const frame = `
<div class="mono" style="position:absolute;left:60px;top:44px;font-size:21px;color:#c9d1c2">Camille's screen · owner</div>
<div class="mono" style="position:absolute;left:1040px;top:44px;font-size:21px;color:#ff8a80">Guardian's console</div>
<div class="mono" style="position:absolute;right:60px;top:46px;font-size:16px;color:#8b8f84;letter-spacing:.04em">one browser holds both roles in this take</div>
<div style="position:absolute;left:58px;top:98px;width:842px;height:908px;border:2px solid #4a5046;border-radius:6px"></div>
<div style="position:absolute;left:1038px;top:98px;width:825px;height:908px;border:2px solid #6b3a35;border-radius:6px"></div>`;


const frameSolo = `
<div class="mono" style="position:absolute;left:498px;top:44px;font-size:21px;color:#c9d1c2">New vault wizard · Camille and her guardian</div>
<div class="mono" style="position:absolute;right:60px;top:46px;font-size:16px;color:#8b8f84;letter-spacing:.04em">one browser holds both roles in this take</div>
<div style="position:absolute;left:496px;top:98px;width:927px;height:908px;border:2px solid #4a5046;border-radius:6px"></div>`;

const entry = (p, tx, reveal) => {
  const t = txs.txs.find((x) => x.hash === tx);
  const info = chain.txs[tx];
  const tag = reveal ? (p.id === 0 ? ['NORMAL', '#9aa592'] : ['DURESS', '#ff5a4e']) : null;
  const row = (k, v) => `<div style="display:grid;grid-template-columns:190px 1fr;gap:18px;padding:13px 0;border-top:1px solid #3a3f37"><div class="mono" style="font-size:16px;color:#8b8f84;padding-top:3px">${k}</div><div style="font:400 21px 'DM Mono';color:#f4f2ec;word-break:break-all;line-height:1.45">${v}</div></div>`;
  return `<div style="flex:1;border:2px solid ${tag ? tag[1] : '#4a5046'};border-radius:10px;padding:30px 34px;position:relative;background:#262a24">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="serif" style="font-size:44px">Withdrawal #${p.id}</div><div class="mono" style="font-size:17px;color:#9aa592">block ${t.block}</div></div>
    <div style="font:400 18px 'DM Mono';color:#8b8f84;margin:8px 0 14px">tx ${short(tx, 12, 10)} · ${info.bytes.toLocaleString('en-US')} bytes</div>
    ${row('circuit', 'withdraw')}
    ${row('destination', short(p.dest, 10, 8))}
    ${row('amount', `${Number(p.amount) / 1e6} NIGHT`)}
    ${row('unlock at', new Date(p.unlockAt * 1000).toISOString().slice(11, 19) + ' UTC')}
    ${row('flag · c1', `(${short(p.flag.c1.x, 10, 6)}, ${short(p.flag.c1.y, 10, 6)})`)}
    ${row('flag · c2', `(${short(p.flag.c2.x, 10, 6)}, ${short(p.flag.c2.y, 10, 6)})`)}
    ${tag ? `<div class="mono" style="position:absolute;right:30px;bottom:-26px;background:${tag[1]};color:#20241f;font-size:22px;font-weight:500;padding:10px 20px;border-radius:8px">guardian's key: ${tag[0]}</div>` : ''}
  </div>`;
};

const [p0, p1] = chain.pending.sort((a, b) => a.id - b.id);
const [w0, w1] = txs.txs.filter((t) => t.kind === 'ContractCall' && chain.txs[t.hash]).map((t) => t.hash);
const chainCard = (reveal) => `<div style="padding:62px 60px">
  <div class="mono" style="font-size:20px;color:#9aa592">What the chain sees · vault ${short(chain.address, 8, 6)} · public ledger at block ${chain.height}</div>
  <h1 class="serif" style="font-size:66px;font-weight:400;margin:18px 0 36px">${reveal ? 'Only the guardian’s key <i class="red">reads the flag.</i>' : 'Which one is the <i class="red">cry for help?</i>'}</h1>
  <div style="display:flex;gap:40px">${entry(p0, w0, reveal)}${entry(p1, w1, reveal)}</div>
  <div style="font-size:19px;color:#8b8f84;margin-top:44px">Decoded from the Preview indexer with the compiled contract's ledger(). The amount and destination are whatever the person holding the phone typed.</div>
</div>`;


const H = (f) => JSON.parse(readFileSync(new URL(`../harness/${f}`, import.meta.url), 'utf8')).harness;
const before = H('results-before-fix.json'), after = H('results.json');
const acc = (rows, d) => rows.find((r) => r.distinguisher === d).accuracy;
const fixRows = [['transcript-shape@history', 'transcript length', 'chain'], ['tx-size-proven@history', 'proven tx size', 'chain'], ['timing-txbuild@history', 'tx build time', 'owner device']];
const bar = (v, red) => `<div style="position:relative;height:16px;background:#33382f;border-radius:8px;width:520px"><div style="position:absolute;left:0;top:0;bottom:0;width:${Math.round(v * 520)}px;background:${red ? '#ff5a4e' : '#9aa592'};border-radius:8px"></div><div style="position:absolute;left:260px;top:-8px;bottom:-8px;width:2px;background:#f4f2ec;opacity:.5"></div></div>`;
const fix = `<div style="padding:90px 120px">
  <div class="mono" style="font-size:20px;color:#9aa592">Statistical harness · N = 1,000 vaults · classifier accuracy against a vault's history (50% = a coin flip)</div>
  <h1 class="serif" style="font-size:72px;font-weight:400;margin:22px 0 60px">Our harness caught <i class="red">a leak in our own contract.</i></h1>
  <div style="display:grid;grid-template-columns:330px 600px 600px;gap:26px 30px;align-items:center">
    <div></div><div class="mono" style="font-size:19px;color:#ff8a80">first contract</div><div class="mono" style="font-size:19px;color:#c9d1c2">after the fix (slotCommit read once)</div>
    ${fixRows.map(([d, l, who]) => { const b = acc(before, d), a = acc(after, d); return `<div><div style="font-size:30px">${l}</div><div class="mono" style="font-size:15px;color:#8b8f84;margin-top:6px">seen by: ${who}</div></div>
      <div>${bar(b, b > 0.542)}<div style="font:500 30px 'DM Mono';margin-top:12px;color:${b > 0.542 ? '#ff5a4e' : '#f4f2ec'}">${(b * 100).toFixed(1)}%</div></div>
      <div>${bar(a, false)}<div style="font:500 30px 'DM Mono';margin-top:12px">${(a * 100).toFixed(1)}%</div></div>`; }).join('')}
  </div>
  <div style="font-size:20px;color:#8b8f84;margin-top:56px">harness/results-before-fix.json and harness/results.json in the repository. Proven-size rows use 12 proven transactions.</div>
</div>`;

const deployTx = txs.txs.find((t) => t.kind === 'ContractDeploy');
const outro = `<div style="padding:150px 160px">
  <h1 class="serif" style="font-size:96px;font-weight:400;line-height:1.08;letter-spacing:-1.5px">Same PIN pad. Same transaction.<br><i style="color:#ff5a4e">Only your guardian can tell.</i></h1>
  <div style="margin-top:70px;display:grid;grid-template-columns:repeat(3,auto);gap:22px 70px;justify-content:start">
    ${[['186', 'tests passing'], ['7 / 7', 'circuits confirmed on Preview'], [String(txs.txs.length), 'transactions in this take']].map(([n, l]) => `<div><div class="serif" style="font-size:64px">${n}</div><div class="mono" style="font-size:18px;color:#9aa592;margin-top:4px">${l}</div></div>`).join('')}
  </div>
  <div style="font:400 24px 'DM Mono';color:#c9cbc2;margin-top:66px;line-height:1.7">vault ${chain.address}<br>deploy ${deployTx.hash} · block ${deployTx.block} · Midnight Preview<br>github.com/mdlog/silent-alarm · Apache-2.0</div>
</div>`;

const b = await chromium.launch({ executablePath: exe });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [name, body] of [['hook', hook], ['frame', frame], ['frame-solo', frameSolo], ['chain-q', chainCard(false)], ['chain-a', chainCard(true)], ['outro', outro], ['fix', fix]]) {
  await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}cards/${name}.png` });
  console.log('card', name);
}
await b.close();
