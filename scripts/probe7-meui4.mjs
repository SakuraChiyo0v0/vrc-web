
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = 'http://192.168.31.254:8793/vrcx';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
page.on('response', async (r) => {
  if (!r.url().includes('/invoke')) return;
  try {
    const q = JSON.parse(r.request().postData() || '{}');
    if (!/media_|profile/.test(String(q.cmd))) return;
    const txt = await r.text();
    console.log('REQ', q.cmd, JSON.stringify(q.args).slice(0, 300), '=>', txt.slice(0, 300));
  } catch {}
});
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
await page.locator('button[aria-label*="SakuraChiyoQAQ"]').first().click({ force: true });
await page.waitForTimeout(2000);
await page.locator('button[aria-label="编辑个人资料"]').first().click();
await page.waitForTimeout(4000);
await page.screenshot({ path: '/opt/data/cache/scratch/p7-editprofile3.png' });
await browser.close();
