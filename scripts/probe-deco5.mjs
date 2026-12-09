// 诊断3：装饰 img 的父级层级与布局（决定兜底图怎么叠）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19142);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const snap = (await invoke('app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  const cand = friends.filter((f) => f.iconFrame && f.nameplateEffect).find((f) => (f.$presence?.kind ?? 'offline') !== 'offline');
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  await box.click(); await box.fill(cand.displayName); await page.waitForTimeout(2500);
  await page.evaluate((n) => {
    const els = [...document.querySelectorAll('button,a,[role=button]')].filter((e) => (e.innerText || '').includes(n) && (e.innerText || '').length < 80);
    els.sort((a, b) => a.innerText.length - b.innerText.length); els[0]?.click();
  }, cand.displayName);
  await page.waitForTimeout(12000);
  const dump = await page.evaluate(() => {
    const out = [];
    for (const img of document.querySelectorAll('[data-profile-decoration-asset]')) {
      const chain = [];
      let n = img;
      for (let i = 0; i < 4 && n; i++) {
        const cs = getComputedStyle(n); const r = n.getBoundingClientRect();
        chain.push({ tag: n.tagName, cls: (n.className || '').toString().slice(0, 70), pos: cs.position, disp: cs.display, w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity });
        n = n.parentElement;
      }
      const r = img.getBoundingClientRect();
      out.push({ kind: img.dataset.profileDecorationAsset, nw: img.naturalWidth, rect: [Math.round(r.width), Math.round(r.height)], chain });
    }
    return out;
  });
  console.log(JSON.stringify(dump, null, 1));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
