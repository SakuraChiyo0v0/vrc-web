
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK7_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const calls = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { calls.push(JSON.parse(r.postData() || '{}')); } catch {} } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.goto(`${base}/#/favorites/worlds`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  await page.waitForTimeout(9000);
}
await page.waitForTimeout(5000);
console.log('url', page.url());
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 900));
const btns = await page.evaluate(() => [...document.querySelectorAll('main button, main [role="button"], main [role="checkbox"]')].slice(0, 40).map((b) => ({ t: (b.innerText||'').trim().slice(0,26), aria: b.getAttribute('aria-label')||'', title: b.getAttribute('title')||'' })));
console.log(JSON.stringify(btns).slice(0, 3000));
console.log('fav calls', [...new Set(calls.filter(c=>/favorite/i.test(c.cmd)).map(c=>c.cmd))].join(','));
await page.screenshot({ path: 'probe7-favui3.png' });
await browser.close();
process.exit(0);
