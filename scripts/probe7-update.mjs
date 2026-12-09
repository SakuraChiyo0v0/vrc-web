// 诊断：编辑社交状态对话框里点「更新」后前端到底发了什么
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = 'http://192.168.31.254:8793/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const reqs = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { const j = JSON.parse(r.postData() || '{}'); reqs.push(j.cmd); } catch { reqs.push('BADBODY ' + r.url()); } } });
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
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
await me.evaluate((el) => el.click());
await page.waitForTimeout(2000);
for (let i = 0; i < 4; i++) {
  await page.locator('button[aria-label="更多操作"]').first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  const n = await page.locator('[role="menuitem"]').count();
  console.log('menu items', i, n, JSON.stringify(await page.locator('[role="menuitem"]').allInnerTexts()));
  if (n > 0) break;
}
await page.locator('[role="menuitem"]', { hasText: '编辑社交状态' }).first().click({ force: true });
await page.waitForTimeout(2000);
const dlg = page.locator('[role="dialog"]', { hasText: '更新你的社交状态和签名' }).last();
const btns = await dlg.locator('button').evaluateAll((els) => els.map((e, i) => ({ i, t: (e.innerText || '').trim(), a: e.getAttribute('aria-label') || '', type: e.getAttribute('type') || '', d: e.disabled })));
console.log('BTNS', JSON.stringify(btns));
const box = dlg.locator('input[placeholder="签名"]').first();
await box.fill('vrcx-web UI probe');
reqs.length = 0;
const save = dlg.locator('button').filter({ hasText: /^\s*更新\s*$/ }).last();
console.log('save count', await save.count(), 'disabled', await save.isDisabled().catch(() => 'n/a'));
await save.click({ force: true });
await page.waitForTimeout(800);
console.log('dialog still open:', await dlg.count());
await page.waitForTimeout(6000);
console.log('REQS', JSON.stringify(reqs));
console.log('dlg text after:', (await dlg.count()) ? (await dlg.innerText()).replace(/\n+/g, ' | ').slice(0, 300) : 'closed');
await page.screenshot({ path: '/opt/data/apps/vrcx-web/probe7-update.png' });
await browser.close();
