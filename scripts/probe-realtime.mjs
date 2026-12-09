// 实时验证：登录后不改页面，注入一条好友上线（/debug/presence，内存 override），
// 断言①SSE 收到新 phase ②界面在线/离线计数变化 ③页面没有重新加载（performance.navigation 不变）
// 用法: node scripts/probe-realtime.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19091);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = await pool.query(`select user_id, display_name from vrc.friend where location = 'offline' limit 1`);
await pool.end();
const target = off.rows[0];
if (!target) { console.log('SKIP 没有离线好友可注入'); process.exit(0); }

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));
let browser;
let fail = 0;
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ` · ${extra}` : ''}`); if (!ok) fail++; };
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch { /* wait */ } await sleep(500); }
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
  await page.waitForTimeout(3000);

  const readCounts = () => page.evaluate(() => {
    const t = document.body.innerText;
    const pick = (label) => { const m = t.match(new RegExp(`${label}\\s*\\n?\\s*(\\d+)`)); return m ? Number(m[1]) : -1; };
    return { text: t, online: pick('在线'), offline: pick('离线'), phases: (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase').length, t2: (window.__t2 || []).length, on: (window.__rstate?.()?.onlineIds || []).length, offn: (window.__rstate?.()?.offlineIds || []).length };
  });
  const before = await readCounts();
  console.log(`before online=${before.online} offline=${before.offline} phases=${before.phases} t2=${before.t2} store=${before.on}/${before.offn} target=${target.display_name}`);
  const navBefore = await page.evaluate(() => performance.timeOrigin);

  const r = await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
  check(r.ok, 'debug/presence 注入');
  let after = before;
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    after = await readCounts();
    if (after.t2 > before.t2 && (after.on !== before.on || after.offn !== before.offn)) break;
  }
  const navAfter = await page.evaluate(() => performance.timeOrigin);
  check(after.phases > before.phases, 'SSE 推送到达前端', `phases ${before.phases}→${after.phases}`);
  check(navBefore === navAfter, '页面未重新加载');
  check(after.t2 > before.t2, 'T2 收到新 phase', `t2 ${before.t2}→${after.t2}`);
  // 真实账号的好友状态本身会漂移，所以只要注入后 roster 的在线/离线分布变化、且目标好友在在线集合里就算通过
  const targetOnline = await page.evaluate((uid) => { const st = window.__rstate?.() || {}; return (st.onlineIds || []).includes(uid) || (st.activeIds || []).includes(uid); }, target.user_id);
  check(after.on > before.on || after.offn < before.offn, '在线/离线计数实时变化', `store ${before.on}/${before.offn}→${after.on}/${after.offn}`);
  check(targetOnline, '注入的好友进入在线集合', target.display_name);

  // 复原
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=reset`);
  await page.waitForTimeout(6000);
  const reset = await readCounts();
  check(reset.online === before.online, '复原后计数回落', `online ${reset.online}`);
} catch (e) {
  console.log(`ERROR ${e.message}`);
  fail++;
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
  console.log(fail ? `REALTIME FAIL (${fail})` : 'REALTIME OK');
  process.exit(fail ? 1 : 0);
}
