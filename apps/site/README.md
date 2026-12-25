# Güire Web v1 (`apps/site` + `cloudflare/web-worker.js`)

Companion web app for Güire. **Read-only & Steam-only**: no passwords or emails, no hour tracking on the web; it reads the user's Steam profile, owned library, achievements and friends live (via `guire-cloud`) and caches responses in D1.

- **Production preview (private):** https://guire-web.chiguiredigital.workers.dev
- **Planned public domain:** `https://guire.app` (not registered yet; V1 `PUBLIC_ORIGIN` is derived from the request origin, so Steam OpenID works on any host).
- **Access:** `config.web_access` in D1 (`{"mode":"private","allowed":["76561199500439954"]}` or `{"mode":"public","allowed":[]}`). Missing key = private with nobody allowed. Flip to `public` at launch.

## Pages / routes

| Route | Content |
|---|---|
| `/` | Signed out: login (Steam OpenID). Signed in: Home (total Steam hours, stats, recent games, top played, library CTA). |
| `/biblioteca` | Search, filter (all/played/unplayed), sort (hours/recent/name), 48-per-page grid with StoreBrowse art. |
| `/juegos/:appid` | Owned game detail: hero, playtime, Steam review summary, genres, screenshots, achievements (earned/locked, global %, unlock dates, DLC groups). |
| `/amigos` | Steam friend list with online/playing status and links to Steam profiles. |
| `/api/*` | JSON API (see below). |

UI is ES/EN (toggle in rail/login), editorial oxblood/gold design, responsive down to 390px.

## API (`cloudflare/web-worker.js`, v0.1.0)

- `GET /api/health` → version + access mode.
- `GET /api/me` → `{ authenticated, access, user? }` (200 even when signed out).
- `GET /api/auth/steam` → starts Steam OpenID 2.0 (`state` hashed in D1 `web_auth_states`, HttpOnly state cookie, 10 min).
- `GET /api/auth/steam/callback` → verifies state + OpenID fields + Steam `check_authentication`, checks `web_access`, creates a 30-day `web_sessions` row and sets `guire_web_session` (HttpOnly, SameSite=Lax, Secure on https). Errors redirect to `/?error=steam|private|rate|steam_cancelled|steam_unavailable`.
- `POST /api/auth/logout` → deletes session, clears cookie (checks Origin when present).
- `GET /api/home`, `GET /api/library`, `GET /api/games/:appid`, `GET /api/friends` → require session (401 `auth_required`), per-session rate limit 240/min.

D1 tables (migration `cloudflare/migrations/0009_web.sql`, additive, applied to production `guire-sync` on 2026-12-25):
`web_sessions`, `web_auth_states`, `web_cache` (Steam JSON cache: owned 10 min, profile 10 min, friends 10 min, achievement catalog 12 h, player achievements 5 min, appdetails 7 d; stale fallback on failures), `web_art` (StoreBrowse art/metadata per appid, 14 d).

In production the worker calls `guire-cloud` through the **service binding `CLOUD`** (`https://guire-cloud.internal/steam/...`), so the Steam API key stays in `guire-cloud`. Locally it falls back to the public `https://guire-cloud.chiguiredigital.workers.dev/steam` proxy.

## Local dev

```bash
npm install
npm run web:build      # tsc + vite build -> apps/site/dist
npm run web:dev        # http://127.0.0.1:8787 (serves dist + API with SQLite D1 shim)
```

Dev-only sign-in (not in production worker): `http://127.0.0.1:8787/api/dev/login?next=/` (allowlisted SteamID `76561199500439954` by default; override with `WEB_DEV_STEAMID`, `WEB_DEV_PUBLIC=1` for public mode, `WEB_DEV_PORT`, `WEB_DEV_DB`).

## Deployment (single-file private preview)

The deployed `guire-web` Worker is generated with all `apps/site/dist` files embedded (base64) and uploaded as one module:

```bash
npm run web:build
npm run web:worker     # -> .release/web-worker.deploy.js
```

Worker bindings: D1 `DB` → `guire-sync` (`4fbdefd0-e7a6-47d7-90e1-94f6bc4b310d`), service `CLOUD` → `guire-cloud`; `compatibility_date` 2026-12-18. `workers.dev` is enabled (`guire-web.chiguiredigital.workers.dev`). When `guire.app` is registered, attach it as a custom domain/route and change `web_access` to `public` for launch. For higher traffic, serving `apps/site/dist` via Workers Static Assets/Pages instead of embedded assets is a drop-in improvement (`env.ASSETS` path is already supported in `web-worker.js`).

## Security notes

- Embedded/static responses send CSP (`default-src 'self'`, Steam image hosts, `font-src 'self' data:`), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy.
- API responses are `no-store`; cookies HttpOnly/SameSite=Lax (+ Secure over https); sessions stored hashed (SHA-256) in D1; state single-use; OpenID return_to/realm exact-match.
- `/api/me` never fails because Steam is briefly down (falls back to minimal profile); library/achievements fail with clear error codes.
