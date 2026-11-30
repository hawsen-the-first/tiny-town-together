# Tiny Town Together: game + self-hosted sync server in one image.

# 1) Build the web app (dist/) from index.html
FROM python:3.13-alpine AS web
WORKDIR /src
COPY index.html build-pwa.py ./
COPY assets ./assets
COPY dist ./dist
RUN python3 build-pwa.py

# 2) Runtime: Node with built-in SQLite, one dependency (ws)
FROM node:24-slim
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data PUBLIC_DIR=/app/public
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/server.js ./
COPY --from=web /src/dist ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
