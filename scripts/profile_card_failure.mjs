// 资料卡/好友名片「独立装饰层加载失败」浏览器回归。
// 逐层 abort 单张装饰图（frame / cover / nameplate），断言：
//   1) 失败的装饰层自身被摘掉；
//   2) 头像仍然解码可见；
//   3) 文字版式与基线逐像素一致（±1px）；
//   4) tab 切换、关闭、整行点击仍然可用。
// 用法：node scripts/profile_card_failure.mjs <baseUrl> <输出目录>
// 前提：web 已 build，demo 实例带 VRC_PROFILE_ART=0（走 demo-profile 主题），
//       见 server/scripts/demo.mjs。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire(process.env.PW_HOME || '/opt/data/cache/hermes-daily-template/package.json')('playwright'); }

const base = (process.argv[2] || 'http://127.0.0.1:8891').replace(/\/+$/, '');
const out = process.argv[3] || 'cache/card-failure';
await mkdir(out, { recursive: true });

const browser = await pw.chromium.launch({
  executablePath: process.env.CHROME_PATH || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const rect = async (loc) => {
  const b = await loc.boundingBox();
  assert.ok(b, `element has a box: ${loc}`);
  return b;
};
const sameLayout = (a, b, what) => {
  for (const k of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(a[k] - b[k]) <= 1, `${what}: ${k} moved ${a[k]} → ${b[k]}`);
  }
};
// 不依赖 img.decode()（懒加载图不进入视口会永久挂起），显式滚动 + 超时。
const loaded = async (loc, what) => {
  await loc.scrollIntoViewIfNeeded();
  await loc.waitFor({ state: 'visible', timeout: 5000 });
  await loc.evaluate((img) => img.complete || new Promise((res, rej) => {
    img.addEventListener('load', res, { once: true });
    img.addEventListener('error', () => rej(new Error('load error')), { once: true });
    setTimeout(() => rej(new Error('timeout')), 4000);
  }));
  const w = await loc.evaluate((img) => img.naturalWidth);
  assert.ok(w > 0, `${what} decoded (naturalWidth=${w})`);
};

const openAlice = async (page) => {
  await page.goto(`${base}/#/friends`);
  await page.getByRole('button', { name: '列表视图' }).click();
  const row = page.locator('.friend-row[data-user=usr_alice]');
  await row.waitFor();
  return row;
};
const openDialog = async (page, row) => {
  await row.click();
  const dialog = page.getByRole('dialog', { name: '好友详情' });
  await dialog.waitFor();
  await dialog.locator('.fd-namepill strong', { hasText: 'Alice' }).waitFor();
  return dialog;
};
const cardLayout = async (dialog) => ({
  name: await rect(dialog.locator('.fd-namepill')),
  attrs: await rect(dialog.locator('.fd-attrs')),
  tabs: await rect(dialog.locator('.fd-tabs')),
  avatar: await rect(dialog.locator('.fd-avatar')),
});
const assertCardUsable = async (dialog) => {
  await loaded(dialog.locator('.fd-avatar > img:not(.profile-decoration)'), 'dialog portrait');
  assert.equal((await dialog.locator('.fd-namepill strong').innerText()).trim(), 'Alice');
  assert.ok(await dialog.getByText('信任', { exact: true }).count(), 'attribute text present');
  assert.equal(await dialog.locator('.fd-tabs button').count(), 8, 'all 8 tabs render');
  await dialog.getByRole('button', { name: '活动记录' }).click();
  await dialog.locator('.fd-list').waitFor();          // 点击确实生效
  await dialog.getByRole('button', { name: '信息', exact: true }).click();
  await dialog.locator('.fd-grid').waitFor();
};

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 870 }, reducedMotion: 'reduce' });
    const tag = `card-${width}`;

    // 基线：三层装饰齐全，记录文字版式
    let row = await openAlice(page);
    assert.equal(await row.locator('.profile-decoration').count(), 2, 'row has frame + nameplate');
    await loaded(row.locator('.profile-nameplate-image'), 'row nameplate');
    await loaded(row.locator('.profile-avatar-frame'), 'row frame');
    const rowText = await rect(row.locator('.fr-name'));
    let dialog = await openDialog(page, row);
    assert.equal(await dialog.locator('.fd-left .profile-decoration').count(), 2, 'dialog has cover + frame');
    await loaded(dialog.locator('.profile-dialog-cover'), 'dialog cover');
    await loaded(dialog.locator('.profile-avatar-frame'), 'dialog frame');
    const baseLayout = await cardLayout(dialog);
    await assertCardUsable(dialog);
    await dialog.screenshot({ path: `${out}/${tag}-baseline.png` });
    await dialog.getByTitle('关闭 (Esc)').click();
    await dialog.waitFor({ state: 'detached' });

    // 1) 资料卡头像框失败
    await page.route('**/demo-profile/frame.svg', (r) => r.abort());
    await page.reload();
    row = await page.locator('.friend-row[data-user=usr_alice]');
    await page.getByRole('button', { name: '列表视图' }).click();
    await row.waitFor();
    await row.locator('.profile-avatar-frame').waitFor({ state: 'detached' });
    assert.equal(await row.locator('.profile-decoration').count(), 1, 'failed frame removed, nameplate kept');
    sameLayout(rowText, await rect(row.locator('.fr-name')), 'row text after frame failure');
    dialog = await openDialog(page, row);
    assert.equal(await dialog.locator('.fd-left .profile-avatar-frame').count(), 0, 'dialog frame layer removed');
    assert.equal(await dialog.locator('.profile-dialog-cover').count(), 1, 'cover independent from frame');
    sameLayout(baseLayout.name, await rect(dialog.locator('.fd-namepill')), 'name after frame failure');
    sameLayout(baseLayout.attrs, await rect(dialog.locator('.fd-attrs')), 'attrs after frame failure');
    sameLayout(baseLayout.tabs, await rect(dialog.locator('.fd-tabs')), 'tabs after frame failure');
    sameLayout(baseLayout.avatar, await rect(dialog.locator('.fd-avatar')), 'avatar slot after frame failure');
    await assertCardUsable(dialog);
    await dialog.screenshot({ path: `${out}/${tag}-no-frame.png` });
    await page.unroute('**/demo-profile/frame.svg');
    await dialog.getByTitle('关闭 (Esc)').click();
    await dialog.waitFor({ state: 'detached' });

    // 2) 资料卡封面失败
    await page.route('**/demo-profile/background.svg', (r) => r.abort());
    await page.reload();
    await page.getByRole('button', { name: '列表视图' }).click();
    row = page.locator('.friend-row[data-user=usr_alice]');
    await row.waitFor();
    await row.click();
    dialog = page.getByRole('dialog', { name: '好友详情' });
    await dialog.locator('.fd-left[data-profile-art]').waitFor();
    await dialog.locator('.profile-dialog-cover').waitFor({ state: 'detached' });
    assert.equal(await dialog.locator('.profile-avatar-frame').count(), 1, 'frame independent from cover');
    sameLayout(baseLayout.name, await rect(dialog.locator('.fd-namepill')), 'name after cover failure');
    sameLayout(baseLayout.attrs, await rect(dialog.locator('.fd-attrs')), 'attrs after cover failure');
    sameLayout(baseLayout.tabs, await rect(dialog.locator('.fd-tabs')), 'tabs after cover failure');
    await assertCardUsable(dialog);
    const coverBox = await rect(dialog.locator('.fd-cover'));
    assert.ok(coverBox.height > 100 && coverBox.height < 400, `cover keeps its slot (${coverBox.height}px)`);
    await dialog.screenshot({ path: `${out}/${tag}-no-cover.png` });
    await page.unroute('**/demo-profile/background.svg');
    await dialog.getByTitle('关闭 (Esc)').click();
    await dialog.waitFor({ state: 'detached' });

    // 3) 名片名字牌失败：行文字不动、仍可点开资料卡
    await page.route('**/demo-profile/nameplate.svg', (r) => r.abort());
    await page.reload();
    await page.getByRole('button', { name: '列表视图' }).click();
    row = page.locator('.friend-row[data-user=usr_alice]');
    await row.waitFor();
    await row.locator('.profile-nameplate-image').waitFor({ state: 'detached' });
    const plate = await row.locator('.profile-nameplate').evaluate((el) => ({
      bg: getComputedStyle(el).backgroundImage, pe: getComputedStyle(el).pointerEvents, kids: el.childElementCount,
    }));
    assert.deepEqual(plate, { bg: 'none', pe: 'none', kids: 0 }, 'failed nameplate leaves no art or hit area');
    assert.equal(await row.locator('.profile-avatar-frame').count(), 1, 'frame independent from nameplate');
    sameLayout(rowText, await rect(row.locator('.fr-name')), 'row text after nameplate failure');
    await loaded(row.locator('.avatar > img:not(.profile-decoration)'), 'row portrait');
    dialog = await openDialog(page, row);
    await assertCardUsable(dialog);
    await dialog.screenshot({ path: `${out}/${tag}-no-nameplate.png` });
    await page.unroute('**/demo-profile/nameplate.svg');

    console.log(`${width}px: frame / cover / nameplate 单层失败 → 头像、文字、点击均保持`);
    await page.close();
  }
} finally { await browser.close(); }
