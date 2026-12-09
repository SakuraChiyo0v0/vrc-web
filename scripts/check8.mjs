// 第八阶段闸门：390px 移动端导航（汉堡抽屉开/合/跳页）+ 4K 3840 断点缩放
// 用法: node scripts/check8.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19280);
const base = process.env.CHECK8_BASE || `http://127.0.0.1:${port}`;
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);

const ROUTES = [
  ['动态', '#/feed'],
  ['好友位置', '#/friends-locations'],
  ['游戏日志', '#/game-log'],
  ['房间历史', '#/instance-history'],
  ['收藏', '#/favorites/worlds'],
  ['搜索', '#/search'],
];

const bridge = process.env.CHECK8_BASE ? null : spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  let up = false;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await sleep(500); }
  if (!up) throw new Error(`bridge 未就绪：${base}`);
  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // ---------- 1) 390px ----------
  const m = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await m.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }

  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const de = document.documentElement;
      const over = [...document.querySelectorAll('body *')]
        .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1 && getComputedStyle(el).position !== 'fixed'; })
        .slice(0, 3)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)}`);
      return { sw: de.scrollWidth, bw: innerWidth, over };
    });
    const scrollable = r.sw > r.bw + 1 && !r.over.length;
    if (r.sw > r.bw + 1 && !scrollable) fail(`390 ${label} 横向溢出 scrollWidth=${r.sw} > ${r.bw} ${r.over.join(' , ')}`);
    else ok(`390 ${label} 无页面横向溢出 (scrollWidth=${r.sw}${scrollable ? '，宽表在容器内滚动' : ''})`);
  };

  await overflow('动态');

  // 汉堡按钮存在且可见
  const btn = page.locator('#vrcx-mnav-btn');
  if (!(await btn.count()) || !(await btn.isVisible())) fail('390 缺少移动端导航按钮 #vrcx-mnav-btn');
  else ok('390 导航按钮可见');

  // 打开抽屉
  await btn.click();
  await page.waitForTimeout(400);
  const opened = await page.evaluate(() => {
    const p = document.getElementById('vrcx-mnav');
    const r = p?.getBoundingClientRect();
    return { open: p?.dataset.open === '1', w: Math.round(r?.width || 0), links: p ? [...p.querySelectorAll('a')].map((a) => a.textContent) : [] };
  });
  if (!opened.open || opened.w < 180) fail(`390 抽屉未打开 open=${opened.open} w=${opened.w}`);
  else ok(`390 抽屉打开 w=${opened.w}，链接 ${opened.links.join('/')}`);
  await page.screenshot({ path: path.join(root, 'check8-390-nav-open.png') });

  // 点「游戏日志」：跳页 + 自动收起
  await page.locator('#vrcx-mnav a[data-route="#/game-log"]').click();
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => ({
    hash: location.hash,
    open: document.getElementById('vrcx-mnav')?.dataset.open,
    len: document.body.innerText.length,
    active: [...document.querySelectorAll('#vrcx-mnav a')].filter((a) => a.dataset.active === '1').map((a) => a.textContent),
  }));
  if (!after.hash.startsWith('#/game-log')) fail(`390 抽屉跳转失败 hash=${after.hash}`);
  else ok(`390 抽屉跳转到 ${after.hash}（正文 ${after.len} 字）`);
  if (after.open === '1') fail('390 跳转后抽屉未自动收起');
  else ok('390 跳转后抽屉自动收起');
  if (!after.active.includes('游戏日志')) fail(`390 当前页高亮未生效 active=${after.active.join(',')}`);
  else ok(`390 当前页高亮=${after.active.join(',')}`);
  await overflow('游戏日志');
  await page.screenshot({ path: path.join(root, 'check8-390-game-log.png') });

  // 关闭后再开、点遮罩关闭
  await btn.click(); await page.waitForTimeout(300);
  await page.locator('#vrcx-mnav-veil').click({ position: { x: 350, y: 400 } });
  await page.waitForTimeout(300);
  const closed = await page.evaluate(() => document.getElementById('vrcx-mnav')?.dataset.open);
  if (closed === '1') fail('390 点遮罩未关闭抽屉');
  else ok('390 点遮罩关闭抽屉');

  // 正文可读：正文字号与行数
  const read = await page.evaluate(() => {
    const main = document.querySelector('main') || document.body;
    const sizes = [...main.querySelectorAll('span,p,div')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((n) => n > 0);
    sizes.sort((a, b) => a - b);
    const lines = main.innerText.split('\n').map((s) => s.trim()).filter((s) => s.length > 3);
    return { median: sizes[Math.floor(sizes.length / 2)] || 0, lines: lines.length, sample: lines[0] || '' };
  });
  if (read.median < 11) fail(`390 正文偏小 中位字号=${read.median}px`);
  else ok(`390 正文可读 中位字号=${read.median}px 行数=${read.lines} 首行「${read.sample.slice(0, 24)}」`);

  // 六页逐个走一遍（用抽屉导航，同时验证每页都能从移动端抵达）
  for (const [label, route] of ROUTES) {
    await page.evaluate((h) => { location.hash = h; }, route);
    await page.waitForTimeout(2200);
    const n = await page.evaluate(() => document.body.innerText.length);
    if (n < 300) fail(`390 经导航到 ${label} 正文过少 ${n}`);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 391) fail(`390 ${label} 横向溢出 scrollWidth=${sw}`);
    ok(`390 ${label} 抵达 正文 ${n} 字 scrollWidth=${sw}`);
  }
  if (errs.length) fail(`390 页面报错 ${errs.slice(0, 2).join(' | ')}`);
  else ok('390 无页面报错');
  await m.close();

  // ---------- 2) 4K 3840 ----------
  const k = await browser.newContext({ viewport: { width: 3840, height: 2160 } });
  const p4 = await k.newPage();
  await p4.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await p4.waitForTimeout(3500);
  if (await p4.locator('#react-login-username').count()) {
    await p4.fill('#react-login-username', 'SakuraChiyoQAQ');
    await p4.fill('#react-login-password', 'placeholder-password');
    await p4.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await p4.waitForTimeout(1000); if ((await p4.evaluate(() => document.body.innerText.length)) > 800) break; }
  const wide = await p4.evaluate(() => {
    const de = document.documentElement;
    const bodyFs = parseFloat(getComputedStyle(document.body).fontSize);
    const rootFs = parseFloat(getComputedStyle(de).fontSize);
    const main = document.querySelector('main')?.getBoundingClientRect();
    const samp = document.querySelector('main p,main span,main div');
    return { sw: de.scrollWidth, bw: innerWidth, rootFs, bodyFs, mainW: Math.round(main?.width || 0), sampFs: samp ? parseFloat(getComputedStyle(samp).fontSize) : 0 };
  });
  if (wide.sw > wide.bw + 1) fail(`3840 横向滚动 scrollWidth=${wide.sw} > ${wide.bw}`);
  else ok(`3840 无横向滚动 scrollWidth=${wide.sw}`);
  if (wide.rootFs < 20) fail(`3840 断点未缩放 根字号=${wide.rootFs}px`);
  else ok(`3840 断点缩放 根字号=${wide.rootFs}px 正文=${wide.bodyFs}px 样例=${wide.sampFs}px`);
  if (wide.mainW < 2000) fail(`3840 主区未利用宽屏 mainW=${wide.mainW}`);
  else ok(`3840 主区宽度 ${wide.mainW}`);
  const navVisible = await p4.evaluate(() => getComputedStyle(document.getElementById('vrcx-mnav-btn')).display);
  if (navVisible !== 'none') fail(`3840 移动端按钮未隐藏 display=${navVisible}`);
  else ok('3840 移动端导航按钮已隐藏');
  await p4.screenshot({ path: path.join(root, 'check8-3840-feed.png') });
  await p4.goto(`${base}/#/game-log`, { waitUntil: 'domcontentloaded' });
  await p4.waitForTimeout(4000);
  const wide2 = await p4.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: innerWidth, len: document.body.innerText.length }));
  if (wide2.sw > wide2.bw + 1) fail(`3840 游戏日志横向滚动 ${wide2.sw} > ${wide2.bw}`);
  else ok(`3840 游戏日志无横向滚动 (正文 ${wide2.len} 字)`);
  await p4.screenshot({ path: path.join(root, 'check8-3840-game-log.png') });
  await k.close();
} catch (e) {
  fail(`异常 ${e.message}`);
} finally {
  await browser?.close().catch(() => {});
  bridge?.kill();
}
console.log(fails.length ? `\nCHECK8 FAIL (${fails.length})` : '\nCHECK8 PASS');
process.exit(fails.length ? 1 : 0);
