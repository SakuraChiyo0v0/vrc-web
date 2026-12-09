import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = '/opt/data/apps/vrcx-web';
const port = Number(process.argv[2] || 19051);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', () => {});
const browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
const calls = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) calls.push(r.postData()?.slice(0, 200)); });
await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
}
for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 300) break; }
await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const info = await page.evaluate(() => ({ text: document.body.innerText, missing: window.__missing?.() ?? [], emits: (window.__emitLog ?? []).slice(-12) }));
console.log('---TEXT---'); console.log(info.text);
console.log('---MISSING---'); console.log(JSON.stringify(info.missing));
console.log('---EMITS---'); console.log(JSON.stringify(info.emits, null, 1));
console.log('---INVOKES---'); console.log(calls.slice(-40).join('\n'));
console.log('---ERR---'); console.log(errs.filter(e => !/ResizeObserver|DevTools/.test(e)).join('\n'));
await browser.close(); bridge.kill();
