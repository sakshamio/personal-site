# hpc-sim UI, built for Railway.
#
# An OVERLAY on a throwaway clone -- never committed to sakshamio/hpc-sim.
#
# Two differences from the repo's own ui.Dockerfile, both forced by Railway:
#
# 1. VITE_API_URL is a build ARG. Vite inlines env vars at BUILD time, so a
#    runtime variable would arrive far too late; the API's public URL has to be
#    baked into the bundle.
# 2. nginx serves the SPA only. The repo's config reverse-proxies /api onto an
#    `api` host that exists inside the compose network and nowhere else. On
#    Railway the two services have separate domains, so the browser talks to the
#    API directly and the API allows it by origin (API_UI_ORIGIN).
#
# Build context: the repo root.

FROM node:22-alpine AS builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9 --activate

COPY ui/package.json ui/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY ui/ ./

ARG VITE_API_URL=""
ENV VITE_API_URL=${VITE_API_URL}
RUN pnpm build

FROM nginx:alpine AS runtime
COPY --from=builder /app/dist /usr/share/nginx/html
COPY deploy/hpc-sim/nginx-spa.conf /etc/nginx/templates/default.conf.template
ENV PORT=80
