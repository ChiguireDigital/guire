# Güire Web (`apps/site` + `cloudflare/web-worker.js`)

Current Worker version: **`guire-web` 0.2.2**.

Companion web app for Güire, **1:1 with the desktop app**: it compiles the same renderer (`apps/web/src`, alias `@app`) so Login, Inicio, Mis juegos, Juego, Logros, Amigos, Reseñas, Retos, Metas, Listas, Mi Perfil and Ajustes share the exact CSS, tokens, fonts, logo, components and i18n with the Windows app. `apps/site` only adds the entry point (`src/main.tsx`), a realtime polling bridge (`src/WebRealtime.tsx`) and a tiny `web.css`.

- **Production preview (private):** https://guire-web.chiguiredigital.workers.dev
- **Planned public domain:** `https://guire.app` (not registered yet; OpenID `return_to`/`realm` derive from the request origin, so any host works).
- **Access:** `config.web_access` in D1 (`{"mode":"private","allowed":["76561199500439954"]}` or `{"mode":"public","allowed":[]}`). Missing key = private with nobody allowed. Flip to `public` at launch.

## Pages (desktop routes)

`/` Inicio · `/juegos` Mis juegos (biblioteca Steam + colección externa, búsqueda, filtros, orden, Rush de notas, importar reseñas) · `/juegos/:appid` detalle · `/juegos/ext/:source/:sourceId` juego externo · `/logros` · `/amigos` + `/amigos/:steamid` · `/resenas` · `/retos` · `/metas` · `/listas` · `/perfil` · `/ajustes` · `/login`. `/biblioteca` redirects to `/juegos`.

Desktop-only features hide automatically on web via `isTauriApp()` / `tauri`: window controls, updater, taskbar widget, autostart, local backups/restore, file import and account deletion. Home omits the library-value tile on web (no store prices) and empty genres are not shown as "Sin género". Settings hides those PC-only panels.

## Backend (`guire-web` v0.2.2)

Source modules (bundled by `scripts/build-web-worker.mjs` with esbuild into `.release/web-worker.deploy.js`, plus all `apps/site/dist` files embedded as base64):

| File | Contents |
|---|---|
| `cloudflare/web-worker.js` | Entry: `/api/health`, desktop-shaped `/api/me`, Steam OpenID 2.0 (`/api/auth/steam[/callback]`, logout), public prefs/steam-accounts, session gate, embedded assets + CSP, legacy redirect. |
| `cloudflare/web-core.js` | Session helpers, D1 cache (`web_cache`), access gate, Steam proxy calls, StoreBrowse art (`web_art`), appdetails, achievements, friends, library, OpenID. |
| `cloudflare/web-api.js` | Desktop-compatible API for all pages (see below). |
| `cloudflare/web-data.js` | D1 CRUD: collection, goals (Metas), lists, favorites, catalog search (Steam store + IGDB). |

**Steam-backed:** `/api/me`, `/api/prefs` (language/timezone, also anonymous before login), `/api/sync` + `/api/sync/status` (no-op: web is read-only live), `/api/local/now-playing`, `/api/dashboard`, `/api/live`, `/api/games`, `/api/games/reviews`, `/api/games/:appid`, `/api/games/:appid/cards`, `/api/achievements`, `/api/achievements/year/:year`, `/api/friends`, `/api/friends/:steamid/compare`, `/api/friends/:steamid/profile`.

**Personal data in D1 (same tables the desktop syncs):** `/api/goals` CRUD, `/api/lists` CRUD + `/items` + `/move` + `/picker`, `/api/collection` CRUD + `/api/collection/detail/:source/:sourceId[/reviews]`, `/api/favorites` (LWW), `/api/profile` + `/api/profile/cover`, `/api/catalog/search`.

**Güire Cloud social (proxied through the `CLOUD` service binding with the web session cookie):** `/api/reviews/feed`, `/api/reviews/like`, `/api/reviews/likes`, `/api/reviews/mine/keys`, `/api/games/:appid/reviews` GET/POST/DELETE, `/api/notifications` (+ `/summary`, `/seen`), `/api/challenges` (+ create/seen/replies/verify/delete/screenshot/summary). `guire-cloud` 1.5.28+ accepts `guire_web_session` (hashed lookup in `web_sessions`) in `authUser` for this; desktop Bearer tokens are unchanged.

**Other:** `/api/export?format=json|csv`, `/api/support/info`, `/api/feedback`. Desktop-only endpoints (`/api/backups/restore`, `/api/import/*`, `/api/review-import/*`, `/api/account` DELETE) return `400 web_not_supported`.

### Real-time

