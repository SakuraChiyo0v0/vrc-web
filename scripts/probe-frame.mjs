// 诊断：资料卡头像框元素的实际几何/层级（是否真的盖在头像上、是否被裁剪/盖住）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19190);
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
  const clicked = await page.evaluate((n) => {
    const el = [...document.querySelectorAll('*')].find((e) => (e.textContent || '').trim() === n);
    const card = el?.closest('[role=button],button,a,li');
    card?.click();
    return !!card;
  }, name);
  console.log('clicked', clicked);
  await page.waitForTimeout(6000);
  const info = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    if (!d) return { err: 'no dialog' };
    const nodes = [...d.querySelectorAll('[data-profile-decoration-asset], img')].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const chain = [];
      let p = el.parentElement;
      for (let i = 0; p && i < 4; i++, p = p.parentElement) {
        const pr = p.getBoundingClientRect(); const pcs = getComputedStyle(p);
        chain.push({ tag: p.tagName, cls: (p.className || '').toString().slice(0, 60), w: Math.round(pr.width), h: Math.round(pr.height), x: Math.round(pr.x), y: Math.round(pr.y), pos: pcs.position, overflow: pcs.overflow, z: pcs.zIndex, radius: pcs.borderRadius });
      }
      return {
        tag: el.tagName, kind: el.dataset.profileDecorationAsset || '',
        src: (el.currentSrc || el.src || '').slice(0, 120),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        nw: el.naturalWidth || 0, nh: el.naturalHeight || 0,
        pos: cs.position, z: cs.zIndex, opacity: cs.opacity, display: cs.display, transform: cs.transform.slice(0, 60),
        chain,
      };
    });
    // 元素级命中测试：头像框中心点最上层是谁
    const frames = [...d.querySelectorAll('[data-profile-decoration-asset]')].map((el) => {
      const r = el.getBoundingClientRect();
      const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
      const top = document.elementFromPoint(x, y);
      return { kind: el.dataset.profileDecorationAsset, at: [x, y], topTag: top?.tagName, topKind: top?.dataset?.profileDecorationAsset ?? '', topSrc: (top?.currentSrc || top?.src || '').slice(0, 80), isSelfOrChild: !!top && (el === top || el.contains(top)) };
    });
    // 头像框 DOM 结构：wrap 的直接子节点顺序/层级（谁盖谁）
    const wraps = [...d.querySelectorAll('[data-profile-decoration-asset]')].map((el) => {
      const wrap = el.parentElement;
      return {
        wrap: { tag: wrap.tagName, cls: (wrap.className || '').toString().slice(0, 80), rect: wrap.getBoundingClientRect().toJSON?.() ?? null, pos: getComputedStyle(wrap).position },
        children: [...wrap.children].map((c, i) => {
          const cs = getComputedStyle(c); const r = c.getBoundingClientRect();
          return { i, tag: c.tagName, kind: c.dataset?.profileDecorationAsset ?? '', src: (c.currentSrc || c.src || '').slice(0, 80), z: cs.zIndex, pos: cs.position, opacity: cs.opacity, display: cs.display, w: Math.round(r.width), h: Math.round(r.height) };
        }),
      };
    });
    return { text: d.innerText.slice(0, 120), nodes, frames, wraps };
  });
  console.log(JSON.stringify(info, null, 1));
  // 头像框元素单独截图（看它本身长什么样）
  const frameEl = page.locator('[role=dialog] [data-profile-decoration-asset="animation"]').first();
  if (await frameEl.count()) await frameEl.screenshot({ path: path.join(root, 'probe-frame-anim.png') }).catch((e) => console.log('shot anim ERR', e.message));
  const fbEl = page.locator('[role=dialog] [data-profile-decoration-asset="fallback"]').first();
  if (await fbEl.count()) await fbEl.screenshot({ path: path.join(root, 'probe-frame-fb.png') }).catch((e) => console.log('shot fb ERR', e.message));
  const dlg = page.locator('[role=dialog]').first();
  await dlg.screenshot({ path: path.join(root, 'probe-frame-dialog.png') }).catch((e) => console.log('shot dlg ERR', e.message));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
