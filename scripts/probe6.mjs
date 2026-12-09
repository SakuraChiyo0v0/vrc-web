// 临时探针：四页（activity / charts-mutual / my-avatars / my-groups）现状
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const base = (process.env.CHECK_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const routes = (process.env.ROUTES || 'activity,charts/mutual,my-avatars,tools/my-groups').split(',');
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e.message).slice(0, 300)));
await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 800) break; }
await page.waitForTimeout(2500);
console.log('login ok, text len', await page.evaluate(() => document.body.innerText.length));
for (const r of routes) {
  errs.length = 0;
  await page.goto(`${base}/#/${r}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const info = await page.evaluate(() => ({
    len: document.body.innerText.length,
    text: document.body.innerText.slice(0, 1200),
    missing: (window.__missing?.() || []),
    emitErrors: (window.__emitErrors || []).slice(-3),
    mainCards: document.querySelectorAll('main [class*=card], main article, main li').length,
    imgs: [...document.querySelectorAll('main img')].map(i => ({ src: (i.currentSrc || i.src || '').slice(0, 100), w: i.naturalWidth })).slice(0, 6),
    svg: document.querySelectorAll('main svg').length,
  }));
  console.log(`\n===== /${r} len=${info.len} cards=${info.mainCards} imgs=${info.imgs.length} svg=${info.svg}`);
  console.log('missing:', JSON.stringify(info.missing));
  console.log('emitErrors:', JSON.stringify(info.emitErrors));
  console.log('imgs:', JSON.stringify(info.imgs));
  console.log('console errs:', JSON.stringify(errs.slice(0, 5)));
  console.log('--- text ---\n' + info.text);
}
await browser.close();
