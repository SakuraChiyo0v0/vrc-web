/* VRCX-0 → 浏览器移植试验用的 Tauri 垫片（不进入原仓库，注入 dist）
   - 提供 window.__TAURI_INTERNALS__.invoke
   - 未实现的命令记到 window.__missing，返回 null，界面不崩
*/
(() => {
  const cap = { supported: true, enabled: true, available: true, reason: null };
  // 桌面端专属能力：web 下显式报不支持，让界面自己隐藏截图/手柄/托盘/更新等入口
  const desktopOnly = (reason) => ({ supported: false, enabled: false, available: false, reason });
  const hostCapabilities = {
    platform: 'web', arch: 'web', linuxPackageKind: 'unknown',
    localDatabase: cap, websocketRuntime: cap, gameLogWatcher: cap, runtimeGameLogIngest: cap,
    runtimeGameLogSideEffects: cap, runtimeGameClientLifecycle: cap, runtimeRealtimeTransport: cap,
    gameProcessMonitor: cap,
    // 桌面路径发现/Steam 库在浏览器里没有，报不支持 → 工具页的「截图/Steam 截图」入口自动消失
    vrchatPathDiscovery: desktopOnly('浏览器里读不到 VRChat 安装路径'),
    steamLibraryDiscovery: desktopOnly('浏览器里读不到 Steam 库'),
    steamRuntimeIntegration: cap, registryPrefs: cap, gameLaunch: cap, vrchatLaunchPipe: cap,
    screenshotCache: desktopOnly('浏览器里没有桌面截图缓存'),
    gamepad: desktopOnly('浏览器里没有手柄支持'),
  };
  const store = new Map();
  // 配置键规范化：和 App 里 config store 的规则一致（config:thememode / config:vrcx_xxx），
  // 落 localStorage 才能刷新/重建页面后保留主题等设置。
  const CONFIG_PREFIX = 'vrcx-config:';
  const normKey = (key) => {
    const t = String(key ?? '').trim();
    if (!t) return '';
    return t.startsWith('config:') ? `config:${t.slice(7).toLowerCase()}` : `config:vrcx_${(t.startsWith('VRCX_') ? t.slice(5) : t).toLowerCase()}`;
  };
  const cfgGet = (key) => {
    const k = normKey(key);
    if (!k) return null;
    try { const v = localStorage.getItem(CONFIG_PREFIX + k); if (v != null) return v; } catch { /* localStorage 不可用时退回内存 */ }
    return store.has(k) ? store.get(k) : null;
  };
  const cfgSet = (key, value) => {
    const k = normKey(key);
    if (!k) return null;
    const v = value == null ? '' : String(value);
    store.set(k, v);
    try { localStorage.setItem(CONFIG_PREFIX + k, v); } catch { /* 无痕模式忽略 */ }
    return null;
  };
  const cfgRemove = (key) => {
    const k = normKey(key);
    if (!k) return null;
    store.delete(k);
    try { localStorage.removeItem(CONFIG_PREFIX + k); } catch { /* ignore */ }
    return null;
  };
  const cfgList = () => {
    const all = new Map(store);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(CONFIG_PREFIX)) all.set(k.slice(CONFIG_PREFIX.length), localStorage.getItem(k));
      }
    } catch { /* ignore */ }
    return [...all.entries()].map(([key, value]) => ({ key, value }));
  };
  // 浅色默认：App 内建默认是 `system`（跟随系统，暗色系统下会直接进深色），
  // web 版要求浅色默认。只在用户从未选过主题时写入，之后用户在设置里切换仍照常覆盖。
  try {
    const THEME_KEY = `${CONFIG_PREFIX}config:vrcx_thememode`;
    if (localStorage.getItem(THEME_KEY) == null) localStorage.setItem(THEME_KEY, 'light');
  } catch { /* 无痕模式忽略 */ }
  const listeners = new Map();   // event -> Set<handlerId>
  window.__listenerNames = () => [...listeners.keys()];
  window.__listenerIds = (name) => [...(listeners.get(name) ?? [])].map((id) => ({ id, type: typeof window[`_${id}`] }));
  window.__emitLog = [];
  window.__emitLog = [];
  window.__emitErrors = [];
  window.__emit = (name, payload) => {
    window.__emitLog.push({ name, at: Date.now(), listeners: (listeners.get(name) ?? new Set()).size });
    for (const id of listeners.get(name) ?? []) {
      try {
        const ret = window[`_${id}`]?.({ event: name, id, payload });
        // 处理器可能是 async：同步 throw 会被 catch 住，但 Promise 拒绝不会，会静默丢掉整条事件
        if (ret && typeof ret.then === 'function') ret.then(() => {}, (error) => window.__emitErrors.push(`${name}: ${error?.stack || error?.message || error}`));
      } catch (error) { window.__emitErrors.push(`${name}: ${error?.stack || error?.message || error}`); }
    }
  };
  const missing = new Set();
  window.__missing = () => [...missing];

  const handlers = {
    app__get_host_capabilities: () => hostCapabilities,
    app__startup_bootstrap_snapshot_get: () => ({
      hostCapabilities, configEntries: cfgList(),
      systemLanguage: 'zh-CN', systemCulture: 'zh-CN',
    }),
    app__system_language: () => 'zh-CN',
    app__system_culture: () => 'zh-CN',
    app__list_system_fonts: () => ['Microsoft YaHei', 'Segoe UI', 'Arial'],
    config_get: (a) => cfgGet(a?.key),
    config_set: (a) => cfgSet(a?.key, a?.value),
    app__config_get: (a) => cfgGet(a?.key),
    app__config_set: (a) => cfgSet(a?.key, a?.value),
    app__config_list_values: () => cfgList(),
    app__config_remove_value: (a) => cfgRemove(a?.key),
    app__get_app_data_dir_state: () => ({ path: '/data', exists: true, writable: true }),
    app__local_db_status: () => ({ ready: true, path: '/data/vrcx.sqlite', sizeBytes: 0 }),
    // App 启动后的实时事件绑定会同步读这个状态，返回 null 会在 hydrate 里抛错 →
    // 整个运行时事件订阅被回滚（好友上下线因此不再更新）。给一份空闲态。
    app__shared_collection_import_status: () => ({ runId: '', status: 'idle', processed: 0, total: 0, imported: 0, failed: 0, groupName: '', lastError: null }),
  };

  const extra = {
    storage__get_all: () => ({}),
    storage__set: () => null,
    'plugin:fs|read_text_file': () => '',
    'app__database_upgrade_preflight': () => ({ requiresUpgrade: false, fromVersion: 0, toVersion: 0, steps: [] }),
    'app__local_db_snapshot': () => ({ ready: true, path: '/data/vrcx.sqlite', sizeBytes: 0, tables: [] }),
    'app__privacy_lock_setup_request_take': () => null,
    'app__get_tray_shortcut': () => 'Ctrl+Alt+V',
    'app__set_sidebar_auto_hide_context': () => null,
    'app__suspend_sidebar_auto_hide': () => null,
    'app__get_sidebar_auto_hide': () => false,
    'plugin:window|is_maximized': () => false,
    'plugin:window|set_theme': () => null,
    'plugin:webview|set_webview_zoom': () => null,
    'plugin:event|listen': (args) => {
      const name = args?.event;
      if (!name) return 1;
      if (!listeners.has(name)) listeners.set(name, new Set());
      (window.__listenLog ||= []).push({ event: name, at: Date.now(), stack: String(new Error().stack).split('\n').slice(1, 5).join(' <- ') });
      if (args?.handler != null) listeners.get(name).add(args.handler);
      return args?.handler ?? 1;
    },
    'plugin:event|unlisten': (args) => {
      const set = listeners.get(args?.event);
      (window.__unlistenLog ||= []).push({ event: args?.event, eventId: args?.eventId, at: Date.now(), stack: String(new Error().stack).split('\n').slice(1, 6).join(' <- ') });
      if (set && args?.eventId != null) set.delete(args.eventId);
      return null;
    },
    'app__get_legacy_vrcx_migration_status': () => ({ available: false, sourcePath: null, status: 'unavailable' }),
    'app__append_error_log': () => null,
    'app__profile_restore_take_last_result': () => null,
    'app__config_set_values': (a) => { for (const e of a?.entries ?? []) cfgSet(e?.key, e?.value); return null; },
    'app__take_data_dir_migration_result': () => null,
    'app__vrchat_auth_saved_snapshot_get': () => ({ lastUserLoggedIn: null, savedCredentialsList: [], autoLoginStatus: 'not-configured', autoLoginReason: '', autoLoginDelayEnabled: false, autoLoginDelaySeconds: 0 }),
    'app__telemetry_record_events': () => null,
    'app__database_upgrade_progress': () => ({ stage: 'preflight', completedUnits: 0, totalUnits: 0 }),
    'app__database_upgrade_run': () => ({ status: 'current', fromVersion: 0, toVersion: 0, failedStage: null, error: null, failedUpgrade: null, repairWarning: null }),
  };
  // 实时链路：订阅桥上的事件流（好友上下线时桥推新 runtime phase），并补推几次快照。
  // 不能只挂在表单登录分支里：会话恢复（cookie 有效）时前端根本不走 auth_session_start，
  // 那样 SSE 永远不连、roster 只能靠静态快照。所以在页面初始化就启动，两条路径都能实时。
  // App 的 Tauri 事件订阅在 web 下会被 bootstrap 卸载副作用拆掉（登录时），
  // 之后 __emit 没有 handler。bundle 里补的 window.__rtDispatch 直通运行时分发器，
  // 两条路都走一遍：订阅还在时走事件，订阅没了也能应用。
  const applyPhase = (phase) => {
    window.__emit?.('authenticatedRuntimePhase', phase);
    try { window.__rtDispatch?.({ name: 'authenticatedRuntimePhase', payload: phase }); } catch (error) { window.__emitErrors.push(`dispatch: ${error?.message || error}`); }
  };
  const startRealtime = () => {
    if (window.__rtStarted) return;
    window.__rtStarted = true;
    try {
      if (!window.__rtEvents && typeof EventSource === 'function') {
        window.__rtEvents = new EventSource('/events');
        window.__rtEvents.onmessage = (ev) => {
          try { const phase = JSON.parse(ev.data); if (phase) applyPhase(phase); } catch { /* ignore */ }
        };
        window.__rtEvents.onerror = () => { /* 断线由 EventSource 自己重连 */ };
      }
    } catch { /* 没有 EventSource 就只保留静态快照 */ }
    // 推多次：登录态 ready 的时刻不固定，早到的 phase 会被 T2 的会话门丢掉
    for (const delay of [800, 2500, 6000, 12000]) {
      setTimeout(() => {
        fetch('/runtime-phase').then((r) => (r.ok ? r.json() : null)).then((phase) => {
          if (phase) applyPhase(phase);
        }).catch(() => {});
      }, delay);
    }
  };
  window.__startRealtime = startRealtime;

  const invoke = async (cmd, args) => {
    if (extra[cmd]) return extra[cmd](args ?? {});
    // 先问桥（认证/透传），桥不处理再走前端桩
    try {
      const r = await fetch('/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd, args: args ?? {} }) });
      if (r.ok) {
        const j = await r.json();
        if (j.ok) {
          const out = j.result;
          if (/^app__vrchat_auth_(session|auto_login)_start$/.test(cmd) && out?.status === 'authenticated') {
            const me = out.session?.currentUser ?? {};
            queueMicrotask(() => window.__emit?.('authenticatedSessionProjection', {
              revision: 1,
              session: {
                authScopeGeneration: 1, userId: out.session.userId, displayName: out.session.displayName,
                endpoint: out.session.endpoint, websocket: out.session.websocket,
                currentUserSnapshot: { userId: me.id ?? out.session.userId, displayName: me.displayName ?? out.session.displayName, currentAvatarThumbnailImageUrl: me.currentAvatarThumbnailImageUrl ?? '' },
              },
            }));
            // 会话就绪后补推运行时快照，T2 才会把 friendBaseline 灌进 roster（否则计数全 0）
            // 实时链路（订阅 SSE + 补推快照）与登录路径无关，见 startRealtime
            startRealtime();
          }
          return out;
        }
      }
    } catch { /* 桥不可用就继续本地桩 */ }
    const fn = handlers[cmd];
    if (fn) return fn(args ?? {});
    missing.add(cmd);
    // 常见返回形态兜底：快照/列表类返回空数组，其余 null
    if (/_list$|_sessions$|_entries$|_snapshot$/.test(cmd)) return [];
    return null;
  };

  window.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback: (cb) => { const id = Math.random().toString(36).slice(2); window[`_${id}`] = cb; return id; },
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (name, id) => {
      const set = listeners.get(name);
      (window.__unlistenLog ||= []).push({ viaInternals: true, event: name, eventId: id, at: Date.now(), stack: String(new Error().stack).split('\n').slice(1, 6).join(' <- ') });
      if (set && id != null) set.delete(id);
    },
  };

  // 资料卡装饰（头像框/名片）：动画资源常有数 MB，原逻辑在动画加载前把静态兜底图 hidden，
  // 结果打开资料卡头几秒什么都看不到。这里让兜底图先顶上去，动画加载完再叠在上层淡入。
  const bindDeco = (el) => {
    if (!el || el.nodeType !== 1) return;
    const fbs = el.matches?.('[data-profile-decoration-asset="fallback"]') ? [el] : [...(el.querySelectorAll?.('[data-profile-decoration-asset="fallback"]') ?? [])];
    for (const fb of fbs) {
      const wrap = fb.parentElement;
      const anim = wrap?.querySelector(':scope > [data-profile-decoration-asset="animation"]');
      if (!anim || fb.dataset.decoFallback === '1') continue;
      if (getComputedStyle(wrap).position === 'static') continue;
      fb.dataset.decoFallback = '1';
      // 兜底图回到正常流并立即可见
      fb.classList.remove('hidden');
      fb.style.opacity = '1';
      fb.style.display = 'block';
      // 动画绝对定位覆盖在兜底图之上，加载好后自己淡入
      anim.style.position = 'absolute';
      anim.style.inset = '0';
      anim.style.width = '100%';
      anim.style.height = '100%';
      // 动画解码完成后兜底图退到下面（保留，透明动画需要垫底）
      anim.addEventListener('load', () => { fb.style.zIndex = '0'; });
    }
  };
  const startDeco = () => {
    bindDeco(document.body);
    // 资料卡背景纹理走 assets.vrchat.com（国内 DNS 被污染、容器直连 000），图不加载纹理层就等于没有。
    // 构建时把这套 profile_backgrounds 镜像到 dist/deco/，这里把运行时 URL 换成本地副本。
    const CDN = 'https://assets.vrchat.com/www/profile_decorations/profile_backgrounds/';
    const base = location.pathname.endsWith('/') ? location.pathname.replace(/\/$/, '') : location.pathname.replace(/\/[^/]*$/, '');
    const LOCAL = `${base}/deco/`;
    const fixDecoBg = (el) => {
      if (!el || el.nodeType !== 1) return;
      const bi = el.style?.backgroundImage;
      if (!bi || !bi.includes('profile_decorations/profile_backgrounds/')) return;
      el.style.backgroundImage = bi.split(CDN).join(LOCAL);
    };
    const scanDeco = (root) => {
      fixDecoBg(root);
      root.querySelectorAll?.('[style*="profile_decorations"]').forEach(fixDecoBg);
    };
    scanDeco(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'attributes') fixDecoBg(m.target);
        else for (const n of m.addedNodes) bindDeco(n), scanDeco(n);
      }
    }).observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  };
  if (document.body) startDeco(); else document.addEventListener('DOMContentLoaded', startDeco);
  // 实时链路不等登录动作：会话恢复也要能收到上下线推送
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startRealtime);
  else startRealtime();
})();

