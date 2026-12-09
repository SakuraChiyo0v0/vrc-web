// 只看服务端 SSE 推的 phase 里目标好友是否变成在线（不涉及浏览器渲染）
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { Pool } = (() => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } })();
const root = '/opt/data/apps/vrcx-web';
const port = Number(process.argv[2] || 19105);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pool = new Pool({ connectionString: fs.readFileSync('/opt/astra/home/db-url', 'utf8').trim() });
const off = await pool.query(`select user_id, display_name from vrc.friend where location='offline' limit 1`);
await pool.end();
const t = off.rows[0];
const bridge = spawn('node', [path.join(root, 'bridge.mjs'), String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
bridge.stderr.on('data', (d) => process.stderr.write(`[b] ${d}`));
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/')).ok) break; } catch {} await sleep(500); }
  const res = await fetch(base + '/events');
  const reader = res.body.getReader();
  let buf = '';
  const phases = [];
  const pump = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        try { phases.push(JSON.parse(line.slice(6))); } catch {}
      }
    }
  })();
  await sleep(6000);
  const summarize = () => {
    const p = phases.at(-1);
    if (!p) return 'no phase';
    const fs2 = Object.values(p.friendBaseline?.snapshot?.friendsById ?? {});
    const online = fs2.filter((f) => (f.$presence?.kind ?? 'offline') !== 'offline').length;
    const me = p.friendBaseline?.snapshot?.friendsById?.[t.user_id];
    return `rev=${p.revision} blRev=${p.friendBaselineRevision} total=${fs2.length} online=${online} target=${me?.$presence?.kind}/${me?.location}`;
  };
  console.log('before:', phases.length, summarize());
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(t.user_id)}&location=${encodeURIComponent('wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:12345~region(us)')}`);
  await sleep(14000);
  console.log('after :', phases.length, summarize());
  await fetch(`${base}/debug/presence?userId=${encodeURIComponent(t.user_id)}&location=reset`);
} finally { bridge.kill('SIGTERM'); }
