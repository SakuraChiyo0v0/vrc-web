import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = (await pool.query(`select user_id, display_name from vrc.friend where location = 'offline' limit 4`)).rows;
await pool.end();
const port = 19051, base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', ['bridge.mjs', String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'ignore'] });
const uid = off[0].user_id;
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  const p0 = await (await fetch(`${base}/runtime-phase`)).json();
  const s0 = p0.friendBaseline.snapshot;
  console.log('target', off[0].display_name, 'inSnapshot', !!s0.friendsById[uid], 'kind', s0.presenceById[uid]?.view?.kind, 'counts', Object.keys(s0.friendsById).length);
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
  await page.waitForTimeout(5000);
  const snap = () => page.evaluate((n) => ({ counts: (document.body.innerText.match(/(在线|活跃中|离线)\s*\n?\s*\d+/g) || []), has: document.body.innerText.includes(n), len: document.body.innerText.length }), off[0].display_name);
  console.log('before', JSON.stringify(await snap()));
  await fetch(`${base}/debug/presence?userId=${uid}&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  for (let i = 0; i < 6; i++) { await sleep(2500); console.log(`t${i}`, JSON.stringify(await snap())); }
  await fetch(`${base}/debug/presence?userId=${uid}&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
