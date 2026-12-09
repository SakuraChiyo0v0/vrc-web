// 探针：好友资料弹窗里装饰为什么不渲染。捕获 /invoke 的 template 请求 + DOM 里装饰节点
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19051);
const target = process.argv[3] || ''; // friend display name
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
const unwrap = (r) => { const d = r?.result; if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } } if (d && typeof d === 'object') { if (typeof d.data === 'string') { try { return JSON.parse(d.data); } catch { return d; } } return d; } return {}; };

let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const snap = (await invoke('app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  const withDeco = friends.filter((f) => f.iconFrame && f.nameplateEffect);
  const f = target ? withDeco.find((x) => x.displayName === target) : (withDeco.find((x) => (x.$presence?.kind ?? 'offline') !== 'offline') ?? withDeco[0]);
  if (!f) throw new Error('没有带装饰好友');
  console.log('cand', JSON.stringify({ id: f.id, name: f.displayName, iconFrame: f.iconFrame, nameplateEffect: f.nameplateEffect, profileEffect: f.profileEffect }));

  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  const calls = [];
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('response', async (resp) => {
    if (!resp.url().endsWith('/invoke')) return;
    try {
      const req = resp.request().postDataJSON();
      if (!/cosmetics|inventory|template|user/i.test(req.cmd)) return;
      const body = await resp.text();
      calls.push({ cmd: req.cmd, args: req.args, status: resp.status(), body: body.slice(0, 400) });
    } catch {}
  });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  let opened = false;
  for (let i = 0; i < 45 && !opened; i++) {
    await page.waitForTimeout(1000);
    opened = await page.evaluate((name) => {
      const els = [...document.querySelectorAll('button,a,[role=button],div')].filter((e) => (e.innerText || '').includes(name) && (e.innerText || '').length < 70);
      if (!els.length) return false;
      els.sort((a, b) => a.innerText.length - b.innerText.length);
      els[0].click(); return true;
    }, f.displayName);
  }
  console.log('opened', opened);
  await page.waitForTimeout(10000);
  const info = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    if (!d) return { dialog: false };
    const deco = [...d.querySelectorAll('[data-profile-decoration-asset],[data-decoration-animation]')].map((e) => ({ tag: e.tagName, kind: e.getAttribute('data-profile-decoration-asset') || e.getAttribute('data-decoration-animation'), src: e.getAttribute('src') || '', w: e.naturalWidth ?? 0 }));
    const imgs = [...d.querySelectorAll('img')].map((i) => ({ src: (i.currentSrc || i.src || '').slice(0, 120), w: i.naturalWidth, h: i.naturalHeight }));
    return { dialog: true, deco, imgs: imgs.slice(0, 20), head: d.innerText.slice(0, 200) };
  });
  console.log('DOM', JSON.stringify(info, null, 1));
  console.log('INVOKE CALLS', JSON.stringify(calls.slice(-12), null, 1));
  await page.screenshot({ path: path.join(root, 'probe-deco.png') });
} catch (e) {
  console.log('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
