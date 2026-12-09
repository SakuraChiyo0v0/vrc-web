
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19102);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = await pool.query(`select user_id, display_name from vrc.friend where location = 'offline' limit 1`);
await pool.end();
const target = off.rows[0];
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
  await page.waitForTimeout(6000);
  const info = () => page.evaluate(() => ({
    names: (window.__listenerNames?.() || []).length, hasPhase: (window.__listenerNames?.() || []).includes('authenticatedRuntimePhase'),
    un: (window.__unlistenLog || []).filter((x) => x.event === 'authenticatedRuntimePhase').slice(-4),
    unCount: (window.__unlistenLog || []).filter((x) => x.event === 'authenticatedRuntimePhase').length,
    t2: (window.__t2 || []).length,
  }));
  console.log('BEFORE', JSON.stringify(await info(), null, 1));
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
  await sleep(9000);
  console.log('AFTER', JSON.stringify(await info(), null, 1));
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
