
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK7_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  await page.waitForTimeout(9000);
}
const links = await page.evaluate(() => [...document.querySelectorAll('a[href], [role="link"]')].map(a => ({ t: (a.innerText||'').trim().slice(0,20), href: a.getAttribute('href') })).filter(x=>x.href));
console.log(JSON.stringify(links).slice(0, 2000));
const fav = links.find((l) => l.t === '收藏' || /favorite/i.test(l.href));
console.log('fav link', JSON.stringify(fav));
if (fav?.href) { await page.goto(base + '/' + fav.href.replace(/^.*#\//,'#/'), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(6000); }
console.log('url', page.url());
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 700));
const rows = await page.evaluate(() => [...document.querySelectorAll('main button, main [role="button"]')].slice(0, 25).map((b) => ({ t: (b.innerText||'').trim().slice(0,24), aria: b.getAttribute('aria-label')||'' })));
console.log(JSON.stringify(rows).slice(0, 2500));
await page.screenshot({ path: 'probe7-favui2.png' });
await browser.close();
process.exit(0);
