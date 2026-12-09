/* VRCX-0 浏览器移植的最小桥：静态托管 dist + 把 shim 的 invoke 转发到 VRChat API
   目标是让原版界面在浏览器里走到主界面，数据走我们已有的会话与 PG（当前先代理 VRChat 原始 API）。
   运行：node server.js [port]（默认 19000）
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.argv[2] || 19000);
const DIST = path.join(__dirname, 'dist');
const SESSION_FILE = '/host-root/volume1/docker/astra/home/vr-session.json';
const VRC = 'https://api.vrchat.cloud/api/1';

let session = null;
try { session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch { /* 没有会话就只跑界面 */ }

async function vrc(pathname, init = {}) {
  if (!session?.cookie) throw new Error('no VRChat session');
  const r = await fetch(VRC + pathname, {
    ...init,
    headers: { cookie: session.cookie, 'user-agent': 'vrcx-web/0.1', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  return { status: r.status, data: text };
}

const currentUser = async () => {
  if (globalThis.__me) return globalThis.__me;
  const r = await vrc('/auth/user');
  if (r.status === 200) globalThis.__me = JSON.parse(r.data);
  return globalThis.__me ?? null;
};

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
    return vrc(args?.path ?? args?.input?.path ?? '/auth/user', { method: args?.method ?? 'GET' });
  }
  // 主界面数据：先给空结构让 loading 遮罩消失，随后逐条换真数据
  if (cmd === 'app__ancillary_runtime_snapshot_get') {
    const me = await currentUser().catch(() => null);
    return {
      communityThemeState: null, profileBackupCurrentStatus: null, dataDirMigrationCurrentStatus: null,
      mutualGraphFetchStatus: null, appUpdateStatus: null, appUpdateDownloadStatus: null,
      gameClientDebugLoggingStatus: null, gameProcessSnapshot: null, nowPlaying: null,
      backgroundImageState: null, notificationDoNotDisturbState: null, gameIsolationState: null,
      privacyLockState: { revision: 1, userId: me?.id ?? '', locked: false, hasPassword: false },
      desktopWidgetState: null,
    };
  }
  if (cmd === 'app__user_tables_ensure') return { userId: args?.userId ?? '', userPrefix: `u_${String(args?.userId ?? '').slice(0, 8)}` };
  if (cmd === 'app__friend_log_current_list') return [];
  if (cmd === 'app__game_log_query') return { kind: 'recentDatabase', value: [] };
  if (cmd === 'app__notification_list_query') return { rows: [], total: 0, hasMore: false };
  if (cmd === 'app__notification_sync') return { synced: 0, unseen: 0 };
  if (cmd === 'app__is_game_running') return false;
  if (cmd === 'app__ingest_user_facts') return null;
  if (cmd === 'app__vrchat_media_cosmetics_index_get') return [];
  if (cmd === 'app__vrchat_media_inventory_template_get') return null;
  if (cmd === 'app__runtime_group_instances_refresh') return { groups: [] };
  if (cmd === 'app__take_tray_shortcut_startup_failure') return null;
  return undefined; // 交给浏览器端 shim 处理
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/invoke') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let out = { ok: true, result: null };
    try {
      const { cmd, args } = JSON.parse(body || '{}');
      const result = await invoke(cmd, args);
      out = result === undefined ? { ok: false, unhandled: true } : { ok: true, result };
    } catch (error) {
      out = { ok: false, error: String(error.message || error) };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  const url = new URL(req.url, 'http://x');
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`vrcx-web bridge on http://127.0.0.1:${PORT}`));
