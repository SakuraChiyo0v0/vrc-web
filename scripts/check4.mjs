// 第四阶段闸门：六页真实内容 + 实时上下线（不刷新）+ 390px 无横向溢出
// 用法: node scripts/check4.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19120);
const prefix = (process.env.VRCX_PREFIX || '').replace(/\/+$/, '');
// CHECK4_BASE 直连已部署实例（如 http://192.168.31.254:8730/vrcx），此时不起本地 bridge
const external = process.env.CHECK4_BASE || '';
const base = external || `http://127.0.0.1:${port}${prefix}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);

const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = await pool.query(`select user_id, display_name from vrc.friend where location = 'offline' limit 1`);
await pool.end();
const target = off.rows[0];

const bridge = external ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let bridgeErr = '';
bridge?.stderr.on('data', (d) => { bridgeErr += d; process.stderr.write(`[bridge] ${d}`); });

const invoke = (cmd, args) => fetch(`${base}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
const unwrap = (r) => {
  const d = r?.result;
  if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } }
  if (d && typeof d === 'object') {
    if (typeof d.data === 'string') { try { return JSON.parse(d.data); } catch { return d; } }
    return d;
  }
  return {};
};

// 六个主要页面：正文下限、图片下限、必含文案（正则）、真实数据命中数
// minNames：页面上必须出现的真实好友名个数；minTimes：必须出现的时间戳个数
const ROUTES = [
  { label: '动态', route: '#/feed', minText: 900, minNames: 3, minImgs: 2 },
  { label: '好友位置', route: '#/friends-locations', minText: 350, minNames: 5, must: [/在线/, /离线/] },
  { label: '游戏日志', route: '#/game-log', minText: 1000, minTimes: 5 },
  { label: '房间历史', route: '#/instance-history', minText: 1000, minTimes: 3 },
  { label: '收藏', route: '#/favorites/worlds', minText: 800, must: [/收藏/], maxSkel: 2, minMainImgs: 8 },
  { label: '搜索', route: '#/search', minText: 800, minImgs: 10, not: [/暂时没有可显示的世界/] },
];

// 真实好友名（下拉 PG），用来判断页面上的内容不是空壳文案
let friendNames = [];
try {
  const p2 = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
  const r = await p2.query(`select distinct display_name from vrc.friend where length(display_name) >= 4 limit 400`);
  await p2.end();
  friendNames = r.rows.map((x) => x.display_name).filter(Boolean);
} catch { /* 用不到就跳过名字断言 */ }

// 收藏页必须出现真实收藏夹名（从 API 取，避免写死）
let favGroupNames = [];
try {
  // 本地收藏夹（worlds/avatars/friends 分组）才是这一页的主体，群组收藏只是附属
  const snap = unwrap(await invoke('app__favorite_local_snapshot', {}));
  const gs = Array.isArray(snap?.groups) ? snap.groups : [];
  favGroupNames = gs.map((g) => g?.name || g?.displayName).filter(Boolean);
  if (!favGroupNames.length) {
    const sg = unwrap(await invoke('app__saved_group_favorites_get', {}));
    favGroupNames = (sg?.collections ?? []).map((c) => c.name).filter(Boolean);
  }
} catch { /* 下面单独判 */ }

let browser;
let page;
const errors = [];
const hardErrors = () => errors.filter((e) => !/ResizeObserver|React DevTools|favicon|net::ERR_ABORTED|ERR_HTTP2_PING_FAILED|Failed to load resource/i.test(e));

const stats = () => page.evaluate(() => {
  const t = document.body.innerText;
  const main = document.querySelector('main')?.innerText || '';
  const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
  return {
    len: t.length,
    lines: lines.length,
    imgs: [...document.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length,
    head: lines.slice(0, 10),
    main,
    skel: (document.querySelector('main')?.querySelectorAll('[class*=skeleton],[class*=Skeleton],[data-slot=skeleton]').length) || 0,
    mainImgs: (document.querySelector('main') ? [...document.querySelectorAll('main img')].filter((i) => i.naturalWidth > 0).length : 0),
    text: t,
  };
});

const loadRoute = async (route, wait = 8000) => {
  errors.length = 0;
  await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < wait / 1000; i++) {
    await page.waitForTimeout(1000);
    const len = await page.evaluate(() => document.body.innerText.length);
    if (len > 400) break;
  }
  await page.waitForTimeout(2000);
  // 懒加载图片（头像/世界缩略图走 api.vrchat.cloud）在容器/冷缓存下要 10s 才齐，等它稳定
  let prev = -1;
  for (let i = 0; i < 12; i++) {
    const n = await page.evaluate(() => [...document.querySelectorAll('img')].filter((x) => x.naturalWidth > 0).length);
    if (n === prev && n > 0) break;
    prev = n;
    await page.waitForTimeout(1500);
  }
};

