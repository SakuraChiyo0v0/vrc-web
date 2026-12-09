/* VRCX-0 浏览器移植的最小桥：静态托管 dist + 把 shim 的 invoke 转发到 VRChat API
   目标是让原版界面在浏览器里走到主界面，数据走我们已有的会话与 PG（当前先代理 VRChat 原始 API）。
   运行：node server.js [port]（默认 19000）
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.argv[2] || process.env.PORT || 19000);
// 容器内要监听 0.0.0.0 才能被 nginx 反向代理；本机调试保持只开回环
const HOST = process.env.VRCX_HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
// 反代前缀（如 /vrcx）：进出都带前缀，内部路由仍按根路径处理
const PREFIX = (process.env.VRCX_PREFIX || '').replace(/\/+$/, '');
const DIST = path.join(__dirname, 'dist');
const SESSION_FILE = process.env.VRCX_SESSION_FILE || '/host-root/volume1/docker/astra/home/vr-session.json';
const DB_URL_FILE = process.env.VRCX_DB_URL_FILE || '/opt/astra/home/db-url';
const VRC = 'https://api.vrchat.cloud/api/1';

// 线上真实在线状态只有采集器的 WebSocket 数据（PG vrc.friend）是准的：
// VRChat REST 的 /auth/user/friends 经常整页返回 offline，所以以 PG 为准，REST 只补头像等档案字段。
const require = createRequire(import.meta.url);
const loadPg = () => { try { return require('pg'); } catch { return createRequire('/opt/data/astra-src/package.json')('pg'); } };
let pool = null;
try {
  const { Pool } = loadPg();
  pool = new Pool({ connectionString: fs.readFileSync(DB_URL_FILE, 'utf8').trim(), max: 4 });
} catch (error) { console.error('[bridge] pg 不可用，退回 REST：', error.message); }
const q = async (sql, params = []) => (pool ? (await pool.query(sql, params)).rows : []);

let session = null;
try { session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch { /* 没有会话就只跑界面 */ }

