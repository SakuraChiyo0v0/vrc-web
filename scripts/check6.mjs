// 第六阶段闸门：四页真实内容（活动/关系图/我的模型/我的群组）+ 实时（PG 采集数据变化 → 页面计数 30s 内变）
// 用法: node scripts/check6.mjs
// 实时项不注入、不刷新：直接改 vrc.friend 里一条好友的 location（可回滚，前后快照一致），
// 看侧栏「在线 N」是否在 30 秒内自己变；再改回去验证回落。
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = (process.env.CHECK6_BASE || 'http://192.168.31.254:8793/vrcx').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const PG = process.env.CHECK6_PG || 'postgres';

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);
const sql = (s) => execFileSync('docker', ['exec', PG, 'psql', '-U', 'astra', '-d', 'postgres', '-tAc', s], { encoding: 'utf8' }).trim();

const onlineCount = (page) => page.evaluate(() => {
  const m = document.body.innerText.match(/在线\s*\n\s*(\d+)/);
  return m ? Number(m[1]) : null;
});

const waitCount = async (page, from, ms = 32000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const n = await onlineCount(page);
    if (n != null && n !== from) return { n, waited: ms - (end - Date.now()) };
    await page.waitForTimeout(1000);
  }
  return { n: await onlineCount(page), waited: ms };
};

let browser;
let restore = null;
try {
  let up = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/`)).ok) { up = true; break; } } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
  if (!up) throw new Error(`未就绪：${base}`);

  browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('[pageerror] ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('[console] ' + m.text().slice(0, 200)); });

  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => document.body.innerText.length) > 800) break; }
  await page.waitForTimeout(2000);

  // ── 四页真实内容 ──
  const pages = [
    { route: '#/activity', need: ['总时长', '小时'], forbid: ['还没有记录', '加载失败', '出了点问题'], minImgs: 1 },
    { route: '#/charts/mutual', need: ['好友'], forbid: ['加载失败', '出了点问题', 'Cannot destructure'], minSvg: 1 },
    { route: '#/my-avatars', need: ['点击穿戴'], forbid: ['还没有上传过模型', '出了点问题'], minImgs: 1 },
    { route: '#/tools/my-groups', need: ['个群组'], forbid: ['出了点问题', '加载失败'], minImgs: 1 },
  ];
  for (const p of pages) {
    errs.length = 0;
    await page.goto(`${base}/${p.route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);
    const st = await page.evaluate(() => {
      const t = document.body.innerText;
      const main = document.querySelector('main');
      return {
        text: t,
        imgs: [...document.querySelectorAll('main img')].filter((i) => i.naturalWidth > 0).length,
        svg: document.querySelectorAll('main svg').length,
        len: (main?.innerText || '').length,
      };
    });
    const miss = p.need.filter((s) => !st.text.includes(s));
    const bad = p.forbid.filter((s) => st.text.includes(s));
    if (miss.length) fail(`${p.route} 缺内容：${miss.join(' / ')}`);
    if (bad.length) fail(`${p.route} 出现错误文案：${bad.join(' / ')}`);
    if (p.minImgs && st.imgs < p.minImgs) fail(`${p.route} 图片 ${st.imgs} < ${p.minImgs}`);
    if (p.minSvg && st.svg < p.minSvg) fail(`${p.route} 图形 ${st.svg} < ${p.minSvg}`);
    if (errs.length) fail(`${p.route} 控制台错误：${errs.slice(0, 2).join(' | ')}`);
    if (!miss.length && !bad.length && !errs.length) ok(`${p.route} 内容真实（${st.len} 字 / ${st.imgs} 图 / ${st.svg} 图形）`);
  }

  // ── 实时：PG 变更推送到页面（不刷新）──
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const before = await onlineCount(page);
  if (before == null) fail('侧栏读不到「在线 N」计数');
  else {
    ok(`实时基线：在线 ${before}`);
    const row = sql(`select user_id || '|' || coalesce(location,'') || '|' || coalesce(status,'') || '|' || coalesce(updated_at::text,'')
                       from vrc.friend where location = 'offline' and display_name <> '' limit 1`);
    const [uid, loc, status, upd] = row.split('|');
    if (!uid) fail('没有可用的离线好友做实时测试');
    else {
      const world = sql(`select id from vrc.world where id like 'wrld_%' limit 1`);
      if (!world) fail('vrc.world 没有可用于测试的世界 id');
      else {
        restore = { uid, loc, status, upd };
        sql(`update vrc.friend set location = '${world}:12345~region(jp)', status = 'active', updated_at = now()
              where user_id = '${uid}'`);
        const upR = await waitCount(page, before);
        if (upR.n !== before && upR.n !== null) ok(`好友上线后 ${Math.round(upR.waited / 1000)}s 内在线数 ${before} → ${upR.n}（未刷新）`);
        else fail(`好友上线后 32s 内计数未变（仍 ${upR.n}）`);

        sql(`update vrc.friend set location = '${loc.replace(/'/g, "''")}', status = '${status.replace(/'/g, "''")}',
                     updated_at = coalesce('${upd}', now()) where user_id = '${uid}'`);
        const downR = await waitCount(page, upR.n);
        if (downR.n === before) ok(`好友下线后 ${Math.round(downR.waited / 1000)}s 内在线数回落到 ${downR.n}（未刷新）`);
        else fail(`恢复 location 后 32s 内计数未回落（${upR.n} → ${downR.n}，期望 ${before}）`);
      }
    }
  }
} catch (e) {
  fail(`异常 ${e.message}`);
} finally {
  if (restore) {
    try {
      sql(`update vrc.friend set location = '${restore.loc.replace(/'/g, "''")}',
                  status = '${restore.status.replace(/'/g, "''")}', updated_at = coalesce('${restore.upd}', now())
            where user_id = '${restore.uid}'`);
    } catch (e) { console.log('WARN 恢复好友状态失败：' + e.message); }
  }
  if (browser) {
    try {
      const pages = await browser.contexts()[0]?.pages();
      if (pages?.[0]) {
        for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(root, `check6-${i}.png`) }).catch(() => {});
      }
    } catch { /* ignore */ }
  }
  await browser?.close().catch(() => {});
  console.log(fails.length ? `\nCHECK6 FAIL (${fails.length})\n - ${fails.join('\n - ')}` : '\nCHECK6 OK 全绿');
  process.exit(fails.length ? 1 : 0);
}
