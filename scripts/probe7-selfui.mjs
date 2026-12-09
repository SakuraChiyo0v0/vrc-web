
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = 'http://192.168.31.254:8793/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
await page.goto(`${base}/#/self`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
console.log('url', page.url(), 'len', await page.evaluate(() => document.body.innerText.length));
const info = await page.evaluate(() => ({
  text: document.body.innerText.slice(0, 1500),
  btns: [...document.querySelectorAll('button')].map((b) => ({ t: (b.innerText || '').trim().slice(0, 30), a: b.getAttribute('aria-label') || '', ti: b.getAttribute('title') || '', d: b.disabled })).filter((b) => b.t || b.a || b.ti),
}));
console.log(info.text);
console.log(JSON.stringify(info.btns, null, 0).slice(0, 5000));
await page.screenshot({ path: '/opt/data/cache/scratch/p7-self.png' });
await browser.close();
