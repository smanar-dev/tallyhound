# One image for the web service and the timer. TH_ROLE=web or TH_ROLE=worker runs one of them; unset runs both.
# The base image is pinned by digest, so a rebuild cannot pick up a changed image without a reviewed change here (audit).
# To update: docker pull node:22-slim, then put its new digest in both FROM lines.
FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build /app /app
# Not root: the service needs no write access to its own files.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/server/src/main.ts"]
