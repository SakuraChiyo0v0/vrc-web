// 第九阶段闸门：390px 六页 / 4K 断点 / 资料卡五层装饰（头像框·封面·特效·名片·纹理）
// 用法: node scripts/check9.mjs [好友名]   环境: BASE=/vrcx 部署地址, 默认本机 bridge
// 装饰层来自上游 UserDialogContent：iconFrame(头像框) / banner(封面) / profileEffect(特效) /
// nameplate(名片) / background texture(纹理)。每层截图存 check9-<层>.png，像素统计交给 verify-deco9.py。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 19310);
const base = (process.env.BASE || `http://127.0.0.1:${port}/vrcx`).replace(/\/+$/, '');
const who = process.argv[2] || 'AL--1S';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);
const ROUTES = [
  ['动态', '#/feed'], ['好友位置', '#/friends-locations'], ['游戏日志', '#/game-log'],
  ['房间历史', '#/instance-history'], ['收藏', '#/favorites/worlds'], ['搜索', '#/search'],
];

const bridge = process.env.BASE ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
const login = async (page) => {
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  // 390px 下登录页正文本来就短（<800 字），用「导航/好友字样出现」判登录成功
  for (let i = 0; i < 45; i++) {
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => {
      const t = document.body.innerText || '';
      return { hamburger: !!document.getElementById('vrcx-mnav-btn'), login: !!document.getElementById('react-login-username'), text: t.length, hasFriend: t.includes('好友') };
    });
    if (st.hamburger && st.hasFriend && !st.login) return true;
  }
  return false;
};

