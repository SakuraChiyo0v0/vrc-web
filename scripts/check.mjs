// vrcx-web 可用性闸门：拉起桥 → 登录 → 断言无遮罩、有数据、无控制台报错
// 用法: node scripts/check.mjs [port]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pw = (() => {
  try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); }
})();

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 19020);
const base = `http://127.0.0.1:${port}`;

const fails = [];
const fail = (m) => { fails.push(m); console.log(`FAIL ${m}`); };

const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[bridge] ${d}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHealth() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${base}/`); if (r.ok) return true; } catch { /* not up */ }
    await sleep(250);
  }
  return false;
}

let browser;
try {
  if (!await waitHealth()) throw new Error('bridge 10s 内没起来');
  browser = await pw.chromium.launch({
    executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 140)); });

  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  // 有已保存会话时前端会直接自动登录进主界面（没有登录表单），两种路径都要能过闸门
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  await page.waitForTimeout(15000);

  if (await page.locator('.vrcx-0-app-overlay').count() > 0) fail('隐私锁/加载遮罩仍在（.vrcx-0-app-overlay）');

  const body = await page.evaluate(() => document.body.innerText);
  if (!/SakuraChiyoQAQ/.test(body)) fail('登录后没看到自己的账号名');
  const counts = [...body.matchAll(/(在线|活跃中|离线|好友)\s*(\d+)/g)].map((m) => Number(m[2]));
  if (!counts.some((n) => n > 0)) fail('各分组计数仍全为 0（后端数据命令未接）');

  const hard = errors.filter((e) => !/ResizeObserver|Download the React DevTools/.test(e));
  if (hard.length) fail(`控制台报错 ${hard.length} 条：${hard.slice(0, 3).join(' | ')}`);

  await page.screenshot({ path: path.join(root, 'check.png') });

  // 三页可达性：好友列表 / 好友位置 / 好友动态（原版用 hash 路由）
  const pages = {
    '好友列表': { hash: '#/social/friend-list', expect: /\/\s*\d+\s*位好友/, shot: 'check-friends.png' },
    '好友位置': { hash: '#/friends-locations', expect: /离线\s*\d+/, shot: 'check-locations.png' },
    '好友动态': { hash: '#/feed', expect: /详细信息|还没有好友动态/, shot: 'check-feed.png' },
  };
  for (const [name, spec] of Object.entries(pages)) {
    errors.length = 0;
    await page.goto(`${base}/${spec.hash}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(7000);
    const text = await page.evaluate(() => document.body.innerText);
    if (!spec.expect.test(text)) fail(`${name}页没渲染出预期内容（${page.url()}）`);
    const pageErrors = errors.filter((e) => !/ResizeObserver|Download the React DevTools/.test(e));
    if (pageErrors.length) fail(`${name}页控制台报错 ${pageErrors.length} 条：${pageErrors.slice(0, 2).join(' | ')}`);
    await page.screenshot({ path: path.join(root, spec.shot) });
  }
} catch (error) {
  fail(`执行异常：${error.message.slice(0, 160)}`);
} finally {
  await browser?.close().catch(() => {});
  bridge.kill('SIGTERM');
}

console.log(fails.length ? `VRCX0 WEB CHECK FAILED (${fails.length})` : 'VRCX0 WEB CHECK OK');
process.exit(fails.length ? 1 : 0);
