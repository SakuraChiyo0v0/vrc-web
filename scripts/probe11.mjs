// 第十阶段探针 2：通知页筛选面板里到底有哪些类型/时段选项
// 用法: PROBE_BASE=http://127.0.0.1:19011 node scripts/probe11.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = process.env.PROBE_BASE || 'http://127.0.0.1:19011';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
const invokes = [];
page.on('request', (r) => {
  if (!r.url().includes('/invoke')) return;
  try { invokes.push(JSON.parse(r.postData() || '{}')); } catch { /* ignore */ }
});
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
await page.goto(`${base}/#/notification`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
invokes.length = 0;
const btn = page.getByRole('button', { name: /^\s*筛选/ }).first();
console.log('filter button:', await btn.count());
if (await btn.count()) {
  await btn.click();
  await page.waitForTimeout(1200);
  const pop = await page.evaluate(() => {
    const dlg = document.querySelector('[role=dialog], [data-radix-popper-content-wrapper]');
    return dlg ? { text: dlg.innerText.slice(0, 2000), items: [...dlg.querySelectorAll('button,[role=option],[role=checkbox],[role=menuitemcheckbox],label')].map((n) => ({ t: (n.innerText || '').trim().slice(0, 40), role: n.getAttribute('role'), pressed: n.getAttribute('aria-checked') || n.getAttribute('aria-pressed') || n.getAttribute('data-state') })) } : null;
  });
  console.log('POPOVER', JSON.stringify(pop, null, 1));
  await page.screenshot({ path: path.join(root, 'probe11-filters.png') });
}
console.log('INVOKE', JSON.stringify([...new Set(invokes.map((i) => `${i.cmd} ${JSON.stringify(i.args ?? {})}`.slice(0, 260)))]));
await browser.close();
