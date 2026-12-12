FROM oven/bun:1.3.14 AS dependencies

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.3.14

WORKDIR /app

ENV NODE_ENV=production
ENV DB_PATH=/data/stoqra.db
ENV BACKUP_DIR=/data/backups

COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json bun.lock ./
COPY src ./src
COPY scripts ./scripts

# /data es el punto de montaje del volumen persistente; el usuario bun debe
# poder escribir la base y los backups.
RUN mkdir -p /data/backups && chown -R bun:bun /data /app

USER bun

VOLUME ["/data"]

CMD ["bun", "run", "start"]
