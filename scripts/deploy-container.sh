#!/bin/sh
# 重建 vrcx-web 容器（幂等）。注意：挂载源必须是「宿主真实路径」，
# 用 /host-root/... 会被 Docker 在宿主上当成不存在的路径 → 自动建成空目录，
# 结果 /secrets/db-url 是目录、PG 连不上（日志 EISDIR）。
set -e
IMAGE=${IMAGE:-vrcx-web:0.6}
NAME=${NAME:-vrcx-web}
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --restart unless-stopped --network proxy-net \
  -p 8793:8792 \
  -e PORT=8792 -e VRCX_HOST=0.0.0.0 -e VRCX_PREFIX=/vrcx \
  -e VRCX_SESSION_FILE=/secrets/vr-session.json \
  -e VRCX_DB_URL_FILE=/secrets/db-url \
  -v /volume1/docker/astra/home/vr-session.json:/secrets/vr-session.json:ro \
  -v /volume1/docker/astra/home/db-url:/secrets/db-url:ro \
  "$IMAGE"
# 宿主 nginx（/volume1/docker/nginx/conf.d/default.conf）里已有：
#   location = /vrcx { return 301 /vrcx/; }
#   location /vrcx/ { proxy_pass http://vrcx-web:8792/vrcx/; ... }
# 改完 docker exec nginx nginx -t && docker exec nginx nginx -s reload
# 探活地址：默认走 LAN 映射（脚本常在别的容器里跑，127.0.0.1:8793 不一定是宿主）；
# 可用 BASE=... 覆盖。失败时回退服务名（同 proxy-net 内）。
BASE=${BASE:-http://192.168.31.254:8793}
sleep 3
code=000
for i in 1 2 3 4 5 6 7 8 9 10; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/vrcx/" || echo 000)
  [ "$code" = "200" ] && break
  sleep 1
done
if [ "$code" != "200" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://$NAME:8792/vrcx/" || echo 000)
  BASE="http://$NAME:8792"
fi
echo "page $code"
curl -s -X POST "$BASE/vrcx/invoke" -H 'content-type: application/json' \
  -d '{"cmd":"app__feed_latest_query","args":{"maxRows":1}}'
echo
