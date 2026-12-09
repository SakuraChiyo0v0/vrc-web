// 第三阶段闸门：好友资料卡装饰（头像框+名片，img 解码成功）+ 自己主页（昵称/头像/简介）+ 桌面端入口隐藏
// 用法: node scripts/check3.mjs [port] [containerBaseUrl]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19023);
const containerBase = process.argv[3] || '';
const prefix = (process.env.VRCX_PREFIX || '').replace(/\/+$/, '');
const base = `http://127.0.0.1:${port}${prefix}`;
const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m) => console.log(`OK   ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

const invoke = (b, cmd, args) => fetch(`${b}/invoke`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).then((r) => r.json());
// result 有两种形态：{status,data}（API 透传）或直接是对象（auth_current_user_get 等），都要能取
const unwrap = (r) => {
  const d = r?.result;
  if (typeof d === 'string') { try { return JSON.parse(d); } catch { return {}; } }
  if (d && typeof d === 'object') {
    if (typeof d.data === 'string') { try { return JSON.parse(d.data); } catch { return d; } }
    return d;
  }
  return {};
};
const fileId = (url) => (String(url).match(/(file_[\w-]+)/) || [])[1] || '';

let browser;
try {
  let up = false;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) { up = true; break; } } catch { /* wait */ } await sleep(500); }
  if (!up) throw new Error(`bridge 未就绪：${base}`);
  const me = unwrap(await invoke(base, 'app__vrchat_auth_current_user_get', {}));
  if (!me?.id) throw new Error('没有当前用户（会话失效）');

  // ---- 1) 选一个真的戴着头像框+名片的好友，并取到两个模板的图片 file id ----
  const rows = (await invoke(base, 'app__feed_latest_query', { maxRows: 1 })) && null;
  const snap = (await invoke(base, 'app__backend_runtime_combined_snapshot_get', {}))?.result;
  const friends = Object.values(snap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
  if (friends.length < 10) fail(`好友基线只有 ${friends.length} 个`);
  const withDeco = friends.filter((f) => f.iconFrame && f.nameplateEffect);
  const isOnline = (f) => (f.$presence?.kind ?? 'offline') !== 'offline';
  const cand = withDeco.find(isOnline) ?? withDeco[0] ?? friends.find((f) => f.iconFrame) ?? null;
  if (!cand) throw new Error('没有任何好友带 iconFrame/nameplateEffect（装饰字段没接上）');
  ok(`带装饰的好友 ${withDeco.length}/${friends.length}，选中 ${cand.displayName}`);
  const frameT = unwrap(await invoke(base, 'app__vrchat_media_inventory_template_get', { input: { inventoryTemplateId: cand.iconFrame } }));
  const plateT = unwrap(await invoke(base, 'app__vrchat_media_inventory_template_get', { input: { inventoryTemplateId: cand.nameplateEffect } }));
  // UI 渲染的是模板 metadata.assets（mainAnimation / base），不是 imageUrl 缩略图
  const decoIds = (t) => (Array.isArray(t?.metadata?.assets) ? t.metadata.assets : []).map((a) => fileId(a?.url || a?.fileId || '')).filter(Boolean);
  const frameFiles = decoIds(frameT);
  const plateFiles = decoIds(plateT);
  const frameFile = frameFiles[0] || '';
  const plateFile = plateFiles[0] || '';
  if (!frameFiles.length) fail(`头像框模板 ${cand.iconFrame} 没有可渲染的 asset（${frameT?.id ?? 'no template'}）`);
  else ok(`头像框模板 ${cand.iconFrame} → ${frameFiles.join(',')}`);
  if (!plateFiles.length) fail(`名片模板 ${cand.nameplateEffect} 没有可渲染的 asset`);
  else ok(`名片模板 ${cand.nameplateEffect} → ${plateFiles.join(',')}`);

  // ---- 2) 页面层：打开该好友的资料弹窗，两件装饰都要真的解码出来 ----
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  // bridge 冷启动首个页面常渲染空白，先 warm-up 到有正文再进目标路由
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 200) break; }
  await page.goto(`${base}/#/friends-locations`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  // 用页面搜索框确定性筛出目标好友，避免点错人（截图上出现过 Lemilca 的假绿）
  let opened = false;
  for (let i = 0; i < 20 && !opened; i++) {
    await page.waitForTimeout(1000);
    const box = page.locator('input[placeholder*="earch"], input[placeholder*="筛选"], input[placeholder*="搜索"]').first();
    if (await box.count()) {
      await box.click({ timeout: 3000 }).catch(() => {});
      await box.fill(cand.displayName).catch(() => {});
    }
    await page.waitForTimeout(1500);
    // 卡片是 div[role=button] 且 innerText 很长（名字+状态+世界），不能按长度过滤；按文本精确匹配再找最近的可点祖先
    opened = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('*')].find((e) => (e.textContent || '').trim() === name);
      if (!el) return false;
      const card = el.closest('[role=button],button,a,li');
      if (!card) return false;
      card.click();
      return true;
    }, cand.displayName);
  }
  if (!opened) fail(`好友列表里点不到 ${cand.displayName}`);
  // 装饰图是 loading=lazy 的动图（单个文件可达数 MB），等它解码；兜底静态图由 shim 先行顶上
  let dlg = null;
  const visible = (i) => i.w > 0 && i.h > 0 && i.rw > 0 && i.rh > 0 && i.opacity !== '0' && i.display !== 'none';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1000);
    dlg = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog]');
      if (!d) return null;
      const imgs = [...d.querySelectorAll('img')].map((i) => {
        const r = i.getBoundingClientRect(); const cs = getComputedStyle(i);
        return { src: i.currentSrc || i.src || '', w: i.naturalWidth, h: i.naturalHeight, rw: Math.round(r.width), rh: Math.round(r.height), opacity: cs.opacity, display: cs.display, kind: i.dataset.profileDecorationAsset || '' };
      });
      const deco = [...d.querySelectorAll('[data-profile-decoration-asset]')].length;
      return { text: d.innerText.slice(0, 600), imgs, deco };
    });
    if (!dlg) continue;
    if (!dlg.text.includes(cand.displayName)) continue; // 弹窗还不是目标人，继续等
    const f = dlg.imgs.some((x) => frameFiles.some((id) => x.src.includes(id)) && visible(x));
    const p = dlg.imgs.some((x) => plateFiles.some((id) => x.src.includes(id)) && visible(x));
    if (f && p) break;
  }
  if (!dlg) fail('好友资料弹窗没打开');
  else {
    if (!dlg.text.includes(cand.displayName)) fail(`弹窗显示的不是 ${cand.displayName}（点错人，闸门不确定）`);
    else ok(`弹窗确认为 ${cand.displayName}`);
    const frameHit = dlg.imgs.find((i) => frameFiles.some((id) => i.src.includes(id)) && visible(i));
    const plateHit = dlg.imgs.find((i) => plateFiles.some((id) => i.src.includes(id)) && visible(i));
    if (!frameHit) fail(`弹窗里头像框不可见（${frameFiles.join(',')}）；装饰节点 ${dlg.deco} 个`);
    else ok(`弹窗头像框可见 ${frameHit.w}x${frameHit.h} 显示 ${frameHit.rw}x${frameHit.rh}`);
    if (!plateHit) fail(`弹窗里名片不可见（${plateFiles.join(',')}）`);
    else ok(`弹窗名片可见 ${plateHit.w}x${plateHit.h} 显示 ${plateHit.rw}x${plateHit.rh}`);
    if (/Cannot read properties of null/.test(dlg.text)) fail('弹窗仍报 null.status 错误');
  }
  await page.screenshot({ path: path.join(root, 'check3-dialog.png') });

  // ---- 3) 自己主页：昵称 / 头像 / 简介（web 版走自己的资料弹窗，dist 里没有独立 profile 路由） ----
  errors.length = 0;
  await page.keyboard.press('Escape');
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  let mine = null;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    const hit = await page.evaluate((name) => {
      if (document.querySelector('[role=dialog]')) return 'dialog';
      const els = [...document.querySelectorAll('aside button,aside a,[data-sidebar] button,[data-sidebar] a')].filter((e) => (e.innerText || '').includes(name));
      if (!els.length) return '';
      els.sort((a, b) => a.innerText.length - b.innerText.length);
      els[0].click();
      return 'clicked';
    }, me.displayName);
    if (hit !== 'clicked' && hit !== 'dialog') continue;
    if (hit === 'clicked') {
      await page.waitForTimeout(800);
      // 侧栏点自己名字先弹下拉菜单，第一项是「查看资料」
      await page.evaluate(() => {
        const item = [...document.querySelectorAll('[role=menuitem],button,div[tabindex]')]
          .find((e) => /查看资料|View Profile/.test(e.innerText || '') && (e.innerText || '').length < 30);
        item?.click();
      });
      await page.waitForTimeout(2500);
    }
    mine = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog]');
      if (!d) return null;
      return {
        text: d.innerText.slice(0, 2000),
        imgs: [...d.querySelectorAll('img')].map((i) => ({ src: i.currentSrc || i.src || '', w: i.naturalWidth })),
      };
    });
    if (mine?.text.includes(me.displayName)) break;
  }
  const myAvatarIds = [fileId(me.currentAvatarThumbnailImageUrl || ''), fileId(me.iconUrl || '')].filter(Boolean);
  const myAvatar = myAvatarIds[0] || '';
  for (let i = 0; i < 20; i++) {
    if (mine?.imgs?.some((x) => myAvatarIds.some((id) => x.src.includes(id)) && x.w > 0)) break;
    await page.waitForTimeout(1000);
    const again = await page.evaluate(() => {
      const d = document.querySelector('[role=dialog]');
      return d ? { text: d.innerText.slice(0, 2000), imgs: [...d.querySelectorAll('img')].map((i) => ({ src: i.currentSrc || i.src || '', w: i.naturalWidth })) } : null;
    });
    if (again) mine = again;
  }
  const bio = (me.bio || '').trim();
  if (!mine?.text.includes(me.displayName)) fail('自己主页没有显示昵称');
  else ok(`自己主页显示昵称 ${me.displayName}`);
  if (!myAvatar || !mine?.imgs.some((i) => myAvatarIds.some((id) => i.src.includes(id)) && i.w > 0)) fail('自己主页没有解码出头像');
  else ok('自己主页头像已解码');
  if (!bio) console.log('SKIP 自己简介为空（账号本身没写 bio）');
  else if (!mine.text.includes(bio.slice(0, 12))) fail('自己主页没有显示简介');
  else ok(`自己主页显示简介前 12 字：${bio.slice(0, 12)}`);
  await page.screenshot({ path: path.join(root, 'check3-self.png') });

  // ---- 4) 桌面端专属入口必须隐藏/不渲染 ----
  const hard = errors.filter((e) => !/ResizeObserver|Download the React DevTools/.test(e));
  if (hard.length) fail(`自己主页报错 ${hard.length} 条：${hard.slice(0, 2).join(' | ')}`);
  // 只改 hash 不会触发重渲染，要整页重载到 #/settings
  await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
  // 同 hash 的 reload 偶尔会因为导航竞态卡 30s（页面已经起来了），失败不算错，交给下面的轮询判定
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
  let onSettings = false;
  for (let i = 0; i < 25 && !onSettings; i++) {
    await page.waitForTimeout(1000);
    onSettings = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('h1,h2,h3,[role=tab]')].map((e) => (e.innerText || '').trim());
      return heads.includes('设置') && heads.includes('界面') && heads.includes('通知');
    });
  }
  if (!onSettings) fail('进不了设置页（重载 #/settings 后仍是别的页面）');
  const settingsText = await page.evaluate(() => document.body.innerText);
  console.log(`     设置页正文 ${settingsText.length} 字`);
  const desktopOnly = ['托盘', '系统托盘', '检查更新', '自动更新', '截图', '手柄', '随系统启动', 'Tray', 'Gamepad'];
  // 「截图」也可能出现在「不支持/不可用」的说明里，那种不算露出入口
  const exposed = (text) => desktopOnly.filter((k) => {
    const i = text.indexOf(k);
    if (i < 0) return false;
    return !/不支持|不可用|无法|web/.test(text.slice(Math.max(0, i - 60), i + 60));
  });
  const shown = exposed(settingsText);
  if (shown.length) fail(`设置页仍暴露桌面端专属入口：${shown.join(',')}`);
  else ok('设置页没有桌面端专属入口');
  await page.screenshot({ path: path.join(root, 'check3-settings.png') });

  // ---- 4b) 工具页也不能露出桌面端专属工具（截图/相册/手柄）----
  await page.goto(`${base}/#/tools`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(6000);
  const toolsInfo = await page.evaluate(() => ({
    text: document.body.innerText,
    labels: [...new Set([...document.querySelectorAll('button,a,[role=button],[role=menuitem]')]
      .map((e) => (e.innerText || '').trim()).filter((t) => t && t.length < 40 && /截图|相册|手柄|托盘|更新/.test(t)))],
  }));
  console.log(`     工具页正文 ${toolsInfo.text.length} 字，可疑入口 ${toolsInfo.labels.length} 个：${toolsInfo.labels.join('|') || '无'}`);
  const toolsShown = exposed(toolsInfo.text).filter((k) => k !== '托盘' && k !== '检查更新' && k !== '自动更新');
  const badLabels = toolsInfo.labels.filter((t) => !/不支持|不可用/.test(t));
  if (toolsShown.length || badLabels.length) fail(`工具页仍暴露桌面端入口：${[...toolsShown, ...badLabels].join(',')}`);
  else ok('工具页没有桌面端专属入口（截图/相册/手柄）');
  await page.screenshot({ path: path.join(root, 'check3-tools.png') });

  // ---- 5) 容器端到端（可选） ----
  if (containerBase) {
    const cBase = `${containerBase.replace(/\/+$/, '')}/`;
    const r = await fetch(cBase).catch((e) => ({ status: 0, err: e.message }));
    if (r.status !== 200) fail(`容器 ${cBase} 返回 ${r.status}`);
    else ok(`容器 http 200：${cBase}`);
    // 容器刚重启时 friendBaseline 还是空的，轮询到有数据（最多 90s），别把冷启动当「bridge 未更新」
    let cWithDeco = [];
    for (let i = 0; i < 45; i++) {
      const cSnap = (await invoke(cBase.replace(/\/$/, ''), 'app__backend_runtime_combined_snapshot_get', {}))?.result;
      const cFriends = Object.values(cSnap?.authenticatedRuntimePhase?.friendBaseline?.snapshot?.friendsById ?? {});
      cWithDeco = cFriends.filter((f) => f.iconFrame && f.nameplateEffect);
      if (cWithDeco.length) break;
      await sleep(2000);
    }
    if (cWithDeco.length < 1) fail(`容器内好友装饰字段为 0（bridge 未更新或快照未就绪）`);
    else ok(`容器内带装饰好友 ${cWithDeco.length} 个`);
  } else {
    console.log('SKIP 容器检查（未给 containerBaseUrl）');
  }
} catch (e) {
  fail(`执行异常：${e.message.slice(0, 200)}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}
console.log(fails.length ? `VRCX0 STAGE3 CHECK FAILED (${fails.length})` : 'VRCX0 STAGE3 CHECK OK');
process.exit(fails.length ? 1 : 0);
