# Güire Web (`apps/site` + `cloudflare/web-worker.js`)

Current Worker version: **`guire-web` 0.4.10** (with `guire-cloud` 1.5.33+ and desktop 1.2.13-next.12+ syncing snapshots).

Companion web app for Güire, **1:1 with the desktop app**: it compiles the same renderer (`apps/web/src`, alias `@app`) so Login, Inicio, Mis juegos, Juego, Logros, Amigos, Reseñas, Retos, Metas, Listas, Playground, Mi Perfil and Ajustes share the exact CSS, tokens, fonts, logo, components and i18n with the Windows app. `apps/site` only adds the entry point (`src/main.tsx`), a realtime polling bridge (`src/WebRealtime.tsx`) and a tiny `web.css`.

- **Production preview (private):** https://guire-web.chiguiredigital.workers.dev
- **Planned public domain:** `https://guire.app` (not registered yet; OpenID `return_to`/`realm` derive from the request origin, so any host works).
- **Access:** `config.web_access` in D1 (`{"mode":"private","allowed":["76561199500439954"]}` or `{"mode":"public","allowed":[]}`). Missing key = private with nobody allowed. Flip to `public` at launch.

## Pages (desktop routes)

`/` Inicio · `/juegos` Mis juegos (biblioteca Steam + colección externa, búsqueda, filtros, orden, Rush de notas, importar reseñas) · `/juegos/:appid` detalle · `/juegos/ext/:source/:sourceId` juego externo · `/logros` · `/amigos` + `/amigos/:steamid` · `/resenas` · `/retos` · `/metas` · `/listas` · `/playground` · `/perfil` · `/ajustes` · `/login`. `/biblioteca` redirects to `/juegos`.

Desktop-only features hide automatically on web via `isTauriApp()` / `tauri`: window controls, updater, taskbar widget, autostart, local backups/restore, file import and account deletion. Home omits the library-value tile on web (no store prices) and empty genres are not shown as "Sin género". Settings hides those PC-only panels.

## Mobile layout (≤ 720 px) + installable app (PWA)

