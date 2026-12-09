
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
await me.click({ force: true });
await page.waitForTimeout(3000);
const dump = await page.evaluate(() => ({
  dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText.slice(0, 600)),
  panels: [...document.querySelectorAll('aside, [class*="sidebar"], [class*="panel"]')].length,
  editish: [...document.querySelectorAll('button,[role="button"],[role="menuitem"]')]
    .map((b) => ({ a: b.getAttribute('aria-label') || '', t: (b.innerText || '').trim().slice(0, 30) }))
    .filter((b) => /编辑|资料|状态|签名|profile|edit/i.test(b.a + ' ' + b.t)),
  bodyTail: document.body.innerText.slice(0, 1200),
}));
console.log(JSON.stringify(dump, null, 1).slice(0, 6000));
await page.screenshot({ path: '/opt/data/apps/vrcx-web/probe7-selfcard.png' });
await browser.close();
