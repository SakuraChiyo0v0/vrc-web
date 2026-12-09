// 诊断：打开确定的好友资料弹窗后，dump 所有 img（含装饰节点）与 store 里的显示开关
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19160);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(500); }
  const snap = (await invoke('app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  const withDeco = friends.filter((f) => f.iconFrame && f.nameplateEffect);
  const cand = withDeco.find((f) => (f.$presence?.kind ?? 'offline') !== 'offline') ?? withDeco[0];
  console.log('cand', cand.displayName, cand.iconFrame, cand.nameplateEffect);
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  await box.click(); await box.fill(cand.displayName); await page.waitForTimeout(2000);
  await page.evaluate((name) => {
    const el = [...document.querySelectorAll('*')].find((e) => (e.textContent || '').trim() === name);
    (el?.closest('[role=button],button,a,li') || el)?.click();
  }, cand.displayName);
  for (let i = 0; i < 25; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => !!document.querySelector('[role=dialog]'))) break; }
  await page.waitForTimeout(8000);
  const dump = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    if (!d) return { noDialog: true };
    const imgs = [...d.querySelectorAll('img')].map((i) => {
      const r = i.getBoundingClientRect(); const cs = getComputedStyle(i);
      return { src: (i.currentSrc || i.src || '').replace(/^https:\/\/[^/]+/, ''), nw: i.naturalWidth, nh: i.naturalHeight, w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, vis: cs.visibility, disp: cs.display, kind: i.dataset.profileDecorationAsset || '', cls: (i.className || '').toString().slice(0, 80) };
    });
    const deco = [...d.querySelectorAll('[data-profile-decoration-asset]')].map((e) => ({ tag: e.tagName, kind: e.dataset.profileDecorationAsset, src: (e.currentSrc || e.src || '').slice(-80) }));
    return { text: d.innerText.slice(0, 300), imgs, deco };
  });
  if (dump.noDialog) console.log('NO DIALOG');
  else {
    console.log('dlgText:', JSON.stringify(dump.text.slice(0, 120)));
    for (const i of dump.imgs) console.log(`img kind=${i.kind || '-'} nw=${i.nw} nh=${i.nh} rect=${i.w}x${i.h} op=${i.op} disp=${i.disp} ${i.src.slice(-60)}`);
    console.log('decoNodes', dump.deco.length);
  }
  await page.screenshot({ path: path.join(root, 'probe-dialog-imgs.png') });
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
