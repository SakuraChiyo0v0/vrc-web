
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = 'http://192.168.31.254:8793/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const writes = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { const j = JSON.parse(r.postData() || '{}'); if (j.cmd && !/(api_execute|auth_current)/.test(j.cmd)) writes.push(j.cmd); } catch {} } });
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
const sig = page.locator('button[aria-label="编辑签名"]').first();
await sig.waitFor({ state: 'visible', timeout: 20000 });
console.log('签名按钮可见, text=', (await sig.innerText()).trim());
await sig.evaluate((el) => el.click());
await page.waitForTimeout(2500);
const dump = await page.evaluate(() => ({
  dialogs: [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText.slice(0, 700)),
  fields: [...document.querySelectorAll('[role="dialog"] textarea,[role="dialog"] input,[role="dialog"] button,[role="dialog"] [role="radio"],[role="dialog"] [role="combobox"]')]
    .map((e) => ({ tag: e.tagName, id: e.id, role: e.getAttribute('role') || '', ph: e.getAttribute('placeholder') || '', a: e.getAttribute('aria-label') || '', t: (e.innerText || '').trim().slice(0, 24), d: e.disabled })),
}));
console.log(JSON.stringify(dump, null, 1).slice(0, 6000));
console.log('WRITES', writes.join(','));
await page.screenshot({ path: '/opt/data/apps/vrcx-web/probe7-statusdlg.png' });
await browser.close();
