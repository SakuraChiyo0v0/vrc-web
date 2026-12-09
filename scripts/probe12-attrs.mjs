// 诊断：instance-history 虚拟列表行的真实属性名 + 好友列表分页控件
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19433, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(2000);
  await page.goto(base + '/#/instance-history', { waitUntil: 'domcontentloaded' }); await sleep(7000);
  console.log('IH', JSON.stringify(await page.evaluate(() => {
    const sp = [...document.querySelectorAll('div[style*="height"]')].filter((d) => parseInt(d.style.height) > 5000).pop();
    const kid = sp?.children[0];
    return { spacer: sp?.style.height, kidTag: kid?.tagName, kidAttrs: kid ? [...kid.attributes].map((a) => a.name + '=' + a.value.slice(0, 40)) : null, kidHTML: kid?.outerHTML.slice(0, 400), count: document.querySelectorAll('[data-virtual-row-key]').length };
  }), null, 1));
  await page.goto(base + '/#/social/friend-list', { waitUntil: 'domcontentloaded' }); await sleep(5000);
  console.log('FL', JSON.stringify(await page.evaluate(() => ({
    selects: [...document.querySelectorAll('select')].map((s) => s.outerHTML.slice(0, 200)),
    buttons: [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).slice(-15),
    text: document.body.innerText.slice(-400),
  })), null, 1));
} finally { if (browser) await browser.close(); bridge.kill(); }
