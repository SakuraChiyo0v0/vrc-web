import fs from 'node:fs';

const API = 'https://api.vrchat.cloud/api/1';
const TEXTURE_BASE = 'https://assets.vrchat.com/www/profile_decorations/profile_backgrounds/';
// Public VRChat texture names, indexed by backgroundTextureId.
const textures = {
  "grid": "BG_Grid.png",
  "filigree": "BG_Cascade.png",
  "bit-mountain": "BG_GRID_BITS.png",
  "approach": "BG_Approach.png",
  "planet-fall": "BG_PlanetFall.png",
  "jungle": "BG_Jungle.png",
  "light-streams": "BG_LightStream.png",
  "koi": "Koi_Layer.png",
  "moonlight": "BG_Cloud.png",
  "machine": "TechWallLayer.png",
  "topology": "TOPOLOGY.png",
  "circuit": "BG_Circuit.png",
  "kawaii-cupcakes": "BG_Kawaii_cupcakes.png",
  "bokeh": "BG_Bokeh.png",
  "hologram": "BG_Shatter.png",
  "flow": "BG_Flow_Horizontal.png",
  "jelly": "BG_Jelly.png",
  "cheese": "BG_Cheese.png",
  "alchemy": "BG_Alchemy.png",
  "sunset-mountain": "BG_MountainSun.png",
  "magic-rocks": "BG_MagicRocks.png",
  "city-stillness": "BG_FutureCityStillness.png",
  "music": "BG_Music.png",
  "wolf-running": "BG_WolfRunning.png",
  "dragon-smoke": "BG_DragonSmoke.png",
  "night-rain": "BG_NightRain.png",
  "butterfly-zero": "BG_ButterFlyZERO.png",
  "i-am-speed": "void.png",
  "ronin": "BG_Ronin.png",
  "abduction": "BG_Abduction.png",
  "cat-dream": "BG_CatDream.png",
  "virtual-waves": "BG_VirtualWaves.png",
  "bolt-and-snail": "BG_BoltNSnail.png",
  "escape": "BG_Escape.png"
};
const userId = /^usr_[a-f0-9-]{36}$/i;
const itemId = /^invt_[a-f0-9-]{36}$/i;
const HOUR = 3600_000;
const color = value => typeof value === 'string' && /^#?[\da-f]{6}$/i.test(value) ? `#${value.replace(/^#/, '')}` : undefined;
const pause = ms => new Promise(resolve => { const t = setTimeout(resolve, ms); t.unref?.(); });

