// 第七阶段探查：收藏页/用户卡上的按钮怎么发命令
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.CHECK7_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const here = path.dirname(fileURLToPath(import.meta.url));

const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
const calls = [];
page.on('request', (r) => {
  if (!r.url().includes('/invoke')) return;
  try { const b = JSON.parse(r.postData() || '{}'); calls.push(b); } catch { /* ignore */ }
});
await page.goto(`${base}/#/favorites`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  await page.waitForTimeout(8000);
}
await page.waitForTimeout(4000);
console.log('body len', await page.evaluate(() => document.body.innerText.length));
console.log('url', page.url());
const dom = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('main button,[role="dialog"] button')].slice(0, 60).map((b) => ({
    text: (b.innerText || '').trim().slice(0, 40),
    aria: b.getAttribute('aria-label') || '', title: b.getAttribute('title') || '',
    cls: (b.className || '').toString().slice(0, 80),
  }));
  const mains = [...document.querySelectorAll('main img')].slice(0, 5).map((i) => i.src.slice(0, 100));
  return { text: document.body.innerText.slice(0, 1200), btns, mains };
});
console.log(dom.text);
console.log(JSON.stringify(dom.btns, null, 0).slice(0, 4000));
console.log('imgs', dom.mains);
console.log('calls', calls.length, JSON.stringify(calls.slice(0, 10)));
await page.screenshot({ path: path.join(here, '..', 'probe7-fav.png') });
await browser.close();
