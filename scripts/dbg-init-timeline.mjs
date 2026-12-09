// 首屏时间线：记录每个 /invoke 的耗时与 DOM 出现内容的时间
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = process.env.BASE || 'http://127.0.0.1:19140';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const t0 = Date.now();
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const reqStart = new Map();
const rows = [];
page.on('request', (r) => {
  if (r.url().includes('/invoke')) {
    let cmd = '';
    try { cmd = JSON.parse(r.postData() || '{}').cmd; } catch {}
    reqStart.set(r, { cmd, at: Date.now() - t0 });
  }
});
page.on('requestfinished', (r) => {
  const s = reqStart.get(r);
  if (s) rows.push({ cmd: s.cmd, start: s.at, ms: Date.now() - t0 - s.at });
});
page.on('requestfailed', (r) => {
  const s = reqStart.get(r);
  if (s) rows.push({ cmd: s.cmd, start: s.at, ms: -1 });
});
// 记录 body 文本首次超过阈值的时间
await page.addInitScript(() => {
  window.__t = [];
  const tick = () => {
    const n = document.body ? document.body.innerText.length : 0;
    window.__t.push([Date.now(), n]);
    if (window.__t.length < 200) setTimeout(tick, 50);
  };
  setTimeout(tick, 0);
});
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
const tDom = Date.now() - t0;
await page.waitForFunction(() => document.body.innerText.length > 400, null, { timeout: 30000 }).catch(() => {});
const tContent = Date.now() - t0;
await page.waitForFunction(() => document.body.innerText.includes('在线') || document.querySelectorAll('[data-friend-id]').length > 3, null, { timeout: 15000 }).catch(() => {});
const tRoster = Date.now() - t0;
console.log('dom=%dms content=%dms roster=%dms', tDom, tContent, tRoster);
// 归并同一 cmd 的最早/最晚
const agg = {};
for (const r of rows) {
  const a = agg[r.cmd] ??= { n: 0, max: 0, sum: 0, firstStart: r.start };
  a.n++; a.max = Math.max(a.max, r.ms); a.sum += Math.max(r.ms, 0);
  a.firstStart = Math.min(a.firstStart, r.start);
}
const list = Object.entries(agg).map(([cmd, a]) => ({ cmd, n: a.n, max: a.max, sum: a.sum, first: a.firstStart }))
  .sort((x, y) => y.max - x.max);
console.log('slowest invokes (first 15):');
for (const r of list.slice(0, 15)) console.log('  %sms  x%d  @%dms  %s', r.max, r.n, r.first, r.cmd);
console.log('total invoke wall sum=%dms over %d calls', list.reduce((s, r) => s + r.sum, 0), list.reduce((s, r) => s + r.n, 0));
const longBlock = list.filter((r) => r.max > 300);
console.log('over 300ms:', JSON.stringify(longBlock));
await browser.close();
