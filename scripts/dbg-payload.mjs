import { spawn } from 'node:child_process';
const port = 19050, base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bridge = spawn('node', ['bridge.mjs', String(port)], { env: { ...process.env, VRCX_DEBUG_EVENTS: '1' }, stdio: ['ignore', 'ignore', 'ignore'] });
const uid = 'usr_fe778bfb-0552-47db-b41a-ad6f2622a76a';
try {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/`)).ok) break; } catch {} await sleep(500); }
  const p0 = await (await fetch(`${base}/runtime-phase`)).json();
  const s0 = p0.friendBaseline.snapshot, f0 = s0.friendsById[uid];
  console.log('p0 rev', p0.revision, p0.friendBaselineRevision, 'gen', s0.generation, 'count', Object.keys(s0.friendsById).length, 'presence', s0.presenceById[uid]?.view?.kind);
  console.log('p0 friend', uid, f0?.location, JSON.stringify(f0?.$presence));
  // 直接挂 SSE
  const ac = new AbortController();
  const res = await fetch(`${base}/events`, { signal: ac.signal });
  const rd = res.body.getReader(); let buf = '';
  const reading = (async () => { for (;;) { const { value } = await rd.read(); if (!value) break; buf += new TextDecoder().decode(value); } })().catch(() => {});
  await fetch(`${base}/debug/presence?userId=${uid}&location=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd:99999`);
  await sleep(9000);
  ac.abort(); await reading;
  const datas = buf.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6));
  console.log('pushes', datas.length, 'bytes', buf.length);
  for (const d of datas.slice(-2)) {
    const p = JSON.parse(d), s = p.friendBaseline.snapshot, f = s.friendsById[uid];
    console.log('push rev', p.revision, p.friendBaselineRevision, 'gen', s.generation, 'count', Object.keys(s.friendsById).length);
    console.log('push friend', f?.location, JSON.stringify(f?.$presence), 'presence', s.presenceById[uid]?.rev, s.presenceById[uid]?.view?.kind);
  }
} catch (e) { console.log('ERR', e.message); } finally { bridge.kill('SIGTERM'); }
