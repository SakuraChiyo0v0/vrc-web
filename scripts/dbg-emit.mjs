import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const port = 19053, base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', ['bridge.mjs', String(port)], { stdio: ['ignore', 'ignore', 'ignore'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  const phase = await (await fetch(`${base}/runtime-phase`)).json();
  phase.revision = 77; phase.friendBaselineRevision = 77; phase.friendBaseline.snapshot.generation = 77;
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(4000);
  const r = await page.evaluate((ph) => { window.__emit('authenticatedRuntimePhase', ph); return { log: window.__emitLog.slice(-1), t2: (window.__t2 || []).length, err: window.__emitErrors }; }, phase);
  console.log('emit result', JSON.stringify(r).slice(0, 500));
  await sleep(1000);
  console.log('t2', JSON.stringify((await page.evaluate(() => window.__t2 || [])).slice(-2)).slice(0, 800));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
