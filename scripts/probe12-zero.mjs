// 第十二阶段：仪器零点 —— 同一浏览器里滚一个纯 DOM 长列表（无 JS/图片），看天花板
// 用法: node scripts/probe12-zero.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { return createRequire('/opt/data/cache/hermes-daily-template/package.json')('playwright'); } })();
const CHROME = process.env.CHROME || '/opt/data/cache/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';

const html = `<!doctype html><html><body style="margin:0;font:14px sans-serif">
<div id="sc" style="height:900px;overflow-y:auto">
  <div id="pad"></div>
</div>
<script>
  const pad = document.getElementById('pad');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 2000; i++) {
    const d = document.createElement('div');
    d.textContent = 'row ' + i + ' 名字占位 状态占位 世界占位';
    d.style.cssText = 'height:44px;padding:4px 8px;border-bottom:1px solid #eee';
    frag.appendChild(d);
  }
  pad.appendChild(frag);
</script></body></html>`;

const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.setContent(html);
  await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page);
  const run = (ms) => page.evaluate(async (ms) => {
    const sc = document.getElementById('sc');
    sc.scrollTop = 0;
    const frames = []; const t0 = performance.now(); let y = 0;
    await new Promise((d) => { const step = (now) => { frames.push(now); y += 40; sc.scrollTop = y; if (now - t0 < ms) requestAnimationFrame(step); else d(); }; requestAnimationFrame(step); });
    const del = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
    return { fps: Math.round(frames.length / (performance.now() - t0) * 1000), frames: frames.length, p50: Math.round(del[Math.floor(del.length * .5)] || 0), p95: Math.round(del[Math.floor(del.length * .95)] || 0) };
  }, ms);
  await run(600);
  console.log('warm', JSON.stringify(await run(1500)));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReturnAsStream' });
  const r = await run(2500);
  const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
  await cdp.send('Tracing.end');
  const ev = await done;
  let trace = '';
  if (ev.stream) { for (;;) { const c = await cdp.send('IO.read', { handle: ev.stream, size: 20_000_000 }); trace += c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data; if (c.eof) break; } }
  const events = JSON.parse(trace).traceEvents || [];
  const threads = new Map();
  for (const e of events) if (e.name === 'thread_name' && e.args?.name) threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const key = [...threads.entries()].find(([, n]) => n === 'CrRendererMain')?.[0];
  let busy = 0, lt = 0;
  for (const e of events) {
    if (`${e.pid}:${e.tid}` !== key || e.ph !== 'X' || typeof e.dur !== 'number') continue;
    if (e.name === 'Task') { busy += e.dur / 1000; if (e.dur / 1000 > 50) lt++; }
  }
  console.log('trace', JSON.stringify({ scroll: r, busyMs: Math.round(busy), budgetPerFrameMs: +(busy / (2500 / 16.7)).toFixed(1), longTasks: lt }));
} finally {
  await browser.close();
}
