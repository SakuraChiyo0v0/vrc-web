
// 第十三阶段补充闸门：⌘K 面板分区（好友/世界/群组）是否真的渲染 + 分段耗时
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const base = process.env.BASE || 'http://127.0.0.1:19152';
const CHROME = '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
try { await page.waitForFunction(() => document.body.innerText.length > 400, null, { timeout: 25000 }); } catch {}
await page.keyboard.press('Control+k');
await page.waitForSelector('[cmdk-item], [role="dialog"] input', { timeout: 8000 }).catch(() => {});
await sleep(500);
for (const q of (process.env.QS || 'VRChat Home,Kaguya,stua').split(',')) {
  await page.keyboard.press('Control+a').catch(() => {});
  await page.keyboard.press('Backspace');
  await sleep(150);
  const t0 = Date.now();
  await page.keyboard.type(q, { delay: 0 });
  // 轮询到本地结果出现，记从最后一次按键起算的时间
  await sleep(600);
  const dump = await page.evaluate(() => {
    const root = document.querySelector('[cmdk-root]') || document.querySelector('[role="dialog"]');
    if (!root) return { text: '(no panel)', items: [], groups: [] };
    const items = [...root.querySelectorAll('[cmdk-item]')].map((x) => x.innerText.replace(/\n+/g, ' | ').slice(0, 80));
    // [cmdk-group-heading] 是分区标题（原版 cmdk 的 heading 属性）
    const heads = [...root.querySelectorAll('[cmdk-group-heading], [role="group"] > [cmdk-group-heading]')]
      .map((x) => x.innerText.trim()).filter(Boolean);
    return { text: root.innerText.replace(/\n+/g, ' | ').slice(0, 900), items, groups: heads };
  });
  console.log(JSON.stringify({ q, typedMs: Date.now() - t0, heads: dump.groups, items: dump.items.slice(0, 12), text: dump.text }));
}
await page.screenshot({ path: process.env.SHOT || 'check13-sections.png' });
await browser.close();
