// 群组公告验收：打开有帖子的群组（YH MMD WORLD），看概览公告 + 帖子 tab
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const BASE = process.env.PROBE_BASE || 'http://127.0.0.1:19121';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } });
const p = await ctx.newPage();
await p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await p.goto(`${BASE}/#/tools/my-groups`, { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 40; i++) { await p.waitForTimeout(1000); if ((await p.evaluate(() => document.body.innerText.length)) > 800) break; }
await p.waitForTimeout(2500);

const cards = await p.evaluate(() => [...document.querySelectorAll('main button')].filter((x) => /名成员/.test(x.innerText)).map((x) => ({ t: x.innerText.replace(/\n/g, ' | ').slice(0, 60) })));
console.log('CARDS', JSON.stringify(cards));

const rect = await p.evaluate(() => {
  const n = [...document.querySelectorAll('main *')].find((x) => /YH MMD/i.test(x.innerText || '') && (x.innerText || '').length < 80);
  if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
});
console.log('YH_RECT', JSON.stringify(rect));
if (rect) {
  await p.mouse.click(rect.x, rect.y);
  await p.waitForTimeout(1200);
  await p.waitForTimeout(3000);
  const dlg = await p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => (d.innerText || '').slice(0, 1600)));
  console.log('OVERVIEW', JSON.stringify(dlg));
  // 点帖子 tab
  const tab = p.getByRole('tab', { name: /帖子/ }).first();
  if (await tab.count()) {
    await tab.click();
    await p.waitForTimeout(2500);
    console.log('POSTS', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => (d.innerText || '').slice(0, 1600)))));
    await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe17-group-posts.png' });
  }
  await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe17-group-overview.png' });
} else {
  console.log('没有找到 YH MMD 群组卡片');
}
await b.close();
