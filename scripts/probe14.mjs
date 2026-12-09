// 第十阶段探针5：活动页 DOM 树 / 群组详情公告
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
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }

await page.goto(`${base}/#/activity`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(6000);
const tree = await page.evaluate(() => {
  const walk = (n, d) => {
    if (d > 4 || !n) return '';
    const cls = String(n.className || '').slice(0, 70);
    const kids = [...n.children].filter((c) => (c.innerText || '').trim().length > 40).map((c) => walk(c, d + 1)).join('');
    return `${'  '.repeat(d)}${n.tagName}.${cls}\n${kids}`;
  };
  const m = document.querySelector('main');
  return m ? walk(m, 0).slice(0, 4000) : 'NO MAIN';
});
console.log('TREE\n' + tree);

// 群组详情：点 YH MMD WORLD
await page.goto(`${base}/#/tools/my-groups`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
const card = page.getByRole('button', { name: /YH MMD WORLD/ }).first();
console.log('CARD n=', await card.count());
invokes.length = 0;
await card.click();
await page.waitForTimeout(3500);
console.log('AFTER CLICK DLG', await page.evaluate(() => document.querySelector('[role=dialog]') ? (document.querySelector('[role=dialog]').innerText || '').slice(0, 1500) : 'NO DIALOG'));
console.log('INVOKE', JSON.stringify([...new Set(invokes.map((i) => i.cmd))]));
const tabs = await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].map((t) => (t.innerText || '').trim()).filter(Boolean));
console.log('TABS', JSON.stringify(tabs));
await page.screenshot({ path: path.join(root, 'probe14-group-dialog.png') });
await browser.close();
