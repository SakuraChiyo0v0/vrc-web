// 诊断：web 下工具页/侧栏是否还露出桌面端专属入口（截图/手柄/托盘/更新）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19170);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  for (const route of ['tools', 'settings']) {
    await page.goto(`${base}/#/${route}`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);
    const info = await page.evaluate(() => {
      const txt = document.body.innerText;
      const hits = ['托盘', '自动更新', '检查更新', '截图', '手柄', 'Tray', 'Gamepad'].map((k) => ({ k, n: txt.split(k).length - 1 }));
      return { len: txt.length, hits: hits.filter((h) => h.n), head: txt.slice(0, 200) };
    });
    console.log(route, JSON.stringify(info));
    await page.screenshot({ path: path.join(root, `probe-entry-${route}.png`) });
    // 也扫一遍可点击元素文字
    const clicky = await page.evaluate(() => [...document.querySelectorAll('button,a,[role=button],[role=menuitem]')].map((e) => (e.innerText || '').trim()).filter((t) => t && t.length < 40 && /截图|手柄|托盘|更新/.test(t)));
    console.log(route, 'clicky:', JSON.stringify([...new Set(clicky)]));
  }
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
