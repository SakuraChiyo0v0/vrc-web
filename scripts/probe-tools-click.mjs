// 诊断：点侧栏「工具」进工具页，列出所有卡片文字与截图相关项
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19180);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 90; i++) { await sleep(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  console.log('warm', await page.evaluate(() => document.body.innerText.length));
  const clicked = await page.evaluate(() => {
    const el = [...document.querySelectorAll('a,button,[role=button],[role=menuitem],[role=link]')].find((e) => (e.innerText || '').trim() === '工具');
    if (!el) return false;
    el.click();
    return true;
  });
  console.log('clicked', clicked, 'hash', await page.evaluate(() => location.hash));
  for (let i = 0; i < 30; i++) { await sleep(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }
  const info = await page.evaluate(() => {
    const txt = document.body.innerText;
    const cards = [...document.querySelectorAll('[role=button],button,a')].map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60);
    return { len: txt.length, hash: location.hash, txt: txt.slice(0, 3000), cards: [...new Set(cards)] };
  });
  console.log(JSON.stringify(info, null, 1));
  await page.screenshot({ path: path.join(root, 'probe-tools-click.png'), fullPage: true });
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
