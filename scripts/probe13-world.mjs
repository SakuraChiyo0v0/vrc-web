
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = process.env.BASE || 'http://127.0.0.1:19152';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const reqs = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { const b = JSON.parse(r.postData() || '{}'); if (b.cmd === 'app__quick_search_query') reqs.push({ t: Date.now(), remote: b.args?.input?.includeRemote, q: b.args?.input?.query }); } catch {} } });
page.on('response', async (r) => { if (r.url().includes('/invoke')) { try { const b = JSON.parse(r.request().postData() || '{}'); if (b.cmd === 'app__quick_search_query') reqs.push({ t: Date.now(), res: b.args?.input?.includeRemote, q: b.args?.input?.query, status: r.status() }); } catch {} } });
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
try { await page.waitForFunction(() => document.body.innerText.length > 400, null, { timeout: 25000 }); } catch {}
await page.keyboard.press('Control+k');
await sleep(800);
const snap = () => page.evaluate(() => {
  const root = document.querySelector('[cmdk-root]') || document.querySelector('[role="dialog"]');
  return root ? { n: root.querySelectorAll('[cmdk-item]').length, t: root.innerText.replace(/\n+/g, '|').slice(0, 300) } : null;
});
console.log('opened', JSON.stringify(await snap()));
const t0 = Date.now();
await page.keyboard.type(process.env.Q || 'VRChat Home', { delay: 40 });
let firstLocal = -1;
for (let i = 0; i < 100; i++) {
  const s = await snap();
  if (s && s.n && firstLocal < 0) firstLocal = Date.now() - t0;
  if (i % 10 === 0) console.log('t=%dms', Date.now() - t0, JSON.stringify(s));
  await sleep(30);
}
console.log('final', JSON.stringify(await snap()));
console.log('firstLocalMs', firstLocal);
console.log('invokes', JSON.stringify(reqs));
await page.screenshot({ path: process.env.SHOT || 'check13-world.png' });
await browser.close();
