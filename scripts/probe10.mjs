// 第十阶段探针：通知页 / 我的群组 / 活动页 现状（正文、按钮/筛选项、invoke 记录）
// 用法: node scripts/probe10.mjs [port]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19010);
const base = process.env.PROBE_BASE || `http://127.0.0.1:${port}`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const routes = (process.env.PROBE_ROUTES || '#/notifications,#/groups,#/activity,#/my-groups').split(',');
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
const invokes = [];
page.on('request', (r) => {
  if (!r.url().includes('/invoke')) return;
  try { invokes.push(JSON.parse(r.postData() || '{}')); } catch { /* ignore */ }
});
const errors = [];
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message.slice(0, 200)}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 200)}`); });

await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
await page.waitForTimeout(2500);

const navItems = await page.evaluate(() => [...document.querySelectorAll('a[href*="#/"], [data-nav-item], nav button')].map((a) => ({ text: (a.innerText || '').trim().slice(0, 30), href: a.getAttribute('href') || '' })).filter((x) => x.text || x.href));
console.log('NAV', JSON.stringify(navItems.slice(0, 40)));

for (const route of routes) {
  invokes.length = 0;
  errors.length = 0;
  await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const info = await page.evaluate(() => {
    const txt = document.body.innerText;
    const main = document.querySelector('main');
    const buttons = [...document.querySelectorAll('main button, [role=tab], main [role=button]')].map((b) => (b.innerText || '').trim()).filter(Boolean);
    return {
      url: location.href,
      len: txt.length,
      text: main ? main.innerText.slice(0, 2500) : txt.slice(0, 2500),
      buttons: [...new Set(buttons)].slice(0, 40),
      selects: [...document.querySelectorAll('main select')].map((s) => [...s.options].map((o) => `${o.value}:${o.text}`)),
    };
  });
  console.log(`\n===== ${route} (${info.url}) len=${info.len}`);
  console.log('BUTTONS', JSON.stringify(info.buttons));
  if (info.selects.length) console.log('SELECTS', JSON.stringify(info.selects));
  console.log('TEXT>>>', info.text.replace(/\n{2,}/g, '\n'));
  console.log('INVOKE', JSON.stringify([...new Set(invokes.map((i) => i.cmd))]));
  await page.screenshot({ path: path.join(root, `probe10-${route.replace(/[#/]/g, '')}.png`), fullPage: false }).catch(() => {});
  if (errors.length) console.log('ERRORS', errors.slice(0, 4).join(' | '));
}
await browser.close();
