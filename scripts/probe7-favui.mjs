
// 探查收藏页：点击侧栏「收藏」，列出世界条目与操作按钮
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK7_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const calls = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { calls.push(JSON.parse(r.postData() || '{}')); } catch {} } });
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  await page.waitForTimeout(9000);
}
const nav = page.locator('nav a, nav button, aside a, aside button').filter({ hasText: /^\s*收藏\s*$/ }).first();
console.log('nav count', await nav.count());
if (await nav.count()) { await nav.click({ force: true }); await page.waitForTimeout(6000); }
console.log('url', page.url());
console.log(await page.evaluate(() => document.body.innerText.slice(0, 900)));
const rows = await page.evaluate(() => [...document.querySelectorAll('main [role="button"], main button, main a')].slice(0, 40).map((b) => ({ t: (b.innerText || '').trim().slice(0, 30), aria: b.getAttribute('aria-label') || '', title: b.getAttribute('title') || '', href: b.getAttribute('href') || '' })));
console.log(JSON.stringify(rows, null, 0).slice(0, 3000));
console.log('favcalls', [...new Set(calls.filter(c => /favorite/.test(c.cmd)).map(c => c.cmd + ':' + JSON.stringify(c.args).slice(0, 120)))].join('\n'));
await page.screenshot({ path: 'probe7-favui.png' });
await browser.close();
process.exit(0);
