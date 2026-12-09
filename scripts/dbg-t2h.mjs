// 注入 presence 后打印 T2 记录的 guard 字段
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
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
  await page.waitForTimeout(5000);
  const n0 = await page.evaluate(() => (window.__t2 || []).length);
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
  await page.waitForTimeout(9000);
  const out = await page.evaluate((n0) => ({ added: (window.__t2 || []).slice(n0).map((r) => ({ rev: r.rev, fbr: r.fbr, runId: r.runId, g1: r.g1, g2: r.g2, d2: r.d2, logged: r.logged, phase: r.phase, sess: r.sess, u2: r.u2 })), total: window.__t2.length }), n0);
  console.log('ADDED', JSON.stringify(out.added, null, 0));
  console.log('counts', JSON.stringify(await page.evaluate(() => { const t = document.body.innerText; const pick = (l) => { const m = t.match(new RegExp(l + '\\s*\\n?\\s*(\\d+)')); return m ? Number(m[1]) : -1; }; return { online: pick('在线'), offline: pick('离线') }; })));
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
