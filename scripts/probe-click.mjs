// 诊断：筛选好友后，卡片上到底哪个元素能打开资料（dialog / hovercard / 无反应）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19155);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const snap = (await invoke('app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  const withDeco = friends.filter((f) => f.iconFrame && f.nameplateEffect);
  const cand = withDeco.find((f) => (f.$presence?.kind ?? 'offline') !== 'offline') ?? withDeco[0];
  console.log('cand', cand.displayName, cand.id, 'frame', cand.iconFrame, 'plate', cand.nameplateEffect);
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  await box.click(); await box.fill(cand.displayName); await page.waitForTimeout(2500);
  const info = await page.evaluate((name) => {
    const all = [...document.querySelectorAll('*')].filter((e) => (e.textContent || '').trim() === name);
    const out = [];
    for (const el of all.slice(0, 6)) {
      const chain = [];
      let n = el;
      for (let i = 0; i < 7 && n && n !== document.body; i++) {
        const r = n.getBoundingClientRect(); const cs = getComputedStyle(n);
        chain.push({ tag: n.tagName, role: n.getAttribute('role') || '', cls: (n.className || '').toString().slice(0, 90), cursor: cs.cursor, w: Math.round(r.width), h: Math.round(r.height), tab: n.getAttribute('tabindex') });
        n = n.parentElement;
      }
      out.push(chain);
    }
    return { texts: all.length, chains: out };
  }, cand.displayName);
  console.log(JSON.stringify(info, null, 1));
  // 逐个尝试：点击名字元素的最内层可点击祖先
  const tries = ['text', 'avatar', 'row'];
  for (const t of tries) {
    const clicked = await page.evaluate(({ name, t }) => {
      const exact = [...document.querySelectorAll('*')].filter((e) => (e.textContent || '').trim() === name);
      let el = exact[0];
      if (!el) return 'no-el';
      if (t === 'avatar') {
        const card = el.closest('[class*="cursor"], li, [role=button], button') || el.parentElement;
        el = card?.querySelector('img') || el;
      } else if (t === 'row') {
        el = el.closest('button,[role=button],li,a') || el.parentElement?.parentElement;
      }
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return el ? `${el.tagName}.${(el.className || '').toString().slice(0, 60)}` : 'none';
    }, { name: cand.displayName, t });
    await page.waitForTimeout(3000);
    const state = await page.evaluate(() => ({
      dialog: !!document.querySelector('[role=dialog]'),
      dlgText: (document.querySelector('[role=dialog]')?.innerText || '').slice(0, 200),
      hover: [...document.querySelectorAll('[data-radix-popper-content-wrapper], [role=tooltip], [data-state=open]')].length,
      route: location.hash,
    }));
    console.log(t, 'clicked', clicked, '=>', JSON.stringify(state));
    await page.screenshot({ path: path.join(root, `probe-click-${t}.png`) });
    if (state.dialog) { await page.keyboard.press('Escape'); await page.waitForTimeout(800); }
  }
} catch (e) { console.log('ERR', e.message, e.stack?.split('\n')[1]); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
