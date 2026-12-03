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
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 870 }, reducedMotion: 'reduce' });
    await page.goto(`${base}/#/friends`);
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
    await row.screenshot({ path: `${out}/nameplate-${width}.png` });
    await row.click();
    const dialog = page.getByRole('dialog', { name: '好友详情' });
    const head = dialog.locator('.fd-left[data-profile-art]');
    await head.waitFor();
    assert.equal(await decoded(head.locator('img')), 3, 'portrait, frame, cover');
    await assertFrameCentered(head, '.fd-avatar > img:not(.profile-decoration)');
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
    await dialog.screenshot({ path: `${out}/profile-${width}.png` });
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
    console.log(`${width}px: decoration geometry, ordinary profile and missing-frame fallback passed`);
    await page.close();
  }
} finally { await browser.close(); }
