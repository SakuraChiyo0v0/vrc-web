// 探针：⌘K 全局搜索到底调什么、能不能按好友/世界名出结果；顺带量首屏
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = process.env.BASE || 'http://127.0.0.1:19140';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
const { Pool } = loadPg();
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const fr = await pool.query("select display_name from vrc.friend where location <> 'offline' and display_name <> '' limit 1");
const wr = await pool.query('select name from vrc.world where name <> \'\' order by visits_total desc nulls last limit 1');
await pool.end();
const friendName = fr.rows[0]?.display_name ?? '';
const worldName = wr.rows[0]?.name ?? '';
console.log('probe friend=%j world=%j', friendName, worldName);

const t0 = Date.now();
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const calls = [];
page.on('request', (r) => { if (r.url().includes('/invoke')) { try { const b = JSON.parse(r.postData() || '{}'); calls.push(b.cmd); } catch {} } });
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('body', { timeout: 20000 });
const tDom = Date.now() - t0;
// 等主界面出现好友内容（首屏口径：好友名出现在 DOM）
try { await page.waitForFunction(() => document.body.innerText.length > 400, null, { timeout: 20000 }); } catch {}
const tContent = Date.now() - t0;
console.log('first screen: dom=%dms content=%dms', tDom, tContent);

// 打开 ⌘K
await page.keyboard.press('Control+k');
await sleep(600);
let dlg = await page.evaluate(() => {
  const el = document.querySelector('[role="dialog"], [cmdk-root], [cmdk-dialog]');
  return el ? { tag: el.tagName, cls: el.className, text: el.innerText.slice(0, 200) } : null;
});
console.log('dialog after Ctrl+K:', JSON.stringify(dlg));
if (!dlg) { await page.keyboard.press('Meta+k'); await sleep(600); dlg = await page.evaluate(() => { const el = document.querySelector('[cmdk-root],[role="dialog"]'); return el ? { tag: el.tagName, text: el.innerText.slice(0, 200) } : null; }); console.log('after Meta+K:', JSON.stringify(dlg)); }
await page.screenshot({ path: 'probe-cmdk-open.png' });

if (dlg) {
  await page.keyboard.type(friendName.slice(0, 4));
  await sleep(1200);
  const fr2 = await page.evaluate(() => {
    const root = document.querySelector('[cmdk-root]') || document.querySelector('[role="dialog"]') || document.body;
    return { text: root.innerText.slice(0, 600), items: [...root.querySelectorAll('[cmdk-item]')].map((x) => x.innerText.replace(/\n/g, ' | ')).slice(0, 10) };
  });
  console.log('after type friend:', JSON.stringify(fr2).slice(0, 1200));
  await page.screenshot({ path: 'probe-cmdk-friend.png' });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(worldName.slice(0, 6));
  await sleep(1200);
  const wr2 = await page.evaluate(() => {
    const root = document.querySelector('[cmdk-root]') || document.querySelector('[role="dialog"]') || document.body;
    return { items: [...root.querySelectorAll('[cmdk-item]')].map((x) => x.innerText.replace(/\n/g, ' | ')).slice(0, 10) };
  });
  console.log('after type world:', JSON.stringify(wr2).slice(0, 1200));
  await page.screenshot({ path: 'probe-cmdk-world.png' });
}
const cmds = {};
for (const c of calls) cmds[c] = (cmds[c] || 0) + 1;
console.log('invoke cmds:', JSON.stringify(cmds));
await browser.close();
