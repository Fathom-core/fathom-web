# Build static frontend and install lockfile-pinned production dependencies.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/check-lock-integrity.mjs ./scripts/check-lock-integrity.mjs
RUN node scripts/check-lock-integrity.mjs && npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY shared ./shared
COPY public ./public
RUN npm run build && npm prune --omit=dev

# PDF processing needs native tools absent from Render's native Node runtime.
# Runtime uid can read executable files, but cannot overwrite code or packages.
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production DOCUMENT_RUNTIME_REQUIRED=1 NODE_OPTIONS=--max-old-space-size=192
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 poppler-utils tesseract-ocr tesseract-ocr-eng fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/* \
 && /usr/bin/python3 --version \
 && /usr/bin/pdftotext -v \
 && /usr/bin/tesseract --list-langs | grep -Fx eng
COPY --from=build --chown=0:0 /app/node_modules ./node_modules
COPY --from=build --chown=0:0 /app/dist ./dist
COPY --chown=0:0 package.json ./
COPY --chown=0:0 server ./server
COPY --chown=0:0 shared ./shared
USER node
EXPOSE 10000
CMD ["node", "server/index.mjs"]
