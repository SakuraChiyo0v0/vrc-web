// 诊断：实时注入后，好友位置页里具体好友行是否变化
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19044);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const rows = (await pool.query(`select user_id, display_name, location from vrc.friend where location not like 'offline' limit 5`)).rows;
await pool.end();
console.log('candidates', JSON.stringify(rows));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 500) break; }
  await page.waitForTimeout(4000);
  const name = rows[0].display_name;
  const readAround = () => page.evaluate((n) => {
    const t = document.body.innerText; const i = t.indexOf(n);
    return i < 0 ? 'NOT_FOUND' : t.slice(Math.max(0, i - 60), i + 120).replace(/\n+/g, ' | ');
  }, name);
  console.log('before:', await readAround());
  const phaseCount0 = await page.evaluate(() => (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase').length);
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(rows[0].user_id)}&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  for (let i = 0; i < 12; i++) {
    await sleep(1500);
    const t = await readAround();
    if (t.includes('4432') || t.includes('The Great') || !t.includes(rows[0].location)) { console.log(`t=${i}`, t); break; }
    if (i === 11) console.log('after(no change):', t);
  }
  const phaseCount1 = await page.evaluate(() => (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase').length);
  console.log('phases', phaseCount0, '->', phaseCount1, 'errors', errs.slice(0, 3));
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(rows[0].user_id)}&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