/* 移动端导航 + 4K 断点：上游窄屏不渲染页面导航（<768 只留内容列），这里补一个汉堡抽屉；
   宽屏按断点放大根字号（全站 rem 布局），3840 下一行字不至于细得像针。纯 DOM/CSS 注入，不改上游 dist。 */
(() => {
  const NAV = [
    ['动态', '#/feed'],
    ['好友位置', '#/friends-locations'],
    ['游戏日志', '#/game-log'],
    ['房间历史', '#/instance-history'],
    ['收藏', '#/favorites/worlds'],
    ['搜索', '#/search'],
  ];
  const install = () => {
    if (document.getElementById('vrcx-mnav-btn')) return;
    const style = document.createElement('style');
    style.id = 'vrcx-mnav-style';
    style.textContent = `
#vrcx-mnav-btn{position:fixed;left:12px;bottom:12px;z-index:83;display:none;align-items:center;justify-content:center;width:44px;height:44px;border-radius:9999px;border:1px solid rgba(0,0,0,.14);background:rgba(255,255,255,.94);color:#111;box-shadow:0 4px 16px rgba(0,0,0,.18);font-size:18px;line-height:1}
#vrcx-mnav{position:fixed;top:0;bottom:0;left:0;z-index:82;display:none;flex-direction:column;gap:2px;width:232px;max-width:78vw;padding:14px 10px;background:rgba(255,255,255,.98);color:#111;box-shadow:8px 0 32px rgba(0,0,0,.22);overflow-y:auto}
#vrcx-mnav[data-open="1"]{display:flex}
#vrcx-mnav a{display:block;padding:11px 12px;border-radius:8px;color:inherit;font-size:15px;text-decoration:none}
#vrcx-mnav a[data-active="1"]{background:rgba(0,0,0,.08);font-weight:600}
#vrcx-mnav[data-dark="1"]{background:rgba(28,28,30,.98);color:#f5f5f5}
#vrcx-mnav[data-dark="1"] a[data-active="1"]{background:rgba(255,255,255,.14)}
#vrcx-mnav-veil{position:fixed;inset:0;z-index:81;display:none;background:rgba(0,0,0,.28)}
#vrcx-mnav-veil[data-open="1"]{display:block}
@media (max-width:768px){#vrcx-mnav-btn{display:flex}}
@media (min-width:2560px){html{font-size:18px}}
@media (min-width:3600px){html{font-size:22px}}
`;
    document.head.appendChild(style);

    const veil = document.createElement('div');
    veil.id = 'vrcx-mnav-veil';
    const panel = document.createElement('nav');
    panel.id = 'vrcx-mnav';
    panel.setAttribute('aria-label', '页面导航');
    const btn = document.createElement('button');
    btn.id = 'vrcx-mnav-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', '打开页面导航');
    btn.textContent = '☰';
    for (const [label, href] of NAV) {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = label;
      a.dataset.route = href;
      panel.appendChild(a);
    }
    document.body.append(veil, panel, btn);

    const syncActive = () => {
      for (const a of panel.querySelectorAll('a')) a.dataset.active = location.hash.startsWith(a.dataset.route) ? '1' : '0';
    };
    const open = () => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = /rgba?\((\d+), (\d+), (\d+)/.exec(bg);
      const dark = m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 110 : document.documentElement.classList.contains('dark');
      panel.dataset.dark = dark ? '1' : '0';
      syncActive();
      panel.dataset.open = '1';
      veil.dataset.open = '1';
      btn.setAttribute('aria-expanded', '1');
    };
    const close = () => {
      panel.dataset.open = '0';
      veil.dataset.open = '0';
      btn.setAttribute('aria-expanded', '0');
    };
    btn.addEventListener('click', () => (panel.dataset.open === '1' ? close() : open()));
    veil.addEventListener('click', close);
    panel.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    window.addEventListener('hashchange', syncActive);
  };
  if (document.body) install(); else document.addEventListener('DOMContentLoaded', install);
})();

