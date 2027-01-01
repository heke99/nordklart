# ── Stage 1: Base ──
# Digest-pinned for reproducibility, which also means it goes stale silently:
# a pinned base keeps shipping whatever CVEs it had on the day it was pinned.
# Refresh this pin (both occurrences) whenever the Trivy gate in
# .github/workflows/docker-publish.yml reports fixable findings in OS packages;
# `ignore-unfixed: true` means everything it reports has a fix available
# upstream, and for base-layer CVEs that fix is a newer base image.
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS base
RUN apk add --no-cache libc6-compat

# ── Stage 2: Dependencies ──
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ── Stage 3: Builder ──
FROM base AS builder
WORKDIR /app

ARG EXTENSIONS_PRESET=hosted

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Apply extension preset (must happen before build — prebuild hook
# runs setup:extensions which reads extensions.config.json)
COPY docker/extensions.${EXTENSIONS_PRESET}.json ./extensions.config.json

# Build with placeholder sentinel values for NEXT_PUBLIC_* vars.
# These get replaced at runtime by docker-entrypoint.sh so the image
# is generic and reusable across different Supabase projects.
ENV NEXT_PUBLIC_SUPABASE_URL=__NEXT_PUBLIC_SUPABASE_URL__
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=__NEXT_PUBLIC_SUPABASE_ANON_KEY__
ENV NEXT_PUBLIC_APP_URL=__NEXT_PUBLIC_APP_URL__
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=__NEXT_PUBLIC_VAPID_PUBLIC_KEY__
ENV NEXT_PUBLIC_SELF_HOSTED=__NEXT_PUBLIC_SELF_HOSTED__
ENV NEXT_PUBLIC_REQUIRE_MFA=__NEXT_PUBLIC_REQUIRE_MFA__
# Keep the branding placeholder intact through prebuild's inject script so
# docker-entrypoint.sh can substitute the runtime value into public/sw.js.
ENV NEXT_PUBLIC_BRANDING_APP_NAME=__NEXT_PUBLIC_BRANDING_APP_NAME__

ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# ── Stage 4: Runner ──
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS runner
WORKDIR /app

# su-exec drops privileges in the entrypoint after the placeholder-substitution
# step. Healthcheck uses BusyBox wget (already present in alpine), so no curl.
# Include distribution fixes released after the pinned Node image.
RUN apk upgrade --no-cache && apk add --no-cache su-exec

# Drop the npm CLI from the runtime image.
#
# This stage runs `node server.js` and never invokes a package manager —
# nothing in docker-entrypoint.sh, docker-compose.yml, docker/crontab.hosted
# or docker/crontab.self-hosted calls npm or npx. But node:22-alpine ships the
# full npm CLI, and npm's OWN vendored dependencies are where every one of
# Trivy's nine CRITICAL/HIGH findings lives — verified by scanning this exact
# pinned digest with Trivy 0.70.0 (the version CI runs) and reading the
# package paths: all of them under usr/local/lib/node_modules/npm/node_modules/.
#   tar 7.5.11        CVE-2026-59873 (CRITICAL), -59874, -73566
#   brace-expansion   CVE-2026-13149, -14257, -69152
#   ip-address 10.1.0 CVE-2026-69192 (SSRF)
#   picomatch 4.0.3   CVE-2026-33671
#   sigstore 3.1.0    CVE-2026-48815
#
# None of them are Nordklart dependencies, which is why `npm audit --omit=dev`
# reports 0 — the two tools were never measuring the same thing.
#
# Removing it is hardening, not suppression: the vulnerable code leaves the
# image instead of being hidden in a .trivyignore, and a production container
# has no business carrying a package manager it never runs. Both binaries must
# go — /usr/local/bin/npx is a symlink into npm's directory and would dangle.
# The deps and builder stages keep npm; they need `npm ci` and `npm run build`,
# and they are not shipped.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# /app at runtime is split across the read-only image layer and tmpfs mounts:
#   /app/server.js, /app/node_modules/, /app/package.json   — image (read-only)
#   /app/.next/                                              — tmpfs (writable)
#   /app/public/                                             — tmpfs (writable)
# The entrypoint copies templates from /opt/nordklart-template/ into the tmpfs
# mounts at startup, runs placeholder substitution, then chmods read-only.
# This lets us run with docker-compose `read_only: true`.

COPY --from=builder /app/.next/standalone/server.js ./server.js
COPY --from=builder /app/.next/standalone/node_modules ./node_modules
COPY --from=builder /app/.next/standalone/package.json ./package.json

# Baked-in templates for runtime population of tmpfs mounts.
COPY --from=builder /app/.next/standalone/.next /opt/nordklart-template/.next
COPY --from=builder /app/.next/static /opt/nordklart-template/.next/static
COPY --from=builder /app/public /opt/nordklart-template/public

# Pre-create mount points so tmpfs has somewhere to attach when running with
# docker-compose's read_only:true. The directories are empty in the image
# layer — content is copied in by the entrypoint.
RUN mkdir -p /app/.next /app/.next/cache /app/public

COPY --chmod=755 docker-entrypoint.sh ./docker-entrypoint.sh

# No USER directive — entrypoint handles the privilege drop with su-exec
# after the root-only setup steps complete.

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
