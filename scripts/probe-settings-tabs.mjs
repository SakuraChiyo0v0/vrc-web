// 扫描设置页每个 tab 的文本，找桌面端专属项
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19073);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
const KEYS = ['托盘', '自动更新', '检查更新', '更新通道', '截图', '手柄', '随系统启动', '自启动'];
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('a,button,[role=link],[role=button]')].find((e) => (e.getAttribute('href') || '').includes('/settings'));
    el?.click();
  });
  await page.waitForTimeout(4000);
  const tabs = ['系统', '界面', '社交', '通知', 'VR', '媒体', 'AI', '集成', '高级', '反馈'];
  for (const tab of tabs) {
    const clicked = await page.evaluate((t) => {
      const el = [...document.querySelectorAll('button,a,[role=tab]')].find((e) => e.innerText.trim() === t && e.closest('main,[class*=settings]'));
      if (!el) return false; el.click(); return true;
    }, tab);
    await page.waitForTimeout(1500);
    const text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
    const hits = KEYS.filter((k) => text.includes(k));
    console.log(`TAB ${tab} clicked=${clicked} len=${text.length}${hits.length ? ' HITS=' + hits.join(',') : ''}`);
  }
  // 全局兜底
  const all = await page.evaluate(() => document.body.innerText);
  console.log('BODY_LEN', all.length);
} catch (e) { console.log('ERR', e.message); }
finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
