// 诊断 B：A/B 复现 —— 同一 payload 手动 emit vs SSE emit；小 phase vs 372KB
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19071);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = (await pool.query(`select user_id, display_name from vrc.friend where location='offline' limit 1`)).rows[0];
await pool.end();
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(2500);
  // 钩住 emit，记录最后一次 payload（截断，避免把 372KB 带进 node）
  await page.evaluate(() => {
    const orig = window.__emit;
    window.__lastPhase = null;
    window.__emit = (name, payload) => {
      if (name === 'authenticatedRuntimePhase') {
        try {
          const b = payload.friendBaseline?.snapshot;
          window.__lastPhase = {
            revision: payload.revision, friendBaselineRevision: payload.friendBaselineRevision,
            userId: payload.userId, authScopeGeneration: payload.authScopeGeneration,
            endpoint: payload.endpoint, websocket: payload.websocket, phase: payload.phase,
            updatedAt: payload.updatedAt,
            friends: payload.friends, favorites: payload.favorites, realtime: payload.realtime,
            profile: payload.profile, friendProfileLoad: payload.friendProfileLoad,
            mutualGraph: payload.mutualGraph, transport: payload.transport,
            friendBaseline: b ? { detail: payload.friendBaseline.detail, friendLogChanged: false, snapshot: { generation: b.generation, friendsById: {}, presenceById: {} } } : null,
            bytes: JSON.stringify(payload).length,
          };
        } catch (e) { window.__lastPhase = { err: String(e) }; }
      }
      return orig(name, payload);
    };
  });
  const t2len = () => page.evaluate(() => (window.__t2 || []).length);
  const inject = async (loc) => fetch(`${base}/debug/presence?userId=${encodeURIComponent(off.user_id)}&location=${encodeURIComponent(loc)}`);
  console.log('t2 before', await t2len());
  if (off) {
    await inject('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)');
    await sleep(9000);
    const lp = await page.evaluate(() => window.__lastPhase && { ...window.__lastPhase, bytes: window.__lastPhase.bytes });
    console.log('SSE payload meta', JSON.stringify(lp && { rev: lp.revision, bytes: lp.bytes, updatedAt: lp.updatedAt }));
    console.log('t2 after SSE', await t2len(), 'emitErrors', await page.evaluate(() => window.__emitErrors));
    // 手动 emit 同一形状（重建后的）payload
    const n1 = await t2len();
    await page.evaluate(() => { const p = JSON.parse(JSON.stringify(window.__lastPhase)); p.revision = 999; p.friendBaselineRevision = 999; p.updatedAt = new Date().toISOString(); window.__emit('authenticatedRuntimePhase', p); });
    await sleep(1500);
    console.log('t2 after manual emit', n1, '->', await t2len());
  }
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
