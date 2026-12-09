// 第十三阶段闸门：⌘K 搜好友/世界/群组 + 键盘导航 + 本地结果延迟
// 口径：
//   ① invoke 往返（POST /invoke → 响应，bridge 内完成，不含前端 250ms 防抖）—— 判据 <50ms
//   ② 请求发出 → 首个「结果项」出现（端到端渲染，含前端防抖，仅记录）
//   ③ ArrowDown/ArrowUp 选中项变化、Enter 打开详情
// 静态命令项（页面和工具 → 好友/模型/世界/群组）不算结果，按所在 cmdk-group 标题区分。
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = (process.env.BASE || 'http://127.0.0.1:19152').replace(/\/+$/, '');
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATIC_HEADS = new Set(['页面和工具', '直接打开', '']);
const out = { base, at: new Date().toISOString(), cases: [], nav: null, enter: null, pass: false };

const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const fr = await pool.query("select display_name from vrc.friend where display_name <> '' limit 1");
const wr = await pool.query("select name from vrc.world where name <> '' order by visits_total desc nulls last limit 1");
await pool.end();
const friendName = process.env.FRIEND || fr.rows[0]?.display_name || '';
const worldName = process.env.WORLD || wr.rows[0]?.name || '';
console.log('probe friend=%j world=%j', friendName, worldName);

const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
let lastReqAt = 0;
let lastRtt = 0;
page.on('request', (r) => {
  if (!r.url().includes('/invoke')) return;
  try {
    const b = JSON.parse(r.postData() || '{}');
    if (b.cmd === 'app__quick_search_query' && b.args?.input?.includeRemote === false) lastReqAt = Date.now();
  } catch { /* ignore */ }
});
page.on('response', (r) => {
  if (!r.url().includes('/invoke') || !lastReqAt) return;
  try {
    const b = JSON.parse(r.request().postData() || '{}');
    if (b.cmd === 'app__quick_search_query' && b.args?.input?.includeRemote === false) lastRtt = Date.now() - lastReqAt;
  } catch { /* ignore */ }
});

await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
if (await page.locator('#react-login-username').count()) {
  await page.fill('#react-login-username', 'SakuraChiyoQAQ');
  await page.fill('#react-login-password', 'placeholder-password');
  await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  for (let i = 0; i < 60 && (await page.locator('#react-login-username').count()); i++) await sleep(500);
}
await page.waitForFunction(() => document.body.innerText.includes('快速搜索'), null, { timeout: 40000 }).catch(() => {});
await sleep(1500);

const isOpen = () => page.evaluate(() => !!document.querySelector('[data-slot="dialog-portal"] [role="dialog"] [cmdk-input]'));
for (let i = 0; i < 6; i++) {
  if (await isOpen()) break;
  await page.mouse.click(700, 500);
  await page.keyboard.press(process.env.HOTKEY || 'Control+k');
  await sleep(700);
}
if (!(await isOpen())) throw new Error('⌘K 面板打不开');
const input = page.locator('[data-slot="dialog-portal"] [role="dialog"] [cmdk-input]').first();

// 结果项 = 所在 group 标题不是静态命令区
const readResults = () => page.evaluate((staticHeads) => {
  const dlg = document.querySelector('[data-slot="dialog-portal"] [role="dialog"]');
  if (!dlg) return { items: [], heads: [] };
  const items = [...dlg.querySelectorAll('[cmdk-item]')].map((x) => {
    const g = x.closest('[cmdk-group]');
    const head = g?.querySelector('[cmdk-group-heading]')?.innerText?.trim() ?? '';
    return {
      head, text: x.innerText.replace(/\n+/g, ' | ').slice(0, 80),
      selected: x.getAttribute('aria-selected') === 'true' || x.getAttribute('data-selected') === 'true',
      real: !staticHeads.includes(head),
    };
  });
  const heads = [...dlg.querySelectorAll('[cmdk-group-heading]')].map((h) => h.innerText.trim());
  return { items, heads };
}, [...STATIC_HEADS]);

async function typeQuery(q) {
  await input.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await sleep(250);
  lastRtt = 0; lastReqAt = 0;
  const t0 = Date.now();
  await input.pressSequentially(q, { delay: 25 });
  let paintMs = -1;
  let rttAtPaint = 0;
  for (let i = 0; i < 400; i++) {
    const r = await readResults();
    if (r.items.some((x) => x.real)) { paintMs = Date.now() - t0; rttAtPaint = lastRtt; break; }
    await sleep(5);
  }
  await sleep(250);
  const final = await readResults();
  const real = final.items.filter((x) => x.real);
  return {
    q, paintMs, invokeRttMs: rttAtPaint || lastRtt,
    heads: final.heads, firstItems: real.slice(0, 6).map((x) => `${x.head}｜${x.text}`), realCount: real.length,
  };
}

for (const [name, q] of [['friend', friendName.slice(0, 4)], ['world', worldName.slice(0, 6)], ['group', process.env.GROUP || 'a']]) {
  if (!q) continue;
  const r = await typeQuery(q);
  out.cases.push({ name, ...r });
  console.log('%s: %s', name, JSON.stringify(r).slice(0, 600));
}

// 键盘导航：当前结果区里 ArrowDown → 选中前进，ArrowUp → 退回来
// 选中项按「全部可见项」的下标算（cmdk 在静态命令项里也会移动选中，按 real 过滤会永远读成 0）
const selIdx = (r) => r.items.findIndex((x) => x.selected);
const before = selIdx(await readResults());
await page.keyboard.press('ArrowDown');
await sleep(200);
const after = selIdx(await readResults());
await page.keyboard.press('ArrowUp');
await sleep(200);
const back = selIdx(await readResults());
out.nav = { before, after, back, ok: after === before + 1 && back === before };
console.log('nav: %s', JSON.stringify(out.nav));

// Enter 打开选中项
const firstText = (await readResults()).items.filter((x) => x.real)[0]?.text ?? '';
const calls = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { calls.push(JSON.parse(r.postData() || '{}').cmd); } catch { /* ignore */ } } });
await page.keyboard.press('Enter');
await sleep(1500);
const dlg = await page.evaluate(() => {
  const el = document.querySelector('[data-slot="dialog-portal"] [role="dialog"]');
  return el ? { stillOpen: true, text: (el.innerText || '').replace(/\n+/g, ' | ').slice(0, 160) } : null;
});
out.enter = { firstText, dialogStillOpen: !!dlg, calls: calls.slice(-8) };
console.log('enter: %s', JSON.stringify(out.enter));

out.pass = out.cases.length >= 2
  && out.cases.every((c) => c.realCount > 0)
  && out.cases.filter((c) => c.invokeRttMs > 0).every((c) => c.invokeRttMs < 50)
  && out.nav.ok
  && !out.enter.dialogStillOpen;
await page.screenshot({ path: process.env.SHOT || 'check13-cmdk.png' });
await browser.close();
fs.writeFileSync(process.env.OUT || 'perf13-cmdk.json', JSON.stringify(out, null, 1));
console.log('PASS=%s → %s', out.pass, process.env.OUT || 'perf13-cmdk.json');