/* 第十阶段：活动页补「好友近期出入世界」聚合卡片，通知页补「按时段筛选」。
   都走 /invoke（app__friend_activity_query 读 vrc.friend_world_visit；通知时段在前端过滤 createdAt），
   纯 DOM 注入，不改上游路由与 bundle 结构。 */
(() => {
  const post = (cmd, args) => fetch('/invoke', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cmd, args: args ?? {} }),
  }).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.result : null)).catch(() => null);

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMin = (m) => { const v = Number(m) || 0; return v >= 60 ? (v / 60).toFixed(1).replace(/\.0$/, '') + ' 小时' : v + ' 分钟'; };
  const fmtDay = (d) => String(d || '').slice(5).replace('-', '/');
  const fmtTime = (iso) => {
    const t = Date.parse(String(iso || ''));
    if (!Number.isFinite(t)) return '';
    const d = new Date(t); const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const btnStyle = (on) => `height:26px;padding:0 10px;border-radius:9999px;border:1px solid ${on ? 'rgba(128,128,128,.5)' : 'transparent'};` +
    `background:${on ? 'rgba(128,128,128,.18)' : 'transparent'};font-size:12px;line-height:1;color:inherit;cursor:pointer`;

  // ── 活动页：好友近期出入世界 ────────────────────────────────
  const CARD_ID = 'vrcx-friend-activity-card';
  const state = { days: 7, loading: false };

  const cardHtml = (data) => {
    const daily = Array.isArray(data.daily) ? data.daily : [];
    const max = Math.max(1, ...daily.map((d) => Number(d.visits) || 0));
    const bars = daily.map((d) => {
      const h = Math.max(3, Math.round(((Number(d.visits) || 0) / max) * 84));
      return `<div title="${esc(d.date)} · ${d.visits} 次 · ${d.friends} 人 · ${fmtMin(d.minutes)}" style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px">` +
        `<div style="width:100%;max-width:34px;height:${h}px;border-radius:4px 4px 2px 2px;background:currentColor;opacity:.35"></div>` +
        `<span style="font-size:10px;opacity:.6;font-variant-numeric:tabular-nums">${esc(fmtDay(d.date))}</span></div>`;
    }).join('');
    const worlds = (data.topWorlds || []).slice(0, 6).map((w, i) => `<div style="display:flex;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid rgba(128,128,128,.16)">` +
      `<span style="width:16px;opacity:.5;font-size:11px">${i + 1}</span>` +
      `<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px">${esc(w.worldName || w.worldId)}</span>` +
      `<span style="font-size:11px;opacity:.65;font-variant-numeric:tabular-nums;white-space:nowrap">${w.visits} 次 · ${w.friends} 人</span></div>`).join('');
    const recent = (data.recent || []).slice(0, 7).map((r) => `<div style="display:flex;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid rgba(128,128,128,.16)">` +
      `<span style="font-size:11px;opacity:.6;font-variant-numeric:tabular-nums;white-space:nowrap">${esc(fmtTime(r.startedAt))}</span>` +
      `<span style="font-size:12px;font-weight:500;max-width:7.5rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.displayName || r.userId)}</span>` +
      `<span style="flex:1;min-width:0;font-size:12px;opacity:.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.worldName || r.worldId || '离线')}</span>` +
      `<span style="font-size:11px;opacity:.55;white-space:nowrap">${fmtMin(r.minutes)}</span></div>`).join('');
    const chips = [[7, '近 7 天'], [30, '近 30 天'], [90, '近 90 天']].
      map(([v, l]) => `<button type="button" data-days="${v}" style="${btnStyle(v === state.days)}">${l}</button>`).join('');
    return `<section class="activity-card overflow-visible p-6">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <h2 style="font-size:15px;font-weight:600;margin:0">好友近期出入世界</h2>
        <div style="display:flex;align-items:center;gap:4px">${chips}</div>
      </div>
      <div class="text-muted-foreground" style="margin-top:6px;font-size:12px">
        ${esc(data.days)} 天内 ${data.totals?.visits ?? 0} 次出入 · ${data.totals?.friends ?? 0} 位好友 · ${data.totals?.worlds ?? 0} 个世界 · 累计 ${fmtMin(data.totals?.minutes)}（来源 vrc.friend_world_visit）
      </div>
      <div style="display:flex;align-items:flex-end;gap:4px;height:104px;margin-top:14px">${bars || '<span class="text-muted-foreground" style="font-size:12px">这段时间没有好友出入记录</span>'}</div>
      <div style="display:flex;flex-wrap:wrap;gap:16px;margin-top:16px">
        <div style="flex:1;min-width:260px">
          <div class="text-muted-foreground" style="font-size:11px;letter-spacing:.04em;margin-bottom:4px">去得最多的世界</div>
          ${worlds || '<div class="text-muted-foreground" style="font-size:12px">无</div>'}
        </div>
        <div style="flex:1;min-width:260px">
          <div class="text-muted-foreground" style="font-size:11px;letter-spacing:.04em;margin-bottom:4px">最近出入</div>
          ${recent || '<div class="text-muted-foreground" style="font-size:12px">无</div>'}
        </div>
      </div>
    </section>`;
  };

  const loadCard = (host, el) => {
    state.loading = true;
    post('app__friend_activity_query', { input: { days: state.days } }).then((data) => {
      state.loading = false;
      if (!data) {
        el.dataset.loaded = '0';
        el.innerHTML = '<section class="activity-card p-6"><div class="text-muted-foreground" style="font-size:12px">好友出入世界数据暂时取不到</div></section>';
        return;
      }
      el.dataset.days = String(state.days);
      el.dataset.loaded = '1';
      el.innerHTML = cardHtml(data);
      for (const b of el.querySelectorAll('button[data-days]')) {
        b.addEventListener('click', () => {
          const d = Number(b.dataset.days) || 7;
          if (d === state.days) return;
          state.days = d;
          el.dataset.loaded = '0';
          loadCard(host, el);
        });
      }
    });
  };

  const ensureActivityCard = () => {
    if (!location.hash.startsWith('#/activity')) return;
    const host = document.querySelector('.activity-skin > div');
    if (!host) return;
    let el = document.getElementById(CARD_ID);
    if (el && el.dataset.loaded === '1' && el.dataset.days === String(state.days)) return;
    if (state.loading) return;
    if (!el) {
      el = document.createElement('div');
      el.id = CARD_ID;
      el.className = 'activity-enter mb-3 break-inside-avoid';
      host.prepend(el);
    } else if (el.parentElement !== host) {
      host.prepend(el);
    }
    el.innerHTML = `<section class="activity-card overflow-visible p-6"><div class="text-muted-foreground" style="font-size:12px">好友近期出入世界 · 加载中…</div></section>`;
    loadCard(host, el);
  };

  // ── 通知页：按时段筛选 ─────────────────────────────────────
  const KEY = 'vrcx-notif-window-days';
  const OPTIONS = [[0, '全部时段'], [1, '24 小时'], [7, '7 天'], [30, '30 天']];
  const startDays = () => { const v = Number(localStorage.getItem(KEY) || 0); return [0, 1, 7, 30].includes(v) ? v : 0; };
  let days = startDays();
  const applyDays = () => {
    window.__notifDays = days;
    window.__notifSince = days > 0 ? Date.now() - days * 86400000 : 0;
  };
  applyDays();

  const paintChips = (box) => {
    for (const b of box.querySelectorAll('button')) {
      const on = Number(b.dataset.days) === days;
      b.style.borderColor = on ? 'rgba(128,128,128,.5)' : 'transparent';
      b.style.background = on ? 'rgba(128,128,128,.18)' : 'transparent';
      b.style.fontWeight = on ? '600' : '400';
    }
  };

  const refreshList = () => {
    const btn = [...document.querySelectorAll('.vrcx-0-page-toolbar button')].
      find((b) => /刷新/.test(b.textContent || '') || b.getAttribute('aria-label') === '刷新');
    if (btn) btn.click();
  };

  const ensureNotifChips = () => {
    if (!location.hash.startsWith('#/notification')) return;
    const toolbar = document.querySelector('.vrcx-0-page-toolbar');
    if (!toolbar) return;
    const row = toolbar.querySelector('.flex.flex-auto.items-center.gap-2') || toolbar;
    let box = document.getElementById('vrcx-notif-window');
    if (!box) {
      box = document.createElement('div');
      box.id = 'vrcx-notif-window';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', '通知时段筛选');
      box.style.cssText = 'display:flex;align-items:center;gap:2px;margin-left:4px';
      for (const [v, label] of OPTIONS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.days = String(v);
        b.textContent = label;
        b.style.cssText = btnStyle(v === days);
        b.addEventListener('click', () => {
          const next = Number(b.dataset.days) || 0;
          if (next === days) return;
          days = next;
          try { localStorage.setItem(KEY, String(days)); } catch { /* ignore */ }
          applyDays();
          paintChips(box);
          refreshList();
        });
        box.appendChild(b);
      }
    }
    if (box.parentElement !== row) row.appendChild(box);
    paintChips(box);
  };

  const tick = () => { ensureActivityCard(); ensureNotifChips(); };
  window.addEventListener('hashchange', () => setTimeout(tick, 300));
  if (document.body) { tick(); setInterval(tick, 1500); }
  else document.addEventListener('DOMContentLoaded', () => { tick(); setInterval(tick, 1500); });
})();

/* vrcx-scrollfade-static：关掉滚动时间轴驱动的淡入淡出动画（每帧重分层），保留 mask 渐变外观。
   证据：perf12b-nofade.json / perf12b-maskstatic.json */
(() => {
  const inject = () => {
    if (document.getElementById('vrcx-scrollfade-static')) return;
    const s = document.createElement('style');
    s.id = 'vrcx-scrollfade-static';
    s.textContent = '*,*::before,*::after{animation-timeline:auto !important}[class*="scroll-fade"]{animation:none !important}';
    document.head.appendChild(s);
  };
  if (document.head) inject();
  else document.addEventListener('DOMContentLoaded', inject);
})();
