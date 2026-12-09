# vrcx0-web —— 用 VRCX-0 原版前端 + 我们自己的后端

目标：**界面 100% 用原版 VRCX-0（React + shadcn），后台换成我们自己的实现**。
旧的自研前端（`apps/vrc-web`）已于 2026-12-09 下线，本仓库取代它成为 VRChat 面板的唯一实现。

- 线上：http://192.168.31.254:8730/vrcx/ （局域网）
- 部署：`scripts/deploy-container.sh`，镜像 `vrcx-web:<tag>`，容器 `vrcx-web`（内网 8792）
- 自动化：提交后 cron 每 10 分钟比对 HEAD 与运行镜像自动部署

## 结构

```
apps/vrcx-web/
  dist/            VRCX-0 上游构建产物（vite build）+ 注入的 shim.js
  bridge.mjs       桥：静态托管 dist + POST /invoke（把 Tauri 命令映射到 VRChat API / PG）
  bridge/          预留：按域拆分的 handler（auth / friends / feed / gamelog / notifications）
  package.json     仅供 dist 使用（type: module）
```

## 运行

```bash
cd /opt/data/apps/vrcx-web
node bridge.mjs 19010        # http://127.0.0.1:19010/
```

登录：填 `#react-login-username` / `#react-login-password` 后点「登录」；桥不校验密码，
直接用 `/host-root/volume1/docker/astra/home/vr-session.json` 里的 cookie 返回 authenticated。

## 已知的打通顺序

1. `shim.js` 提供 Tauri 垫片：宿主能力、数据库升级、存储、窗口、事件（`plugin:event|listen` 会登记 handler，
   `window.__emit` 可回推）。
2. 桥实现 `app__vrchat_auth_session_start`，**响应必须带 `snapshot`**，否则回登录页。
3. `initializeReactRuntime()` 里任何一个快照返回 null 都会抛错 → `bindRuntimeEvents()` 不执行 →
   PrivacyLockOverlay 一直 `pending`（全屏模糊遮罩）。当前实测到的四个缺口：
   - `Cannot read properties of null (reading 'wrist')`
   - `app__vrchat_auth_config_get` 返回 null → `.status`
   - `Cannot destructure property 'config' of 'object null'`
   - FeedPage `null.persistedCursor`
4. 数据命令先返回空结构让界面不卡（`app__game_log_query` / `app__friend_log_current_list` /
   `app__notification_list_query` / `app__user_tables_ensure`），再逐条接 PG（schema `vrc`）。

## 规矩

- 前端**不改**上游组件；所有适配都在 `shim.js` 和桥里做，升级上游时只替换 `dist/`。
- 桥里每个命令的返回值形状抄 `src/platform/tauri/bindings.ts`，不猜。
- 判断"上线了没"只看容器 image id 与 ghcr latest 是否一致。
