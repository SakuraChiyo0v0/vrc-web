import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19070);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  // 点侧栏「设置」而不是改 hash（hash 变化不触发重渲染时整页还是旧内容）
  const nav = await page.evaluate(() => {
    const el = [...document.querySelectorAll('a,button,[role=link],[role=button]')].filter((e) => (e.innerText || '').trim() === '设置' || (e.getAttribute('href') || '').includes('/settings'))[0];
    if (!el) return false; el.click(); return true;
  });
  console.log('nav', nav);
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => location.hash)).includes('settings')) break; }
  console.log('hash', await page.evaluate(() => location.hash));
  await page.waitForTimeout(3000);
  const t = await page.evaluate(() => document.body.innerText);
  console.log('LEN', t.length);
  console.log(t.slice(0, 3000));
  for (const k of ['托盘', '自动更新', '检查更新', '截图', '手柄', 'Tray', 'Gamepad', '更新']) {
    let idx = -1; const hits = [];
    while ((idx = t.indexOf(k, idx + 1)) >= 0) hits.push(t.slice(Math.max(0, idx - 80), idx + 80).replace(/\n/g, '|'));
    if (hits.length) { console.log(`== ${k} x${hits.length}`); hits.slice(0, 3).forEach((h) => console.log('   ', h)); }
  }
  await page.screenshot({ path: path.join(root, 'probe-settings3.png'), timeout: 15000 }).catch(() => {});
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
