// 第十二阶段：好友列表分页探针 —— 找到每页行数控件与最大页容量
// 用法: node scripts/probe12-friendpage.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 19455, base = `http://127.0.0.1:${port}/vrcx`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inflate = (snap, t) => { const src = Object.values(snap.friendsById || {}); if (!src.length) return 0; let i = 0; while (Object.keys(snap.friendsById).length < t) { const s = src[i % src.length]; const id = `usr_perf${String(i).padStart(5, '0')}`; snap.friendsById[id] = { ...s, id, displayName: `${s.displayName}·${i}`, $presence: { ...(s.$presence || {}), state: i % 3 ? 'online' : 'offline' } }; snap.presenceById[id] = { rev: 1, view: snap.friendsById[id].$presence }; i++; } return i; };
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_PREFIX: '/vrcx' }, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { } await sleep(400); }
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const n = { added: 0 };
  await page.route('**/invoke', async (route) => {
    const resp = await route.fetch(); const body = await resp.json();
    const cmd = JSON.parse(route.request().postData() || '{}').cmd; const r = body.result;
    const snap = r?.authenticatedRuntimePhase?.friendBaseline?.snapshot ?? r?.friendBaseline?.snapshot ?? r?.backendRuntime?.friendBaseline?.snapshot;
    if (cmd === 'app__backend_runtime_combined_snapshot_get' && snap) n.added = inflate(snap, 1100) || n.added;
    await route.fulfill({ response: resp, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (await page.locator('#react-login-username').count()) { await page.fill('#react-login-username', 'SakuraChiyoQAQ'); await page.fill('#react-login-password', 'placeholder-password'); await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click(); }
  for (let i = 0; i < 45; i++) { await sleep(1000); if (await page.locator('#vrcx-mnav-btn, nav a[href="#/feed"]').count()) break; }
  await sleep(1500);
  console.log('inflated', n.added);
  for (const route of ['#/friends', '#/social/friend-list']) {
    await page.goto(base + '/' + route, { waitUntil: 'domcontentloaded' });
    await sleep(5000);
    const info = await page.evaluate(() => {
      const out = { hash: location.hash, selects: [], buttons: [], text: '' };
      for (const s of document.querySelectorAll('select')) out.selects.push({ options: [...s.options].map((o) => o.value + '|' + o.textContent.trim()) });
      const btns = [...document.querySelectorAll('button,[role="button"],[role="combobox"]')].map((b) => b.textContent.trim()).filter(Boolean);
      out.buttons = btns.slice(0, 60);
      const body = document.body.innerText;
      const m = body.match(/显示\s*\d+\s*\/\s*\d+\s*位好友|每页[^\n]{0,20}/g);
      out.text = m ? m.join(' / ') : body.slice(0, 200);
      const sc = [...document.querySelectorAll('div')].find((e) => e.scrollHeight - e.clientHeight > 200 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      out.scrollHeight = sc ? sc.scrollHeight : 0;
      out.rows = sc ? sc.querySelectorAll('[data-sidebar-row],[role="row"],tbody tr,li').length : 0;
      return out;
    });
    console.log(route, JSON.stringify(info));
    // 展开「20▼」每页行数控件，列出可选项并点最大值
    const pageBtn = page.getByRole('button', { name: /^\s*\d+\s*[▼▾]?\s*$/ }).first();
    if (await pageBtn.count()) {
      await pageBtn.click();
      await sleep(600);
      const opts = await page.evaluate(() => [...document.querySelectorAll('[role="option"],[role="menuitem"],li[data-value],div[data-radix-collection-item]')].map((o) => o.textContent.trim()).filter(Boolean).slice(0, 30));
      console.log('  pageSizeOptions', JSON.stringify(opts));
      const max = opts.map((t) => parseInt(t, 10)).filter((x) => !isNaN(x)).sort((a, b) => b - a)[0];
      if (max) {
        await page.getByText(String(max), { exact: true }).click();
        await sleep(2500);
        const after = await page.evaluate(() => {
          const t = document.body.innerText.match(/显示\s*(\d+)\s*\/\s*(\d+)/);
          const trs = document.querySelectorAll('tbody tr').length;
          const sc = [...document.querySelectorAll('div')].map((e) => ({ e, room: e.scrollHeight - e.clientHeight })).filter((x) => x.room > 200 && /(auto|scroll)/.test(getComputedStyle(x.e).overflowY)).sort((a, b) => b.room - a.room)[0];
          return { shown: t ? t[0] : null, tbodyRows: trs, scrollRoom: sc ? sc.room : 0, scrollHeight: sc ? sc.e.scrollHeight : 0 };
        });
        console.log('  afterMaxPage', JSON.stringify(after));
      }
    }
  }
} finally { if (browser) await browser.close(); bridge.kill(); }
