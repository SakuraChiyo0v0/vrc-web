// 第十阶段验收探针：活动页好友出入卡片 + 通知页时段筛选（本地 bridge 19121）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const BASE = process.env.PROBE_BASE || 'http://127.0.0.1:19121';
const b = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text().slice(0, 160)); });
await p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());

const boot = async (hash) => {
  await p.goto(`${BASE}/${hash}`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) { await p.waitForTimeout(1000); if ((await p.evaluate(() => document.body.innerText.length)) > 800) break; }
  await p.waitForTimeout(2500);
};

// ── 活动页
await boot('#/activity');
const act = await p.evaluate(() => {
  const card = document.getElementById('vrcx-friend-activity-card');
  return {
    hash: location.hash,
    hasCard: !!card,
    cardText: (card?.innerText || '').replace(/\n{2,}/g, '\n').slice(0, 1100),
    barCount: card ? card.querySelectorAll('div[title]').length : 0,
    chips: card ? [...card.querySelectorAll('button[data-days]')].map((x) => x.textContent) : [],
    mainText: (document.querySelector('main')?.innerText || '').slice(0, 200),
  };
});
console.log('ACTIVITY', JSON.stringify(act, null, 1).slice(0, 2600));
await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe16-activity.png' });

// 切到 30 天，确认重新聚合
if (act.hasCard) {
  await p.click('#vrcx-friend-activity-card button[data-days="30"]');
  await p.waitForTimeout(2500);
  console.log('ACTIVITY_30', JSON.stringify(await p.evaluate(() => {
    const c = document.getElementById('vrcx-friend-activity-card');
    return { days: c?.dataset.days, text: (c?.innerText || '').replace(/\n{2,}/g, '\n').slice(0, 260) };
  })));
  await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe16-activity-30.png' });
}

// ── 通知页
await boot('#/notification');
const readList = () => p.evaluate(() => {
  const main = document.querySelector('main') || document.body;
  const rows = [...main.querySelectorAll('[role=listitem]')].filter((r) => r.querySelector('button'));
  const heads = [...main.querySelectorAll('h3')].map((h) => h.innerText.trim());
  const tabs = [...main.querySelectorAll('.vrcx-0-page-toolbar button')].map((x) => x.innerText.trim()).filter(Boolean);
  return { rows: rows.length, heads: heads.slice(0, 10), tabs: tabs.slice(0, 12), host: !!document.getElementById('vrcx-notif-window'), since: window.__notifSince || 0 };
});
console.log('NOTIF_ALL', JSON.stringify(await readList()));
await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe16-notif-all.png' });

for (const d of [7, 1, 30, 0]) {
  const box = await p.$('#vrcx-notif-window');
  if (!box) { console.log('NO_CHIPS'); break; }
  await p.click(`#vrcx-notif-window button[data-days="${d}"]`);
  await p.waitForTimeout(2200);
  console.log(`NOTIF_${d}d`, JSON.stringify(await readList()));
  if (d === 7) await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe16-notif-7d.png' });
  if (d === 1) await p.screenshot({ path: '/opt/data/apps/vrcx-web/probe16-notif-24h.png' });
}
console.log('ERRORS', errors.slice(0, 5).join(' | ') || 'none');
await b.close();