function image(value) {
  try {
    const u = new URL(value);
    if (u.origin === 'https://api.vrchat.cloud' && /^\/api\/1\/(image|file)\/file_[a-f0-9-]+\//i.test(u.pathname)) return u.href;
    if (u.origin === 'https://assets.vrchat.com' && u.pathname.startsWith('/www/profile_decorations/')) return u.href;
  } catch { /* no usable image */ }
}

export function createProfileArt({ enabled = process.env.VRC_PROFILE_ART !== '0', request = readVRChat, db = null } = {}) {
  const profiles = new Map();
  const templates = new Map();
  const queue = new Set();
  let running = false, pausedUntil = 0, active;

  async function template(id) {
    if (!itemId.test(id)) return {};
    const cached = templates.get(id);
    if (cached && cached.until > Date.now()) return cached.value;
    const data = await request(`/inventory/template/${id}`);
    const m = data?.metadata;
    const list = Array.isArray(m?.assets) ? m.assets : [];
    const asset = list.find(a => a.type === 'base') ?? null;
    const anim = list.find(a => a.type === 'mainAnimation' && a.frameCount > 1) ?? null;
    const value = {
      url: image(asset?.url),
      start: color(m?.gradientStart),
      end: color(m?.gradientEnd),
      // VRChat 的 mainAnimation 目前给的是单帧大图（512px），不是按块切好的精灵图；
      // 直接按 12 列切会切出碎片，所以标 sheet=false，前端只用它做静态回退。
      anim: anim ? { url: image(anim.url), frames: Number(anim.frameCount) || 0, fps: Number(anim.framesPerSecond) || 12, sheet: false } : null,
    };
    templates.set(id, { value, until: Date.now() + 24 * HOUR });
    return value;
  }

  async function load(id) {
    const d = await request(`/profile/${id}?asSelf=false&withGroupsAndWorlds=false`);
    if (!d || d.id !== id) return null;
    const frame = await template(d.iconFrame);
    const plate = await template(d.nameplateEffect);
    const effect = await template(d.profileEffect);
    const texture = d.backgroundType === 'texture' && Object.hasOwn(textures, d.backgroundTextureId) ? `${TEXTURE_BASE}${textures[d.backgroundTextureId]}` : undefined;
    const gradientTop = d.backgroundType === 'gradient' ? color(d.backgroundGradientTop) : undefined;
    const gradientBottom = d.backgroundType === 'gradient' ? color(d.backgroundGradientBottom) : undefined;
    const banner = d.bannerType === 'color' ? undefined : image(d.bannerCustomUrl) ?? image(d.bannerUrl);
    const art = { frame: frame.url, nameplate: plate.url, plateStart: plate.start, plateEnd: plate.end, effect: effect.url,
      frameAnim: frame.anim, nameplateAnim: plate.anim, effectAnim: effect.anim,
      banner, bannerColor: d.bannerType === 'color' ? color(d.bannerColor) : undefined, texture, gradientTop, gradientBottom };
    return Object.values(art).some(Boolean) ? art : null;
  }
  async function drain() {
    if (running || Date.now() < pausedUntil) return;
    running = true;
    try {
      while (queue.size) {
        const id = queue.values().next().value;
        queue.delete(id);
        if (profiles.get(id)?.until > Date.now()) continue;
        active = id;
        try {
          const value = await load(id);
          profiles.delete(id); // Keep stale art until a refresh succeeds.
          const until = Date.now() + (value ? 6 : 3) * HOUR;
          profiles.set(id, { value, until });
          // 落库：部署/重启后不必重新慢慢预热（缓存是内存的，之前每次发版都清空）
          db?.query('insert into vrc.profile_art (user_id, art, until) values (?, ?::jsonb, to_timestamp(?/1000.0)) on conflict (user_id) do update set art = excluded.art, until = excluded.until', [id, JSON.stringify(value), until]).catch(() => {});
          if (profiles.size > 1500) profiles.delete(profiles.keys().next().value);
          if (templates.size > 500) templates.delete(templates.keys().next().value);
        } catch (error) {
          const wait = error.status === 429 ? 2 * 60_000 : error.status === 401 || error.status === 403 ? 5 * 60_000 : 30_000;
          pausedUntil = Date.now() + wait;
          console.error(`[profile-art] ${id} 失败 ${error.status ?? ''} ${error.message}，暂停 ${Math.round(wait / 1000)}s`);
          break;
        } finally { active = undefined; }
      }
    } finally { running = false; }
  }
  return {
    /** 启动时把未过期的装扮缓存读回内存 */
    async hydrate() {
      if (!db || !enabled) return 0;
      try {
        await db.query('create table if not exists vrc.profile_art (user_id text primary key, art jsonb, until timestamptz not null)');
        const rows = await db.query('select user_id, art, (extract(epoch from until) * 1000) as until_ms from vrc.profile_art where until > now()');
        const now = Date.now();
        for (const r of rows) if (r.until_ms > now) profiles.set(r.user_id, { value: r.art, until: Number(r.until_ms) });
        return rows.length;
      } catch (error) { console.error('[profile-art] 缓存回填失败', error.message); return 0; }
    },
    cached(id) { return profiles.get(id)?.value ?? null; },
    ready(id) { return !enabled || !userId.test(id) || profiles.has(id); },
    warm(ids, first = false) {
      if (!enabled || Date.now() < pausedUntil) return;
      const next = ids.filter(id => userId.test(id) && id !== active && !(profiles.get(id)?.until > Date.now()));
      if (!next.length) return;
      if (first) {
        // Prioritize the opened profile without restarting an active request.
        const rest = [...queue];
        queue.clear();
        for (const id of [...next, ...rest].slice(0, 400)) queue.add(id);
      } else {
        for (const id of next) { if (queue.size >= 400) break; queue.add(id); }
      }
      void drain();
    },
  };
}

let lastAt = 0;
async function readVRChat(path) {
  const delay = lastAt + 900 + Math.random() * 200 - Date.now();
  if (delay > 0) await pause(delay);
  lastAt = Date.now();
  const { cookie } = JSON.parse(fs.readFileSync(process.env.VRC_SESSION_FILE || '/opt/astra/home/vr-session.json', 'utf8'));
  if (!cookie) throw Object.assign(new Error('No VRChat session'), { status: 401 });
  const r = await fetch(API + path, { headers: { cookie, 'user-agent': 'vrc-web/0.1 (self-hosted)' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error(`VRChat ${r.status}`), { status: r.status });
  return r.json();
}
