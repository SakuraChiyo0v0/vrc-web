// 诊断2：等久一点 + 记录 file_ 请求结果 + 容器内 fetch 能否取到动画文件
// 用法: node scripts/probe-deco4.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19141);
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
  const cand = withDeco.find((f) => (f.$presence?.kind ?? 'offline') !== 'offline') || withDeco[0];
  console.log('候选', cand.displayName, cand.id);

  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  const net = [];
  page.on('requestfailed', (r) => { if (/\/file\/|files\.vrchat/.test(r.url())) net.push(`FAIL ${r.failure()?.errorText} ${r.url().slice(0, 100)}`); });
  page.on('response', async (r) => {
    if (!/\/file\/|files\.vrchat/.test(r.url())) return;
    let len = ''; try { len = (await r.body()).length; } catch {}
    net.push(`${r.status()} ${len}B ${r.url().slice(0, 100)}`);
  });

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
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(5000);
    const st = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] [data-profile-decoration-asset]')].map((i) => ({ d: i.dataset.profileDecorationAsset, nw: i.naturalWidth, op: getComputedStyle(i).opacity, disp: getComputedStyle(i).display })));
    console.log(`t=${(i + 1) * 5}s`, JSON.stringify(st));
    if (st.length && st.every((x) => x.nw > 0)) break;
  }
  console.log('net', JSON.stringify(net.slice(-20), null, 1));
  // 页面上下文直接 fetch 动画文件（带页面 cookies）
  const anim = await page.evaluate(async () => {
    const img = document.querySelector('[role=dialog] [data-profile-decoration-asset=animation]');
    if (!img) return 'no anim img';
    try { const r = await fetch(img.currentSrc, { credentials: 'include' }); const b = await r.blob(); return `${r.status} ${b.type} ${b.size}B`; } catch (e) { return 'ERR ' + e.message; }
  });
  console.log('page fetch anim:', anim);
  await page.screenshot({ path: path.join(root, 'probe-deco4.png') });
} catch (e) {
  console.log('ERR', e.message);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
