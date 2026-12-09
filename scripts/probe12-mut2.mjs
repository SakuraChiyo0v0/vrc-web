// 第十二阶段：DOM 变更溯源 v2 —— 加时间窗 + 记录上限（旧版无上限跑 400s 超时）
// 用法: node scripts/probe12-mut2.mjs '#/game-log,#/instance-history,#/friends'
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19461), base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const ROUTES = (process.env.ROUTES || '#/game-log,#/instance-history,#/friends').split(',');
console.log('probe2 start', ROUTES.join(' '), 'port', port);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflate = (snap, t) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < t) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(5, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 ? 'online' : 'offline' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const raw = (a, t, f) => { if (!Array.isArray(a) || !a.length) return null; const o = [...a]; let i = 0; while (o.length < t) { const c = JSON.parse(JSON.stringify(a[i % a.length])); f(c, i); o.push(c); i++; } return o; };
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch(); const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) inflate(snap, 1100);
    else if (cmd === 'app__game_log_sessions_query') { const o = raw(r, 260, (c, i) => { c.id = `${c.id}-p${i}`; c.created_at = new Date(Date.now() - i * 3600e3).toISOString(); c.events = (c.events || []).map((e, j) => ({ ...e, id: `${e.id ?? 'ev'}-p${i}-${j}`, created_at: new Date(Date.now() - i * 3600e3 - j * 60e3).toISOString() })); }); if (o) body.result = o; }
    else if (cmd === 'app__instance_history_query') { const o = raw(r, 1200, (c, i) => { c.created_at = new Date(Date.now() - i * 1800e3).toISOString(); c.time = i * 1800e3; }); if (o) body.result = o; }
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);

  for (const route of ROUTES) {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
    await sleep(6000);
    console.log('route ready', route);
    const res = await page.evaluate(async () => {
      const WIN = Number(window.__WIN || 1000), CAP = 2000;
      let sc = null;
      for (const e of document.querySelectorAll('div')) { const s = getComputedStyle(e); if (!/(auto|scroll)/.test(s.overflowY)) continue; const room = e.scrollHeight - e.clientHeight; if (room > 200 && (!sc || room > sc.scrollHeight - sc.clientHeight)) sc = e; }
      const host = sc || document.scrollingElement;
      const byTarget = new Map(), byAttr = new Map(), byClass = new Map();
      let recs = 0, added = 0, removed = 0, capped = false;
      const chain = (el) => { const out = []; let n = el, d = 0; while (n && n !== document.body && d < 6) { const c = n.classList && n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : ''; out.push(`${n.tagName ? n.tagName.toLowerCase() : String(n)}${c}`); n = n.parentElement; d++; } return out.join('<'); };
      const label = (el) => {
        if (!el || !el.tagName) return String(el);
        const cls = [...(el.classList || [])].slice(0, 3).join('.');
        return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}`;
      };
      const mo = new MutationObserver((list) => {
        for (const m of list) {
          if (recs > CAP) { capped = true; mo.disconnect(); continue; }
          recs++;
          if (m.type === 'attributes') {
            const k = label(m.target); byTarget.set(k, (byTarget.get(k) || 0) + 1);
            const a = m.attributeName || '?'; byAttr.set(a, (byAttr.get(a) || 0) + 1);
            if (a === 'class' || a === 'style') byClass.set(k + ' [' + a + ']', (byClass.get(k + ' [' + a + ']') || 0) + 1);
          } else { added += m.addedNodes.length; removed += m.removedNodes.length; }
        }
      });
      mo.observe(document.documentElement, { attributes: true, subtree: true, childList: true });
      const frames = []; const t0 = performance.now(); let y = 0;
      await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; host.scrollTop = y; if (now - t0 < WIN) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
      mo.disconnect();
      const top = (m, n = 10) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
      // 关键元素在滚动前后的样式状态
      const probeEls = [];
      for (const sel of ['header', '[data-sidebar-row]', 'table', 'tbody', 'main', '[class*=sticky]']) {
        const el = document.querySelector(sel); if (!el) continue;
        probeEls.push({ sel, chain: chain(el), cls: [...(el.classList || [])].join(' ') });
      }
      return {
        frames: frames.length, fps: Math.round(frames.length / (performance.now() - t0) * 1000),
        recs, capped, childList: { added, removed },
        topTargets: top(byTarget), attrNames: top(byAttr), topClassChurn: top(byClass, 12),
        attrTotal: [...byTarget.values()].reduce((a, b) => a + b, 0),
        probeEls,
      };
    });
    console.log(route, JSON.stringify(res, null, 1));
  }
} finally { if (browser) await browser.close(); bridge.kill(); }