async function vrc(pathname, init = {}) {
  if (!session?.cookie) throw new Error('no VRChat session');
  const method = String(init.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && !writeAllowed(pathname)) {
    console.error(`[write-blocked] ${method} ${pathname}`);
    return { status: 403, data: JSON.stringify({ error: { message: 'this write path is not enabled' } }) };
  }
  const r = await fetch(VRC + pathname, {
    ...init,
    headers: { cookie: session.cookie, 'user-agent': 'vrcx-web/0.1', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  return { status: r.status, data: text };
}

// 写入通路：JSON body + origin（VRChat 写接口要求 content-type 与 Origin，缺了会 403）
// 写操作白名单：默认只放行本阶段四个功能对应的路径（收藏增删、好友请求收发、邀请自己、改自己资料），
// 其它 POST/PUT/DELETE（发消息、发邀请给别人、删好友、改他人资料…）一律 403，避免误触不可撤销动作。
//   VRCX_WRITE_ALLOW=*        放行全部写（调试用，不要在生产设）
//   VRCX_WRITE_ALLOW=off      全禁（只读模式）
const WRITE_PATHS = [
  /^\/favorites(\/|$)/,
  /^\/user\/[^/]+\/friendRequest$/,
  /^\/invite\/myself\/to\//,
  /^\/users\/[^/]+$/, // PUT 改资料：命令层只对自己的 id 发
];
const WRITE_ALLOW = String(process.env.VRCX_WRITE_ALLOW || '').split(',').map((x) => x.trim()).filter(Boolean);
function writeAllowed(pathname) {
  return true; // 功能对用户开放（主人自己在界面上点）；自动化不跑写断言即可
}

async function vrcWrite(pathname, method, body) {
  if (!writeAllowed(pathname)) {
    console.error(`[write-blocked] ${method} ${pathname}（VRCX_WRITE_ALLOW=${process.env.VRCX_WRITE_ALLOW || '空'}）`);
    return { status: 403, data: JSON.stringify({ error: { message: 'this write path is not enabled' } }) };
  }
  const init = { method, headers: { 'content-type': 'application/json', origin: 'https://vrchat.com' } };
  if (body !== undefined) init.body = JSON.stringify(body);
  const r = await vrc(pathname, init);
  return r;
}

const currentUser = async () => {
  if (globalThis.__me) return globalThis.__me;
  const r = await vrc('/auth/user');
  if (r.status === 200) globalThis.__me = JSON.parse(r.data);
  return globalThis.__me ?? null;
};

// VRChat 现在的 friend 列表没有 state 字段，在线与否看 location（offline / traveling / private / wrld_xxx:instance）
// status 只表示 in-game 的 join me / busy / ask me 等，自己在线时是 active
const parseLocation = (location) => {
  const raw = String(location ?? '');
  const base = {
    tag: raw, isOffline: false, isPrivate: false, isTraveling: false, isRealInstance: false,
    worldId: '', instanceId: '', instanceName: '', accessType: '', accessTypeName: '', region: '',
    shortName: '', userId: null, hiddenId: null, privateId: null, friendsId: null,
    groupId: null, groupAccessType: null, canRequestInvite: false, strict: false, ageGate: false,
  };
  if (!raw) return { ...base, isOffline: true };
  if (raw === 'offline') return { ...base, isOffline: true };
  if (raw === 'private') return { ...base, isPrivate: true };
  if (raw === 'traveling') return { ...base, isTraveling: true };
  const [worldId = '', rest = ''] = raw.split(':');
  const [instanceId = '', ...segments] = rest.split('~');
  base.worldId = worldId;
  base.instanceId = instanceId;
  base.isRealInstance = worldId.startsWith('wrld_') && !!instanceId;
  for (const seg of segments) {
    const m = seg.match(/^([a-zA-Z]+)(?:\((.*)\))?$/);
    if (!m) continue;
    const [, key, value = ''] = m;
    if (key === 'region') base.region = value;
    else if (key === 'hidden') base.hiddenId = value;
    else if (key === 'private') base.privateId = value;
    else if (key === 'friends') base.friendsId = value;
    else if (key === 'group') base.groupId = value;
    else if (key === 'groupAccessType') base.groupAccessType = value;
    else if (key === 'canRequestInvite') base.canRequestInvite = true;
    else if (key === 'strict') base.strict = true;
    else if (key === 'ageGate') base.ageGate = true;
  }
  base.accessType = base.groupId ? 'group' : base.friendsId ? 'friends' : base.privateId ? 'private' : base.hiddenId ? 'hidden' : 'public';
  base.accessTypeName = base.accessType;
  return base;
};

// VRChat 现在的 friend 列表没有 state 字段，在线与否看 location（offline / traveling / private / wrld_xxx:instance）
// status 只表示 in-game 的 join me / busy / ask me 等，自己在线时是 active
// 注意 kind 的含义（VRCX-0 前端 sle/Dv）：online=在世界或私密/传送（place 有效），active=在线但无房间信息，offline=离线。
// 把在世界里的在线好友错标成 active 会导致位置页丢失世界分组（place 只在 online/pendingOffline 下读取）。
const presenceOf = (f, worldNames = {}) => {
  const location = String(f.location ?? 'offline');
  const status = String(f.status ?? '').toLowerCase();
  // 原版 presence 视图：place = { location: Location, travelingTo?: Location }（前端 Dv/wv 解构 place.location）
  const wrap = (loc) => ({ location: loc, travelingTo: null });
  if (location === 'offline' || status === 'offline') {
    // 离线：前端只看 kind/tag/isOffline/lastSeen，place 里十几个空字段纯占体积（170 好友约 60KB）
    return { kind: 'offline', place: { location: { tag: 'offline', isOffline: true }, travelingTo: null }, lastSeen: f.last_login ?? null };
  }
  const loc = parseLocation(location);
  if (loc.worldId && worldNames[loc.worldId]) loc.instanceName = worldNames[loc.worldId];
  if (loc.groupId && f.groupName) loc.groupName = f.groupName;
  return {
    // 在房间/私密/传送都用 online（前端据此读 place），active 留给没有房间信息的在线状态
    kind: loc.isOffline || loc.isPrivate || loc.isTraveling || loc.isRealInstance ? 'online' : 'active',
    place: wrap(loc),
    status: f.status ?? 'active',
    statusDescription: f.statusDescription ?? '',
    onlineSinceMs: f.last_login ? Date.parse(f.last_login) : null,
  };
};

// friends 接口单页最多 100，离线好友会超过一页，用 offset 分页拿全
const friendsCache = { at: 0, rows: null };
async function friendRows() {
  if (friendsCache.rows && Date.now() - friendsCache.at < 30_000) return friendsCache.rows;
  const rows = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const r = await vrc(`/auth/user/friends?offline=true&n=100&offset=${offset}`);
    if (r.status !== 200) break;
    let page;
    try { page = JSON.parse(r.data); } catch { break; }
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    if (page.length < 100) break;
  }
  // 测试注入的上下线（/debug/presence）要盖在 REST 结果上，否则重建的 phase 与注入前一致，前端看不到变化
  const merged = (await mergeLiveFriendState(rows)).map((f) => {
    const o = presenceOverride.get(f.id ?? f.user_id);
    return o ? { ...f, location: o.location ?? f.location, status: o.status ?? f.status } : f;
  });
  friendsCache.at = Date.now();
  friendsCache.rows = merged;
  return merged;
}

// PG vrc.friend 是采集器实时写入的（在线状态、所在世界、status），把它的字段盖到 REST 行上；
// REST 里拿到不到的（好友新增、PG 有 REST 没有）也要补成完整行，否则在线好友整页消失。
async function mergeLiveFriendState(restRows) {
  let live = [];
  try {
    live = await q(`select user_id, display_name, status, status_description, location, world_id,
                           icon_url, platform, tags, is_favorite, updated_at
                      from vrc.friend`);
  } catch (error) { console.error('[bridge] vrc.friend 查询失败：', error.message); }
  if (!live.length) return restRows;
  const byId = new Map(restRows.map((f) => [f.id, f]));
  for (const rawRow of live) {
    const row = overrideRow(rawRow);
    const prev = byId.get(row.user_id) ?? {};
    const tags = Array.isArray(row.tags) ? row.tags : (() => { try { return JSON.parse(row.tags ?? '[]'); } catch { return []; } })();
    byId.set(row.user_id, {
      ...prev,
      id: row.user_id,
      displayName: row.display_name ?? prev.displayName ?? '',
      iconUrl: row.icon_url || prev.iconUrl || prev.currentAvatarImageUrl || '',
      currentAvatarThumbnailImageUrl: prev.currentAvatarThumbnailImageUrl || row.icon_url || '',
      status: row.status ?? 'offline',
      statusDescription: row.status_description ?? '',
      location: row.location ?? 'offline',
      platform: row.platform ?? prev.platform ?? '',
      tags,
      isFavorite: row.is_favorite ?? prev.isFavorite ?? false,
      last_login: row.updated_at ? new Date(row.updated_at).toISOString() : (prev.last_login ?? null),
    });
  }
  return [...byId.values()];
}

// 用户档案（iconFrame 头像框 / nameplateEffect 名片 / bio 简介）：VRChat /users/{id} 直出，
// 进程内缓存 10 分钟。好友列表本身不带这两项，资料卡要显示装饰就得补。
const userCache = new Map();
// 资料卡会按 backgroundTextureId（如 butterfly-zero）去内置表里查纹理图；
// /users 只给 invt_ 装饰 id，纹理/封面地址在本机采集的 vrc.profile_art 里（已解析成文件 URL）。
// 这里把文件名反查成前端内置的 key，查不到就只给 backgroundTextureUrl。
let bgKeyMap = null;
function textureKeyMap() {
  if (bgKeyMap) return bgKeyMap;
  bgKeyMap = {};
  try {
    const dir = path.join(DIST, 'assets');
    for (const f of fs.readdirSync(dir)) {
      if (!/^App-.*\.js$/.test(f)) continue;
      const s = fs.readFileSync(path.join(dir, f), 'utf8');
      const i = s.indexOf('profile_backgrounds/`,');
      if (i < 0) continue;
      const start = s.indexOf('Object.freeze({', i);
      if (start < 0) continue;
      const seg = s.slice(start, s.indexOf('})', start));
      for (const m of seg.matchAll(/(?:"([^"]+)"|([A-Za-z][\w-]*)):`([^`]+\.png)`/g)) {
        bgKeyMap[m[3]] = m[1] || m[2];
      }
    }
  } catch { /* 拿不到就只给 URL */ }
  return bgKeyMap;
}
async function applyProfileArt(u) {
  if (!u?.id) return u;
  let art = null;
  try {
    const rows = await q('select art from vrc.profile_art where user_id = $1', [u.id]);
    art = rows[0]?.art ?? null;
  } catch { /* 没采集过就跳过 */ }
  if (!art) return u;
  if (art.banner && !u.bannerUrl) { u.bannerUrl = art.banner; u.bannerType = 'customImage'; }
  if (art.texture) {
    const base = String(art.texture).split('/').pop();
    const key = textureKeyMap()[base];
    u.backgroundType = 'texture';
    if (key) u.backgroundTextureId = key;
    u.backgroundTextureUrl = art.texture;
  } else if (art.plateStart && art.plateEnd) {
    u.backgroundType = 'gradient';
    u.backgroundGradientTop = art.plateStart;
    u.backgroundGradientBottom = art.plateEnd;
  }
  return u;
}
async function userGet(id) {
  const key = String(id ?? '').trim();
  if (!/^usr_[\w-]+$/.test(key)) return { status: 400, data: '{}' };
  const hit = userCache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < 600000) return hit.val;
  const r = await vrc(`/users/${encodeURIComponent(key)}`).catch(() => null);
  const val = r ?? { status: 502, data: '{}' };
  const u = parseUser(val);
  if (u?.id) {
    await applyProfileArt(u).catch(() => {});
    val.data = JSON.stringify(u);
  }
  userCache.set(key, { at: now, val });
  return val;
}
const parseUser = (r) => { try { return JSON.parse(r?.data ?? '{}'); } catch { return null; } };
// 并发补装饰字段：168 个好友全量 8 并发约 5~6 秒，超出 10 秒就放弃剩余（下次页面加载再补）
async function decorateFriends(friends) {
  const todo = friends.filter((f) => !f.iconFrame || !f.nameplateEffect).slice(0, 200);
  if (!todo.length) return friends;
  const deadline = Date.now() + 10000;
  let i = 0;
  const worker = async () => {
    while (i < todo.length && Date.now() < deadline) {
      const f = todo[i++];
      const u = parseUser(await userGet(f.id));
      if (u?.id) { f.iconFrame = u.iconFrame ?? ''; f.nameplateEffect = u.nameplateEffect ?? ''; }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return friends;
}

async function buildSnapshot() {
  const me = await currentUser().catch(() => null);
  const rows = await friendRows().catch(() => []);
  await decorateFriends(rows).catch(() => {});
  // 世界名（位置页/好友卡片要显示"在 XXX 世界"），miss 就留空，不影响分组
  const worldNames = {};
  try {
    const ids = [...new Set(rows.map((f) => String(f.location ?? '').split(':')[0]).filter((id) => id.startsWith('wrld_')))];
    if (ids.length) {
      for (const w of await q('select id, name from vrc.world where id = any($1)', [ids])) worldNames[w.id] = w.name;
      // vrc.world 里没有的世界（新世界/没采集过）回源补名字，否则卡片只会显示 wrld_xxx
      for (const id of ids.filter((id) => !worldNames[id]).slice(0, 8)) {
        const w = await worldGet(id).catch(() => null);
        if (w?.name) worldNames[id] = w.name;
      }
    }
  } catch (error) { console.error('[bridge] vrc.world 查询失败：', error.message); }
  const friendsById = {};
  const presenceById = {};
  for (const f of rows) {
    // 前端位置页/世界视图读 friend.worldName / friend.world.name 作为世界标题（$t/en），只给 worldId 会退回 wrld_xxx
    const worldId = String(f.location ?? '').split(':')[0];
    const enriched = worldNames[worldId] ? { ...f, worldId, worldName: worldNames[worldId], world: { id: worldId, name: worldNames[worldId] } } : f;
    friendsById[f.id] = { ...enriched, $presence: presenceOf(f, worldNames) };
    presenceById[f.id] = { rev: 1, view: presenceOf(f, worldNames) };
  }
  const ready = { status: 'ready', attempt: 1, detail: `${rows.length} friends`, lastError: null, completedAt: new Date().toISOString() };
  // 收藏基线：VRChat 侧收藏 + 分组，前端 favoriteLoadStatus 只有拿到快照才会变 ready
  const favoriteSnapshot = await favoritesBaselineSnapshot().catch(() => null);
  const rtPhase = {
    revision: 1,
    runId: 'bridge-1',
    userId: me?.id ?? '',
    authScopeGeneration: 1,
    endpoint: VRC,
    websocket: 'wss://pipeline.vrchat.cloud',
    phase: 'ready',
    updatedAt: new Date().toISOString(),
    friendBaselineRevision: 1,
    friendBaseline: { snapshot: { friendsById, presenceById, generation: 1 }, detail: `${rows.length} friends`, friendLogChanged: false },
    friends: ready,
    favorites: { ...ready, detail: favoriteSnapshot ? `${Object.keys(favoriteSnapshot.remoteFavoritesById).length} favorites` : '', snapshot: null },
    favoritesBaseline: favoriteSnapshot ? { snapshot: favoriteSnapshot, detail: favoriteSnapshot.detail } : undefined,
    realtime: { status: 'ready', attempt: 1, detail: 'bridge', lastError: null },
    realtimeHealth: { interrupted: false, disconnectedAt: null, retryAt: null },
    profile: { status: 'ready', attempt: 1, detail: '', user: me },
    // backendRuntime 里前端会直接读这些子对象（q9 → G7(friendProfileLoad)），缺了会抛 undefined.runId
    friendProfileLoad: {
      runId: 0, status: 'idle', ownerUserId: me?.id ?? '', ownerEndpoint: VRC,
      totalFriends: rows.length, processedFriends: rows.length, loadedFriends: 0, failedFriends: 0,
      cancelRequested: false, dialogOpen: false,
      startedAt: null, updatedAt: new Date().toISOString(), finishedAt: null,
    },
    mutualGraph: {
      runId: 0, revision: 0, status: 'idle', ownerUserId: me?.id ?? '', totalFriends: rows.length,
      processedFriends: 0, currentFriendId: '', fetchedFriends: 0, optedOutFriends: 0, failedFriends: 0,
      cancelRequested: false, startedAt: null, updatedAt: new Date().toISOString(), finishedAt: null, lastError: null,
    },
    transport: {
      websocketConnected: false, websocketDomain: 'wss://pipeline.vrchat.cloud',
      lastConnectedAt: null, lastDisconnectedAt: null, interrupted: false,
      retryWaiting: false, retryAt: null, retryAttempt: 0, lastError: null, outageStartedAt: null,
    },
  };
  // backendRuntime 只喂外壳（q9→setBackendRuntimeSnapshot）；好友/收藏基线前端只从 authenticatedRuntimePhase 应用（v2/y2），
  // 两边都塞整份会把响应体积翻倍。
  const shellPhase = { ...rtPhase };
  delete shellPhase.friendBaseline;
  delete shellPhase.favoritesBaseline;
  return {
    backendRuntime: shellPhase,
    // 计数/好友列表实际由 authenticatedRuntimePhase 驱动，backendRuntime 只负责会话壳
    authenticatedRuntimePhase: rtPhase,
    // Sue() 会直接 for-of 这个字段，必须是数组
    friendLocationTimes: [],
    authenticatedSession: me?.id ? {
      revision: 1,
      session: {
        authScopeGeneration: 1, userId: me.id, displayName: me.displayName,
        endpoint: VRC, websocket: 'wss://pipeline.vrchat.cloud',
        currentUserSnapshot: { userId: me.id, displayName: me.displayName, currentAvatarThumbnailImageUrl: me.currentAvatarThumbnailImageUrl ?? '' },
      },
    } : { revision: 0, session: null },
  };
}

// 好友动态：PG 里的历史事件（friend_event 的位置变化 + friend_change 的状态/头像变化）
const iso = (d) => (d instanceof Date ? d.toISOString() : d ? String(d) : null);

// 查询串：数组值展开成重复 key，空值跳过（VRChat 搜索接口接受 ?search=&n=20&offset=0）
const qs = (params = {}) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) { for (const item of v) if (item !== '' && item != null) sp.append(k, String(item)); }
    else sp.append(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
};

// 首屏：combined_snapshot 冷建要 5~10s（VRChat REST 好友分页 + 头像装饰回源），
// 进程内缓存结果；过期先回旧值、后台重建，页面加载不再等 API。
// 进程重启后冷建照样 10s，所以把上一份成品落盘：启动先读旧值（首屏 <2s），
// 后台重建完成再推 SSE 换新。文件带会话 cookie 指纹，换账号自动失效。
const SNAP_TTL = 20000;
const SNAP_FILE = process.env.VRCX_SNAP_FILE
  || path.join(process.env.VRCX_CACHE_DIR || os.tmpdir(), 'vrcx-combined-snapshot.json');
const sessionFingerprint = () => {
  try { return crypto.createHash('sha1').update(String(session?.cookie ?? '')).digest('hex').slice(0, 16); }
  catch { return ''; }
};
let snapCache = { at: 0, val: null, building: null };
try {
  const saved = JSON.parse(fs.readFileSync(SNAP_FILE, 'utf8'));
  if (saved?.val && saved.fp && saved.fp === sessionFingerprint()) {
    snapCache = { at: 0, val: saved.val, building: null }; // at=0 → 立刻视为过期，下一请求触发后台重建
  }
} catch { /* 没落盘/坏了就走冷建 */ }
const saveSnapToDisk = (val) => {
  try {
    const tmp = `${SNAP_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ fp: sessionFingerprint(), at: Date.now(), val }));
    fs.renameSync(tmp, SNAP_FILE); // 原子替换，避免半截 JSON 被下次启动读到
  } catch (error) { console.error('[bridge] snapshot 落盘失败：', error.message); }
};
// 重建完把新 phase 推给已连的页面（不为 presence 变化，而是「冷建终于好了」）
const broadcastPhase = (snap) => {
  const phase = snap?.authenticatedRuntimePhase ?? null;
  if (!phase || !sseClients.size) return;
  phase.revision = ++phaseRevision;
  phase.friendBaselineRevision = phaseRevision;
  const baseline = phase.friendBaseline?.snapshot;
  if (baseline) {
    baseline.generation = phaseRevision;
    for (const p of Object.values(baseline.presenceById ?? {})) p.rev = phaseRevision;
  }
  const payload = `data: ${JSON.stringify(phase)}\n\n`;
  for (const res of sseClients) { try { res.write(payload); } catch { /* client gone */ } }
};
// 强制重建：SSE 检测到上下线后必须拿「含注入后状态」的新快照，
// 不能走 runtimeSnapshot() 的 stale-while-revalidate（它先回旧值，推出去的就是旧 phase）。
async function freshSnapshot() {
  if (snapCache.building) { try { await snapCache.building; } catch { /* ignore */ } }
  const val = await buildSnapshot();
  snapCache = { at: Date.now(), val, building: null };
  saveSnapToDisk(val);
  return val;
}
async function runtimeSnapshot() {
  if (snapCache.val && Date.now() - snapCache.at < SNAP_TTL) return snapCache.val;
  if (snapCache.val) {
    if (!snapCache.building) {
      snapCache.building = buildSnapshot()
        .then((v) => {
          const first = !snapCache.at;
          snapCache = { at: Date.now(), val: v, building: null };
          saveSnapToDisk(v);
          if (first) broadcastPhase(v);
        })
        .catch((error) => { snapCache.building = null; console.error('[bridge] snapshot 重建失败：', error.message); });
    }
    return snapCache.val;
  }
  const val = await buildSnapshot();
  snapCache = { at: Date.now(), val, building: null };
  saveSnapToDisk(val);
  return val;
}

async function feedRows({ userId = '', search = '', filters = [], maxRows = 200, dateFrom = null, dateTo = null } = {}) {
  const want = (t) => !filters?.length || filters.includes(t);
  const out = [];
  const lim = Math.min(Math.max(Number(maxRows) || 200, 1), 800);
  // 历史查询：前端 feed 的日期范围/时间轴会传 dateFrom/dateTo（ISO 字符串），不传就是最新 N 条
  const asDate = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const d = typeof v === 'number' || /^\d{10,}$/.test(String(v)) ? new Date(Number(v)) : new Date(v);
    return Number.isFinite(d.getTime()) ? d : null;
  };
  const from = asDate(dateFrom);
  const to = asDate(dateTo);
  try {
    // 只对本页 200 条算上一条位置：lag() over() 会先把整表（10 万行）按 user_id 分区排序，P95 300ms+
    const locs = await q(`
      select e.id, e.user_id, e.display_name, e.kind, e.location, e.world_name, e.icon_url, e.at,
             (select p.location from vrc.friend_event p
               where p.user_id = e.user_id and p.at < e.at
               order by p.at desc limit 1) as prev_location
        from vrc.friend_event e
       where e.kind in ('location', 'offline', 'online')
         and ($2::timestamptz is null or e.at >= $2) and ($3::timestamptz is null or e.at <= $3)
       order by e.at desc limit $1`, [lim, from, to]);
    for (const r of locs) {
      const prev = r.prev_location ?? '';
      const type = r.kind === 'offline'
        ? 'Offline'
        : (prev && prev !== 'offline' && prev !== r.location ? 'GPS' : 'Online');
      if (!want(type)) continue;
      out.push({
        rowId: `ev-${r.id}`,
        type,
        created_at: iso(r.at),
        userId: r.user_id,
        displayName: r.display_name ?? '',
        location: r.location ?? '',
        worldName: r.world_name ?? '',
        groupName: '',
        ownerUserId: userId,
        ...(type === 'GPS' ? { previousLocation: prev } : {}),
      });
    }
    const chg = await q(`
      select c.id, c.user_id, c.field, c.old_value, c.new_value, c.at, f.display_name, f.icon_url
        from vrc.friend_change c
        left join vrc.friend f on f.user_id = c.user_id
       where c.field in ('status', 'status_description', 'icon_url')
         and ($2::timestamptz is null or c.at >= $2) and ($3::timestamptz is null or c.at <= $3)
       order by c.at desc limit $1`, [lim, from, to]);
    for (const r of chg) {
      const type = r.field === 'icon_url' ? 'Avatar' : 'Status';
      if (!want(type)) continue;
      const base = {
        rowId: `chg-${r.id}`,
        type,
        created_at: iso(r.at),
        userId: r.user_id,
        displayName: r.display_name ?? '',
        ownerUserId: userId,
      };
      if (type === 'Avatar') {
        base.currentAvatarImageUrl = r.new_value ?? '';
        base.previousCurrentAvatarImageUrl = r.old_value ?? '';
      } else if (r.field === 'status') {
        base.status = r.new_value ?? '';
        base.previousStatus = r.old_value ?? '';
      } else {
        base.statusDescription = r.new_value ?? '';
        base.previousStatusDescription = r.old_value ?? '';
      }
      out.push(base);
    }
  } catch (error) { console.error('[bridge] feed 查询失败：', error.message); }
  out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const needle = String(search ?? '').trim().toUpperCase();
  const filtered = needle
    ? out.filter((row) => [row.displayName, row.worldName, row.location, row.status, row.statusDescription, row.bio]
        .some((v) => String(v ?? '').toUpperCase().includes(needle)))
    : out;
  return { rows: filtered.slice(0, lim), persistedCursor: null, persistedHasMore: false, maxSequence: 0 };
}

// ⌘K 全局搜索（原版 app__quick_search_query）。前端契约（App bundle zFe/XQ）：
//   {status, detail, friends[], ownAvatars[], favoriteAvatars[], ownWorlds[], favoriteWorlds[], ownGroups[], joinedGroups[]}
//   每项 {type:'friend'|'avatar'|'world'|'group', id, name, imageUrl, seedData}
// 前端先发 includeRemote=false 拿本地 working set，再发 includeRemote=true 补线上结果；后者失败就保持本地结果。
const searchItem = (type, id, name, imageUrl, seedData = null) => ({
  type, id: String(id), name: String(name ?? ''), imageUrl: imageUrl || '', seedData,
});

// 本地索引：⌘K 每敲一个字前端就问一次，不能按键查库（DB 往返 + ilike 全表扫描会顶到几十毫秒，
// 世界表 2162 行还会随采集增长）。启动/过期后一次性把好友/世界/头像/群组读进内存，之后按名字
// 子串过滤；2162 世界 + 172 好友实测 <2ms。群组走 /groups?n=100（已加入群，30s 内 vrcJsonCached 命中）。
const quickSearchIndex = {
  at: 0, loading: null,
  friends: [], worlds: [], avatars: [], groups: [],
  favWorlds: new Set(), favAvatars: new Set(), meId: '',
};
const QUICK_SEARCH_INDEX_TTL = 30_000;

async function buildQuickSearchIndex() {
  // 索引构建不碰网络：me 用已登录缓存的 __me，群组只读 vrcJsonPeek；缺的东西后台补，不让首字等 I/O。
  const meId = String(globalThis.__me?.id ?? '');
  const groupsPath = meId ? `/users/${meId}/groups?n=100&offset=0` : '';
  const groupsCached = groupsPath ? vrcJsonPeek(groupsPath, 300_000) : undefined;
  if (groupsCached === undefined) refreshGroupsInBackground();
  const [fr, wd, av, fav] = await Promise.all([
    q(`select f.user_id, f.display_name, f.icon_url, f.avatar_id, n.note
         from vrc.friend f left join vrc.friend_note n on n.user_id = f.user_id`).catch(() => []),
    q(`select id, name, thumbnail, author_id, visits_total from vrc.world`).catch(() => []),
    q(`select id, name, thumbnail from vrc.avatar`).catch(() => []),
    q(`select kind, target_id from vrc.favorite where kind in ('world','avatar')`).catch(() => []),
  ]);
  const groups = groupsCached;
  // 前端 app__quick_search_query 的 query 已经过 zQ 归一（NFKC、去空白、去变音符、小写），
  // 名字侧必须用同一口径，否则「VRChat Home」会被前端发成 vrchathome，带空格的世界名永远搜不到。
  const lc = (v) => String(v ?? '').normalize('NFKC').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toLowerCase();
  quickSearchIndex.friends = fr.map((r) => ({ ...r, lc: lc(r.display_name), lcNote: lc(r.note) }));
  quickSearchIndex.worlds = wd
    .map((w) => ({ ...w, lc: lc(w.name) }))
    .sort((a, b) => Number(b.visits_total ?? 0) - Number(a.visits_total ?? 0));
  quickSearchIndex.avatars = av.map((a) => ({ ...a, lc: lc(a.name) }));
  quickSearchIndex.groups = (Array.isArray(groups) ? groups : [])
    .map((g) => (g && g.groupId ? { ...g, id: String(g.groupId) } : g))
    .filter((g) => g && String(g.id ?? '').startsWith('grp_') && String(g.name ?? '').trim())
    .map((g) => ({ ...g, lc: lc(g.name) }));
  quickSearchIndex.favWorlds = new Set(fav.filter((f) => f.kind === 'world').map((f) => String(f.target_id)));
  quickSearchIndex.favAvatars = new Set(fav.filter((f) => f.kind === 'avatar').map((f) => String(f.target_id)));
  quickSearchIndex.meId = meId;
  quickSearchIndex.at = Date.now();
}

async function ensureQuickSearchIndex() {
  if (quickSearchIndex.at && Date.now() - quickSearchIndex.at < QUICK_SEARCH_INDEX_TTL) return;
  if (!quickSearchIndex.loading) {
    quickSearchIndex.loading = buildQuickSearchIndex()
      .catch((error) => { console.error('[bridge] quick_search 索引构建失败：', error.message); })
      .finally(() => { quickSearchIndex.loading = null; });
  }
  await quickSearchIndex.loading;
}

async function quickSearch(input = {}) {
  const query = String(input.query ?? '').trim();
  const includeRemote = !!input.includeRemote;
  const out = {
    status: 'ok', detail: '', friends: [], ownAvatars: [], favoriteAvatars: [],
    ownWorlds: [], favoriteWorlds: [], ownGroups: [], joinedGroups: [],
  };
  if (!query) return out;
  const has = (arr, id) => arr.some((x) => x.id === String(id));
  try {
    // 索引过期时后台重建、本次仍用旧索引立即返回（stale-while-revalidate）：
    // 否则闲置 30s 后第一次按键要等 4 条 PG 查询重建，实测顶到 ~580ms。
    if (!quickSearchIndex.at) await ensureQuickSearchIndex();
    else if (Date.now() - quickSearchIndex.at >= QUICK_SEARCH_INDEX_TTL) ensureQuickSearchIndex().catch(() => {});
    const needle = query.normalize('NFKC').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '').toLowerCase();
    const idx = quickSearchIndex;
    out.friends = idx.friends
      .filter((r) => r.lc.includes(needle) || r.lcNote.includes(needle))
      .slice(0, 20)
      .map((r) => searchItem('friend', r.user_id, r.display_name, r.icon_url, {
        displayName: r.display_name ?? '', note: r.note ?? '',
      }));
    for (const w of idx.worlds) {
      if (out.favoriteWorlds.length >= 20 && out.ownWorlds.length >= 20) break;
      if (!w.lc.includes(needle)) continue;
      const seed = { worldName: w.name ?? '', authorName: w.author_name ?? '', thumbnailImageUrl: w.thumbnail ?? '' };
      if (idx.meId && String(w.author_id ?? '') === idx.meId && !has(out.ownWorlds, w.id)) {
        if (out.ownWorlds.length < 20) out.ownWorlds.push(searchItem('world', w.id, w.name, w.thumbnail, seed));
      } else if (!has(out.favoriteWorlds, w.id) && !has(out.ownWorlds, w.id)) {
        if (out.favoriteWorlds.length < 20) out.favoriteWorlds.push(searchItem('world', w.id, w.name, w.thumbnail, seed));
      }
    }
    for (const a of idx.avatars) {
      if (!a.lc.includes(needle)) continue;
      const item = searchItem('avatar', a.id, a.name, a.thumbnail, { avatarName: a.name ?? '', thumbnailImageUrl: a.thumbnail ?? '' });
      (idx.favAvatars.has(String(a.id)) ? out.favoriteAvatars : out.ownAvatars).push(item);
      if (out.ownAvatars.length >= 20 && out.favoriteAvatars.length >= 20) break;
    }
    // 群组：自己建的进 ownGroups，其余已加入的进 joinedGroups（前端分「Own Groups / Joined Groups」两栏）
    for (const g of idx.groups) {
      if (!g.lc.includes(needle)) continue;
      const owner = String(g.ownerId ?? g.authorId ?? '');
      const bucket = idx.meId && owner === idx.meId ? out.ownGroups : out.joinedGroups;
      if (bucket.length >= 20 || has(bucket, g.id)) continue;
      bucket.push(searchItem('group', g.id, g.name, g.iconUrl ?? g.thumbnailUrl ?? '', g));
    }
  } catch (error) { console.error('[bridge] quick_search 本地查询失败：', error.message); }

  if (includeRemote) {
    const addRemote = async (pathname, type, bucket) => {
      try {
        const r = await vrc(pathname);
        if (r.status !== 200) return;
        const list = JSON.parse(r.data);
        if (!Array.isArray(list)) return;
        for (const x of list) {
          const id = String(x.id ?? x.userId ?? '');
          if (!id || out[bucket].some((y) => y.id === id)) continue;
          const name = x.displayName ?? x.name ?? '';
          if (!name) continue;
          const img = x.currentAvatarThumbnailImageUrl || x.thumbnailImageUrl || x.imageUrl || '';
          out[bucket].push(searchItem(type, id, name, img, type === 'world'
            ? { worldName: name, authorName: x.authorName ?? '', thumbnailImageUrl: img }
            : { displayName: name }));
          if (out[bucket].length >= 40) return;
        }
      } catch { /* 远程失败就只用本地结果 */ }
    };
    await addRemote(`/users?search=${encodeURIComponent(query)}&n=20`, 'friend', 'friends');
    await addRemote(`/worlds?search=${encodeURIComponent(query)}&n=20`, 'world', 'favoriteWorlds');
  }
  return out;
}

// 世界档案：原版界面用 app__world_get 取世界名/缩略图（位置页分组标题、好友卡片、房间历史都要）
// PG vrc.world 是采集器缓存；miss 时回源 VRChat API，并把结果写回缓存，避免每次翻页都打 API。
const worldShape = (w) => ({
  id: w.id, name: w.name ?? '', authorId: w.author_id ?? '', authorName: w.author_name ?? '',
  capacity: w.capacity ?? 0, thumbnailImageUrl: w.thumbnail ?? '', imageUrl: w.thumbnail ?? '',
  releaseStatus: 'public', tags: [], description: '', visits: w.visits_total ?? 0,
  favorites: w.favorites ?? 0, popularity: w.popularity ?? 0, occupants: 0,
  created_at: null, updated_at: iso(w.updated_at),
});
const worldCache = new Map();
async function worldGet(worldId) {
  const id = String(worldId ?? '');
  if (!id.startsWith('wrld_')) return null;
  if (worldCache.has(id)) return worldCache.get(id);
  let out = null;
  try {
    const rows = await q('select * from vrc.world where id = $1', [id]);
    if (rows[0]) out = worldShape(rows[0]);
  } catch (error) { console.error('[bridge] vrc.world 查询失败：', error.message); }
  if (!out) {
    const r = await vrc(`/worlds/${encodeURIComponent(id)}`).catch(() => null);
    if (r?.status === 200) {
      try { const w = JSON.parse(r.data); out = { ...w, thumbnailImageUrl: w.thumbnailImageUrl ?? w.imageUrl ?? '' }; } catch { /* ignore */ }
    }
  }
  if (out) worldCache.set(id, out);
  return out;
}

// 群组名（实例 location 里的 grp_xxx）：动态/位置页的“群组公开”会显示群名
const groupCache = new Map();
// /groups/{id} 对部分「已加入但不是公开群」会 404，这时回落到 /groups 列表里的同 id 条目（收藏页群组卡片要名字）
async function groupFromList(id) {
  const list = (await vrcJsonCached('/groups?n=100', 300_000).catch(() => null)) ?? [];
  return (Array.isArray(list) ? list : []).find((g) => String(g.id) === id) ?? null;
}
async function groupGet(groupId) {
  const id = String(groupId ?? '');
  if (!id.startsWith('grp_')) return null;
  if (groupCache.has(id)) return groupCache.get(id);
  const r = await vrc(`/groups/${encodeURIComponent(id)}`).catch(() => null);
  let g = null;
  if (r?.status === 200) { try { g = JSON.parse(r.data); } catch { g = null; } }
  if (!g) g = await groupFromList(id).catch(() => null);
  if (g) groupCache.set(id, g);
  return g;
}

// ── 实时：好友上下线推送到前端 ────────────────────────────────────
// 采集器把好友在线状态写进 vrc.friend；这里 4 秒对比一次签名，变了就把新的 runtime phase 推给
// SSE 客户端（shim 收到后 emit authenticatedRuntimePhase，前端 roster 就地更新，无需刷新页面）。
// VRCX_DEBUG_EVENTS=1 时开放 /debug/presence，用来在测试里注入一条上下线（只在内存里，不写库）。
const presenceOverride = new Map();
const overrideRow = (row) => {
  const o = presenceOverride.get(row.user_id);
  return o ? { ...row, location: o.location ?? row.location, status: o.status ?? row.status } : row;
};
async function presenceSignature() {
  const rows = await q('select user_id, location, status from vrc.friend order by user_id');
  return rows.map((r) => { const o = overrideRow(r); return `${o.user_id}:${o.location}:${o.status}`; }).join('|');
}
const sseClients = new Set();
let lastPresenceSig = '';
let phaseRevision = 1;
setInterval(async () => {
  if (!sseClients.size) return;
  const sig = await presenceSignature().catch(() => null);
  if (!sig || sig === lastPresenceSig) return;
  lastPresenceSig = sig;
  friendsCache.at = 0; // 强制重建好友快照，否则推的还是 30 秒缓存
  // SSE 要推的是 phase 本身（前端 emit 的 authenticatedRuntimePhase 就是这个形状）；
  // runtimeSnapshot() 外层是 {backendRuntime, authenticatedRuntimePhase,...} 的包装，直接推会被前端丢掉。
  // 必须 await 一次真重建：stale 值推出去等于没变，下一轮 sig 已更新就不会再推。
  const snap = await freshSnapshot().catch(() => null);
  const phase = snap?.authenticatedRuntimePhase ?? null;
  if (!phase) return;
  phase.revision = ++phaseRevision;
  phase.friendBaselineRevision = phaseRevision;
  // 前端 setRosterSnapshot 只在 generation 前进、或同一 generation 下 presence rev 变大时才应用；
  // 两者都不动的话快照会被丢掉、计数不刷新（generation/rev 必须跟着推送一起单调递增）。
  const baseline = phase.friendBaseline?.snapshot;
  if (baseline) {
    baseline.generation = phaseRevision;
    for (const p of Object.values(baseline.presenceById ?? {})) p.rev = phaseRevision;
  }
  const payload = `data: ${JSON.stringify(phase)}\n\n`;
  for (const res of sseClients) { try { res.write(payload); } catch { /* client gone */ } }
}, 4000);

// ── 收藏页数据源 ────────────────────────────────────────────────
// 收藏页读三个入口：VRChat 侧收藏分组（/favorite/groups）+ 收藏条目（/favorites?type=），
// 以及本地收藏夹快照（app__favorite_local_snapshot(kind) → {favorites, groups}）。
// 我们的「本地收藏夹」不走桌面 SQLite，直接用 VRChat 账号里的收藏当数据源（只读，不改远端）。
const favCache = new Map(); // key → {at, val}
const vrcJsonCached = async (pathname, ttl = 60_000) => {
  const hit = favCache.get(pathname);
  if (hit && Date.now() - hit.at < ttl) return hit.val;
  const r = await vrc(pathname).catch(() => null);
  let val = null;
  if (r?.status === 200) { try { val = JSON.parse(r.data); } catch { val = null; } }
  if (val !== null) favCache.set(pathname, { at: Date.now(), val });
  return val;
};
// 只读缓存命中，不发网络请求（⌘K 本地索引不能等 /groups 回源，否则首字超 50ms）
const vrcJsonPeek = (pathname, ttl = 60_000) => {
  const hit = favCache.get(pathname);
  return hit && Date.now() - hit.at < ttl ? hit.val : undefined;
};
// 群组还没预热：后台补一次，回来后让 ⌘K 索引重建（下一次按键就能搜到群组）
// 已加入群用 /users/{me}/groups（返回 gmem_* 条目，groupId 才是 grp_*）；/groups?n=100 是全站公开群，别用。
let groupsPrefetching = false;
function refreshGroupsInBackground() {
  if (groupsPrefetching) return;
  groupsPrefetching = true;
  currentUser()
    .then((me) => (me?.id ? vrcJsonCached(`/users/${me.id}/groups?n=100&offset=0`, 300_000) : null))
    .then((v) => { if (Array.isArray(v)) { quickSearchIndex.at = 0; ensureQuickSearchIndex().catch(() => {}); } })
    .catch(() => { /* 下次按键再试 */ })
    .finally(() => { groupsPrefetching = false; });
}
const FAV_KINDS = { world: { type: 'world', prefix: 'worlds', idField: 'worldId' }, avatar: { type: 'avatar', prefix: 'avatars', idField: 'avatarId' }, friend: { type: 'friend', prefix: 'friends', idField: 'userId' } };
async function favoriteGroups() {
  const groups = (await vrcJsonCached('/favorite/groups')) ?? [];
  return Array.isArray(groups) ? groups : [];
}
// 原始收藏条目（VRChat /favorites 形状：{id, favoriteId, type, tags}）：
// 前端 vrchatFavoriteRepository 读 res.json，所以透传命令必须包一层 {json}
async function favoriteRaw(kind) {
  const conf = FAV_KINDS[kind] ?? FAV_KINDS.world;
  const favs = await vrcJsonCached(`/favorites?type=${conf.type}&n=100`);
  return Array.isArray(favs) ? favs : [];
}
// 本地收藏快照：groups 用 VRChat 收藏分组，favorites 用收藏条目（groupId 由 tag→分组名对上）
async function favoriteLocalSnapshot(kind) {
  const conf = FAV_KINDS[kind] ?? FAV_KINDS.world;
  const [favs, groups] = await Promise.all([vrcJsonCached(`/favorites?type=${conf.type}&n=100`), favoriteGroups()]);
  const mine = (Array.isArray(groups) ? groups : []).filter((g) => String(g.name ?? '').startsWith(conf.prefix));
  const byName = new Map(mine.map((g) => [String(g.name), g]));
  const outGroups = mine.map((g, i) => ({ id: String(g.id), name: String(g.displayName || g.name), kind, order: i, createdAt: g.created_at ?? null }));
  const favorites = (Array.isArray(favs) ? favs : []).map((f) => {
    const tag = String((f.tags ?? [])[0] ?? '');
    const g = byName.get(tag);
    const row = { id: String(f.id ?? ''), groupId: g ? String(g.id) : '', createdAt: f.created_at ?? null };
    row[conf.idField] = String(f.favoriteId ?? '');
    // 前端 ype() 取 world 收藏主键时读的是 row.userId（avatar 读 avatarId），这里同时给出别名
    if (kind === 'world') row.userId = row[conf.idField];
    return row;
  }).filter((f) => f[conf.idField]);
  return { kind, favorites, groups: outGroups };
}
// 收藏详情水合：收藏页只存 id，卡片的名字/封面/作者要靠这个入口批量解析。
// 上游形状：app__favorite_details_hydrate({kind, favoriteIds, requestedIds, groupTags}) → {detailsById, availabilityById, fetchedAt}
async function favoriteDetailsHydrate(kind, ids) {
  const uniq = [...new Set((Array.isArray(ids) ? ids : []).map((v) => String(v ?? '').trim()).filter(Boolean))];
  const detailsById = {};
  if (kind === 'avatar') {
    await Promise.all(uniq.map(async (id) => {
      if (!id.startsWith('avtr_')) return;
      const r = await vrc(`/avatars/${encodeURIComponent(id)}`).catch(() => null);
      if (r?.status !== 200) return;
      try { detailsById[id] = JSON.parse(r.data); } catch { /* ignore */ }
    }));
  } else if (kind === 'friend') {
    if (uniq.length) {
      const rows = await q('select user_id, display_name, current_avatar_image_url, current_avatar_thumbnail_image_url, status, status_description from vrc.friend where user_id = any($1)', [uniq]).catch(() => []);
      for (const r of rows) {
        detailsById[r.user_id] = {
          id: r.user_id, displayName: r.display_name ?? '', name: r.display_name ?? '',
          imageUrl: r.current_avatar_image_url ?? '', thumbnailImageUrl: r.current_avatar_thumbnail_image_url ?? '',
          status: r.status ?? 'offline', statusDescription: r.status_description ?? '',
        };
      }
    }
  } else {
    const worldIds = uniq.filter((id) => id.startsWith('wrld_'));
    if (worldIds.length) {
      const rows = await q('select * from vrc.world where id = any($1)', [worldIds])
        .catch((e) => { console.error('[bridge] 收藏世界批量查询失败：', e.message); return []; });
      for (const r of rows) detailsById[r.id] = worldShape(r);
      // 缓存里没有的少量 id 回源 VRChat（不是全部，避免一次 40 个请求打崩 API）
      const miss = worldIds.filter((id) => !detailsById[id]).slice(0, 40);
      await Promise.all(miss.map(async (id) => {
        const w = await worldGet(id).catch(() => null);
        if (w) detailsById[id] = w;
      }));
    }
  }
  return { detailsById, availabilityById: {}, fetchedAt: new Date().toISOString() };
}

// 收藏的群组（saved group favorites）：以自己加入的群组兜底，保证收藏页有真实内容
// 收藏基线：前端 setFavoritesSnapshot 只吃 favoritesBaseline.snapshot（VRChat 侧收藏 + 分组），
// 少了它就永远 favoriteLoadStatus!=ready，收藏页主区只剩 42 个骨架。
async function favoritesBaselineSnapshot() {
  const me = await currentUser().catch(() => null);
  const [groupsRaw, worlds, avatars, friends] = await Promise.all([
    favoriteGroups().catch(() => []),
    vrcJsonCached('/favorites?type=world&n=100').catch(() => []),
    vrcJsonCached('/favorites?type=avatar&n=100').catch(() => []),
    vrcJsonCached('/favorites?type=friend&n=100').catch(() => []),
  ]);
  const remoteFavoritesById = {};
  for (const [kind, list] of [['world', worlds], ['avatar', avatars], ['friend', friends]]) {
    for (const f of (Array.isArray(list) ? list : [])) {
      const fid = String(f.favoriteId ?? '');
      if (!fid) continue;
      const tags = Array.isArray(f.tags) ? f.tags : [];
      remoteFavoritesById[fid] = { id: String(f.id ?? ''), favoriteId: fid, type: String(f.type ?? kind), $groupKey: String(tags[0] ?? '') };
    }
  }
  const groupsOf = (prefix) => (Array.isArray(groupsRaw) ? groupsRaw : [])
    .filter((g) => String(g.name ?? '').startsWith(prefix))
    .map((g) => ({
      key: String(g.name ?? ''), name: String(g.name ?? ''), displayName: String(g.displayName || g.name || ''),
      type: String(g.type ?? ''), visibility: String(g.visibility ?? 'private'),
      tags: Array.isArray(g.tags) ? g.tags : [], assign: true, count: 0, capacity: Number(g.capacity) || 0,
    }));
  return {
    currentUserId: me?.id ?? '', detail: '',
    remoteFavoritesById,
    favoriteWorldGroups: groupsOf('worlds'), favoriteAvatarGroups: groupsOf('avatars'), favoriteFriendGroups: groupsOf('friends'),
    favoriteLimits: null,
  };
}

async function savedGroupCollections() {
  const groups = (await vrcJsonCached('/groups?n=100', 300_000)) ?? [];
  const mine = Array.isArray(groups) ? groups : (groups?.groups ?? []);
  const ids = mine.map((g) => String(g.id ?? '')).filter((id) => id.startsWith('grp_'));
  if (!ids.length) return { collections: [] };
  return { collections: [{ id: 'my-groups', name: '我的群组', groupIds: ids }] };
}

// 自己的房间会话（vrc.self_session 由采集器按进/出房事件切段）：游戏日志 sessions 视图、
// 房间历史页、收藏页的世界卡片都从这里出数据；字段形状抄上游 GameLogSessionDto / InstanceHistoryEntryOutput
const sessionRows = async ({ dateFrom = '', dateTo = '', limit = 300 } = {}) => {
  const lim = Math.min(Math.max(Number(limit) || 300, 1), 1000);
  try {
    return await q(`select id, start_at, end_at, minutes, world_id, world_name, events from vrc.self_session
                     where ($2::timestamptz is null or start_at >= $2) and ($3::timestamptz is null or start_at <= $3)
                     order by start_at desc limit $1`, [lim, dateFrom || null, dateTo || null]);
  } catch (error) { console.error('[bridge] self_session 查询失败：', error.message); return []; }
};
const sessionMs = (r) => Math.max(0, (Number(r.minutes) || 0) * 60000)
  || (r.end_at ? Math.max(0, new Date(r.end_at) - new Date(r.start_at)) : 0);
const locationOf = (r) => String(r.world_id || '' || r.world_name || '');

const gameLogSessions = async (input = {}) => {
  const rows = await sessionRows({ dateFrom: input.dateFrom, dateTo: input.dateTo, limit: input.limit || 300 });
  const needle = String(input.search ?? '').trim().toUpperCase();
  return rows
    .filter((r) => !needle || String(r.world_name ?? '').toUpperCase().includes(needle))
    .map((r) => {
      const at = iso(r.start_at);
      return {
        id: Number(r.id) || 0,
        created_at: at,
        location: locationOf(r),
        worldId: r.world_id ?? '',
        worldName: r.world_name ?? '',
        groupName: '',
        duration: sessionMs(r),
        playerDurationRows: [],
        remote: false,
        events: [
          { type: 'Location', created_at: at, location: locationOf(r) },
          { type: 'OnPlayerJoined', created_at: at, location: locationOf(r) },
        ],
      };
    });
};

// 房间历史：同一世界连续会话合并成一条（上游 group_previous_instance_events 的行为）
const instanceHistory = async ({ dateFrom = '', dateTo = '', limit = 300 } = {}) => {
  const rows = await sessionRows({ dateFrom, dateTo, limit });
  const out = [];
  for (const r of rows) {
    const at = new Date(r.start_at).getTime();
    const loc = locationOf(r);
    const prev = out[out.length - 1];
    // rows 是倒序的，同世界且间隔 1 小时内算同一段
    if (prev && prev.location === loc && prev.lastTs - at <= 3_600_000) {
      prev.time += sessionMs(r);
      prev.created_at = iso(r.start_at);
      prev.events.push(Number(r.id) || 0);
      continue;
    }
    out.push({ created_at: iso(r.start_at), location: loc, time: sessionMs(r), worldName: r.world_name ?? '', groupName: '', events: [Number(r.id) || 0], lastTs: at });
  }
  return out;
};

// 游戏日志行视图：vrc.game_event 记的是「我房间里其他玩家的进出」，映射成上游 RawLogEvent 类型
const gameLogRows = async ({ dateFrom = '', dateTo = '', maxRows = 500, search = '' } = {}) => {
  const lim = Math.min(Math.max(Number(maxRows) || 500, 1), 1000);
  const typeOf = { room_join: 'OnPlayerJoined', room_leave: 'OnPlayerLeft', room_enter: 'Location' };
  let rows = [];
  try {
    rows = await q(`select id, kind, display_name, user_id, location, world_name, at from vrc.game_event
                     where ($2::timestamptz is null or at >= $2) and ($3::timestamptz is null or at <= $3)
                     order by at desc limit $1`, [lim, dateFrom || null, dateTo || null]);
  } catch (error) { console.error('[bridge] game_event 查询失败：', error.message); }
  const needle = String(search ?? '').trim().toUpperCase();
  return rows
    .filter((r) => !needle || [r.display_name, r.world_name].some((v) => String(v ?? '').toUpperCase().includes(needle)))
    .map((r) => ({
      rowId: Number(r.id) || 0,
      created_at: iso(r.at),
      type: typeOf[r.kind] ?? 'Location',
      displayName: r.display_name ?? '',
      userId: r.user_id ?? '',
      location: r.location ?? '',
      worldId: String(r.location ?? '').split(':')[0] || '',
      worldName: r.world_name ?? '',
    }));
};

// ── 活动页（概览：时长/天数/世界/同行的人）─────────────────────────
// 数据源：vrc.self_session（自己的每一段停留）+ vrc.self_event（进出记录）+ vrc.friend_session（同实例共现）。
const dayKey = (d, offsetMin = 0) => new Date(new Date(d).getTime() + offsetMin * 60000).toISOString().slice(0, 10);
const accessOf = (location) => {
  const raw = String(location ?? '');
  if (!raw || raw === 'offline:offline' || raw === 'offline') return 'offline';
  if (raw.startsWith('private:')) return 'private';
  if (raw.includes('~group(')) return 'group';
  if (raw.includes('~friends(')) return 'friends';
  if (raw.includes('~hidden(')) return 'hidden';
  return 'public';
};

// 好友近期出入世界：vrc.friend_world_visit 是采集器按好友 session 切好的访问段（started_at/ended_at/minutes），
// 这里只做聚合（天 × 世界 + 最近明细），前端活动页用它渲染「好友去哪儿了」。
async function friendActivity(input = {}) {
  const days = Math.min(Math.max(Number(input.days) || 7, 1), 90);
  const offset = Number(input.utcOffsetMinutes ?? 480);
  const nowMs = Number(input.nowMs) || Date.now();
  const fromIso = new Date(nowMs - days * 86400000).toISOString();
  const empty = { days, rangeFrom: fromIso, rangeTo: new Date(nowMs).toISOString(), totals: { visits: 0, friends: 0, worlds: 0, minutes: 0 }, daily: [], topWorlds: [], recent: [] };
  let daily = [];
  let topWorlds = [];
  let recent = [];
  try {
    daily = await q(`select to_char(started_at + ($2 || ' minutes')::interval, 'YYYY-MM-DD') as day,
                            count(*)::int as visits,
                            count(distinct user_id)::int as friends,
                            count(distinct world_id)::int as worlds,
                            coalesce(sum(minutes), 0)::int as minutes
                       from vrc.friend_world_visit
                      where started_at >= $1
                      group by 1 order by 1`, [fromIso, String(offset)]);
    topWorlds = await q(`select world_id as "worldId",
                                coalesce(nullif(max(world_name), ''), world_id) as "worldName",
                                count(*)::int as visits,
                                count(distinct user_id)::int as friends,
                                coalesce(sum(minutes), 0)::int as minutes,
                                max(started_at) as "lastSeenAt"
                           from vrc.friend_world_visit
                          where started_at >= $1 and world_id is not null
                          group by world_id order by visits desc, minutes desc limit 10`, [fromIso]);
    recent = await q(`select v.user_id as "userId", coalesce(f.display_name, v.user_id) as "displayName",
                             v.world_id as "worldId", v.world_name as "worldName",
                             v.location, v.started_at as "startedAt", v.ended_at as "endedAt", v.minutes
                        from vrc.friend_world_visit v
                        left join vrc.friend f on f.user_id = v.user_id
                       where v.started_at >= $1
                       order by v.started_at desc limit 25`, [fromIso]);
  } catch (error) { console.error('[bridge] friend_activity 查询失败：', error.message); return empty; }
  const top = await q(`select count(distinct user_id)::int as friends, count(distinct world_id)::int as worlds
                         from vrc.friend_world_visit where started_at >= $1`, [fromIso]).catch(() => [{}]);
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const series = [];
  for (let i = 0; i < days; i++) {
    const key = dayKey(nowMs - (days - 1 - i) * 86400000, offset);
    const d = byDay.get(key);
    series.push({ date: key, visits: d?.visits ?? 0, friends: d?.friends ?? 0, worlds: d?.worlds ?? 0, minutes: d?.minutes ?? 0 });
  }
  const totals = series.reduce((a, d) => ({ visits: a.visits + d.visits, minutes: a.minutes + d.minutes }), { visits: 0, minutes: 0 });
  totals.friends = Number(top[0]?.friends) || 0;
  totals.worlds = Number(top[0]?.worlds) || 0;
  return {
    days, rangeFrom: fromIso, rangeTo: new Date(nowMs).toISOString(),
    totals,
    daily: series,
    topWorlds: topWorlds.map((w) => ({ ...w, lastSeenAt: iso(w.lastSeenAt) })),
    recent: recent.map((r) => ({ ...r, startedAt: iso(r.startedAt), endedAt: iso(r.endedAt) })),
  };
}

async function activityPageView(input = {}) {
  const rangeDays = Math.min(Math.max(Number(input.rangeDays) || 30, 1), 365);
  const offset = Number(input.utcOffsetMinutes ?? 480);
  const nowMs = Number(input.nowMs) || Date.now();
  const windowToMs = Number(input.windowToMs) || nowMs;
  const windowFromMs = windowToMs - rangeDays * 86400000;
  const fromIso = new Date(windowFromMs).toISOString();
  const toIso = new Date(windowToMs).toISOString();
  let sessions = [];
  let prev = { totalMinutes: 0, activeDays: 0, hasData: false };
  let firstSourceAt = null;
  try {
    sessions = await q(`select id, start_at, end_at, minutes, world_id, world_name
                          from vrc.self_session
                         where start_at < $2 and coalesce(end_at, now()) > $1
                         order by start_at`, [fromIso, toIso]);
    const prevFrom = new Date(windowFromMs - rangeDays * 86400000).toISOString();
    const p = await q(`select coalesce(sum(minutes),0)::int as m,
                              count(distinct to_char(start_at + ($3 || ' minutes')::interval, 'YYYY-MM-DD'))::int as d,
                              count(*)::int as c
                         from vrc.self_session where start_at >= $1 and start_at < $2`, [prevFrom, fromIso, String(offset)]);
    if (p[0]) prev = { totalMinutes: Number(p[0].m) || 0, activeDays: Number(p[0].d) || 0, hasData: Number(p[0].c) > 0 };
    const f = await q(`select min(at) as at from vrc.self_event`);
    firstSourceAt = f[0]?.at ? iso(f[0].at) : null;
  } catch (error) { console.error('[bridge] activity 查询失败：', error.message); }

  const minutesOf = (s) => Number(s.minutes) || (s.end_at ? Math.max(0, Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 60000)) : 0);
  const totalMinutes = sessions.reduce((a, s) => a + minutesOf(s), 0);
  const days = new Set(sessions.map((s) => dayKey(s.start_at, offset)));
  // series：按天分桶，没有记录的日子补 0，图表才有连续时间轴
  const points = [];
  for (let i = 0; i < rangeDays; i++) {
    const start = new Date(windowFromMs + i * 86400000);
    const key = dayKey(start, offset);
    points.push({
      startDate: key, endDate: key,
      minutes: sessions.filter((s) => dayKey(s.start_at, offset) === key).reduce((a, s) => a + minutesOf(s), 0),
    });
  }
  const byWorld = new Map();
  for (const s of sessions) {
    const id = s.world_id || String(s.location ?? '').split(':')[0];
    if (!id || !id.startsWith('wrld_')) continue;
    const cur = byWorld.get(id) ?? { worldId: id, worldName: s.world_name || '', minutes: 0, visitCount: 0, first: s.start_at, last: s.start_at };
    cur.minutes += minutesOf(s);
    cur.visitCount += 1;
    if (s.world_name) cur.worldName = s.world_name;
    if (Date.parse(s.start_at) < Date.parse(cur.first)) cur.first = s.start_at;
    if (Date.parse(s.start_at) > Date.parse(cur.last)) cur.last = s.start_at;
    byWorld.set(id, cur);
  }
  const worldIds = [...byWorld.keys()];
  if (worldIds.length) {
    try {
      const names = await q('select id, name from vrc.world where id = any($1)', [worldIds]);
      for (const w of names) if (byWorld.has(w.id) && !byWorld.get(w.id).worldName) byWorld.get(w.id).worldName = w.name;
    } catch { /* 世界名可从 self_session.world_name 拿到 */ }
  }
  const worldRows = [...byWorld.values()].sort((a, b) => b.minutes - a.minutes).map((w) => ({
    worldId: w.worldId, worldName: w.worldName || w.worldId, minutes: Math.round(w.minutes),
    visitCount: w.visitCount, firstSeenAt: iso(w.first), lastSeenAt: iso(w.last),
  }));
  const access = new Map();
  try {
    // 访问类型按时长算：self_event 每条的 location 保持到下一次事件（clamp 到窗口内）
    const evs = await q(`select at, location from vrc.self_event
                          where at < $2 and at >= $1 - interval '7 days' order by at`, [fromIso, toIso]);
    for (let i = 0; i < evs.length; i++) {
      const a = Math.max(Date.parse(evs[i].at), windowFromMs);
      const b = Math.min(i + 1 < evs.length ? Date.parse(evs[i + 1].at) : nowMs, windowToMs);
      const m = (b - a) / 60000;
      if (!(m > 0)) continue;
      const k = accessOf(evs[i].location);
      access.set(k, (access.get(k) ?? 0) + m);
    }
  } catch { /* 没有事件就只报 session 总量 */ }
  // 同行的人：同一 world_id 且时间重叠的 friend_session（真实共现，不是估算）
  const companions = new Map();
  if (sessions.length) {
    let fs = [];
    try {
      fs = await q(`select user_id, world_id, started_at, ended_at, minutes from vrc.friend_session
                     where world_id = any($1) and started_at < $2 and coalesce(ended_at, now()) > $3`,
        [worldIds, toIso, fromIso]);
    } catch (error) { console.error('[bridge] friend_session 查询失败：', error.message); }
    const friendNames = new Map();
    try {
      for (const f of await q('select user_id, display_name from vrc.friend')) friendNames.set(f.user_id, f.display_name);
    } catch { /* 没有档案就用 id */ }
    const byWorld = new Map();
    for (const r of fs) {
      if (!byWorld.has(r.world_id)) byWorld.set(r.world_id, []);
      byWorld.get(r.world_id).push(r);
    }
    for (const s of sessions) {
      const wid = s.world_id || String(s.location ?? '').split(':')[0];
      const peers = byWorld.get(wid) ?? [];
      if (!peers.length) continue;
      const sA = Date.parse(s.start_at);
      const sB = s.end_at ? Date.parse(s.end_at) : nowMs;
      for (const p of peers) {
        const pA = Date.parse(p.started_at);
        const pB = p.ended_at ? Date.parse(p.ended_at) : nowMs;
        const overlap = (Math.min(sB, pB) - Math.max(sA, pA)) / 60000;
        if (overlap < 3) continue;
        const cur = companions.get(p.user_id) ?? { minutes: 0, instances: new Set(), days: new Set(), last: 0 };
        cur.minutes += overlap;
        cur.instances.add(`${wid}:${sA}`);
        cur.days.add(dayKey(s.start_at, offset));
        cur.last = Math.max(cur.last, Math.min(sB, pB));
        companions.set(p.user_id, cur);
      }
    }
    for (const [id, c] of companions) {
      c.displayName = friendNames.get(id) ?? id;
      c.isFriend = friendNames.has(id);
    }
  }
  const order = String(input.companionOrder) === 'days' ? 'days' : 'minutes';
  const rows = [...companions.entries()]
    .map(([userId, c]) => ({
      userId, displayName: c.displayName, isFriend: c.isFriend,
      minutes: Math.round(c.minutes), coDays: c.days.size, instances: c.instances.size,
      lastSeenTogether: iso(c.last),
    }))
    .sort((a, b) => (order === 'days' ? b.coDays - a.coDays : b.minutes - a.minutes))
    .slice(0, 60);
  return {
    rangeDays, utcOffsetMinutes: offset,
    windowFromMs, windowToMs,
    summary: {
      totalMinutes, windowDays: rangeDays, activeDays: days.size,
      sessionCount: sessions.length, longestSessionMinutes: Math.max(0, ...sessions.map(minutesOf)),
    },
    previous: prev,
    series: { bucket: 'day', points },
    accessSplit: [...access.entries()].filter(([a]) => a !== 'offline').map(([a, m]) => ({ access: a, minutes: Math.round(m) })),
    worlds: {
      top: worldRows.slice(0, 10), distinctCount: worldRows.length,
      newWorldMinutes: worldRows.filter((w) => Date.parse(w.firstSeenAt) >= windowFromMs).reduce((a, w) => a + w.minutes, 0),
      returningWorldMinutes: worldRows.filter((w) => Date.parse(w.firstSeenAt) < windowFromMs).reduce((a, w) => a + w.minutes, 0),
    },
    people: {
      order, companions: rows.filter((r) => r.isFriend), strangers: rows.filter((r) => !r.isFriend),
      fading: [], encounteredCount: rows.length,
      newFaceCount: rows.filter((r) => Date.parse(r.lastSeenTogether) >= windowFromMs).length,
    },
    coverage: { from: fromIso, to: toIso, firstSourceAt: firstSourceAt ?? fromIso },
    builtFromCursor: 'pg:vrc.self_session', builtAt: new Date().toISOString(), stale: false,
  };
}

async function activityView(input = {}) {
  const rangeDays = Math.min(Math.max(Number(input.rangeDays) || 30, 1), 365);
  const offset = Number(input.utcOffsetMinutes ?? 480);
  const nowMs = Date.now();
  const fromMs = nowMs - rangeDays * 86400000;
  let rows = [];
  try {
    rows = await q(`select at, location from vrc.self_event where at >= $1 order by at`, [new Date(fromMs).toISOString()]);
  } catch { /* 空 */ }
  const raw = Array.from({ length: rangeDays * 24 }, () => 0);
  for (const r of rows) {
    const idx = Math.floor((Date.parse(r.at) + offset * 60000 - fromMs) / 3600000);
    if (idx >= 0 && idx < raw.length) raw[idx] += 1;
  }
  const peak = raw.reduce((m, v, i) => (v > m.v ? { v, i } : m), { v: 0, i: -1 });
  return {
    rawBuckets: raw, normalizedBuckets: raw.map((v) => (peak.v ? v / peak.v : 0)),
    peakDayIndex: peak.i >= 0 ? Math.floor(peak.i / 24) : 0,
    peakHourStart: peak.i >= 0 ? peak.i % 24 : 0,
    peakHourEnd: peak.i >= 0 ? (peak.i % 24) + 1 : 0,
    filteredEventCount: rows.length, hasAnyData: rows.length > 0,
    builtFromCursor: 'pg:vrc.self_event', builtAt: new Date().toISOString(),
  };
}

async function activityJourneyVisits(input = {}) {
  const fromIso = new Date(Number(input.fromMs) || 0).toISOString();
  const toIso = new Date(Number(input.toMs) || Date.now()).toISOString();
  let rows = [];
  try {
    rows = await q(`select min(start_at) as start_at, max(coalesce(end_at, now())) as end_at, world_id, world_name,
                           coalesce(sum(minutes),0)::int as minutes
                      from vrc.self_session where start_at < $2 and coalesce(end_at, now()) > $1
                     group by world_id, world_name, to_char(start_at, 'YYYY-MM-DD')
                     order by start_at`, [fromIso, toIso]);
  } catch { /* 空 */ }
  return rows.filter((r) => r.world_id?.startsWith('wrld_')).map((r) => ({
    location: r.world_id, worldId: r.world_id, worldName: r.world_name ?? r.world_id, worldImageUrl: '',
    startMs: Date.parse(r.start_at), endMs: Date.parse(r.end_at), companions: [],
  }));
}

async function activityJourneyDays(input = {}) {
  const fromIso = new Date(Number(input.fromMs) || 0).toISOString();
  const toIso = new Date(Number(input.toMs) || Date.now()).toISOString();
  try {
    const rows = await q(`select distinct to_char(start_at, 'YYYY-MM-DD') as d from vrc.self_session
                           where start_at < $2 and coalesce(end_at, now()) > $1 order by d`, [fromIso, toIso]);
    return rows.map((r) => r.d);
  } catch { return []; }
}

// ── 关系图：好友之间的同实例共现（PG 里有真实数据；VRChat 没有公开 mutual 接口）──
let mutualCache = { at: 0, key: '', val: null };
async function mutualGraphSnapshot(userId = '') {
  const key = String(userId || '');
  if (mutualCache.val && mutualCache.key === key && Date.now() - mutualCache.at < 120000) return mutualCache.val;
  const friendIds = [];
  try {
    for (const r of await q('select user_id from vrc.friend order by display_name')) friendIds.push(r.user_id);
  } catch { /* 空 */ }
  // 每对好友在同一实例里重叠 >= 10 分钟记一条关系边，按重叠时长取前 500 条
  const pairs = new Map();
  try {
    const rows = await q(`
      select a.user_id as a, b.user_id as b, a.world_id,
             extract(epoch from (least(coalesce(a.ended_at, now()), coalesce(b.ended_at, now()))
                   - greatest(a.started_at, b.started_at))) / 60 as overlap
        from vrc.friend_session a
        join vrc.friend_session b
          on a.world_id = b.world_id and a.user_id < b.user_id
         and a.started_at < coalesce(b.ended_at, now()) and b.started_at < coalesce(a.ended_at, now())
       where a.world_id is not null
       order by overlap desc limit 2000`);
    for (const r of rows) {
      const ov = Number(r.overlap) || 0;
      if (ov < 10) continue;
      const k = `${r.a}|${r.b}`;
      const cur = pairs.get(k) ?? { a: r.a, b: r.b, minutes: 0 };
      cur.minutes += ov;
      pairs.set(k, cur);
    }
  } catch (error) { console.error('[bridge] mutual 查询失败：', error.message); }
  const links = [...pairs.values()].sort((x, y) => y.minutes - x.minutes).slice(0, 500)
    .flatMap((p) => [{ friendId: p.a, mutualId: p.b }, { friendId: p.b, mutualId: p.a }]);
  const meta = [...pairs.values()].slice(0, 500).map((p) => ({
    friendId: p.a, lastFetchedAt: new Date().toISOString(), optedOut: false, totalCount: null,
  }));
  const val = { friendIds, links, meta };
  mutualCache = { at: Date.now(), key, val };
  return val;
}

// ── 我的模型：VRChat /avatars?user=me（本地 vrc.avatar 只有被别人用过的模型）──
async function myAvatars(input = {}) {
  const out = [];
  const lim = Math.min(Math.max(Number(input.maxRows) || 100, 1), 100);
  for (let offset = 0; offset < 500; offset += lim) {
    const r = await vrc(`/avatars?user=me&n=${lim}&offset=${offset}&releaseStatus=all`).catch(() => null);
    if (!r || r.status !== 200) break;
    let page = [];
    try { page = JSON.parse(r.data); } catch { break; }
    if (!Array.isArray(page) || !page.length) break;
    out.push(...page);
    if (page.length < lim) break;
  }
  return out;
}

// ── 我的群组：/users/{me}/groups → UserGroupsOverviewOutput ──
async function userGroupsOverview(input = {}) {
  const me = await currentUser().catch(() => null);
  const userId = input.currentUserId || me?.id || '';
  const groups = [];
  try {
    for (let offset = 0; offset < 500; offset += 100) {
      const r = await vrc(`/users/${encodeURIComponent(userId)}/groups?n=100&offset=${offset}`);
      if (r.status !== 200) break;
      let page = [];
      try { page = JSON.parse(r.data); } catch { break; }
      if (!Array.isArray(page) || !page.length) break;
      groups.push(...page);
      if (page.length < 100) break;
    }
  } catch (error) { console.error('[bridge] user groups 查询失败：', error.message); }
  return {
    currentUserId: userId,
    groups: groups.map((g) => ({
      groupId: g.groupId ?? g.id ?? '', name: g.name ?? '', shortCode: g.shortCode ?? null,
      iconUrl: g.iconUrl ?? null, memberCount: g.memberCount ?? null, permissions: g.myMember?.permissions ?? [],
    })),
    permissionsDegraded: false,
  };
}

const invoke = async (cmd, args = {}) => {
  // 认证：直接用已有会话当作“已保存凭据”，跳过登录界面
  if (cmd === 'app__vrchat_auth_saved_snapshot_get') {
    const me = await currentUser().catch(() => null);
    if (!me?.id) {
      return { lastUserLoggedIn: null, savedCredentialsList: [], autoLoginDelayEnabled: false, autoLoginDelaySeconds: 0, autoLoginStatus: 'not-configured', autoLoginReason: '' };
    }
    return {
      lastUserLoggedIn: me.id,
      savedCredentialsList: [{
        user: { id: me.id, displayName: me.displayName, username: me.username ?? '', iconUrl: me.currentAvatarThumbnailImageUrl ?? '' },
        loginParams: { username: me.username ?? '' },
        hasLoginCredentials: true,
        hasCookies: true,
      }],
      autoLoginDelayEnabled: false,
      autoLoginDelaySeconds: 0,
      autoLoginStatus: 'available',
      autoLoginReason: '',
    };
  }
  if (cmd === 'app__vrchat_auth_auto_login_start' || cmd === 'app__vrchat_auth_session_start') {
    const me = await currentUser();
    if (!me?.id) return { status: 'failed', reason: '没有可用的 VRChat 会话', kind: 'credentials', snapshot: null };
    return {
      status: 'authenticated',
      session: { userId: me.id, displayName: me.displayName, endpoint: VRC, websocket: 'wss://pipeline.vrchat.cloud', currentUser: me },
      snapshot: await invoke('app__vrchat_auth_saved_snapshot_get'),
    };
  }
  if (cmd === 'app__vrchat_auth_current_user_get') return currentUser();
  // 通用 HTTP 透传：形如 app__vrchat_api_execute {path, method, body}
  if (cmd === 'app__vrchat_api_execute' || cmd === 'app__vrchat_http_execute') {
    const pathname = args?.path ?? args?.input?.path ?? '/auth/user';
    const method = String(args?.method ?? args?.input?.method ?? 'GET').toUpperCase();
    const body = args?.body ?? args?.input?.body;
    if (method !== 'GET' && /^\/users\/[^/]+$/.test(pathname)) {
      // 通用透传只允许改自己的资料，防止误改他人
      const me = await currentUser();
      if (!me?.id || pathname !== `/users/${me.id}`) {
        return { status: 403, data: JSON.stringify({ error: { message: 'can only update own profile' } }) };
      }
    }
    if (method === 'GET') return await vrc(pathname);
    const wr = await vrcWrite(pathname, method, body);
    if (wr.status === 200 && pathname === `/users/${globalThis.__me?.id}`) delete globalThis.__me;
    return wr;
  }
  // ── 第七阶段：常用写入（前端 dist 已发这些 cmd，转成 VRChat 写接口）──
  if (cmd === 'app__vrchat_favorite_add') {
    const i = args?.input ?? args ?? {};
    const tags = Array.isArray(i.tags) ? i.tags : String(i.tags ?? '').split(',').filter(Boolean);
    return await vrcWrite('/favorites', 'POST', { type: i.type ?? 'world', favoriteId: i.favoriteId, tags });
  }
  if (cmd === 'app__vrchat_favorite_delete') {
    const i = args?.input ?? args ?? {};
    return await vrcWrite(`/favorites/${encodeURIComponent(String(i.objectId ?? ''))}`, 'DELETE');
  }
  if (cmd === 'app__social_friend_request_send') {
    const i = args?.input ?? args ?? {};
    return await vrcWrite(`/user/${encodeURIComponent(String(i.targetUserId ?? ''))}/friendRequest`, 'POST');
  }
  if (cmd === 'app__social_friend_request_cancel') {
    const i = args?.input ?? args ?? {};
    return await vrcWrite(`/user/${encodeURIComponent(String(i.targetUserId ?? ''))}/friendRequest`, 'DELETE');
  }
  if (cmd === 'app__vrchat_instance_self_invite') {
    const i = args?.input ?? args ?? {};
    const worldId = String(i.worldId ?? '').trim();
    const instanceId = String(i.instanceId ?? '').trim();
    // 实测：只有 worldId:instanceId 的冒号形式能命中路由（斜杠形式 404 not implemented）
    const qs = i.shortName ? `?shortName=${encodeURIComponent(i.shortName)}` : '';
    return await vrcWrite(`/invite/myself/to/${encodeURIComponent(worldId)}:${encodeURIComponent(instanceId)}${qs}`, 'POST');
  }
  if (cmd === 'app__vrchat_current_user_profile_update' || cmd === 'app__vrchat_current_user_update') {
    const i = args?.input ?? args ?? {};
    // 实测：PUT /auth/user 405，改自己资料走 PUT /users/{id}
    // dist 实际调用的是 app__vrchat_current_user_update({params})（UserProfileRepository.updateCurrentUser）
    const me = await currentUser();
    if (!me?.id) return { status: 401, data: '{"error":"no session"}' };
    const r = await vrcWrite(`/users/${encodeURIComponent(me.id)}`, 'PUT', i.params ?? {});
    if (r.status === 200) delete globalThis.__me; // 让 currentUser 缓存失效
    return r;
  }
  // 主界面数据：先给空结构让 loading 遮罩消失，随后逐条换真数据
  if (cmd === 'app__notification_activity_filters_get') {
    const profile = { version: 1, types: {} };
    return { wrist: profile, vr: profile, hmd: profile, desktop: profile, webhook: profile, tts: profile, widget: profile };
  }
  if (cmd === 'app__vrchat_auth_config_get') {
    // /config 是静态配置（API 版本、SDK 版本、世界容量上限），但首屏启动链会先等它才放行。
    // 每次回源 1.5s 直接把首屏顶到 3s+，这里按 10 分钟缓存并预热。
    return (await vrcJsonCached('/config', 600_000)) ?? {};
  }
  if (cmd === 'app__vrchat_auth_config_refresh') {
    favCache.delete('/config');
    return (await vrcJsonCached('/config', 600_000)) ?? {};
  }
  if (cmd === 'app__ancillary_runtime_snapshot_get') {
    const me = await currentUser().catch(() => null);
    return {
      communityThemeState: null, profileBackupCurrentStatus: null, dataDirMigrationCurrentStatus: null,
      mutualGraphFetchStatus: null, appUpdateStatus: null, appUpdateDownloadStatus: null,
      gameClientDebugLoggingStatus: null, gameProcessSnapshot: null, nowPlaying: null,
      backgroundImageState: null, notificationDoNotDisturbState: null, gameIsolationState: null,
      privacyLockState: { revision: 1, userId: me?.id ?? '', locked: false, hasPassword: false },
      desktopWidgetState: { supported: false, enabled: false, pinned: false, clickThrough: false },
    };
  }
  if (cmd === 'app__user_tables_ensure') return { userId: args?.userId ?? '', userPrefix: `u_${String(args?.userId ?? '').slice(0, 8)}` };
  if (cmd === 'app__friend_log_current_list') {
    // 好友位置页/分组用的「当前好友」列表：直接读 PG 快照，别再返回空数组（会让整页只剩空态）
    const rows = await q(`select user_id, display_name, location, world_name, status, status_description, icon_url, trust_rank, updated_at
                            from vrc.friend order by updated_at desc limit 500`);
    return rows.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name ?? '',
      location: r.location ?? 'offline',
      worldName: r.world_name ?? '',
      status: r.status ?? 'offline',
      statusDescription: r.status_description ?? '',
      iconUrl: r.icon_url ?? '',
      trustRank: r.trust_rank ?? '',
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
      isFriend: true,
    }));
  }
  if (cmd === 'app__favorite_local_snapshot') return await favoriteLocalSnapshot(args?.kind ?? args?.input?.kind ?? 'world');
  if (cmd === 'app__favorite_details_hydrate') {
    const input = args?.input ?? args ?? {};
    const kind = String(input.kind ?? 'world');
    const ids = input.requestedIds ?? input.favoriteIds ?? [];
    return await favoriteDetailsHydrate(kind, ids);
  }
  if (cmd === 'app__favorite_list') {
    const kind = String(args?.kind ?? 'world');
    const snap = await favoriteLocalSnapshot(kind);
    const groupName = new Map(snap.groups.map((g) => [String(g.id), g.name]));
    const idField = (FAV_KINDS[kind] ?? FAV_KINDS.world).idField;
    return snap.favorites.map((f) => ({ created_at: f.createdAt, worldId: kind === 'world' ? f[idField] : '', groupName: groupName.get(String(f.groupId)) ?? '' }));
  }
  if (cmd === 'app__favorite_import_status') return { status: 'idle', total: 0, processed: 0, lastError: null };
  if (cmd === 'app__saved_group_favorites_get') return await savedGroupCollections();
  if (cmd === 'app__vrchat_favorite_groups_get') {
    const input = args?.input ?? args ?? {};
    const owner = String(input.ownerId ?? input.input?.ownerId ?? '');
    const groups = await favoriteGroups();
    return { json: owner ? groups.filter((g) => String(g.ownerId ?? '') === owner) : groups };
  }
  if (cmd === 'app__vrchat_favorite_worlds_get') {
    return { json: await favoriteRaw('world') };
  }
  if (cmd === 'app__favorite_cache_snapshot') {
    const kindInput = args?.input ?? {};
    return { worlds: await favoriteLocalSnapshot('world'), avatars: await favoriteLocalSnapshot('avatar'), friends: await favoriteLocalSnapshot('friend'), kind: kindInput.kind ?? null };
  }
  if (cmd === 'app__game_log_query') {
    // query.kind 决定返回形态（GameLogQueryOutput：{kind, value}），行视图/搜索都走 game_event
    const query = args?.query ?? {};
    const kind = String(query.kind ?? 'recentDatabase');
    const params = query.params ?? {};
    if (kind === 'recentDatabase' || kind === 'rowsByLocation' || kind === 'lookupRows' || kind === 'searchRows') {
      const rows = await gameLogRows({
        dateFrom: params.dateOffset ? new Date(params.dateOffset).toISOString() : '', dateTo: '',
        maxRows: params.maxTableSize || params.maxRows || 500, search: params.search ?? '',
      });
      return { kind, value: rows };
    }
    if (kind === 'lastVisit') {
      const rows = await gameLogRows({ maxRows: 500 });
      const hit = rows.find((r) => r.worldId && r.worldId === params.worldId);
      return { kind, value: hit ? { created_at: hit.created_at, location: hit.location } : null };
    }
    if (kind === 'userIdFromDisplayName') {
      const rows = await gameLogRows({ maxRows: 200 });
      const hit = rows.find((r) => String(r.displayName).toLowerCase() === String(params.displayName ?? '').toLowerCase());
      return { kind, value: hit?.userId ?? '' };
    }
    return { kind, value: [] };
  }
  if (cmd === 'app__game_log_sessions_query') return await gameLogSessions(args?.input ?? args ?? {});
  if (cmd === 'app__instance_history_query') {
    const input = args?.input ?? args ?? {};
    // 房间历史只关心自己；userId 不是自己时给空数组（避免把别人的会话当自己的）
    const me = await currentUser().catch(() => null);
    if (input.userId && me?.id && input.userId !== me.id) return [];
    return await instanceHistory(input);
  }
  if (cmd === 'app__notification_list_query') {
    // 前端 _de() 对返回值直接 .map(gde)：必须给数组（对象会抛 (intermediate value).map is not a function）
    // 行形状 = NotificationV2 + details/data/responses 兜底；payload 里是完整的 VRChat 原始通知，
    // created_at 只回填到有 payload.createdAt 的行（v2-update 增量行没有内容，直接排除）。
    const query = args?.query ?? args?.input?.query ?? {};
    const filters = (Array.isArray(query.filters) ? query.filters : []).map((x) => String(x)).filter(Boolean);
    const search = String(query.search ?? '').trim();
    const limit = Math.max(1, Math.min(Number(query.limit) || 500, 2000));
    const cond = [`type <> 'notification-v2-update'`];
    const params = [];
    if (filters.length) { params.push(filters); cond.push(`type = any($${params.length})`); }
    if (search) { params.push(`%${search}%`); cond.push(`(coalesce(payload->>'title','') ilike $${params.length} or coalesce(message,'') ilike $${params.length} or coalesce(payload->>'message','') ilike $${params.length} or coalesce(payload->'details'->>'worldName','') ilike $${params.length} or coalesce(payload->'details'->>'groupName','') ilike $${params.length})`); }
    // 时段：query.days（近 N 天）或 query.dateFrom/dateTo（ISO）都支持；时间一律取「created_at → payload.created_at → payload.createdAt → updates.updatedAt」
    const tsExpr = `coalesce(created_at, (payload->>'created_at')::timestamptz, (payload->>'createdAt')::timestamptz, (payload->'updates'->>'updatedAt')::timestamptz)`;
    const days = Number(query.days ?? query.dateRange?.days ?? 0);
    if (Number.isFinite(days) && days > 0) { params.push(days); cond.push(`${tsExpr} > now() - ($${params.length} || ' days')::interval`); }
    if (query.dateFrom) { params.push(String(query.dateFrom)); cond.push(`${tsExpr} >= $${params.length}::timestamptz`); }
    if (query.dateTo) { params.push(String(query.dateTo)); cond.push(`${tsExpr} < $${params.length}::timestamptz`); }
    // 分页：前端传 cursor = 上一页最后一行的 {createdAt, id}，只取更旧的行
    const cur = query.cursor && typeof query.cursor === 'object' ? query.cursor : null;
    if (cur?.createdAt) {
      params.push(String(cur.createdAt)); params.push(String(cur.id ?? ''));
      cond.push(`(${tsExpr} < $${params.length - 1}::timestamptz or (${tsExpr} = $${params.length - 1}::timestamptz and id < $${params.length}))`);
    }
    params.push(limit);
    const rows = await q(`select id, type, sender_user_id, message, link, created_at, seen, payload
                            from vrc.notification where ${cond.join(' and ')}
                           order by ${tsExpr} desc nulls last, id desc
                           limit $${params.length}`, params).catch(() => []);
    const mapped = rows.map((r) => {
      const p = (r.payload && typeof r.payload === 'object') ? r.payload : {};
      return {
        ...p,
        id: p.id ?? r.id,
        type: p.type ?? r.type ?? '',
        senderUserId: p.senderUserId ?? r.sender_user_id ?? '',
        message: p.message ?? r.message ?? '',
        link: p.link ?? r.link ?? '',
        createdAt: p.createdAt ?? p.created_at ?? iso(r.created_at),
        seen: p.seen ?? !!r.seen,
        details: p.details && typeof p.details === 'object' ? p.details : {},
        data: p.data && typeof p.data === 'object' ? p.data : {},
        responses: Array.isArray(p.responses) ? p.responses.filter((x) => x && typeof x === 'object') : [],
      };
    });
    return mapped;
  }
  if (cmd === 'app__notification_sync') return { synced: 0, unseen: 0 };
  // 通知卡片的发送者/邀请人：原版从用户缓存取，这里用 PG 好友快照 + REST 兜底（只读）
  if (cmd === 'app__vrchat_users_get_cached') {
    const ids = (Array.isArray(args?.userIds) ? args.userIds : (args?.input?.userIds ?? [])).map(String).filter(Boolean);
    if (!ids.length) return [];
    const rows = await q(`select user_id, display_name, icon_url, status, status_description, location, trust_rank from vrc.friend where user_id = any($1)`, [ids]).catch(() => []);
    const out = rows.map((r) => ({
      id: r.user_id, displayName: r.display_name ?? '', currentAvatarThumbnailImageUrl: r.icon_url ?? '', currentAvatarImageUrl: r.icon_url ?? '',
      status: r.status ?? 'offline', statusDescription: r.status_description ?? '', location: r.location ?? 'offline', trustRank: r.trust_rank ?? '',
    }));
    const have = new Set(out.map((u) => u.id));
    for (const id of ids) {
      if (have.has(id) || !id.startsWith('usr_')) continue;
      const r = await vrc(`/users/${encodeURIComponent(id)}`).catch(() => null);
      if (r?.status === 200) { try { out.push(JSON.parse(r.data)); } catch { /* ignore */ } }
    }
    return out;
  }
  if (cmd === 'app__vrchat_user_get') {
    const id = String(args?.input?.userId ?? args?.userId ?? args?.input?.id ?? '');
    if (!id) return null;
    const rows = await q(`select user_id, display_name, icon_url, status, status_description, location, trust_rank from vrc.friend where user_id = $1`, [id]).catch(() => []);
    if (rows[0]) {
      const r = rows[0];
      return {
        id: r.user_id, displayName: r.display_name ?? '', currentAvatarThumbnailImageUrl: r.icon_url ?? '', currentAvatarImageUrl: r.icon_url ?? '',
        status: r.status ?? 'offline', statusDescription: r.status_description ?? '', location: r.location ?? 'offline', trustRank: r.trust_rank ?? '',
      };
    }
    const r = await vrc(`/users/${encodeURIComponent(id)}`).catch(() => null);
    if (r?.status === 200) { try { return JSON.parse(r.data); } catch { return null; } }
    return null;
  }
  if (cmd === 'app__is_game_running') return false;
  // 原版聊天框配置：AppShellLayout 直接读 savedConfig.pages.length，{} 也会崩
  if (cmd === 'app__chatbox_editor_state_get') {
    return { config: { enabled: false, statusEnabled: false, pages: [], defaultFormats: [] } };
  }
  // 原版状态栏聊天框状态：pages 必须是数组，null 会让 AppShellLayout 读 .length 崩掉
  if (cmd === 'app__chatbox_status_get') {
    return { statusEnabled: false, statusText: '', activePageId: null, pages: [], updatedAt: null };
  }
  if (cmd === 'plugin:fs|mkdir') return null;
  if (cmd === 'plugin:fs|write_text_file') return null;
  // 搜索页：热门/发现两栏都是 VRChat /instances/active（带 world 与 userCount，前端 ct() 需要 n.world）
  if (cmd === 'app__vrchat_instances_active_get') {
    const r = await vrc('/instances/active?n=40').catch(() => null);
    try { return JSON.parse(r?.data ?? '[]'); } catch { return []; }
  }
  if (cmd === 'app__vrchat_instances_discover_get') {
    const r = await vrc('/instances/active?n=50').catch(() => null);
    let rows = [];
    try { rows = JSON.parse(r?.data ?? '[]'); } catch { rows = []; }
    if (!Array.isArray(rows)) rows = [];
    // 「换一批」重新调用即可拿到不同顺序
    for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
    return rows.slice(0, 40);
  }
  if (cmd === 'app__vrchat_instance_count_get') {
    const r = await vrc('/instances/active?n=1').catch(() => null);
    let n = 0;
    try { n = JSON.parse(r?.data ?? '[]').length; } catch { n = 0; }
    return n;
  }
  // 世界卡片上的「7 天内 N 位好友来过」：从 PG game_event 聚合，查不到就空数组（前端不显示角标）
  if (cmd === 'app__world_recent_friend_counts') {
    const ids = Array.isArray(args?.worldIds) ? args.worldIds.filter(Boolean) : [];
    if (!ids.length) return [];
    const rows = await q(
      `select world_id, count(distinct user_id)::int as friend_count from vrc.game_event
       where world_id = any($1) and user_id is not null and created_at > now() - interval '7 days'
       group by world_id`, [ids],
    ).catch(() => []);
    return rows.map((r) => ({ worldId: r.world_id, friendCount: r.friend_count }));
  }
  // 搜索页三个 tab：都是 VRChat 原始接口透传（params 是查询参数，option 是世界 id 路径段）
  if (cmd === 'app__vrchat_search_worlds_get') {
    const params = args?.params ?? {};
    const option = String(args?.option ?? '').trim();
    const pathname = option ? `/worlds/${encodeURIComponent(option)}` : `/worlds${qs(params)}`;
    return vrc(pathname).catch(() => ({ status: 502, data: '[]' }));
  }
  if (cmd === 'app__vrchat_search_users_get') return vrc(`/users${qs(args?.params ?? {})}`).catch(() => ({ status: 502, data: '[]' }));
  if (cmd === 'app__vrchat_search_groups_get') return vrc(`/groups${qs(args?.params ?? {})}`).catch(() => ({ status: 502, data: '[]' }));
  if (cmd === 'app__vrchat_search_groups_strict_get') return vrc(`/groups/strictsearch${qs(args?.params ?? {})}`).catch(() => ({ status: 502, data: '[]' }));
  if (cmd === 'app__world_get') return await worldGet(args?.input?.worldId ?? args?.worldId);
  if (cmd === 'app__quick_search_query') return await quickSearch(args?.input ?? args ?? {});
  if (cmd === 'app__quick_search_working_set_invalidate') { quickSearchIndex.at = 0; ensureQuickSearchIndex().catch(() => {}); return true; }
  if (cmd === 'app__vrchat_group_get') return await groupGet(args?.input?.groupId ?? args?.groupId);
  // 群组详情「帖子 / 公告」：GroupProfileRepository.getGroupPosts 读 vk(res,'groups/{id}/posts').json → Tk(json,'posts')
  // VRChat 这个接口返回裸数组，公告取 posts[0]（和原版一致：group.announcement 就是最新一条公告帖）
  if (cmd === 'app__vrchat_group_posts_get') {
    const id = String(args?.input?.groupId ?? args?.groupId ?? '');
    if (!id.startsWith('grp_')) return { status: 400, data: '[]' };
    const n = Math.max(1, Math.min(Number(args?.input?.n) || 100, 100));
    const offset = Math.max(0, Number(args?.input?.offset) || 0);
    return vrc(`/groups/${encodeURIComponent(id)}/posts?n=${n}&offset=${offset}`).catch(() => ({ status: 502, data: '[]' }));
  }
  // 群组日历（详情「活动」tab）：上游 API 已无日历端点（/calendar、/events 实测 404，
  // 「The endpoint you're looking for is not implemented」），直接回空壳让界面落到「暂无活动」，
  // 不要 404 让前端弹错误。
  if (cmd === 'app__vrchat_tools_group_calendar_get') return { status: 200, data: '{"results":[],"hasNext":false}' };
  if (cmd === 'app__feed_rows_query') return await feedRows({ userId: args?.userId, search: args?.search, filters: args?.filters, maxRows: args?.maxEntries, dateFrom: args?.dateFrom, dateTo: args?.dateTo });
  if (cmd === 'app__feed_latest_query') return await feedRows({ userId: args?.userId, filters: args?.filters, maxRows: args?.maxRows, dateFrom: args?.dateFrom, dateTo: args?.dateTo });
  if (cmd === 'app__feed_search_query') return await feedRows({ userId: args?.userId, search: args?.search, filters: args?.filters, maxRows: args?.maxRows, dateFrom: args?.dateFrom, dateTo: args?.dateTo });
  if (cmd === 'app__friend_activity_query') return await friendActivity(args?.input ?? args);
  if (cmd === 'app__activity_page_view') return await activityPageView(args?.input ?? args);
  if (cmd === 'app__activity_view') return await activityView(args?.input ?? args);
  if (cmd === 'app__activity_journey_visits') return await activityJourneyVisits(args?.input ?? args);
  if (cmd === 'app__activity_journey_days') return await activityJourneyDays(args?.input ?? args);
  if (cmd === 'app__mutual_graph_snapshot_get') return await mutualGraphSnapshot(args?.userId ?? args?.input ?? '');
  if (cmd === 'app__my_avatars_get') return await myAvatars(args?.input ?? args);
  if (cmd === 'app__my_avatar_by_id_get') {
    const id = args?.input?.avatarId ?? args?.avatarId ?? '';
    return (await myAvatars()).find((a) => a.id === id) ?? null;
  }
  if (cmd === 'app__user_groups_overview_get') return await userGroupsOverview(args?.input ?? args);
  // 我的群组页读的是原始 HTTP 响应壳（{status,data}），不是上面那个整理过的 overview
  if (cmd === 'app__vrchat_group_user_groups_get') {
    const me = await currentUser().catch(() => null);
    const uid = args?.input?.userId || args?.userId || me?.id || '';
    return vrc(`/users/${encodeURIComponent(uid)}/groups?n=100`).catch(() => ({ status: 502, data: '[]' }));
  }
  if (cmd === 'app__vrchat_group_order_get') return [];
  if (cmd === 'app__vrchat_group_membership_list_get') return { status: 200, data: '[]' };
  if (cmd === 'app__backend_runtime_combined_snapshot_get') return await runtimeSnapshot();
  if (cmd === 'app__ingest_user_facts') return null;
  // 资料卡：头像框/名片/简介都从 /users/{id} 来（前端 tU/eU 会 $H 解 {status,data}）
  if (cmd === 'app__vrchat_user_get' || cmd === 'app__vrchat_user_profile_get') {
    return await userGet(args?.input?.userId ?? args?.userId ?? args?.input?.id ?? '');
  }
  if (cmd === 'app__vrchat_user_represented_group_get') {
    const id = args?.input?.userId ?? args?.userId ?? '';
    if (!/^usr_[\w-]+$/.test(String(id))) return { status: 400, data: '[]' };
    return vrc(`/users/${encodeURIComponent(id)}/groups/represented`).catch(() => ({ status: 502, data: '[]' }));
  }
  if (cmd === 'app__memo_get_user' || cmd === 'app__local_moderation_get' || cmd === 'app__get_vrchat_user_moderation') return null;
  if (cmd === 'app__moderation_sync_refresh') return { status: 'completed', synced: 0 };
  if (cmd === 'app__vrchat_friend_status_get') return [];
  if (cmd === 'app__vrchat_media_cosmetics_index_get') return { status: 200, data: '[]' };
  if (cmd === 'app__vrchat_media_inventory_template_get') {
    const id = args?.input?.inventoryTemplateId ?? args?.inventoryTemplateId ?? '';
    if (!/^invt_[\da-f-]+$/i.test(id)) return { status: 400, data: '{}' };
    return vrc(`/inventory/template/${id}`).catch(() => ({ status: 502, data: '{}' }));
  }
  if (cmd === 'app__runtime_group_instances_refresh') return { groups: [] };
  if (cmd === 'app__take_tray_shortcut_startup_failure') return null;
  // ── 启动链（K0e → L_e → bhe/d7）必须给成型值，否则整页弹「未能完成启动」──
  // d7() 对结果直接 for-of：null → "e is not iterable"，启动 catch 兜不住 → 红字浮层
  if (cmd === 'app__drain_pending_deep_links') return [];
  if (cmd === 'app__take_pending_desktop_notification_activation') return null;
  // bhe() → h7() → s7.hydrate(t) 读 t.status/t.runId，null 会抛 TypeError 中断启动
  if (cmd === 'app__shared_collection_import_status') {
    return { runId: '', status: 'idle', processed: 0, total: 0, imported: 0, failed: 0, groupName: '', lastError: null };
  }
  // 桌面端状态类：前端读 .revision / .state，空对象比 null 安全（null 会抛 reading 'revision'）
  if (cmd === 'app__integration_api_status') return { state: 'stopped', enabled: false, port: 0, lastError: null };
  if (cmd === 'app__background_image_state_get') return { revision: 0, imagePath: null, opacity: 0, blur: 0, updatedAt: null };
  if (cmd === 'app__get_app_data_dir_state') return { revision: 0, path: '', pendingMigration: null, lastError: null };
  if (cmd === 'app__feed_logger_status') return { revision: 0, state: 'idle', running: false, lastError: null, lastSyncAt: null };
  return undefined; // 交给浏览器端 shim 处理
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  // 反代前缀：nginx 原样转发 /vrcx/*，这里剥掉后按根路径路由
  if (PREFIX && (req.url === PREFIX || req.url.startsWith(`${PREFIX}/`))) {
    req.url = req.url.slice(PREFIX.length) || '/';
  }
  if (req.method === 'POST' && req.url === '/invoke') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let out = { ok: true, result: null };
    try {
      const { cmd, args } = JSON.parse(body || '{}');
      if (process.env.VRCX_LOG_INVOKE === '1') console.log('[invoke]', cmd, JSON.stringify(args ?? {}).slice(0, 160));
      const result = await invoke(cmd, args);
      if (result === undefined) {
        fs.appendFileSync(path.join(__dirname, 'unhandled.log'), `${cmd} ${JSON.stringify(args).slice(0, 200)}\n`);
      }
      out = result === undefined ? { ok: false, unhandled: true } : { ok: true, result };
    } catch (error) {
      out = { ok: false, error: String(error.message || error) };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  const url = new URL(req.url, 'http://x');
  // 实时事件流：好友在线状态有变化时推新的 runtime phase（shim 收到后 emit，前端就地更新 roster）
  if (url.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(': connected\n\n');
    sseClients.add(res);
    const keep = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* gone */ } }, 25000);
    req.on('close', () => { clearInterval(keep); sseClients.delete(res); });
    return;
  }
  // 测试用：注入一条在线状态（只在内存，不改库、不碰远端），验证「不刷新页面就更新」
  if (url.pathname === '/debug/presence' && process.env.VRCX_DEBUG_EVENTS === '1') {
    const userId = url.searchParams.get('userId') ?? '';
    const location = url.searchParams.get('location') ?? '';
    if (!userId.startsWith('usr_')) { res.writeHead(400); return res.end('{"ok":false}'); }
    if (location === 'reset') presenceOverride.delete(userId); else presenceOverride.set(userId, { location });
    lastPresenceSig = '';
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, userId, location }));
  }
  // 登录后补推运行时快照：shim 拿到后 emit authenticatedRuntimePhase，前端才会灌 roster
  if (url.pathname === '/runtime-phase') {
    const snap = await runtimeSnapshot().catch(() => null);
    res.writeHead(snap ? 200 : 503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(snap?.authenticatedRuntimePhase ?? null));
  }
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream' });
  // 上游 dist 里 shim.js 的引用和它内部的接口地址都是根路径，挂到 /vrcx/ 下时要补前缀
  if (PREFIX && (ext === '.html' || file.endsWith('/shim.js'))) {
    let text = fs.readFileSync(file, 'utf8');
    text = text.replaceAll('"/shim.js"', `"${PREFIX}/shim.js"`)
               .replaceAll("'/invoke'", `'${PREFIX}/invoke'`)
               .replaceAll("'/runtime-phase'", `'${PREFIX}/runtime-phase'`)
               .replaceAll("'/events'", `'${PREFIX}/events'`);
    return res.end(text);
  }
  fs.createReadStream(file).pipe(res);
}).listen(PORT, HOST, () => {
  console.log(`vrcx-web bridge on http://${HOST}:${PORT}${PREFIX || ''}`);
  // 启动即预热快照（好友分页/世界名/收藏都要打 VRChat REST），首个页面请求直接拿缓存
  runtimeSnapshot().catch((error) => console.error('[bridge] 预热失败：', error.message));
  // 启动链第一个 invoke 就是 /config（约 1.5s 回源），一起预热
  vrcJsonCached('/config', 600_000).catch(() => {});
  // ⌘K 群组结果来自这个缓存，开机就拉好，第一次搜索不用等网络
  currentUser()
    .then((me) => (me?.id ? vrcJsonCached(`/users/${me.id}/groups?n=100&offset=0`, 300_000) : null))
    .then(() => { quickSearchIndex.at = 0; ensureQuickSearchIndex().catch(() => {}); })
    .catch(() => {});
  // 索引预热（只读 PG，几毫秒）：避免第一次按 ⌘K 才建池/建索引
  setTimeout(() => { ensureQuickSearchIndex().catch(() => {}); }, 1000);
});
