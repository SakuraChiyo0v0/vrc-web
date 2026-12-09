// 诊断2：头像框 wrap 与头像 img 的层叠上下文关系（谁在谁上面）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19192);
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
  await page.waitForTimeout(6000);
  const out = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    const frame = d?.querySelector('[data-profile-decoration-asset]');
    if (!frame) return { err: 'no frame' };
    const wrap = frame.parentElement;
    const chainOf = (el) => {
      const out = [];
      for (let p = el; p && p !== d.parentElement; p = p.parentElement) {
        const cs = getComputedStyle(p); const r = p.getBoundingClientRect();
        out.push({ tag: p.tagName, cls: (p.className || '').toString().slice(0, 70), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), pos: cs.position, z: cs.zIndex, transform: cs.transform === 'none' ? '' : 'T', opacity: cs.opacity, overflow: cs.overflow, isolation: cs.isolation, will: cs.willChange });
      }
      return out;
    };
    // 从 wrap 向上找，再看它的父节点里有哪些兄弟带 img（头像）
    const parent = wrap.parentElement;
    const siblings = [...parent.children].map((c, i) => ({ i, tag: c.tagName, cls: (c.className || '').toString().slice(0, 60), imgs: [...c.querySelectorAll('img')].map((im) => (im.currentSrc || im.src || '').slice(0, 70)), z: getComputedStyle(c).zIndex, pos: getComputedStyle(c).position }));
    return { wrapChain: chainOf(wrap), parentSiblings: siblings, parentHTML: parent.outerHTML.slice(0, 1200) };
  });
  console.log(JSON.stringify(out, null, 1));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