- **Same renderer, phone layout:** `apps/web/src/styles-mobile.css` is imported last in both entries and contains every mobile override inside `@media (max-width: 720px)` (plus base styles for components that only render on phones). Desktop (> 720 px) is untouched.
- **Shell:** `components/MobileNav.tsx` + `components/MobileUI.tsx`: fixed bottom tab bar (Inicio · Juegos · Amigos · Reseñas · Más), More bottom sheet, full-screen search and a reusable draggable `Sheet` (portal + `useDialogA11y` focus trap + scroll lock + Escape/backdrop/drag close). `useIsMobile()` is the single 720 px media query hook.
- **Pages:** Home (2-col KPIs, snap carousel for Top games, segmented time ranges), My games (2-col grid, filter chips, sort bottom sheet, 2-col external catalog), Game/External detail (square “Cartel” hero card: poster art with tags and title overlaid, 3-column body `62px | 1fr | 58px` with cover, facts and 58 px completion ring, 2-line description, two square buttons in one row; adapts to 3–4 external actions and compacts to 11 px buttons at 360–389 px; sticky mobile tabs Resumen · Logros · Reseñas · Mapa, achievement chips, big map button), Friends ledger as a contact list, profiles (Top 5 snap carousel, touch cover editing), reviews feed (16:9 art), Challenges, Goals, Lists, Settings compact panels. All modals become bottom sheets through CSS.
- **PWA:** `apps/site/public/manifest.webmanifest`, `apps/site/public/sw.js`, `apps/site/public/icons/*`, `components/PwaInstall.tsx`. `apps/site/vite.config.ts` copies `apps/site/public` into `dist` and emits `sw-assets.json` (list of hashed chunks) that the service worker precaches in the background after activation. The service worker is registered only in production builds (`apps/site/src/main.tsx`); `/api/*` is never cached. The install button lives in the More sheet and Settings (`beforeinstallprompt`, or Share → Add to Home Screen steps on iPhone/iPad).
- **Locale keys:** new `mobile.*` strings in all five locales.
- **IGDB attribution (Commercial Usage Addendum):** the shared `IgdbAttribution` component renders “Games metadata is powered by IGDB.com” linked to `https://www.igdb.com/` (localized in the 5 locales) in the global footer of every page (`Shell.tsx`) and in the external catalog meta (`CatalogPanel.tsx`); external detail keeps its `IGDB` tag + `View on IGDB` action and also shows the global footer. On phones the footer ends 12 px above the fixed tab bar.
- **Own profile KPIs:** “Library” shows the Steam library games (`library.games`), with the sub-line “in your Steam library” and, below it, “Total repertoire N games” (`library.repertoireGames` = Steam library games + external collection games, with `library.repertoireExternalGames` breakdown; same total as Mis juegos). The old “Games in your collection” row and `collectionCount` API field were removed.
- **Playground v1 (`/playground`, new independent vertical-menu tab):** square reto cards (same visual family as Listas; art + title only, no kickers/numbering/descriptions/meta) + a Suggestions box; extensible for future retos. Five retos: cards without saved data show a cover collage built from the user's repertoire (Personal GOTYS: five-cover podium fan with crown; Favorite of each year: four-cover fan over a ghost year; Versus: two covers facing off with a VS badge; Tier Lists: four-cover fan; Guerra de OSTs: two covers facing off with a gold disc badge) and, once there is saved data, real previews (GOTYS crowns, Versus latest pairing, Tier Lists mini board, Guerra de OSTs saved covers). **Personal GOTYS** (Backloggd-style year shelves: each saved year or the selected year is a row with five 3:4 cover cards — Juego del año, Jugabilidad, Narrativa, Arte, Banda sonora; Multijugador was removed — a label + game name under each; click a card to pick/change, X to remove, per-year clear; on phones the five cards scroll horizontally), **Favorite of each year** (one game per year from any year), **Versus** (16 or 32 games from the whole repertoire — Steam library + external collection; draw filters: **Aleatorio** (random), **Más horas** (top by playtime) or **Mejor nota** (top by the user's personal 1–10 ratings from Steam/catalog reviews and collection, served by `GET /api/playground/ratings`); top-N sets are seeded in random order; the main screen is a duel: two large 3:4 covers facing off with VS and the round/duel counter, a strip of Steam screenshots under each cover — IGDB screenshots for external games — with a full-size lightbox, winner picked by clicking a cover and auto-advance to the next duel; champion screen; bracket overview toggle with clickable matches; resumable after reload, history of the last 12 with the filter used) and **Tier Lists** (3-step wizard: step 1 add games with a multi-select picker — 2 to 100 games from the repertoire/library and the global catalog, “Listo”; step 2 create/edit categories — starts with the classic S–D template, rename, pick color, add up to 10, reorder with arrows, remove (min 2), “Generar tier list”; step 3 Tiermaker-style board with colored tier rows and an Unranked pool, drag & drop on desktop plus tap-to-select + tap-a-tier on all devices, “Quitar de la categoría”, “Vaciar ubicaciones” with confirmation, editable title, “Editar categorías” to rename/add/remove/reorder later without losing other placements, autosave; saved list view with mini-board previews, reopen, delete with confirmation), and **Guerra de OSTs** (full-auto YouTube song battle: pick the games with the multi-select picker — up to 32, every chosen game must be ≤ the chosen song count — and 16 or 32 songs; press “Sortear canciones” and the backend searches YouTube automatically for each game, keeps filtered/embeddable candidates in a shared cache, draws random songs round-robin so every game contributes at least one, and builds a knockout bracket; you never see the songs before the draw. Each duel shows two stacked song cards — game cover, game name, song title, channel, duration and a YouTube thumbnail with a big play button that mounts a `youtube-nocookie.com` iframe on click (one player at a time), plus “Ver en YouTube” and “Elegir ganador”; picking a winner saves and auto-advances; bracket toggle, champion screen with the winning song + runner-up + “Otra con estos juegos”/“Nueva guerra”, saved battles list with champion or next-duel previews, reopen and delete; 5th square card). Game picker reuses the repertoire/global catalog search. On phones it opens from More → Playground.

## Backend (`guire-web` v0.4.10)

Source modules (bundled by `scripts/build-web-worker.mjs` with esbuild into `.release/web-worker.deploy.js`, plus all `apps/site/dist` files embedded as base64):

