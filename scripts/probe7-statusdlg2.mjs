// 诊断：走 check7 的菜单路径打开「编辑社交状态」对话框，dump 内部控件
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = 'http://192.168.31.254:8793/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'x');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 800) break; }
}
const me = page.locator('button[aria-label*="SakuraChiyoQAQ"]').first();
await me.waitFor({ state: 'attached', timeout: 90000 });
await page.waitForTimeout(1500);
await me.evaluate((el) => el.click());
await page.waitForTimeout(2500);
await page.locator('button[aria-label="更多操作"]').first().click({ force: true });
await page.waitForTimeout(1200);
console.log('MENU', JSON.stringify(await page.locator('[role="menuitem"]').allInnerTexts()));
const item = page.locator('[role="menuitem"]', { hasText: '编辑社交状态' }).first();
console.log('item count', await item.count());
await item.click({ force: true });
await page.waitForTimeout(2500);
const dump = await page.evaluate(() => ({
  dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText.replace(/\n+/g, ' | ').slice(0, 500)),
  fields: [...document.querySelectorAll('[role="dialog"] *')]
    .filter((e) => ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT'].includes(e.tagName) || e.getAttribute('contenteditable') === 'true' || e.getAttribute('role'))
    .map((e) => ({ tag: e.tagName, role: e.getAttribute('role') || '', ce: e.getAttribute('contenteditable') || '', ph: e.getAttribute('placeholder') || '', a: e.getAttribute('aria-label') || '', cls: (e.className || '').toString().slice(0, 40), t: (e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 28) })),
}));
console.log(JSON.stringify(dump, null, 1).slice(0, 7000));
await page.screenshot({ path: '/opt/data/apps/vrcx-web/probe7-statusdlg2.png' });
await browser.close();
