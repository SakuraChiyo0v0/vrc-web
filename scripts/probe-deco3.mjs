// 诊断：确定性打开一个带装饰好友，记录 /invoke 命令与弹窗内所有 img 的可见性
// 用法: node scripts/probe-deco3.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19140);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
const unwrap = (r) => { const d = r?.result; if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } } if (d && typeof d === 'object') return d; return {}; };
const fileId = (u) => (String(u).match(/(file_[\w-]+)/) || [])[1] || '';

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const snap = (await invoke('app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  const withDeco = friends.filter((f) => f.iconFrame && f.nameplateEffect);
  const online = withDeco.filter((f) => (f.$presence?.kind ?? 'offline') !== 'offline');
  const cand = online[0] || withDeco[0];
  console.log('候选', cand.displayName, cand.id, 'frame', cand.iconFrame, 'plate', cand.nameplateEffect);
  const t = unwrap(await invoke('app__vrchat_media_inventory_template_get', { input: { inventoryTemplateId: cand.iconFrame } }));
  console.log('模板 keys', Object.keys(t || {}), 'assets', JSON.stringify(t?.metadata?.assets)?.slice(0, 400));

  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  const calls = [];
  page.on('request', (req) => { if (req.url().includes('/invoke')) { try { calls.push(JSON.parse(req.postData() || '{}').cmd); } catch {} } });
  page.on('response', async (res) => { if (res.url().includes('/invoke')) { try { const b = await res.text(); calls[calls.length - 1] = `${calls[calls.length - 1]} ${b.length}B`; } catch {} } });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 200)); });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // 用搜索框确定性筛选
  const inputs = await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => ({ ph: i.placeholder, type: i.type })));
  console.log('inputs', JSON.stringify(inputs));
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  await box.click();
  await box.fill(cand.displayName);
  await page.waitForTimeout(2500);
  const rows = await page.evaluate((n) => [...document.querySelectorAll('button,a,[role=button]')].filter((e) => (e.innerText || '').includes(n)).map((e) => ({ tag: e.tagName, len: (e.innerText || '').length, txt: (e.innerText || '').slice(0, 120) })), cand.displayName);
  console.log('rows', JSON.stringify(rows, null, 1).slice(0, 2000));
  const clicked = await page.evaluate((n) => {
    const els = [...document.querySelectorAll('button,a,[role=button]')].filter((e) => (e.innerText || '').includes(n) && (e.innerText || '').length < 80);
    els.sort((a, b) => a.innerText.length - b.innerText.length);
    if (!els.length) return false;
    els[0].click();
    return els.length;
  }, cand.displayName);
  console.log('clicked candidates', clicked);
  await page.waitForTimeout(7000);

  const info = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    if (!d) return null;
    const imgs = [...d.querySelectorAll('img')].map((i) => {
      const r = i.getBoundingClientRect(); const cs = getComputedStyle(i);
      return { src: (i.currentSrc || i.src || '').slice(0, 120), nw: i.naturalWidth, nh: i.naturalHeight, w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, vis: cs.visibility, disp: cs.display, cls: (i.className || '').slice(0, 80), deco: i.dataset.profileDecorationAsset || '' };
    });
    return { head: d.innerText.slice(0, 200), imgs, decoNodes: [...d.querySelectorAll('[data-profile-decoration-asset],[data-decoration-animation]')].length };
  });
  console.log('dialog', JSON.stringify(info, null, 1).slice(0, 4000));
  await page.screenshot({ path: path.join(root, 'probe-deco3.png') });
  fs.writeFileSync('/opt/data/cache/scratch/probe-deco3-calls.json', JSON.stringify(calls, null, 1));
  console.log('invoke calls', calls.length);
} catch (e) {
  console.log('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
