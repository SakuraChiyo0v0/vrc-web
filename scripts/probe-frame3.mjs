// 像素级验证：头像框到底有没有画出来（有框 vs 隐藏框 两次截图的差异）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19193);
const name = process.argv[3] || 'Lemilca';
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  if (await box.count()) { await box.click().catch(() => {}); await box.fill(name).catch(() => {}); }
  await page.waitForTimeout(2000);
  await page.evaluate((n) => { const el = [...document.querySelectorAll('*')].find((e) => (e.textContent || '').trim() === n); el?.closest('[role=button],button,a,li')?.click(); }, name);
  await page.waitForTimeout(7000);
  const geo = await page.evaluate(() => {
    const f = document.querySelector('[role=dialog] [data-profile-decoration-asset]');
    if (!f) return null;
    const wrap = f.parentElement;
    const r = wrap.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), opacity: getComputedStyle(f).opacity, nw: f.naturalWidth };
  });
  console.log('frame rect', JSON.stringify(geo));
  await page.screenshot({ path: path.join(root, 'frame-on.png'), clip: geo ? { x: geo.x - 20, y: geo.y - 20, width: geo.w + 40, height: geo.h + 40 } : undefined });
  await page.evaluate(() => { document.querySelectorAll('[data-profile-decoration-asset]').forEach((e) => { e.style.visibility = 'hidden'; }); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(root, 'frame-off.png'), clip: geo ? { x: geo.x - 20, y: geo.y - 20, width: geo.w + 40, height: geo.h + 40 } : undefined });
  await page.evaluate(() => { document.querySelectorAll('[data-profile-decoration-asset]').forEach((e) => { e.style.visibility = ''; }); });
  console.log('saved frame-on/off.png');
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