try {
  let up = false;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
  if (!up) throw new Error(`bridge 未就绪：${base}`);
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // ---------- 1) 390px 六页：无横向溢出 + 抽屉开合 + 正文可读 ----------
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mctx.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message.slice(0, 160)));
  if (!(await login(mp))) fail('390 登录后正文不足');
  const btn = mp.locator('#vrcx-mnav-btn');
  if (!(await btn.count()) || !(await btn.isVisible())) fail('390 导航按钮不可见');
  else {
    await btn.click(); await mp.waitForTimeout(350);
    const st = await mp.evaluate(() => ({ open: document.getElementById('vrcx-mnav')?.dataset.open, n: document.querySelectorAll('#vrcx-mnav a').length }));
    if (st.open !== '1' || st.n < 6) fail(`390 抽屉打开失败 open=${st.open} links=${st.n}`);
    else ok(`390 抽屉打开 ${st.n} 个入口`);
    await mp.locator('#vrcx-mnav a[data-route="#/search"]').click(); await mp.waitForTimeout(2000);
    const st2 = await mp.evaluate(() => ({ h: location.hash, open: document.getElementById('vrcx-mnav')?.dataset.open }));
    if (!st2.h.startsWith('#/search') || st2.open === '1') fail(`390 抽屉跳转/收起失败 ${JSON.stringify(st2)}`);
    else ok('390 抽屉跳转搜索页并自动收起');
  }
  for (const [label, route] of ROUTES) {
    // 用 goto 走完整路由：只改 location.hash 在原版 hash-router 下会白屏（正文 1 字）
    await mp.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
    await mp.waitForTimeout(2500);
    const r = await mp.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const sz = [...main.querySelectorAll('span,p,div')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((n) => n > 0).sort((a, b) => a - b);
      return { sw: document.documentElement.scrollWidth, len: document.body.innerText.length, fs: sz[Math.floor(sz.length / 2)] || 0 };
    });
    if (r.sw > 391) fail(`390 ${label} 横向溢出 ${r.sw}`);
    if (r.len < 300) fail(`390 ${label} 正文过少 ${r.len}`);
    if (r.fs < 11) fail(`390 ${label} 正文字号 ${r.fs}px 偏小`);
    ok(`390 ${label} scrollWidth=${r.sw} 正文=${r.len} 字 中位字号=${r.fs}px`);
    await mp.screenshot({ path: path.join(root, `check9-390-${label}.png`) });
  }
  if (merr.length) fail(`390 页面报错 ${merr.slice(0, 2).join(' | ')}`); else ok('390 无页面报错');
  await mctx.close();

  // ---------- 2) 4K 3840：断点缩放 + 无横向滚动 ----------
  const kctx = await browser.newContext({ viewport: { width: 3840, height: 2160 } });
  const kp = await kctx.newPage();
  if (!(await login(kp))) fail('3840 登录后正文不足');
  for (const [label, route] of ROUTES) {
    await kp.evaluate((h) => { location.hash = h; }, route);
    await kp.waitForTimeout(2200);
    const r = await kp.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      rootFs: parseFloat(getComputedStyle(document.documentElement).fontSize),
      mainW: Math.round(document.querySelector('main')?.getBoundingClientRect().width || 0),
      len: document.body.innerText.length,
    }));
    if (r.sw > 3841) fail(`3840 ${label} 横向滚动 ${r.sw}`);
    if (r.rootFs < 20) fail(`3840 ${label} 未按断点缩放 根字号=${r.rootFs}px`);
    ok(`3840 ${label} 根字号=${r.rootFs}px 主区=${r.mainW} 正文=${r.len} 字 scrollWidth=${r.sw}`);
    await kp.screenshot({ path: path.join(root, `check9-3840-${label}.png`) });
  }
  const navHidden = await kp.evaluate(() => getComputedStyle(document.getElementById('vrcx-mnav-btn')).display);
  if (navHidden !== 'none') fail(`3840 移动端按钮未隐藏 ${navHidden}`); else ok('3840 移动端导航按钮隐藏');
  await kctx.close();

  // ---------- 3) 资料卡五层装饰 ----------
  const dctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const dp = await dctx.newPage();
  if (!(await login(dp))) throw new Error('资料卡会话未登录');
  await dp.evaluate(() => { location.hash = '#/friends-locations'; });
  await dp.waitForTimeout(5000);
  const box = dp.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
  if (await box.count()) { await box.click(); await box.fill(who); await dp.waitForTimeout(2500); }
  const clicked = await dp.evaluate((n) => {
    const els = [...document.querySelectorAll('button,a,[role=button],[data-slot]')].filter((e) => (e.innerText || '').includes(n) && (e.innerText || '').length < 120);
    els.sort((a, b) => a.innerText.length - b.innerText.length);
    els[0]?.click();
    return els.length;
  }, who);
  if (!clicked) fail(`找不到好友「${who}」可点行`);
  await dp.waitForTimeout(12000);
  const dlg = dp.locator('[role=dialog]').first();
  if (!(await dlg.count())) throw new Error('资料卡弹窗未打开');

  // 每层按渲染尺寸定位（上游 UserDialogContent 的固定尺寸：框 88 方、特效整卡、名片 5:1、封面图）
  const measure = () => dp.evaluate(() => {
    const assets = [...document.querySelectorAll('[data-profile-decoration-asset="fallback"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), nw: el.naturalWidth, src: (el.currentSrc || el.src || '').slice(-40) };
    });
    const d = document.querySelector('[role=dialog]');
    const banner = d ? [...d.querySelectorAll('img')].map((i) => { const r = i.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), nw: i.naturalWidth, top: Math.round(r.top) }; }).filter((i) => !i.src?.includes('data:') && i.w >= 150 && i.h >= 100) : [];
    const card = d ? [...d.querySelectorAll('*')].map((e) => getComputedStyle(e).backgroundImage).find((b) => b && b.includes('url(')) || '' : '';
    const plate = d ? [...d.querySelectorAll('*')].map((e) => ({ bi: getComputedStyle(e).backgroundImage, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })).find((x) => x.bi.includes('linear-gradient') && x.w > 100 && x.h < 60) : null;
    return { assets, banner, cardBg: card.slice(0, 160), plateGradient: plate ? plate.bi.slice(0, 120) : '', dialogText: (d?.innerText || '').slice(0, 120) };
  });
  const layers = {};
  const pick = (pred) => measure().then((s) => s.assets.filter(pred));
  layers.frame = await pick((a) => a.w >= 60 && a.w <= 120 && Math.abs(a.w - a.h) <= 8);
  layers.effect = await pick((a) => a.w >= 200 && a.h >= 250);
  layers.nameplate = await pick((a) => a.w >= 150 && a.h <= 60);
  const meas = await measure();
  layers.banner = meas.banner;
  layers.texture = meas.cardBg.includes('url(') ? [meas.cardBg] : [];

  for (const [k, label] of [['frame', '头像框'], ['banner', '封面'], ['effect', '特效'], ['nameplate', '名片'], ['texture', '纹理']]) {
    const v = layers[k];
    if (!v.length) { fail(`资料卡缺少「${label}」层`); continue; }
    ok(`资料卡「${label}」层 ${v.length} 个 -> ${JSON.stringify(v[0])}`);
  }
  if (layers.nameplate.length) ok(`名片渐变 ${meas.plateGradient.slice(0, 80)}`);

  // 逐层截图作为像素证据：给命中的层临时打 data-deco-probe，再用元素截图（自动滚动到可视区）
  const tagged = await dp.evaluate(() => {
    for (const el of document.querySelectorAll('[data-deco-probe]')) el.removeAttribute('data-deco-probe');
    const d = document.querySelector('[role=dialog]').getBoundingClientRect();
    const inside = (r) => r.x < d.x + d.width && r.x + r.width > d.x && r.y < d.y + d.height && r.y + r.height > d.y;
    const pick = (pred, tag) => {
      const el = [...document.querySelectorAll('[data-profile-decoration-asset="fallback"]')]
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .find(({ e, r }) => inside(r) && pred(r));
      if (el) { el.e.setAttribute('data-deco-probe', tag); return true; }
      return false;
    };
    const tags = {
      frame: pick((r) => r.width >= 60 && r.width <= 120 && Math.abs(r.width - r.height) <= 8, 'frame'),
      effect: pick((r) => r.width >= 200 && r.height >= 250, 'effect'),
      nameplate: pick((r) => r.width >= 150 && r.height <= 60, 'nameplate'),
    };
    // 封面：弹窗里 nw 在 300~800 的中等图（nw552）；避免误取 1024 宽的特效层
    const banners = [...document.querySelectorAll('[role=dialog] img')]
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ e, r }) => r.width >= 150 && r.height >= 100 && e.naturalWidth >= 300 && e.naturalWidth <= 800)
      .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
    if (banners[0]) { banners[0].e.setAttribute('data-deco-probe', 'banner'); tags.banner = true; } else tags.banner = false;
    // 纹理：带 url() 背景的卡片容器
    const tex = [...document.querySelectorAll('[role=dialog] *')]
      .find((e) => (getComputedStyle(e).backgroundImage || '').includes('url('));
    if (tex) { tex.setAttribute('data-deco-probe', 'texture'); tags.texture = true; } else tags.texture = false;
    return tags;
  });
  const got = {};
  for (const k of ['frame', 'banner', 'effect', 'nameplate', 'texture']) {
    if (!tagged[k]) { got[k] = false; continue; }
    got[k] = await dp.locator(`[data-deco-probe="${k}"]`).first()
      .screenshot({ path: path.join(root, `check9-${k}.png`) }).then(() => true).catch(() => false);
  }
  for (const [k, v] of Object.entries(got)) { if (!v) fail(`资料卡「${k}」层截图失败`); }
  // 逐层遮掉再截整卡：两层截图若有像素差，才证明该层真的画到了屏幕上（避免「元素存在但不可见」）
  // 装饰图（火焰头像框/特效）是动画图（webp/apng），CSS 暂停拦不住，同态连拍也会抖上万个像素。
  // 把弹窗里每张图的当前帧画进同尺寸 canvas 冻结画面，再测遮层差异，差异才只可能来自被遮的层。
  const frozen = await dp.evaluate(() => {
    let n = 0;
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const el of [...document.querySelectorAll('[role=dialog] img')]) {
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) continue;
      try {
        const c = document.createElement('canvas');
        c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
        c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
        c.className = el.className;
        c.style.cssText = el.style.cssText;
        for (const a of ['data-deco-probe', 'data-profile-decoration-asset']) {
          const v = el.getAttribute(a); if (v) c.setAttribute(a, v);
        }
        el.replaceWith(c); n++;
      } catch { /* 加载中/不可绘制则跳过 */ }
    }
    return n;
  });
  console.log(`  装饰图冻结到当前帧: ${frozen} 个 canvas`);
  // 冻结动画/过渡 + 等图片解码，否则两次同态截图本身就会有上万像素抖动，
  // 遮层对比就变成噪声测量（上一版 300 像素阈值就是这么被噪声骗过的）。
  await dp.addStyleTag({ content: '*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}' });
  await dp.evaluate(async () => { await Promise.all([...document.images].map((i) => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()))); });
  await dp.waitForTimeout(600);
  await dlg.screenshot({ path: path.join(root, 'check9-card-on.png') }).catch(() => {});
  await dlg.screenshot({ path: path.join(root, 'check9-card-on1.png') }).catch(() => {});
  await dp.waitForTimeout(400);
  await dlg.screenshot({ path: path.join(root, 'check9-card-on2.png') }).catch(() => {});
  // 每层在弹窗内的相对矩形，供像素校验判断「变化是否落在该层区域内」
  const rects = await dp.evaluate(() => {
    const d = document.querySelector('[role=dialog]').getBoundingClientRect();
    const out = {};
    for (const el of document.querySelectorAll('[data-deco-probe]')) {
      const r = el.getBoundingClientRect();
      out[el.dataset.decoProbe] = { x: Math.round(r.x - d.x), y: Math.round(r.y - d.y), w: Math.round(r.width), h: Math.round(r.height) };
    }
    return out;
  });
  fs.writeFileSync(path.join(root, 'check9-deco-rects.json'), JSON.stringify(rects, null, 1));
  for (const k of ['frame', 'banner', 'effect', 'nameplate', 'texture']) {
    if (!tagged[k]) continue;
    await dp.evaluate((tag) => {
      const el = document.querySelector(`[data-deco-probe="${tag}"]`);
      if (!el) return;
      if (tag === 'texture') { el.dataset.decoBgKeep = el.style.backgroundImage; el.style.backgroundImage = 'none'; }
      else { el.dataset.decoVisKeep = el.style.visibility; el.style.visibility = 'hidden'; }
    }, k);
    await dp.waitForTimeout(400);
    await dlg.screenshot({ path: path.join(root, `check9-card-off-${k}.png`) }).catch(() => {});
    await dp.evaluate((tag) => {
      const el = document.querySelector(`[data-deco-probe="${tag}"]`);
      if (!el) return;
      if (tag === 'texture') { el.style.backgroundImage = el.dataset.decoBgKeep || ''; }
      else { el.style.visibility = el.dataset.decoVisKeep || ''; }
    }, k);
    await dp.waitForTimeout(400);
  }
  await dlg.screenshot({ path: path.join(root, 'check9-dialog.png') }).catch(() => {});
  await dp.screenshot({ path: path.join(root, 'check9-dialog-full.png') });
  console.log(`  五层截图: ${Object.entries(got).map(([k, v]) => `${k}=${v ? 'check9-' + k + '.png' : '无'}`).join(' ')}`);
  await dctx.close();
} catch (e) {
  fail(`异常 ${e.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge?.kill();
}
console.log(fails.length ? `\nCHECK9 FAIL (${fails.length})\n - ${fails.join('\n - ')}` : '\nCHECK9 PASS');
process.exit(fails.length ? 1 : 0);
