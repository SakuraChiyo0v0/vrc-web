// 第二阶段闸门：历史动态 + 好友位置按世界分组（+ 可选容器可达性）
// 用法: node scripts/check2.mjs [port] [containerBaseUrl]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19022);
const containerBase = process.argv[3] || '';
const prefix = (process.env.VRCX_PREFIX || '').replace(/\/+$/, '');
const base = `http://127.0.0.1:${port}${prefix}`;
const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 直接从 PG 取在线好友所在世界名，作为「世界分组」的期望值（不依赖被测页面自己的数据）
async function pgWorldNames() {
  const { Pool } = createRequire('/opt/data/astra-src/package.json')('pg');
  const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim(), max: 2 });
  try {
    const r = await pool.query(`select w.name from vrc.friend f join vrc.world w on w.id = split_part(f.location, ':', 1)
                                 where f.location like 'wrld_%' and coalesce(f.status,'') <> 'offline'`);
    return r.rows.map((x) => x.name).filter(Boolean);
  } finally { await pool.end(); }
}

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

let browser;
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await sleep(250); }

  // ---- 1) 历史动态：接口层 ----
  const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
  const feedRes = await invoke('app__feed_latest_query', { maxRows: 800 });
  const rows = feedRes?.result?.rows ?? [];
  if (rows.length < 10) fail(`历史动态只有 ${rows.length} 条（PG 历史事件未接上）`);
  else ok(`历史动态 ${rows.length} 条`);
  const types = [...new Set(rows.map((r) => r.type))];
  if (types.length < 2) fail(`动态类型只有 ${types.join(',')}（应含多类历史事件）`);
  else ok(`动态类型 ${types.join(',')}`);
  const oldest = rows.map((r) => Date.parse(r.created_at)).filter(Number.isFinite).sort((a, b) => a - b)[0] ?? Date.now();
  const ageH = (Date.now() - oldest) / 3.6e6;
  if (ageH < 1) fail(`最老事件才 ${ageH.toFixed(2)} 小时，不像是历史数据`);
  else ok(`最新页覆盖到 ${ageH.toFixed(1)} 小时前（历史数据）`);
  // 历史区间查询（UI 的时间轴/日期范围走这条）：取 20~15 天前的窗口，必须返回该窗口内的事件
  const day = 864e5;
  const rangeRes = await invoke('app__feed_search_query', { maxRows: 100, dateFrom: new Date(Date.now() - 20 * day).toISOString(), dateTo: new Date(Date.now() - 15 * day).toISOString() });
  const rangeRows = rangeRes?.result?.rows ?? [];
  const lo = Date.now() - 20 * day, hi = Date.now() - 15 * day;
  if (rangeRows.length < 10) fail(`20~15 天前的历史区间只返回 ${rangeRows.length} 条（日期范围查询没生效）`);
  else if (!rangeRows.every((r) => { const t = Date.parse(r.created_at); return t >= lo - 60e3 && t <= hi + 60e3; })) fail('历史区间查询返回了窗口外的事件');
  else ok(`历史区间 20~15 天前 ${rangeRows.length} 条，全部在窗口内`);
  const expectedWorlds = (await pgWorldNames()).filter((n) => rows.some((r) => r.worldName === n) || true);

  // ---- 2) 页面层：动态 + 世界分组 ----
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  let feedText = '';
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(1000);
    feedText = await page.evaluate(() => document.body.innerText);
    if (/位置变动|上线|下线|模型变动/.test(feedText) && feedText.length > 500) break;
  }
  const shownNames = [...new Set(rows.map((r) => r.displayName).filter(Boolean))].slice(0, 20);
  const hitNames = shownNames.filter((n) => feedText.includes(n));
  if (hitNames.length < 3) fail(`动态页只渲染出 ${hitNames.length} 个历史事件当事人（期望 ≥3）`);
  else ok(`动态页渲染历史事件当事人 ${hitNames.length} 个`);
  if (!/位置变动|上线|下线|模型变动/.test(feedText)) fail('动态页没有出现历史事件类型标签');
  else ok('动态页出现历史事件类型标签');
  await page.screenshot({ path: path.join(root, 'check2-feed.png') });

  errors.length = 0;
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(12000);
  await page.evaluate(() => document.querySelector('button[aria-label="世界视图"]')?.click());
  await page.waitForTimeout(5000);
  const worldText = await page.evaluate(() => document.body.innerText);
  const worldHits = [...new Set(expectedWorlds)].filter((n) => n.length > 2 && worldText.includes(n));
  if (worldHits.length < 3) fail(`世界视图只有 ${worldHits.length} 个世界名渲染出来（期望 ≥3）：${worldHits.slice(0, 3).join(' / ')}`);
  else ok(`世界视图分组 ${worldHits.length} 个世界：${worldHits.slice(0, 4).join(' / ')}`);
  if (/wrld_[0-9a-f]{8}-/.test(worldText)) fail('世界视图仍把 wrld_xxx 当标题显示（缺 worldName）');
  else ok('世界视图没有裸 wrld_ id');
  if (!/位于私人房间\s*\d+/.test(worldText)) fail('世界视图缺少「位于私人房间 N」分组');
  else ok(`私人房间分组：${(worldText.match(/位于私人房间\s*\d+/) || [])[0]}`);
  const hard = errors.filter((e) => !/ResizeObserver|Download the React DevTools/.test(e));
  if (hard.length) fail(`位置页报错 ${hard.length} 条：${hard.slice(0, 2).join(' | ')}`);
  await page.screenshot({ path: path.join(root, 'check2-worlds.png') });

  // ---- 3) 容器可达性（可选参数） ----
  if (containerBase) {
    const cBase = `${containerBase.replace(/\/+$/, '')}/`; // 必须带尾斜杠，避免 /vrcx 的 301 跳到 https
    const r = await fetch(cBase).catch((e) => ({ status: 0, err: e.message }));
    if (r.status !== 200) fail(`容器地址 ${cBase} 返回 ${r.status}`);
    else ok(`容器 http 200：${cBase}`);
    const html = await r.text();
    if (!/<div id="root">|VRCX/.test(html)) fail('容器返回的不是 VRCX-0 页面');
    if (!/src="\/vrcx\/shim\.js"/.test(html) && !/shim\.js/.test(html)) fail('容器页面没挂到 shim.js（前缀/静态资源不对）');
    else ok('容器页面引用到 /vrcx/shim.js');
    // 容器内必须有 PG 数据（挂载 secrets + 连库），不是空壳
    const cInvoke = (cmd, args) => fetch(`${cBase}invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((x) => x.json());
    const cFeed = await cInvoke('app__feed_latest_query', { maxRows: 50 });
    const cRows = cFeed?.result?.rows ?? [];
    if (cRows.length < 10) fail(`容器内 /invoke 只返回 ${cRows.length} 条动态（PG 没连上）`);
    else ok(`容器内 /invoke 动态 ${cRows.length} 条`);
    // 容器页面端到端：真在浏览器里打开，等动态渲染出来
    if (browser) {
      const cp = await browser.newPage({ viewport: { width: 1400, height: 950 } });
      const cErrs = [];
      cp.on('pageerror', (e) => cErrs.push(e.message.slice(0, 160)));
      await cp.goto(`${cBase}#/feed`, { waitUntil: 'domcontentloaded' });
      let cText = '';
      for (let i = 0; i < 45; i++) {
        await cp.waitForTimeout(1000);
        cText = await cp.evaluate(() => document.body.innerText);
        if (/位置变动|上线|下线|模型变动/.test(cText) && cText.length > 500) break;
      }
      if (!/位置变动|上线|下线|模型变动/.test(cText)) fail('容器页面没渲染出动态事件（端到端失败）');
      else ok('容器页面端到端渲染动态事件');
      const cHard = cErrs.filter((e) => !/ResizeObserver|Download the React DevTools/.test(e));
      if (cHard.length) fail(`容器页面报错 ${cHard.length} 条：${cHard.slice(0, 2).join(' | ')}`);
      await cp.screenshot({ path: path.join(root, 'check2-container.png') });
      await cp.close();
    }
  } else {
    console.log('SKIP 容器可达性（未给 containerBaseUrl 参数）');
  }
} catch (e) {
  fail(`执行异常：${e.message.slice(0, 200)}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
console.log(fails.length ? `VRCX0 STAGE2 CHECK FAILED (${fails.length})` : 'VRCX0 STAGE2 CHECK OK');
process.exit(fails.length ? 1 : 0);
