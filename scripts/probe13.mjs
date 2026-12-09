// 第十阶段探针4：活动页结构 / 通知页控件 / 群组详情公告（本地 bridge，可指定端口）
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = process.env.PROBE_BASE || 'http://127.0.0.1:19131';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const invokes = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { invokes.push(JSON.parse(r.postData() || '{}')); } catch {} } });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message.slice(0, 240)));
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }

for (const route of ['#/notification', '#/activity', '#/tools/my-groups']) {
  invokes.length = 0;
  await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  console.log(`\n=== ${route}`);
  console.log('TEXT', (await page.evaluate(() => (document.querySelector('main') || document.body).innerText)).slice(0, 900).replace(/\n{2,}/g, '\n'));
  console.log('BTN', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('main button')].map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 40))));
  console.log('INVOKE', JSON.stringify([...new Set(invokes.map((i) => i.cmd))].slice(0, 40)));
  const mainChild = await page.evaluate(() => [...(document.querySelector('main')?.children || [])].map((n) => ({ tag: n.tagName, cls: String(n.className).slice(0, 90), text: (n.innerText || '').trim().slice(0, 40) })));
  console.log('MAINCHILD', JSON.stringify(mainChild));
  await page.screenshot({ path: path.join(root, `probe13-${route.replace(/[#/]+/g, '_')}.png`) });
}
console.log('\nERRORS', errors.slice(0, 5).join(' | '));
await browser.close();
