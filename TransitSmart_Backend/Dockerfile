FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY . .
ENV NODE_ENV=production \
    PORT=4000 \
    AVATAR_DIR=/app/uploads/avatar
RUN mkdir -p /app/uploads/avatar && chown -R node:node /app/uploads
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
    CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["sh", "-c", "node scripts/seed-gtfs.js; exec node server.js"]
