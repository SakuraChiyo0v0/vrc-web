import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 19047);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let browser;
const uid = 'usr_fe778bfb-0552-47db-b41a-ad6f2622a76a';
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/#/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 800) break; }
  await page.waitForTimeout(4000);
  const text = () => page.evaluate(() => document.body.innerText.split('\n').map((s) => s.trim()).filter(Boolean));
  const before = await text();
  // 找出页面里所有 在线/离线 计数候选
  const counts = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d+$/.test(e.textContent.trim())).map((e) => {
    let p = e.parentElement, chain = [];
    for (let i = 0; i < 3 && p; i++, p = p.parentElement) chain.push(p.textContent.trim().slice(0, 40));
    return { n: e.textContent.trim(), up: chain };
  }).filter((x) => x.up.some((c) => /在线|离线|活跃/.test(c))).slice(0, 10));
  console.log('counts', JSON.stringify(counts));
  await fetch(`${base}/debug/presence?userId=${uid}&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  await sleep(12000);
  const after = await text();
  const delta = [];
  const setB = new Set(before);
  for (const l of after) if (!setB.has(l)) delta.push(l);
  const setA = new Set(after);
  const gone = before.filter((l) => !setA.has(l));
  console.log('added lines', JSON.stringify(delta.slice(0, 30)));
  console.log('removed lines', JSON.stringify(gone.slice(0, 30)));
  console.log('has 4432?', after.some((l) => l.includes('4432')));
  await fetch(`${base}/debug/presence?userId=${uid}&location=reset`);
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
