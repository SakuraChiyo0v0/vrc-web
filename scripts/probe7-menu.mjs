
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
}
const me = page.locator('button[aria-label*="SakuraChiyoQAQ"]').first();
await me.waitFor({ state: 'attached', timeout: 90000 });
await page.waitForTimeout(1500);
await me.evaluate((el) => el.click());
await page.waitForTimeout(3000);
const more = page.locator('button[aria-label="更多操作"]').first();
console.log('更多操作 count', await more.count());
await more.waitFor({ state: 'visible', timeout: 10000 });
await more.click({ force: true });
await page.waitForTimeout(1500);
const items = await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"],[data-slot*="menu"] button')].map((e) => ({ t: (e.innerText || '').trim().slice(0, 30), a: e.getAttribute('aria-label') || '' })).filter((x) => x.t || x.a));
console.log('MENUITEMS', JSON.stringify(items));
const es = page.locator('[role="menuitem"]', { hasText: '编辑社交状态' }).first();
console.log('编辑社交状态 menuitem count', await es.count());
if (await es.count()) { await es.click({ force: true }); await page.waitForTimeout(2500); }
const dump = await page.evaluate(() => ({
  dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText.slice(0, 500)),
  fields: [...document.querySelectorAll('[role="dialog"] textarea,[role="dialog"] input,[role="dialog"] button')].map((e) => ({ tag: e.tagName, id: e.id, ph: e.getAttribute('placeholder') || '', a: e.getAttribute('aria-label') || '', t: (e.innerText || '').trim().slice(0, 20), v: e.value || '' })),
}));
console.log('DIALOG', JSON.stringify(dump.dialogs).slice(0, 1500));
console.log('FIELDS', dump.fields.map((f) => `${f.tag}#${f.id}[${f.a}]${f.t ? ':' + f.t : ''}`).join(' | ').slice(0, 3000));
await page.screenshot({ path: '/opt/data/apps/vrcx-web/probe7-menu.png' });
await browser.close();
