// 直接调用已注册的监听器，A/B 包装形态 / payload 形态
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19096);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(5000);
  const out = await page.evaluate(async () => {
    const phase = await (await fetch('/runtime-phase')).json();
    const mini = { revision: 9001, phase: 'ready', runId: 'ab-mini', friendBaselineRevision: 9001, userId: phase.userId, endpoint: phase.endpoint, websocket: phase.websocket,
      friends: { status: 'ready', detail: '' }, favorites: { status: 'ready', detail: '' }, realtime: { status: 'ready', attempt: 0, lastError: '', interrupted: false, retryWaiting: false, retryAt: null, disconnectedAt: null },
      friendBaseline: { revision: 9001, snapshot: { generation: 1, friendsById: {}, presenceById: {} } } };
    const id = window.__listenerIds('authenticatedRuntimePhase')[0].id;
    const fn = window['_' + id];
    const r = { id, src: String(fn).slice(0, 400), steps: [] };
    const snap = () => ({ log: window.__emitLog.length, t2: (window.__t2 || []).length, errs: window.__emitErrors.slice(-3), t2last: (window.__t2 || []).slice(-1)[0] });
    r.steps.push({ step: 'init', ...snap() });
    try { fn({ event: 'authenticatedRuntimePhase', id, payload: mini }); r.steps.push({ step: 'fn(wrapped,mini)', ...snap() }); } catch (e) { r.steps.push({ step: 'fn(wrapped,mini) THROW', e: String(e).slice(0, 200) }); }
    try { fn(mini); r.steps.push({ step: 'fn(bare mini)', ...snap() }); } catch (e) { r.steps.push({ step: 'fn(bare mini) THROW', e: String(e).slice(0, 200) }); }
    window.__emit('authenticatedRuntimePhase', mini);
    r.steps.push({ step: 'window.__emit(mini)', ...snap() });
    window.__emit('authenticatedRuntimePhase', phase);
    r.steps.push({ step: 'window.__emit(full 372KB)', ...snap() });
    return r;
  });
  console.log('SRC', out.src);
  for (const st of out.steps) console.log('STEP', st.step, 'log', st.log, 't2', st.t2, 'errs', JSON.stringify(st.errs), 'last', st.t2last ? `${st.t2last.rev}/${st.t2last.runId}/${st.t2last.phase}` : '');
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
