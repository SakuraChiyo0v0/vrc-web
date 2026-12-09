
// 抓启动期报错：console/pageerror + 附近 invoke 响应
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK7_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const log = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') log.push(`[${m.type()}] ${t.slice(0, 400)}`); });
page.on('pageerror', (e) => log.push(`[pageerror] ${e.stack?.slice(0, 800) || e.message}`));
const seq = [];
page.on('response', async (r) => {
  if (!r.url().includes('/invoke')) return;
  try {
    const req = JSON.parse(r.request().postData() || '{}');
    const body = await r.text();
    seq.push({ cmd: req.cmd, status: r.status(), body: body.slice(0, 160) });
  } catch {}
});
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
await page.waitForTimeout(15000);
console.log('== console =='); console.log(log.slice(0, 25).join('\n'));
console.log('== bad invokes =='); console.log(seq.filter((s) => s.status !== 200 || /"ok":false/.test(s.body)).slice(-15).map((s) => `${s.cmd} ${s.status} ${s.body}`).join('\n'));
console.log('== body =='); console.log((await page.evaluate(() => document.body.innerText)).slice(-400));
await browser.close();
process.exit(0);
