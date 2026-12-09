// A/B：把最小 phase（2KB）与全量 phase（~372KB）各 __emit 一次，看 T2 是否进入
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19095);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(6000);
  const st0 = await page.evaluate(() => ({ t2: (window.__t2 || []).length, log: (window.__emitLog || []).length, ids: window.__listenerIds?.('authenticatedRuntimePhase') }));
  console.log('state0', JSON.stringify(st0));

  const mini = await page.evaluate(() => {
    const p = { revision: 9001, phase: 'ready', runId: 'ab-mini', userId: '', endpoint: '', websocket: '', friendBaselineRevision: 9001,
      friends: { status: 'ready', detail: '' }, favorites: { status: 'ready', detail: '' }, realtime: { status: 'ready', attempt: 0, lastError: '', interrupted: false, retryWaiting: false, retryAt: null, disconnectedAt: null },
      friendBaseline: { revision: 9001, snapshot: { generation: 1, friendsById: {}, presenceById: {} } } };
    window.__emit('authenticatedRuntimePhase', p);
    return { t2: (window.__t2 || []).length, errs: (window.__emitErrors || []).slice(-3) };
  });
  console.log('after mini', JSON.stringify(mini));

  const big = await page.evaluate(async () => {
    const p = await (await fetch('/runtime-phase')).json();
    const before = (window.__t2 || []).length;
    window.__emit('authenticatedRuntimePhase', p);
    return { bytes: JSON.stringify(p).length, before, after: (window.__t2 || []).length, errs: (window.__emitErrors || []).slice(-3), last: (window.__t2 || []).slice(-1)[0] };
  });
  console.log('after big', JSON.stringify(big));
  await page.waitForTimeout(2000);
  console.log('counts', JSON.stringify(await page.evaluate(() => { const t = document.body.innerText; const pick = (l) => { const m = t.match(new RegExp(l + '\\s*\\n?\\s*(\\d+)')); return m ? Number(m[1]) : -1; }; return { online: pick('在线'), offline: pick('离线') }; })));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
