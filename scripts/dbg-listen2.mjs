import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const port = 19055, base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', ['bridge.mjs', String(port)], { stdio: ['ignore', 'ignore', 'ignore'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  const phase = await (await fetch(`${base}/runtime-phase`)).json();
  phase.revision = 88; phase.friendBaselineRevision = 88; phase.friendBaseline.snapshot.generation = 88;
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(3000);
  console.log('ids', JSON.stringify(await page.evaluate(() => window.__listenerIds('authenticatedRuntimePhase'))));
  const t2before = await page.evaluate(() => (window.__t2 || []).length);
  const res = await page.evaluate((ph) => {
    const ids = window.__listenerIds('authenticatedRuntimePhase').map((x) => x.id);
    const out = [];
    for (const id of ids) {
      try { const r = window['_'+id]({ event: 'authenticatedRuntimePhase', id, payload: ph }); out.push(String(r)); }
      catch (e) { out.push('THROW ' + e.message); }
    }
    return out;
  }, phase);
  console.log('direct call', JSON.stringify(res));
  await sleep(1500);
  const t2after = await page.evaluate(() => (window.__t2 || []).length);
  console.log('t2 count', t2before, '->', t2after);
  console.log('last', JSON.stringify((await page.evaluate(() => window.__t2 || [])).slice(-1)).slice(0, 900));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