| File | Contents |
|---|---|
| `cloudflare/web-worker.js` | Entry: `/api/health`, desktop-shaped `/api/me`, Steam OpenID 2.0 (`/api/auth/steam[/callback]`, logout), public prefs/steam-accounts, session gate, embedded assets + CSP, legacy redirect. |
| `cloudflare/web-core.js` | Session helpers, D1 cache (`web_cache`), access gate, Steam proxy calls, StoreBrowse art (`web_art`), appdetails, achievements, friends, library, OpenID. |
| `cloudflare/web-api.js` | Desktop-compatible API for all pages (see below). |
| `cloudflare/web-data.js` | D1 CRUD: collection, goals (Metas), lists, favorites, catalog search (Steam store + IGDB), Playground filtered draw (random / most hours / best personal rating). |
| `cloudflare/web-import.js` | Review CSV importer (`/api/review-import/preview|search|apply`), port of `apps/api/src/reviewImport.ts`. |

### Desktop snapshots (1:1 data with the desktop app)

The desktop app is the canonical sync engine. It uploads two snapshots to D1 via `guire-cloud` `POST /sync/snapshot`:

- `library_snapshots` (one JSON row per user, ~540 KB): every owned game with name, icon/cover/card/header/hero art, genres, categories, description, release date, `isFree`/`isFamily`/`hasStats`, current store price, playtime, 2-week playtime, last played and the cached Steam review summary. The desktop only re-sends it when a hash changes (1 row written).
- `achievement_state` (one row per game with achievements): totals, last unlock, desktop-computed `nextAchievement` (localized) and the unlocked achievements with localized name/description/icons/global %. The desktop sends only apps whose per-app hash changed (or removed app ids).

`getLibrary()` / `getAchSummary()` in `web-core.js` read these snapshots (with a small isolate cache + a cheap metadata query to detect changes) so Inicio, Mis juegos, Juego, Logros, Logros por año, Perfil and completion badges match the desktop exactly (375 library rows, 1,694 achievements, 6 platinums, 24.1 % average). Only when no snapshot exists (user never synced from desktop) does the web fall back to live Steam + StoreBrowse and the top-24-achievements computation.

### Steam profile backgrounds

`getSteamBgInfo()` fetches the public Steam profile page, extracts the background image and optional animated video (`extractSteamProfileBackgroundInfo`, same regexes as the desktop `profile.ts`), and caches it in `web_cache` (`steambg:v1:*`, 15 min fresh / 30 days keep). Own profile: fetched fresh on first load; if the Steam background changed (path differs from `profile_covers.cover_url`) the framing is reset and `profile_covers` is updated through cloud (or D1 fallback); same picture on another Steam CDN host only refreshes the URL. Friend profiles use the friend's Steam background + cloud cover the same way.

**Steam-backed:** `/api/me`, `/api/prefs` (language/timezone, also anonymous before login), `/api/sync` + `/api/sync/status` (no-op: web is read-only live), `/api/local/now-playing`, `/api/dashboard`, `/api/live`, `/api/games`, `/api/games/reviews`, `/api/games/:appid`, `/api/games/:appid/cards`, `/api/achievements`, `/api/achievements/year/:year`, `/api/friends`, `/api/friends/:steamid/compare`, `/api/friends/:steamid/profile`.

**Personal data in D1 (same tables the desktop syncs):** `/api/goals` CRUD, `/api/lists` CRUD + `/items` + `/move` + `/picker`, `/api/collection` CRUD + `/api/collection/detail/:source/:sourceId[/reviews]`, `/api/favorites` (LWW), `/api/profile` + `/api/profile/cover`, `/api/catalog/search`.