- `Home` polls `/api/live` every 4 s; `Shell` polls `/api/local/now-playing` every 4 s; `WebRealtime` dispatches `guire:notifications-refresh` and `guire:challenges-refresh` every 12 s while visible (desktop pages then refetch).
- `/api/local/now-playing` reads D1 `presence` (active = 1 and updated in the last 5 min) or an active `recent_sessions` row (`ended_at = 0`). `/api/live` and `/api/dashboard` return `recentSessions` with active minutes computed from `started_at`, plus friends' active/recent sessions from `guire-cloud` `/social/live` (art resolved from `web_art`). When the desktop app is capturing a session it pushes `presence`/`recent_sessions` to Güire Cloud, so Home switches to "Jugando ahora" with the live session timer within ~4 s.
- Web does **not** track hours by itself (a browser cannot see processes); the desktop app captures and syncs, and web displays it live.

### Achievements

Steam requires one player-achievements call per game, so `web-core.js` computes a cached summary (`achsum:v1:<steamid>`, 10 min) for the **top 24 played games (≥30 min)**: totals, near-complete + next achievement, perfect games, unlocks by year and completion badges in Mis juegos. Game detail always loads its own achievements live.

### D1 tables

- `web_sessions`, `web_auth_states`, `web_cache`, `web_art` (migration `0009_web.sql`, plus `0010_web_art_review_score.sql` for `web_art.review_score`; both applied to production `guire-sync`).
- `web_cache` keys: `profile:v1:*`, `owned:v1:*`, `friends:v2:*`, `achcat:v1:*`, `pach:v1:*`, `achsum:v1:*`, `appdetails:v1:*`, `dash:v1:*`, `revcache:*`, `fcm:*`, `cmp:*`, `steamsearch:*`, `fcommon:v1:*`.
- `config`: `web_access`, `web_prefs:<steamid|anon>`.

## Local dev

```bash
npm install
npm run web:build      # tsc (shared renderer + site) + vite build -> apps/site/dist
npm run web:dev        # http://127.0.0.1:8787: serves dist + worker API on Node 24 with a SQLite D1 shim
```

Dev-only sign-in (not in the production worker): `http://127.0.0.1:8787/api/dev/login?next=/`. The harness creates all tables from `cloudflare/schema.sql` and loads an optional seed snapshot `%TEMP%/opencode/web-dev-seed.json` (`{ "<table>": [rows…] }`, e.g. the user's `users`, `play_events`, `recent_sessions`, `collection_entries`, `goals`, `user_lists`, `profile_favorites`, `profile_covers`, `presence` exported from production D1 with `SELECT *`). Because local dev cookies are not in production D1, social endpoints return `cloud_unlinked` locally; test those against the deployed worker.

## Deployment (single-file private preview)

```bash
npm run web:build
npm run web:worker     # bundles worker + embeds apps/site/dist -> .release/web-worker.deploy.js
```

- `guire-web` bindings: D1 `DB` → `guire-sync` (`4fbdefd0-e7a6-47d7-90e1-94f6bc4b310d`), service `CLOUD` → `guire-cloud`; compatibility date 2026-12-18; `workers.dev` enabled.
- `guire-cloud` 1.5.28 (same D1, compatibility date 2026-12-18). Deploy both when changing the auth/social bridge.
- CSP (embedded + dev): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data:; connect-src 'self'; frame-src https://mapgenie.io https://*.mapgenie.io; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`.
- When `guire.app` is registered, attach it as a custom domain/route; for higher traffic serve `apps/site/dist` via Workers Static Assets (`env.ASSETS` is already supported) instead of embedded assets.

## Security notes

- Cookies `HttpOnly`, `SameSite=Lax`, `Secure` on https; sessions stored SHA-256 hashed in D1 (30 days, max 20 per account); OpenID state single-use + CSRF cookie, exact `return_to`/`realm` match and Steam `check_authentication`. The callback sends the state-clear and session cookies as separate `Set-Cookie` headers (never comma-folded) and failed sign-ins redirect to `/login?error=steam|private|rate|steam_cancelled|steam_unavailable` so the shared login page can show the reason. The state cookie lives on `Path=/api/auth`; the callback accepts whichever `guire_web_state` value matches the URL `state` (browsers may still send a stale duplicate from v0.2.0 on `Path=/`), and start/callback/failure responses clear both paths. Failed callbacks store one small diagnostic JSON in D1 `config.web_auth_fail` (code + booleans only, no tokens) for troubleshooting.
- All `/api/*` except health/me/auth/prefs/local steam-accounts require a valid session whose SteamID passes `web_access` (changing the allowlist revokes access immediately). State-changing requests reject cross-origin `Origin`. Per-session rate limit 300 req/min.
- Steam API key stays in `guire-cloud` (web only uses `/steam/*` through the service binding; StoreBrowse art + public Steam store endpoints).
