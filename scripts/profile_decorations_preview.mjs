// Run against server/scripts/demo.mjs after building the web app.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire(process.env.PW_HOME || '/opt/data/cache/hermes-daily-template/package.json')('playwright'); }
const base = process.argv[2] || 'http://127.0.0.1:18896';
const out = process.argv[3] || 'cache/profile-preview';
await mkdir(out, { recursive: true });
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const decoded = (loc) => loc.evaluateAll(async imgs => {
  await Promise.all(imgs.map(i => i.decode()));
  return imgs.length;
});
const assertFrameCentered = async (parent, portrait) => {
  const avatar = await parent.locator(portrait).boundingBox();
  const frame = await parent.locator('.profile-avatar-frame').boundingBox();
  assert.ok(avatar && frame, 'portrait and frame are visible');
  for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
    assert.ok(Math.abs(avatar[axis] + avatar[size] / 2 - frame[axis] - frame[size] / 2) < 0.5,
      `frame and portrait must share the same ${axis} center`);
    assert.ok(frame[size] > avatar[size], `frame must extend past portrait on ${axis}`);
  }
};
try {
  for (const width of [390, 1440, 3840]) for (const theme of ['light', 'dark']) {
    const label = `${width}-${theme}`;
    const page = await browser.newPage({ viewport: { width, height: width === 3840 ? 2160 : 870 }, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('vrc-theme', value), theme);
    await page.goto(`${base}/#/friends`);
    await page.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
    await page.getByRole('button', { name: '列表视图' }).click();
    const row = page.locator('.friend-row[data-user=usr_alice]');
    await row.waitFor();
    assert.equal(await decoded(row.locator('img')), 3, 'portrait, frame, nameplate');
    await assertFrameCentered(row, '.avatar > img:not(.profile-decoration)');
    assert.equal(await page.locator('.friend-row[data-nameplate]').count(), 1);
    const plate = await row.evaluate(el => {
      const art = el.querySelector('.profile-nameplate');
      const text = el.querySelector('.fr-name');
      const bounds = el.getBoundingClientRect();
      const image = art.getBoundingClientRect();
      const before = text.getBoundingClientRect().toJSON();
      art.hidden = true;
      const after = text.getBoundingClientRect().toJSON();
      art.hidden = false;
      return {
        clipped: image.left >= bounds.left && image.right <= bounds.right + 0.5 &&
          image.top >= bounds.top && image.bottom <= bounds.bottom + 0.5 && getComputedStyle(art).overflow === 'hidden',
        unchanged: JSON.stringify(before) === JSON.stringify(after),
        ignoresClicks: getComputedStyle(art).pointerEvents === 'none',
      };
    });
    assert.deepEqual(plate, { clipped: true, unchanged: true, ignoresClicks: true });
    await row.screenshot({ path: `${out}/nameplate-${label}.png` });
    await row.click();
    const dialog = page.getByRole('dialog', { name: '好友详情' });
    const head = dialog.locator('.fd-left[data-profile-art]');
    await head.waitFor();
    for (const layer of ['.fd-avatar > img:not(.profile-decoration)', '.profile-avatar-frame', '.profile-dialog-cover', '.profile-dialog-effect', '.profile-texture']) {
      assert.equal(await decoded(head.locator(layer)), 1, `${layer} decodes independently`);
    }
    await assertFrameCentered(head, '.fd-avatar > img:not(.profile-decoration)');
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
    await dialog.screenshot({ path: `${out}/profile-${label}.png` });
    await dialog.getByTitle('关闭 (Esc)').click();
    await page.locator('.friend-row[data-user=usr_carol]').click();
    await dialog.getByText('当前状态', { exact: true }).waitFor();
    assert.equal(await dialog.locator('.profile-decoration').count(), 0);
    await page.route('**/demo-profile/frame.svg', route => route.abort());
    await page.reload();
    await page.getByRole('button', { name: '列表视图' }).click().catch(async error => {
      if (!await row.isVisible()) throw error;
    });
    await row.waitFor();
    assert.equal(await decoded(row.locator('.avatar > img:not(.profile-decoration)')), 1, 'portrait survives a frame failure');
    await row.locator('.profile-avatar-frame').waitFor({ state: 'detached' });
    assert.equal(await decoded(row.locator('.profile-nameplate-image')), 1, 'nameplate survives a frame failure');
    await page.unroute('**/demo-profile/frame.svg');
    for (const [asset, absent] of [
      ['nameplate', '.profile-nameplate-image'], ['background', '.profile-dialog-cover'],
      ['effect', '.profile-dialog-effect'], ['texture', '.profile-texture'],
    ]) {
      const pattern = `**/demo-profile/${asset}.svg`;
      let failed = 0;
      await page.route(pattern, route => { failed++; return route.abort(); });
      await page.reload();
      if (!await row.isVisible()) await page.getByRole('button', { name: '列表视图' }).click();
      await row.waitFor();
      await row.getByText('Alice', { exact: true }).waitFor();
      assert.equal(await decoded(row.locator('.avatar > img:not(.profile-decoration)')), 1);
      await assertFrameCentered(row, '.avatar > img:not(.profile-decoration)');
      if (asset === 'nameplate') await row.locator(absent).waitFor({ state: 'detached' });
      else assert.equal(await decoded(row.locator('.profile-nameplate-image')), 1);
      await row.click();
      await head.waitFor();
      await head.locator('.fd-namepill').getByText('Alice', { exact: true }).waitFor();
      for (const layer of ['.fd-avatar > img:not(.profile-decoration)', '.profile-avatar-frame', '.profile-dialog-cover', '.profile-dialog-effect', '.profile-texture']) {
        if (layer === absent) await head.locator(layer).waitFor({ state: 'detached' });
        else assert.equal(await decoded(head.locator(layer)), 1, `${layer} survives a ${asset} failure`);
      }
      assert.ok(failed > 0, `the ${asset} request was actually intercepted`);
      await dialog.getByRole('button', { name: /创建的世界/ }).click();
      assert.equal(await dialog.getByRole('button', { name: /创建的世界/ }).getAttribute('data-on'), 'true');
      await dialog.getByTitle('关闭 (Esc)').click();
      await dialog.waitFor({ state: 'detached' });
      await page.unroute(pattern);
    }
    console.log(`${width}px: geometry, ordinary profile, and 5 independent asset failures passed`);
    await page.close();
  }
} finally { await browser.close(); }