**Playground v1 (proxied to `guire-cloud` `/social/playground*`):** `GET /api/playground` (personal GOTY ballots, yearly favorites, versus, tier lists + community suggestions), `POST /api/playground/goty`, `POST /api/playground/favorites`, `POST /api/playground/versus` (stores `filter`), `POST /api/playground/suggestions`, `POST /api/playground/screenshots` (up to 8 games → Steam store screenshots for Steam games, IGDB screenshots for external games, cached per game), `GET /api/playground/versus/random?size=16|32&filter=random|hours|rating` (filtered draw from the whole repertoire: Steam library + external games; `hours` ranks by playtime, `rating` fetches the account's personal ratings from `GET /social/playground/ratings` and ranks by score), `POST /api/playground/tierlists`, `POST /api/playground/tierlists/delete`, `POST /api/playground/ost/draw` (body `{ games, size: 16|32 }` → cloud searches YouTube pages for uncached games, filters/scoring candidates into `ost_song_cache`, draws round-robin random songs with every chosen game represented, checks oEmbed embeddability when the request budget allows, returns `{ songs }`; errors `ost_too_many_games`, `ost_no_songs`, `ost_not_enough`, `ost_search_failed`), `POST /api/playground/ost` (validated tournament upsert, max 12 returned), `POST /api/playground/ost/delete`. D1 tables `playground_goty`, `playground_favorites`, `playground_versus`, `playground_suggestions` (migration `0012_playground.sql`), `playground_tierlists` (migration `0013_tierlists.sql`) and `playground_ost` + `ost_song_cache` (migration `0014_ost.sql`); desktop keeps local copies (`playground_*` + `playground_deletes`) and syncs per year / tournament / tier list / OST battle (LWW + deletion tombstones for offline edits). GOTY accepts 5 categories (no `multiplayer`); old ballots with that key simply ignore it. Embedded CSP allows YouTube iframes (`frame-src https://www.youtube.com https://www.youtube-nocookie.com https://consent.youtube.com`) and thumbnails (`img-src ... https:`); desktop CSP allows `frame-src` YouTube and `img-src https://i.ytimg.com https://*.ytimg.com`.

**Güire Cloud social (proxied through the `CLOUD` service binding with the web session cookie):** `/api/reviews/feed`, `/api/reviews/like`, `/api/reviews/likes`, `/api/reviews/mine/keys`, `/api/games/:appid/reviews` GET/POST/DELETE, `/api/notifications` (+ `/summary`, `/seen`), `/api/challenges` (+ create/seen/replies/verify/delete/screenshot/summary). `guire-cloud` 1.5.28+ accepts `guire_web_session` (hashed lookup in `web_sessions`) in `authUser` for this; desktop Bearer tokens are unchanged.

**Other:** `/api/export?format=json|csv`, `/api/support/info`, `/api/feedback`, `/api/review-import/preview|search|apply` (CSV review importer; publishes with `imported: true`). Desktop-only endpoints (`/api/backups/restore`, `/api/import/*`, `/api/account` DELETE) return `400 web_not_supported`.

### Real-time

- `Home` polls `/api/live` every 4 s; `Shell` polls `/api/local/now-playing` every 4 s; `WebRealtime` dispatches `guire:notifications-refresh` and `guire:challenges-refresh` every 12 s while visible (desktop pages then refetch).
- `/api/local/now-playing` reads D1 `presence` (active = 1 and updated in the last 5 min) or an active `recent_sessions` row (`ended_at = 0`). `/api/live` and `/api/dashboard` return `recentSessions` with active minutes computed from `started_at`, plus friends' active/recent sessions from `guire-cloud` `/social/live` (art resolved from `web_art`). When the desktop app is capturing a session it pushes `presence`/`recent_sessions` to Güire Cloud, so Home switches to "Jugando ahora" with the live session timer within ~4 s.
- Web does **not** track hours by itself (a browser cannot see processes); the desktop app captures and syncs, and web displays it live.

### Achievements

Steam requires one player-achievements call per game, so `web-core.js` computes a cached summary (`achsum:v1:<steamid>`, 10 min) for the **top 24 played games (≥30 min)**: totals, near-complete + next achievement, perfect games, unlocks by year and completion badges in Mis juegos. Game detail always loads its own achievements live.

### D1 tables

- `web_sessions`, `web_auth_states`, `web_cache`, `web_art` (migration `0009_web.sql`, plus `0010_web_art_review_score.sql` for `web_art.review_score`; both applied to production `guire-sync`).
- Snapshot tables (migration `0011_sync_snapshots.sql` on `guire-cloud`, applied): `library_snapshots`, `achievement_state` (written by the desktop via `/sync/snapshot`, read by the web).
- Playground tables (migrations `0012_playground.sql`, `0013_tierlists.sql` and `0014_ost.sql` on `guire-cloud`, applied): `playground_goty`, `playground_favorites`, `playground_versus`, `playground_suggestions`, `playground_tierlists`, `playground_ost` and the shared YouTube candidate cache `ost_song_cache`.
- `sync_quota` (per-account daily limiter, UTC day: 30,000 requests / 1,500,000 rows; only rows D1 really changes are charged; the admin `/admin` panel shows today's usage in its "Sincronización" section).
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
