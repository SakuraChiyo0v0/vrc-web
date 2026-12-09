FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8792 \
    VRCX_HOST=0.0.0.0 \
    VRCX_PREFIX=/vrcx \
    VRCX_SESSION_FILE=/secrets/vr-session.json \
    VRCX_DB_URL_FILE=/secrets/db-url
COPY package.docker.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund
COPY bridge.mjs ./
COPY dist ./dist
EXPOSE 8792
CMD ["node", "bridge.mjs"]
