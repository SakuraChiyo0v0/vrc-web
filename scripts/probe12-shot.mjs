// 截图核对：关掉滚动动画后 game-log 的渐变外观是否与原来一致
// 用法: node scripts/probe12-shot.mjs cache/shot-nofade.png
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || 'cache/shot-nofade.png';
const port = Number(process.env.PORT || 19460);
const base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { /* wait */ } await sleep(400); }
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await page.goto(`${base}/#/game-log`, { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  const info = await page.evaluate(() => [...document.querySelectorAll('[class*="scroll-fade"]')].map((e) => {
    const s = getComputedStyle(e);
    return { cls: e.className.slice(0, 60), mask: (s.maskImage || s.webkitMaskImage || '').slice(0, 90), anim: s.animationName, timeline: s.animationTimeline };
  }));
  console.log(JSON.stringify(info, null, 1));
  await page.screenshot({ path: path.join(root, out) });
  console.log('saved', out);
  await browser.close();
} finally { bridge.kill(); }