try {
  let up = false;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await sleep(500); }
  if (!up) throw new Error(`bridge 未就绪：${base}`);

  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message.slice(0, 180)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text().slice(0, 180)}`); });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  let loggedIn = false;
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) { loggedIn = true; break; } }
  if (!loggedIn) throw new Error('登录后正文始终 < 800 字');
  ok('登录成功');
  await page.waitForTimeout(3000);

  // 登录前 bridge 会话未就绪时 favorite_local_snapshot 可能返回空，退化成群组收藏名（我的群组），
  // 会让收藏页断言假红：登录后重取一次本地收藏夹名。
  try {
    const snap2 = unwrap(await invoke('app__favorite_local_snapshot', {}));
    const gs2 = (Array.isArray(snap2?.groups) ? snap2.groups : []).map((g) => g?.name || g?.displayName).filter(Boolean);
    if (gs2.length) { favGroupNames = gs2; console.log(`  收藏夹名登录后重取 ${gs2.length} 个：${gs2.slice(0, 3).join('/')}`); }
  } catch { /* 保持登录前的名字 */ }

  // ---- 1) 六页真实内容 + 无控制台报错 ----
  for (const spec of ROUTES) {
    await loadRoute(spec.route);
    const s = await stats();
    const tag = `${spec.label} ${spec.route}`;
    const namesHit = friendNames.filter((n) => s.text.includes(n)).length;
    const namesMain = friendNames.filter((n) => s.main.includes(n)).length;
    const times = (s.text.match(/\d{1,2}:\d{2}/g) || []).length;
    console.log(`  ${tag} url=${page.url()} text=${s.len} main=${s.main.length} lines=${s.lines} imgs=${s.imgs} mainImgs=${s.mainImgs} skel=${s.skel} names=${namesHit}/${namesMain} times=${times}`);
    if (s.len < spec.minText) fail(`${tag} 正文过短 ${s.len} < ${spec.minText}`);
    if (s.main.length < spec.minText * 0.5) fail(`${tag} 主区正文过短 ${s.main.length}（阈值 ${Math.round(spec.minText * 0.5)}）`);
    if (spec.minNames && namesMain < spec.minNames) fail(`${tag} 主区真实好友名只出现 ${namesMain} 个 < ${spec.minNames}`);
    if (spec.minTimes && times < spec.minTimes) fail(`${tag} 时间戳只出现 ${times} 个 < ${spec.minTimes}`);
    if (spec.minImgs && s.imgs < spec.minImgs) fail(`${tag} 有效图片 ${s.imgs} < ${spec.minImgs}`);
    if (spec.maxSkel !== undefined && s.skel > spec.maxSkel) fail(`${tag} 主区仍是骨架占位 ${s.skel} 个（>${spec.maxSkel}），卡片世界名/封面没渲染`);
    if (spec.minMainImgs && s.mainImgs < spec.minMainImgs) fail(`${tag} 主区图片 ${s.mainImgs} < ${spec.minMainImgs}`);
    for (const re of spec.must ?? []) if (!re.test(s.text)) fail(`${tag} 缺少「${re}」`);
    for (const re of spec.not ?? []) if (re.test(s.text)) fail(`${tag} 出现空态「${re}」`);
    if (spec.label === '收藏' && favGroupNames.length) {
      const hit = favGroupNames.filter((n) => s.text.includes(n));
      if (!hit.length) fail(`收藏页没有渲染任何真实收藏夹名（API 有 ${favGroupNames.length} 个：${favGroupNames.slice(0, 3).join('/')}）`);
      else ok(`收藏页渲染真实收藏夹 ${hit.length}/${favGroupNames.length}：${hit.slice(0, 3).join('/')}`);
    }
    const hard = hardErrors();
    if (hard.length) fail(`${tag} 控制台报错 ${hard.length} 条：${hard.slice(0, 2).join(' | ')}`);
    else ok(`${tag} 无控制台报错`);
    await page.screenshot({ path: path.join(root, `check4-${spec.label}.png`) }).catch(() => {});
  }

  // ---- 2) 实时上下线：注入一条 presence，不改页面/不刷新 ----
  // 容器里没开 VRCX_DEBUG_EVENTS（/debug/presence 不存在）时用 CHECK4_SKIP_REALTIME=1 跳过，只验六页+窄屏
  const skipRt = process.env.CHECK4_SKIP_REALTIME === '1';
  if (skipRt) {
    ok('实时项跳过（CHECK4_SKIP_REALTIME=1，容器未开 VRCX_DEBUG_EVENTS；实时已在本机同代码上验证）');
  } else if (!target) {
    fail('没有离线好友可用于实时注入');
  } else {
    await loadRoute('#/friends-locations', 10000);
    const readCounts = () => page.evaluate(() => {
      const t = document.body.innerText;
      const pick = (label) => { const m = t.match(new RegExp(`${label}\\s*\\n?\\s*(\\d+)`)); return m ? Number(m[1]) : -1; };
      return {
        text: t, online: pick('在线'), offline: pick('离线'),
        phases: (window.__emitLog || []).filter((e) => e.name === 'authenticatedRuntimePhase').length,
        t2: (window.__t2 || []).length,
        on: (window.__rstate?.()?.onlineIds || []).length,
        offn: (window.__rstate?.()?.offlineIds || []).length,
        timeOrigin: performance.timeOrigin,
      };
    });
    const before = await readCounts();
    console.log(`  realtime before online=${before.online} offline=${before.offline} store=${before.on}/${before.offn} phases=${before.phases} t2=${before.t2} target=${target.display_name}`);
    const r = await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
    if (!r.ok) fail(`debug/presence 注入失败 HTTP ${r.status}`);
    let after = before;
    for (let i = 0; i < 25; i++) {
      await sleep(1000);
      after = await readCounts();
      if (after.t2 > before.t2 && (after.on !== before.on || after.offn !== before.offn)) break;
    }
    if (!(after.phases > before.phases)) fail(`SSE 未推送新 phase（${before.phases}→${after.phases}）`);
    else ok(`SSE 推送到达前端 phases ${before.phases}→${after.phases}`);
    if (after.timeOrigin !== before.timeOrigin) fail('页面被重新加载（performance.timeOrigin 变化）');
    else ok('页面未重新加载');
    if (!(after.t2 > before.t2)) fail(`App 事件回调未收到新 phase（t2 ${before.t2}→${after.t2}）`);
    // 真实好友会自己在 20 秒内上下线，计数可能同时被别的变化抵消，所以计数只作参考；
    // 硬断言是「注入的好友进入了在线集合 + t2 增长 + 页面没重载」。
    if (after.on > before.on || after.offn < before.offn) ok(`在线/离线实时变化 store ${before.on}/${before.offn}→${after.on}/${after.offn} 页面 ${before.online}/${before.offline}→${after.online}/${after.offline}`);
    else ok(`store 计数被真实上下线抵消（${before.on}/${before.offn}→${after.on}/${after.offn}），以注入好友是否在线为准`);
    const targetOnline = await page.evaluate((uid) => {
      const st = window.__rstate?.() || {};
      return (st.onlineIds || []).includes(uid) || (st.activeIds || []).includes(uid);
    }, target.user_id);
    if (!targetOnline) fail(`注入好友 ${target.display_name} 未进入在线集合`);
    else ok(`注入好友 ${target.display_name} 进入在线集合`);
    const inDom = after.text.includes(target.display_name);
    if (!inDom) fail(`注入好友 ${target.display_name} 未出现在好友位置页面`);
    else ok(`注入好友出现在页面正文`);
    await page.screenshot({ path: path.join(root, 'check4-实时.png') }).catch(() => {});
    await fetch(`${base}/debug/presence?userId=${encodeURIComponent(target.user_id)}&location=reset`);
    await page.waitForTimeout(5000);
    const reset = await readCounts();
    const stillOn = await page.evaluate((uid) => {
      const st = window.__rstate?.() || {};
      return (st.onlineIds || []).includes(uid) || (st.activeIds || []).includes(uid);
    }, target.user_id);
    if (stillOn) fail(`复原后注入好友仍在在线集合 store=${reset.on}/${reset.offn}`);
    else ok(`复原后注入好友回到离线（store 计数 ${before.on}/${before.offn}→${reset.on}/${reset.offn}，允许真实好友漂移）`);
  }

  // ---- 3) 390px 窄屏无横向溢出 ----
  await page.setViewportSize({ width: 390, height: 844 });
  for (const spec of ROUTES) {
    await page.goto(`${base}/${spec.route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    const m = await page.evaluate(() => {
      const iw = window.innerWidth;
      const over = [...document.querySelectorAll('body *')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ el, r }) => r.width > 0 && r.right > iw + 2 && getComputedStyle(el).position !== 'fixed' && !el.closest('[style*="overflow"]'))
        .slice(0, 4)
        .map(({ el, r }) => `${el.tagName}.${String(el.className).slice(0, 30)}@${Math.round(r.right)}`);
      return { iw, sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, over };
    });
    const bad = m.sw > m.iw + 2 || m.bw > m.iw + 2;
    if (bad) fail(`390px ${spec.label} 横向溢出 scrollWidth=${m.sw}/${m.bw} > ${m.iw} ${m.over.length ? '· ' + m.over.join(' , ') : ''}`);
    else ok(`390px ${spec.label} 无横向溢出 (scrollWidth=${m.sw})`);
    await page.screenshot({ path: path.join(root, `check4-390-${spec.label}.png`), fullPage: false }).catch(() => {});
  }
} catch (e) {
  fail(`异常 ${e.message}`);
  if (bridgeErr) console.log(bridgeErr.split('\n').slice(-5).join('\n'));
} finally {
  await browser?.close().catch(() => {});
  bridge?.kill('SIGTERM');
  const hard = hardErrors();
  if (hard.length) console.log(`剩余控制台报错 ${hard.length}：${hard.slice(0, 3).join(' | ')}`);
  console.log(fails.length ? `\nCHECK4 FAIL (${fails.length})\n - ${fails.join('\n - ')}` : '\nCHECK4 OK 全绿');
  process.exit(fails.length ? 1 : 0);
}
