import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19101); const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', () => {});
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)));
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(8000);
  const d = await page.evaluate(() => {
    const counts = {};
    for (const l of window.__listenLog || []) counts[l.event] = (counts[l.event] || 0) + 1;
    const body = document.body.innerText;
    return {
      t2: (window.__t2 || []).length,
      listens: (window.__listenLog || []).length,
      distinct: Object.keys(counts).length,
      multi: Object.entries(counts).filter(([, v]) => v > 1).slice(0, 10),
      unl: (window.__unlistenLog || []).length,
      phaseIds: window.__listenerIds?.('authenticatedRuntimePhase'),
      toasts: body.split('\n').filter((l) => /失败|错误|error|Error|runtime/i.test(l)).slice(0, 8),
      ids0: window.__listenerIds?.('realtimeFriendProjection'),
      counts0: window.__emitLog?.filter(x => x.name === 'authenticatedRuntimePhase').map(x => x.listeners),
    };
  });
  console.log(JSON.stringify(d, null, 1));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
