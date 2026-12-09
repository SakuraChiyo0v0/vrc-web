// 诊断：好友位置 / 搜索 页面的实际 DOM 文本与调用
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const port = Number(process.argv[2] || 19042);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', ['bridge.mjs', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
const calls = [];
bridge.stderr.on('data', (d) => { for (const line of String(d).split('\n')) if (line.includes('app__')) calls.push(line.slice(0, 160)); });
let browser;
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  browser = await pw.chromium.launch({ executablePath: '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  await page.goto(`${base}/#/feed`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  if (await page.locator('#react-login-username').count()) {
    await page.fill('#react-login-username', 'SakuraChiyoQAQ');
    await page.fill('#react-login-password', 'placeholder-password');
    await page.getByRole('button', { name: /^\s*登录\s*$/ }).first().click();
  }
  for (let i = 0; i < 25; i++) { await page.waitForTimeout(1000); if ((await page.evaluate(() => document.body.innerText.length)) > 300) break; }
  for (const route of ['#/friends-locations', '#/search']) {
    calls.length = 0;
    await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);
    const txt = await page.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      return main.innerText;
    });
    console.log(`\n===== ${route} =====`);
    console.log(txt.replace(/\n{2,}/g, '\n').slice(0, 3000));
    console.log('--- calls ---');
    console.log([...new Set(calls)].slice(0, 40).join('\n'));
  }
  // 搜索页交互：输入关键词
  await page.goto(`${base}/#/search`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  const inputs = await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => ({ ph: i.placeholder, type: i.type, id: i.id })));
  console.log('\nsearch inputs:', JSON.stringify(inputs));
  if (inputs.length) {
    await page.locator('input').first().fill('a');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(5000);
    console.log('\n=== after search ===\n' + (await page.evaluate(() => document.body.innerText)).replace(/\n{2,}/g, '\n').slice(0, 2000));
  }
} catch (e) { console.log('ERR', e.message); } finally { await browser?.close().catch(() => {}); bridge.kill('SIGTERM'); }
