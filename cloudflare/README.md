#> **Worker 1.5.31 (deployed 2026-12-27 UTC, next / 1.2.13-next.10):** **Playground Versus screenshots + IGDB screenshots in game payloads.** New authenticated endpoint `POST /social/playground/screenshots` (Bearer or web session, durable D1 rate limit 90/min, up to 8 games per call): returns `{ ok, items: { [gameKey]: [{ thumb, full }] } }` using the Steam store `appdetails?filters=screenshots` for Steam/owned games (`shared.akamai.steamstatic.com` thumbnails 600×338 and full 1920×1080) and IGDB `games` (`screenshots.image_id`: `t_screenshot_med` + `t_1080p`) for external IGDB games, with Steam/IGDB fallback when a game has both ids. Per-game results cached 7 days in `igdb_cache` (`shots:v1:steam:<appid>`, `shots:v1:igdb:<id>`); empty arrays cached 1 day for Steam. `IGDB_GAME_FIELDS` now includes `screenshots.image_id` and `normalizeIgdbGame` returns `screenshots: [{ thumb, full }]` (up to 8); IGDB search/game cache keys bumped (`search:v4:`, `game:v2:`) so cached rows include screenshots. Health reports `1.5.31`; admin HTML rebuilt (v1.5.31). Deployed to production with D1 binding `DB`, `compatibility_date` 2026-12-18. Verified production `/health` 1.5.31 and endpoint QA in prod: Steam ELDEN RING 1245620 → 8 shots, Steam Portal 2 → 8 shots, IGDB 7346 and 1029 → 8 shots each (`images.igdb.com`, `t_screenshot_med`/`t_1080p`), invalid appid → 0 shots, second call served from cache, bad keys ignored, unauthenticated 401. Web 0.4.8 proxies `POST /api/playground/screenshots`; desktop 1.2.13-next.10 caches per game in `app_cache` (`pgshots:v1:<key>`, 7 days) and falls back to cloud.
#> **Worker 1.5.30 (deployed 2026-12-27 UTC, next / 1.2.13-next.8):** **Playground v1** backend. Additive migration `0012_playground.sql` / `schema.sql` adds `playground_goty` (personal GOTY ballots by year: categories JSON + `updated_at`), `playground_favorites` (favorite game per year), `playground_versus` (16/32-game knockout brackets: games + picks JSON, champion, completed, timestamps; index by user/updated) and `playground_suggestions` (community proposals with author name/avatar). New authenticated endpoints (Bearer desktop token or web session cookie via `guire_web_session`, durable D1 rate limits): `GET /social/playground` (own ballots, favorites, last 12 versus + latest 50 suggestions with `mine`), `POST /social/playground/goty` (year 1970–2100, 6 sanitized categories; empty ballot deletes), `POST /social/playground/favorites` (`game:null` removes), `POST /social/playground/versus` (validates id `pgv_…`, size 16/32, unique games, picks and champion), `POST /social/playground/suggestions` (4–280 chars, 8/min, author profile from Steam). GOTY and favorite writes use per-row monotonic `updated_at = max(now, prev+1)` so desktop LWW sync never ties. Health reports `1.5.30`; admin HTML rebuilt with v1.5.30. Deployed to production: D1 migration applied (4 tables + 2 indexes verified), worker uploaded with D1 binding `DB`, `compatibility_date` 2026-12-18. Verified production `/health` 1.5.30 and endpoint QA with a temporary D1 web session (GET/POST CRUD, monotonic timestamps, validation 400s, suggestion author/`mine`, 401 without session or with bad cookie); all QA rows and session deleted afterwards. Web 0.4.6 proxies `/api/playground*` to these routes and adds `/api/playground/versus/random`; desktop 1.2.13-next.8 keeps local SQLite tables (schema v11, `playground_deletes` tombstones) and syncs with these endpoints.
#> **Worker 1.5.27 (deployed 2026-12-25, hotfix):** admin login restored — `PBKDF2_ITERS` set to **100,000** (Cloudflare Workers production hard cap on PBKDF2; 600,000 threw `NotSupportedError: iteration counts above 100000 are not supported` after a correct password verified a 60k hash and tried to upgrade, returning HTTP 500 Internal error). Stored 60k PBKDF2 hashes and legacy SHA-256 hashes still verify and upgrade to `pbkdf2_sha256$100000$...` on login; stored hashes above the cap are rejected cleanly as 401 instead of throwing. Admin HTML rebuilt (v1.5.27, label 100.000 iteraciones, CSP hashes unchanged); health reports 1.5.27; no D1 schema/data changes. Verified production `/health` 1.5.27, `/admin` 200 with valid CSP and v1.5.27, unauth `/admin/api/me` 401, login flow test **8/8** (60k → 100k upgrade, 100k login, legacy SHA-256 upgrade, wrong/>100k clean 401), and production `meta.admin_password_hash` upgraded to `pbkdf2_sha256$100000$...` with rotated session secret.
#> **Worker 1.5.26 (deployed 2026-12-24, next / 1.2.10-next.5):** in-app **notification center** (challenges + likes on your reviews) with cloud read state, **likes list tabs/pagination**, and migration `0008_notifications`. New D1 table `notifications` (`user_steamid`, `event_key` unique per user, `type`, `actor_steamid`, `challenge_id`, review target columns, `meta` JSON, `created_at`, `read_at`, indexes by user/cursor, unread and challenge) in `schema.sql` and `migrations/0008_notifications.sql`. Events inserted from challenge create/reply+decline/verify and review like/unlike; cleanup on challenge delete, review delete and account delete; `GET /social/notifications` (cursor `before=createdAt|id`, limit 30/50; `?summary=1` returns unread/likesUnread/challengesUnread), `POST /social/notifications/seen` (`{all:true}` or `{ids:[?]}`, max 100; syncs challenge seen flags), and Retos seen marks challenge notifications read. `GET /social/reviews/likes` now accepts `filter=all|friends&offset&limit` (limit max 50) and returns `count/friendsCount/total/filter/offset/limit/hasMore/isFriend` (Steam friend list cached 5 min). Health reports `1.5.26`; admin HTML embedded version rebuilt. **Deployed to production:** full D1 backup saved locally in `deploy-01526` first (25 user tables + schema, 36,040 rows, 13.6 MB incl. rate_limits; manifest `backup-01526-manifest.json`); migration `0008_notifications` applied (20 backfilled notifications: 12 challenge_new, 2 challenge_reply, 2 challenge_completed, 2 challenge_declined, 2 review_like; 4 unread); data counts preserved (collection_entries 555, playtime_state 9,128, users 16, tokens 17, reviews 459, game_reviews 197, challenges 12, feedback 7, user_lists 3, review_likes 2); Worker uploaded with D1 binding `DB`, `compatibility_date` 2026-12-18. Verified production `/health` 1.5.26, `/config` ok, `/admin` HTTP 200 with CSP style/script hashes matching inline blocks and showing v1.5.26, unauth `/social/notifications` 401 `auth_required`. Tests: worker notifications **56/56**, migration 0008 **7/7**, local API notifications **31/31**, UI-next **66/66** (bell box, pagination, mark all, click-through, likes tabs/pages, responsive 420/1024, empty state), plus full QA regression **781/781**. No `main`, tag, GitHub Release or app-version change was made at deploy time (public app remained 1.2.9); the stable **1.2.10** release with Worker 1.5.26 was published on 2026-12-24.
#> **Worker 1.5.25 (deployed 2026-12-24 06:32 UTC, next / 1.2.10-next.2):** custom **lists** + **review likes** + **general reviews** + **challenge trophy verification/decline**. New D1 tables `user_lists` (lists with sanitized JSON game snapshots, LWW by `updated_at` + `deleted` tombstones) and `review_likes` (`target_type` = `steam`/`gameKey`, `target_id`, `review_steamid`, `liker_steamid`; PK all four). New endpoints: `POST /sync/lists` (Bearer, daily sync quota, max 50 lists × 300 items, asset URL allowlist, LWW + tombstones; `/sync/delete` removes them), `GET /social/reviews?appid|gameKey=…&scope=general&limit&before` (all users' reviews for a game with composite `updatedAt|steamid` cursor, total summary and `likeCount`/`likedByMe`; existing friends scope and feed/profile rows also carry like metadata), `GET/POST /social/reviews/likes` (list likers up to 100 with Steam name/avatar, idempotent like/unlike, `liked` boolean, review must exist; review deletion/account deletion clean likes), and `POST /social/challenges/:id/verify` (only challenged friend; calls Steam `GetPlayerAchievements`, completes only when the achievement is unlocked or every achievement for a platinum; stable codes `trophy_not_earned`, `trophy_private`, `trophy_unavailable`, `verify_unavailable`, `challenge_closed`). `POST /social/challenges/:id/replies` no longer auto-completes when the target replies; accepting `action: "decline"` from the challenged friend stores the reply and sets status `declined` (empty message allowed for decline). Health reports `1.5.25`; production remains 1.5.23 and migrations 0002–0007 are still pending there. Tests: `test-worker-next.mjs`, `test-api-next.mjs`, `test-ui-next.mjs`, locale parity/migrations. **Deployed to production 2026-12-24 06:32 UTC:** full D1 backup first (20 tables, 14,435 rows, 11.9 MB) + schema backup; additive migrations `0003_rate_limits`, `0004_sync_quota`, `0005_admin_login_locks`, `0006_retention_indexes`, `0007_lists_review_likes` applied (`0002` already present; production row counts preserved: 555 collection rows, 9,128 playtime_state, 16 users, 17 tokens, 459 reviews, 197 game_reviews, 12 challenges, 7 feedback); Worker uploaded with D1 binding `DB` and `compatibility_date` 2026-12-18. Production verified: `/health` 1.5.25, `/config` ok, `/admin` hashed CSP ok, unauth probes on `/sync/lists`, `/social/reviews/likes`, `/social/reviews?scope=general`, `/social/challenges/1/verify` and `/usage` return 401 `auth_required`; live installed-app test created a list + game, D1 stored it, a second-device `/sync/lists` pull returned it, deletion propagated as a D1 tombstone, general reviews loaded and like toast/count/likers modal worked (unlike restored count 0); test list/tombstone/likes rows cleaned afterwards. No `main`, tag, GitHub Release or app-version change.
>
#> **Worker 1.5.24 (included in the Worker 1.5.25 deployment on 2026-12-24):** audit tandas 3-4 (#1, #2, #3, #7, #28, #29, #30). Adds `tokens.expires_at` to `schema.sql` + versioned `cloudflare/migrations/` and `migrate.mjs`; durable D1 rate limits (`rate_limits`) and per-account daily sync quota (`sync_quota`); atomic single-batch sync writes with conditional LWW upserts, future-timestamp normalization and incremental playtime (`since`); scheduled retention purge (`scheduled` + cron `17 3 * * *`) with tombstone/social/presence/session/cache/rate-limit GC; admin hardening (PBKDF2 600,000 iterations, 24 h session rotated on login, strong passwords, progressive lockout in `admin_login_locks`, `/usage` admin-only); streaming `readJsonLimited`; feedback attribution only from Bearer token; challenge/reply names and avatars resolved from Steam; manual reviews capped at 4,000 chars (imports flagged `imported: true` up to 50,000); updater manifest cached 10 min (memory + Cache API) with coalescing, D1 write only on change, timeouts and rate limit. Production D1/Worker untouched; apply migrations and deploy only as part of a coordinated release.
>
#> **Worker 1.5.23 (deployed 2026-12-22 20:30 UTC, Güire 1.2.8):** **Growing custom hours (`hours_offset`).** `POST /sync/collection` now stores and returns `hoursOffset` (D1 `collection_entries.hours_offset REAL`, added additively with `ALTER TABLE ... ADD COLUMN`; backup of 555 rows saved before the migration). Owned Steam entries with custom hours send `hoursOffset` = extra hours added to current Steam playtime; external entries are sanitized to `hours_offset = NULL`. Same-timestamp tie-break keeps an existing offset against legacy/old-client payloads (which omit `hoursOffset`) and adopts an incoming offset on a legacy row, so older builds never wipe it; a newer edit from an older build clears it back to fixed legacy hours until the next Steam sync on 1.2.8 migrates it again. D1 counts unchanged (60 owned / 9 with hours, 494 external / 62 with hours; 0 offsets until clients update). Production verified: `/health` 1.5.23, `/config` Ko-fi only, updater mirror still serves 1.2.7 from GitHub (`x-guire-update-source: github`, download HEAD 200 28,188,638 bytes). Tests: `worker-01523-hours-test.mjs` **13/13**, `worker-regression-01523.mjs` **97/97** (full prior suite), `custom-hours-growth-test.mjs` **48/48** (API + DB migration + UI + local Worker).
>
#> **Worker 1.5.22 (deployed 2026-12-21 22:19 UTC, Güire 1.2.4):** **Ko-fi only `/config`.** `handleConfig` returns only `{ name, kofi, configured }` from D1 `config['donations']` / `DONATE_NAME` + `DONATE_KOFI_URL`; legacy Yape/Plin/PayPal fields and env vars removed. Production verified: `/health` 1.5.22 and `/config` → `{ name: "Chigüire", kofi: "https://ko-fi.com/chiguirefeo", configured: true }`. Updater mirror verified serving GitHub latest `1.2.4` (`x-guire-update-source: github`) with `/updates/download/1.2.4` HEAD 200 (28,149,775 bytes). No D1 schema changes.
>
#> **Worker 1.5.21 (deployed 2026-12-21 19:07 UTC, Güire 1.2.3):** **5-minute minimum for friends’ recent sessions.** `collectFriendsSessions` only returns `social_sessions` rows with `minutes >= 5` (SQL `AND minutes >= 5`), and `POST /social/presence` no longer inserts ended sessions under 5 minutes into `social_sessions` (presence is still marked inactive). Existing 1-minute rows remain in D1 but are hidden from `/social/friends-sessions` and `/social/live` for every client. No schema changes; production `/health` verified `1.5.21`; existing data untouched. Tests: `worker-01519-test.mjs` **97/97** (1-min friend session filtered from live, presence 1-min not stored, 5-min stored). Updater mirror verified serving GitHub latest `1.2.3` (`x-guire-update-source: github`) with `/updates/download/1.2.3` HEAD 200 after the release.
>
 Güire Cloud (Cloudflare Worker + D1)

> **Worker 1.5.20 (deployed 2026-12-21 04:45 UTC, G?ire 1.2.1):** additive read-only **`GET /social/reviews/keys`** (Bearer auth) returns the signed-in account's own reviewed targets as `{ ok, appids, gameKeys }` (from `reviews` and `game_reviews`, newest first). The desktop app uses it for **Mis juegos / Notes Rush** pending-review counts in ONE compact cached request (275 keys / ~2.6 KB in production) instead of paging the full feed 50 reviews at a time. No D1 schema changes; existing data untouched (212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 `profile_covers`, 1 `profile_favorites`, 1 live goal, 12 recent sessions). Verified with `worker-01519-test.mjs` **94/94** (keys auth 401 / non-GET 405 / per-account isolation / newly saved review appears immediately + full prior suite). Pairs with the next.11 client-side local-first/SWR caching pass that removes per-visit `/sync/collection` calls and caches feeds/profiles/live snapshots. Additive and backward-compatible for older clients. Updater mirror verified serving GitHub latest `1.2.2` (`x-guire-update-source: github`) with `/updates/download/1.2.2` HEAD 200 after the release (also served `1.2.1` before it).
>
> **Worker 1.5.19 (deployed 2026-12-21, next / 1.2.1-next.10):** adds cloud sync for **Metas** and **recent play sessions**. New D1 tables: `goals (steamid, uid, title, start_date, end_date, target_count, created_at, updated_at, deleted; PK steamid+uid)` and `recent_sessions (steamid, appid, started_at, game_name, ended_at, minutes, source, updated_at; PK steamid+appid+started_at)` (created in production; existing tables/data preserved). `POST /sync/goals` (Bearer auth, rate-limited 600/min/IP, 128 KB body, max 300 rows) merges goal definitions last-write-wins by `updatedAt` with tombstones (`deleted=1`, live wins ties, deterministic signature tie-break), validates uid/title/dates/target and returns canonical `{ goals, tombstones }`. `POST /sync/sessions` (Bearer auth, 600/min/IP, 400 KB body, max 500) merges completed desktop sessions (`endedAt >= startedAt`, `minutes >= 1`; open sessions rejected) LWW per `(appid, startedAt)` and returns up to 500 newest canonical sessions. Goal progress is not stored in D1: it is derived on each client from the synchronized collection completion dates. `POST /sync/delete` removes the user's `goals` and `recent_sessions` rows. Production `/health` verified `1.5.19`; existing data preserved (212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 `profile_covers`, 1 `profile_favorites`) and the user's migrated goal + 12 completed sessions synced (D1: 1 live goal `30 juegos Q1 2027`, 12 recent sessions). Local SQLite-backed tests: `worker-01519-test.mjs` **89/89** (goals + sessions LWW/tombstones/validation/isolation/delete + full previous suite) and `goals-sessions-sync-e2e-test.mjs` **23/23** (two devices + sidecar + Worker 1.5.19 code). Additive and backward-compatible for older clients.

> **Worker 1.5.18 (deployed 2026-12-21, next / 1.2.1-next.9):** `POST /social/reviews` now accepts imported Backlog/CSV reviews longer than 4,000 characters as an exception, up to **50,000 characters** (hard cap; longer text is truncated to 50,000), for both Steam `appid` and external `gameKey` reviews; JSON body limit raised from 32 KB to **256 KB**. Stored/returned review text is kept in full. Manual app reviews still cap at 4,000 (UI textareas and local API endpoints) and older clients remain unchanged. No D1 schema change. Production `/health` verified `1.5.18`; existing data untouched (212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 `profile_covers`, 1 `profile_favorites`). Local SQLite-backed tests: `worker-01518-test.mjs` **70/70** (4000 intact, 4500 accepted intact, 50000 accepted with larger body, 56000 capped at 50000) and `import-long-review-test.mjs` **13/13**. Additive and backward-compatible.

> **Worker 1.5.17 (deployed 2026-12-21, next / 1.2.1-next.7–next.8):** Top 5 favorite games per profile. `POST /social/favorites` (Bearer auth, rate-limited 120/min/IP, JSON body up to 32 KB) stores a canonical last-write-wins snapshot (`items` max 5, deduped by key, sanitized names and artwork hosts, `favoriteKey` normalized to null unless present in the list, `updatedAt` timestamp) in the new D1 table `profile_favorites (steamid TEXT PRIMARY KEY, data TEXT, favorite_key TEXT, updated_at INTEGER)`; older/equal timestamps return the existing canonical snapshot without writing, and a first empty push with `updatedAt=0` and no row returns empty without creating a row. `GET /social/profile/:steamid` now includes `favorites` (`{ items, favoriteKey, updatedAt }`), and `POST /sync/delete` also deletes the user's `profile_favorites` row. Production D1 table created and existing data preserved (212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 `profile_covers`, 0 favorites); production `/health` verified `1.5.17` and unauthenticated `POST /social/favorites` returns 401. Local SQLite-backed tests: `top5-e2e-test.mjs` **56/56** (includes Worker 401, LWW older snapshot ignored, 6-item 400, sanitization) and `worker-01517-test.mjs` **68/68**. Additive and backward-compatible for older clients.

> **Worker 1.5.14-1.5.16 (deployed 2026-12-21, next / 1.2.1-next.4):** 1.5.14 raises `POST /social/reviews` and `POST /igdb/search` rate limits to 600/min/IP for large CSV imports. 1.5.15/1.5.16 add a best-effort exact-name IGDB lookup (`where name = "<query>"`) when the primary relevance search has no exact title match, so base games buried behind seasonal/subtitle entries (for example "Cars" or "Genshin Impact") are prepended to the results; the exact lookup omits the `version_parent` filter so main live-service entries are found. IGDB search cache key bumped to `search:v3:<limit>:<query>` to avoid stale pre-fallback answers; production `/health` verified `1.5.16`.

> **Worker 1.5.13 (deployed 2026-12-21, next / 1.2.1-next.3):** `POST /social/reviews` now assigns strictly increasing per-user `updated_at` timestamps atomically (max of current time and the latest `reviews`/`game_reviews` timestamp for that user + 1) and returns the stored timestamp, so bulk/imported reviews saved within the same second paginate cleanly through `GET /social/reviews/feed` and `GET /social/profile/:steamid` (`before` cursor no longer skips same-second rows). Local SQLite-backed Worker test `worker-01513-test.mjs` 68/68 (includes burst timestamps and limit=2 feed pagination across burst saves); production `/health` and `/admin` verified `1.5.13`; admin panel copy no longer names third-party sites.

> **Worker 1.5.12 (deployed 2026-12-21, next / 1.2.1-next.3):** public review text limit raised from 1,200 to **4,000 characters** (`POST /social/reviews` for both appid and gameKey reviews; longer text is truncated), review POST rate limit 120 → 300/min/IP and `/igdb/search` 90 → 240/min/IP to support CSV imports. Additive and backward-compatible for older clients.

> **Worker 1.5.11 (deployed 2026-12-20, next / 1.2.1-next.2):** adds personal collection sync across devices via `POST /sync/collection` (Bearer token). The client sends its full local collection (`entries`) and deletions (`tombstones`); the Worker merges last-write-wins by `updatedAt` (strictly newer wins; same timestamp prefers the live row over a tombstone and a deterministic payload tie-break), stores the canonical rows in the new D1 `collection_entries` table (`deleted = 1` rows are tombstones; production migrated with `CREATE TABLE` + index), validates/sanitizes every field, writes only changed rows in batches and returns the merged `{ entries, tombstones }`. Account deletion (`POST /sync/delete`) also removes the user's collection rows. Additive and backward-compatible for 1.1.x/1.2.0 clients (they never call it). Local SQLite-backed Worker test `worker-01511-test.mjs` 63/63 (includes LWW, tombstones, resurrection, same-timestamp tie-break, validation, account isolation and delete cleanup); cross-device sidecar+Worker end-to-end test `collection-sync-e2e-test.mjs` 20/20; production health/`/admin` verified `1.5.11`, `/sync/collection` requires auth (401) and GET returns 405.

> **Worker 1.5.10 (deployed 2026-12-20, next / 1.2.0-next.2):** external game reviews now carry a `platform` (the platform set on the user's local collection entry, cleaned and capped at 60 chars). `POST /social/reviews` stores it in the new nullable D1 column `game_reviews.platform` (production migrated with `ALTER TABLE game_reviews ADD COLUMN platform TEXT`); `GET /social/reviews?gameKey=`, the feed and profile payloads return `platform` (`''` when unset, which the app renders as **Externo** / localized equivalent). Additive and backward-compatible for 1.1.x clients: payloads that omit `platform` keep any existing stored value on conflict (new rows default to none), while new clients can send explicit empty/null to clear it. Existing owner review `igdb:52189` (GTA VI) backfilled to `PlayStation 5` from the local collection entry without changing rating, text or `updated_at`. Local SQLite-backed Worker test `worker-01510-test.mjs` 50/50. Production health/feed/profile read-only checks verified `version: 1.5.10` and GTA VI with `platform: PlayStation 5`.

> **Worker 1.5.9 (deployed 2026-12-20, next / 1.2.0):** adds the social reads/profile endpoints used by the next app build: `GET /social/reviews/feed?scope=all|mine|friends&limit&before` (reviews from the user and verified Steam friends, union of `reviews` + `game_reviews`, per-scope counts, pagination cursor), `GET /social/profile/:steamid?limit&before` (only self or a verified Steam friend; returns Steam profile, saved cover framing, public reviews and combined review stats) and `PUT /social/profile/cover` (saves validated `coverUrl`, `zoom` 1–2.5 and pan `x`/`y` −1..1 per user, rate-limited). D1 adds `profile_covers` and four read indexes on `reviews`/`game_reviews` (applied to production `guire-sync`). Backward-compatible for 1.1.x clients. Local SQLite-backed Worker test `worker-0159-test.mjs` 45/45.

> **Worker 1.5.8 (deployed 2026-12-20, Workers Paid):** the creator panel and `/usage` now monitor **all five Workers Paid included limits** over a rolling 30-day UTC window instead of a single daily request meter: Worker requests (10M/mo, +$0.30/M), Worker CPU (30M ms/mo, +$0.02/M ms — official Cloudflare metric only, shown as "Medido en Cloudflare" with no local meter), D1 rows read (25B/mo, +$0.001/M), D1 rows written (50M/mo, +$1.00/M) and D1 storage (5 GB, +$0.75/GB-mo). A metered D1 proxy samples 1 in 5 requests (weight +5) and captures `rows_read`, `rows_written` and `size_after` into `usage_daily` (new columns `rows_read`, `rows_written`, `db_size`; production migrated with `ALTER TABLE`), flushing batched writes through `ctx.waitUntil`. Thresholds apply to every metric (watch ≥70%, critical ≥85%, emergency ≥95%, out ≥100%); the panel shows five limit cards, the worst metric in the sidebar, top KPIs, banner and nav dot, and a rewritten emergency plan with the Cloudflare Spend Management link (Workers spending limit covers requests/CPU only, not D1) and D1 Metrics/Notifications steps. Cloudflare budget alert policies enabled: default `$10/$20/$50/$100` plus a `$6` early-warning budget alert to the account email. Local SQLite-backed Worker test 25/25; panel Playwright test 14/14; production health 1.5.8, `/admin` v1.5.8, sampled D1 metrics persisted to production `usage_daily`. No app update needed.

> **Worker 1.5.7 (hotfix deployed 2026-12-20):** cuts D1 rows read/written after the free-tier exhaustion: admin overview no longer runs `COUNT(*)` on `playtime_state`/`play_events` (meta counters initialized once and updated incrementally by sync/delete/reset); `collectFriendsSessions` filters friends with one `json_each(?)` parameter instead of chunked `IN (?,?,…)` placeholders and caches the payload 20 s (Cache API + isolate memory); `POST /sync/playtime` stores a canonical payload signature and skips the `playtime_state` scan/writes when the payload is unchanged; usage meter samples 1 in 10 requests (weight +10) to avoid per-isolate flush writes. Local SQLite-backed Worker test 19/19. No app update needed.

> **Worker 1.5.6 (Güire 1.0.0):** the creator dashboard **Linked Steam accounts** section now shows each account's Steam persona name and avatar (resolved via the cached `getSteamProfiles` / `ISteamUser/GetPlayerSummaries` server-side; falls back to "Steam user" + initials if unavailable) and adds a search box that filters by name or SteamID (case/accent-insensitive) with a "Mostrando X de Y" counter and clear button; `/admin` CSP allows Steam avatar images (`img-src ... https://*.steamstatic.com`). Includes 1.5.5 (accounts section), 1.5.4 (20 s auto-refresh), 1.5.3 (playtime write fix / batched usage) and 1.5.2 (180-day tokens, revoke, cap). Admin panel shows v1.5.6.

Public Worker that supports the installed app **without the user needing to configure keys**:

- **Steam Web API proxy** (`/steam/*`): stores `STEAM_API_KEY` on the server and only forwards the allowed Steam prefixes (`ISteamUser`, `IPlayerService`, `ISteamUserStats`, `ISteamApps`, `IStoreBrowseService`), with per-IP rate limiting.
- **Account linking** (`POST /auth/link`): re-validates the Steam OpenID assertion and issues a sync token (`gsc_…`). Only its SHA-256 is stored in D1.
- **Multi-device canonical hours** (`POST /sync/playtime`): the client sends its library totals and local events; the Worker computes the positive delta once per `(steamid, appid, day)` and returns the user's events so PC and laptop show the same history without duplicating hours. With `skipDeltas: true` (first upload after recovering hours Steam was hiding) it updates the state as a baseline without creating events that day. The `meta` key `events_reset:<steamid>` allows a one-time repair: it clears the history, ignores obsolete local events from that upload, and deletes itself. Optional `since: "YYYY-MM-DD"` (or Unix seconds) returns only events from that date onward with `incremental: true` (new clients send only recent events and merge); older clients keep receiving the full list. Per-request caps: 4 MB JSON body, 3,000 games, 30,000 events. Rate limit: 120/min per account + 600/min per IP; daily quota per account (UTC day): 12,000 requests and 300,000 rows written across `/sync/*`. All writes, counters, signature and quota update commit in one atomic D1 batch.
- **Personal collection sync** (`POST /sync/collection`, Worker 1.5.11): stores the user's `Mis juegos` entries (Steam completion data, external games, platform, hours, completion dates, notes and legacy fields) in D1 `collection_entries` and merges devices with last-write-wins timestamps plus tombstones so edits and deletions propagate without resurrecting stale entries. Since 1.5.24 each row is an atomic conditional upsert (newer `updatedAt` wins; same timestamp: live beats tombstone, then deterministic row signature, then growing-hours offset) in one batch; client timestamps more than 5 minutes in the future are normalized to server time. Goals, recent sessions and favorites use the same atomic LWW rules. Caps: 3,000 collection rows/tombstones, 300 goals/tombstones, 500 sessions per request.
- **Hardening (1.2.2, extended in 1.5.24):** durable D1-backed fixed-window rate limits (`rate_limits`, shared across isolates) on admin login, `/auth/link`, `/feedback`, `/sync/*`, `/social/*`, `/igdb/search`, `/updates/*`, `/usage` and admin overview; streaming JSON body limit counting real bytes (cancels oversized chunked bodies with 413); strict OpenID validation; panel password with PBKDF2-SHA256 at 100,000 iterations since 1.5.27 (Cloudflare Workers production cap; 600,000 attempted in 1.5.24–1.5.26 failed above the cap; old 60k PBKDF2 and legacy SHA-256 hashes still verify and are upgraded on login); 24 h admin session rotated on every successful login; strong passwords (12–200 chars, at least 3 character classes); progressive login lockout per IP (3 failures → 30 s, 5 → 5 min, 8 → 1 h, 12 → 24 h) in `admin_login_locks`; constant-time comparisons. The Steam proxy keeps its in-memory per-IP limit (1500/5 min) to avoid a D1 write per proxied Steam call; add Cloudflare edge rate limiting rules for extra protection.
- **Deletion** (`POST /sync/delete`): deletes the SteamID's sync data (playtime, collection, goals, sessions, favorites, profile cover, reviews, challenges/replies, presence, sync quota, rate-limit rows), anonymizes `feedback` (`steamid = NULL`) and revokes its tokens. Rate limited to 10/hour per account + 30/hour per IP.
- **Usage meter** (`GET /usage`, admin-only since 1.5.24): returns the Workers Paid 30-day summary (rolling 30 UTC days) with an overall `level` and `metrics[5]` — `requests`, `cpuMs`, `d1Reads`, `d1Writes`, `d1Storage` — each with used/limit/pct/level/included/overage/note. Requests, D1 rows read/written and D1 storage are approximated from sampled Worker requests (1 in 5, weight +5) and stored in `usage_daily`; CPU has no local counter and is reported as `used: null`, `level: "unknown"` with a Cloudflare Metrics note. The app does not show this meter; it is queried by the creator panel (which uses `/admin/api/overview`).
- **Public configuration** (`GET /config`): serves support methods from the `config` table (key `donations`) or the Worker's `DONATE_*` variables.
- **Updater mirror (1.2.3, cached in 1.5.24):** `GET /updates/latest.json` proxies the latest GitHub release manifest, rewrites its installer URL to the Worker, caches it for 10 minutes in isolate memory + Cache API (coalescing concurrent requests), and writes D1 `config['updater_manifest']` only when the manifest content changes (used as fallback if GitHub is unreachable). `GET /updates/download/<version>` streams the signed installer from GitHub Releases. Both routes are rate limited (60/min/IP) and all outbound fetches (manifest 8 s, download 12 s, Steam proxy 8 s, OpenID 8 s) use `AbortSignal.timeout` with controlled 502/504 errors. Tauri still verifies the Ed25519 signature locally.
- **Problem reports** (`POST /feedback`): stores message, version, screen, optional screenshot (PNG/JPEG/WebP, max ~750 KB) and optional SteamID in the `feedback` table. Since 1.5.24 `body.steamid` is ignored: the report is attributed only when a valid Bearer token is sent (the local API forwards this device's cloud token); otherwise it is stored anonymously. Durable limits: 5 reports/10 min per IP, 300 reports/day global, 100 screenshots/day global.
- **Social layer (1.3.0, hardened in 1.5.24)**: friends who use Güire can share reviews (1–10 with decimals + text), send trophy/platinum challenges with notifications and screenshot replies, and publish presence/recent sessions. Every endpoint uses the Bearer sync token and checks Steam friendship (`ISteamUser/GetFriendList`) before exposing friends' data. Author names/avatars in reviews, challenges and replies are resolved from Steam (`getSteamProfiles`), never trusted from request bodies. Manual reviews are capped at 4,000 characters; CSV/Backlog imports flagged `imported: true` may reach 50,000. Challenges allow at most 50 replies each and 20 screenshots per user/day (200/day global). Screenshots are compressed client-side (JPEG, max ~1 MB) and stored in D1; presence expires after 150 s without a heartbeat. See the `/social/*` rows in the endpoint table.
- **Personal collection / global catalog (1.4.0):** `POST /igdb/search` is the authenticated IGDB proxy used by the app's **Juegos externos** tab (official IGDB API via Twitch). It validates Twitch Client ID/Secret, caches the OAuth token in D1 `meta`, normalizes IGDB games (cover, header, genres, platforms, release year, community rating, Steam appid when linked), and caches searches/popular lists in D1 `igdb_cache` (12 h searches, 6 h popular) with a 4 req/s throttle. `GET /igdb/status` reports whether credentials are configured (never the secret). Credentials are configured from the creator panel section **Catálogo IGDB** (`GET/POST /admin/api/igdb`), stored in `meta.igdb_client_id`/`meta.igdb_client_secret`, or supplied through optional Worker secrets `IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET`. Without credentials the app still searches the Steam store and explains that IGDB is not connected. IGDB is free for non-commercial use under the Twitch Developer Services Agreement; the app credits IGDB.com.
- **External game reviews (1.4.1):** `/social/reviews` now also accepts `gameKey` (`igdb:<id>` or `steam:<id>`) on GET/POST/DELETE for catalog/external games without a Steam appid. Rows live in D1 `game_reviews` (PK `steamid, game_key`, metadata name/cover/header + rating/text/author fields) and are returned only to the author and their Steam friends (friendship verified server-side). External games that have a Steam appid reuse the classic `reviews` appid thread. `/sync/delete` removes both `reviews` and `game_reviews`. Health reports `1.4.1`.
- **IGDB single-game lookup (1.4.2):** `POST /igdb/search` also accepts `{ id }` (`where id = <id>; limit 1;`) and caches the normalized game in D1 `igdb_cache` under `game:<id>` for 7 days. Güire uses it to open external game detail pages that are not in the user's local collection. Health reports `1.4.2`.
- **Playtime day attribution (1.5.0):** `POST /sync/playtime` accepts an optional `lastPlayed` Unix timestamp per game. Positive playtime deltas are now credited to the Lima date of `lastPlayed` (helper `limaDateFromTs`) instead of the upload `date`, when that date is valid and not after the upload date; otherwise they fall back to the upload `date`. Local events from the device use the same date key (max per `appid|date`), so offline play from the previous day is not duplicated or counted as today. Health reports `1.5.0`; no D1 schema changes.
- **Updater mirror freshness (1.5.1):** the GitHub updater manifest fetch no longer forces a 30-second edge cache (`cf.cacheTtl`), so a just-published release is reflected immediately by `/updates/latest.json`. Health reports `1.5.1`.
- **Creator panel** (`GET /admin`): private web page with the Worker's Workers Paid limits (five monthly limit cards for requests, CPU, D1 reads, D1 writes and D1 storage + 14-day request history), the report inbox with screenshot, statuses (new/resolved), and deletion, plus the **Catálogo IGDB** section to connect/validate/disconnect Twitch credentials. The password is stored as a salted PBKDF2-SHA256 hash in `meta.admin_password_hash` (format `pbkdf2_sha256$iterations$salt$hash`, 100,000 iterations since 1.5.27 — Cloudflare Workers production cap; 1.5.24–1.5.26 used 600,000 which failed the login upgrade); previous 60k PBKDF2 and legacy SHA-256 hashes still verify and are upgraded automatically on login. New passwords must be 12–200 characters with at least 3 of lowercase/uppercase/digits/symbols. The session uses an HMAC cookie `HttpOnly; Secure; SameSite=Strict` for 24 hours; the signing secret rotates on every successful login, sign-out and password change (so old cookies stop working). Failed logins are rate limited durably per IP and trigger a progressive lockout (3 failures → 30 s, 5 → 5 min, 8 → 1 h, 12 → 24 h); attempts are logged without passwords. `/usage` requires an admin session.
- **Challenge art/trophy metadata + live snapshot (1.3.2):** challenges store `game_cover`, `game_header`, `game_icon`, `target_description`, and `target_global_percent` (added to D1 and `schema.sql`), so a challenged friend sees the game cover and can tap the trophy to see its name, description and global rarity even without owning the game. `GET /social/live` combines friends' active/recent sessions with challenge unread counts in one call for the app's 4-second live Home polling. The local backend also resolves missing art from StoreBrowse (`gameart:<appid>` cache) and missing trophy details from Steam's schema/global percentages (`chaltarget:*` cache). Health reports `1.3.2`.
- **Creator panel redesign + daily-quota emergency plan (1.3.1; daily-quota emergency copy replaced by the Workers Paid all-limits plan in 1.5.8):** the panel now follows the Güire visual language (Oxblood tokens, Bricolage Grotesque / Instrument Sans / JetBrains Mono, app logo, sidebar, ledger KPIs, usage ring, bar chart, report cards, screenshot lightbox, mobile drawer). It is in Spanish and includes a fixed **Plan de emergencia** section with live thresholds (normal <70%, watch 70–84%, prepare payment 85–94%, emergency ≥95% or ≤5,000 left, exhausted 100%), what happens on Workers Free when the 100,000/day limit is exceeded (Error 1027 until 00:00 UTC = 19:00 Peru), exact costs (Workers Paid $5 USD/month minimum, 10M requests + 30M CPU-ms included, +$0.30/M requests, +$0.02/M CPU-ms; D1 Paid included; optional spending limit) and step-by-step upgrade instructions. A banner appears above the panel at ≥70% and a dot marks the emergency nav item. Fonts and logo are committed in `cloudflare/admin-assets/` and inlined by `build.mjs` (no external requests; CSP adds `font-src data:`).

## Production

- Worker: `https://guire-cloud.chiguiredigital.workers.dev` (Workers Paid, $5/mes).
- Creator panel: `https://guire-cloud.chiguiredigital.workers.dev/admin`.
- D1 database: `guire-sync`; the canonical fresh schema is [`schema.sql`](schema.sql) and incremental changes live in [`migrations/`](migrations/).
- The app points to this URL by default (`DEFAULT_CLOUD_URL` in `apps/api/src/env.ts`).

## Schema and migrations

- **Fresh database:** apply [`schema.sql`](schema.sql) (it already includes `tokens.expires_at`, `rate_limits`, `sync_quota`, `admin_login_locks`, `user_lists`, `review_likes` and all retention indexes), or apply `migrations/0001_initial.sql` … `0007_lists_review_likes.sql` in order.
- **Existing database:** apply the pending files in [`migrations/`](migrations/) in numeric order. Each file is small and idempotent except `0002_tokens_expires_at.sql` (`ALTER TABLE tokens ADD COLUMN expires_at INTEGER`), which is a no-op on databases like production where the column was added manually before migrations existed.
- **Local SQLite verification:** `node cloudflare/migrate.mjs <path-to.sqlite>` applies pending migrations, records them in `schema_migrations`, skips already-applied versions, and treats `duplicate column name` as already present (so production-like copies migrate cleanly). `--status` lists applied/pending files and `--print-pending` prints the SQL to run on D1.
- **Cloudflare D1:** `wrangler.jsonc` declares `migrations_dir: "migrations"` and the daily cron trigger `17 3 * * *`. For a fresh database `npx wrangler d1 migrations apply guire-sync --remote --config cloudflare/wrangler.jsonc` works directly. For production (which already has `tokens.expires_at`), apply only the new files with `npx wrangler d1 execute guire-sync --remote --file cloudflare/migrations/<file>.sql` (or baseline `0001`/`0002` in `d1_migrations` first). **Do not run migrations against production from the repository without coordinating with the author and taking a D1 backup.**

**Worker 1.5.24–1.5.25 D1 migrations (applied to production `guire-sync` 2026-12-24):** `0002_tokens_expires_at.sql` (already present in production), `0003_rate_limits.sql`, `0004_sync_quota.sql`, `0005_admin_login_locks.sql`, `0006_retention_indexes.sql`, `0007_lists_review_likes.sql`. All are additive (`CREATE TABLE/INDEX IF NOT EXISTS`); 0007 adds `user_lists`, `review_likes` and their indexes..

**Worker 1.5.23 D1 migration (applied to production `guire-sync` 2026-12-22):**

```sql
ALTER TABLE collection_entries ADD COLUMN hours_offset REAL;
```

Additive: existing rows keep `hours_offset = NULL`; 1.2.8 clients convert their owned custom-hours entries and push the offsets on the next sync. A backup of all 555 `collection_entries` rows was saved before applying it.

**Worker 1.5.8 D1 migration (already applied to production `guire-sync`):** existing databases need the three metric columns before deploying 1.5.8, because the sampled usage flush writes them:

```sql
ALTER TABLE usage_daily ADD COLUMN rows_read INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usage_daily ADD COLUMN rows_written INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usage_daily ADD COLUMN db_size INTEGER NOT NULL DEFAULT 0;
```

`schema.sql` already creates `usage_daily` with all four metric columns for fresh databases.

Table included in `schema.sql` (1.4.1, also created in production D1):

```sql
CREATE TABLE IF NOT EXISTS game_reviews (
  steamid TEXT NOT NULL,
  game_key TEXT NOT NULL,
  game_name TEXT,
  game_cover TEXT,
  game_header TEXT,
  rating REAL NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  author_name TEXT,
  author_avatar TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, game_key)
);
CREATE INDEX IF NOT EXISTS idx_game_reviews_key ON game_reviews(game_key, updated_at);
```

Table included in `schema.sql` (1.4.0, also created lazily by the Worker on first IGDB search):

```sql
CREATE TABLE IF NOT EXISTS igdb_cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
```

Migration applied to `feedback` (also included in `schema.sql`):

```sql
ALTER TABLE feedback ADD COLUMN status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE feedback ADD COLUMN resolved_at INTEGER;
```

## Edit the panel and deploy

The Worker is deployed as a single file. `admin.html` is the panel source; `build.mjs` inlines the fonts/logo from `admin-assets/` as data URLs (`__FONT_*__`, `__LOGO_MARK__`), injects the Worker version (`__WORKER_VERSION__`, read from the `/health` route in `worker.js`), and inserts the resulting HTML into `worker.js` (preserving the file's line endings so repeated runs are idempotent):

```powershell
node cloudflare/build.mjs
node --check cloudflare/worker.js
```

Then upload `cloudflare/worker.js` to the `guire-cloud` Worker with the D1 binding `DB` → database `guire-sync` and `compatibility_date` `2026-12-18` (or `npx wrangler deploy --config cloudflare/wrangler.jsonc`). Apply pending D1 migrations first (currently `0002`–`0007` on production; see above) and keep the pre-migration backup. The embedded `ADMIN_HTML` is rebuilt with the `/health` version (`1.5.25`).

## Configure the panel for the first time

The panel is already configured in production. To recreate it from scratch, generate a single-use token, store it in `meta.admin_bootstrap_token`, and exchange it for the password (minimum 12 characters with at least 3 of: lowercase, uppercase, digits, symbols):

```sql
INSERT INTO meta (k, v) VALUES ('admin_bootstrap_token', '<long-random-token>')
  ON CONFLICT(k) DO UPDATE SET v = excluded.v;
```

```powershell
curl.exe -X POST https://guire-cloud.chiguiredigital.workers.dev/admin/set-password `
  -H "Authorization: Bearer <long-random-token>" `
  -H "Content-Type: application/json" `
  --data '{"password":"<new-password>"}'
```

The endpoint stores the hash, creates `admin_session_secret`, and deletes the bootstrap token. The password can be changed later from the panel itself.

## Configure the Ko-fi support link

The support link is read from the D1 `config` table and can be changed without rebuilding the app. Run in D1:

```sql
INSERT INTO config (k, v) VALUES ('donations', '{
  "name": "Chigüire",
  "kofi": "https://ko-fi.com/yourusername"
}') ON CONFLICT(k) DO UPDATE SET v = excluded.v;
```

Leave `kofi` empty to hide the support button; the app modal only shows Ko-fi.

## Read reports via SQL (alternative to the panel)

```sql
SELECT id, datetime(created_at, 'unixepoch') AS date, app_version, steamid, page, message,
       status, resolved_at, screenshot_mime, length(screenshot_b64) AS screenshot_bytes
FROM feedback ORDER BY created_at DESC LIMIT 50;
```

The screenshot can be retrieved as `data:image/<mime>;base64,<screenshot_b64>`.

## Recreate from scratch

Requirements: Cloudflare account (Workers Paid recommended; the cron trigger and D1 limits are configured for it) and Node.js 24+.

```powershell
# 1) Create the D1 database and apply the schema (fresh DB: schema.sql already has every table/column/index)
npx wrangler d1 create guire-sync
npx wrangler d1 execute guire-sync --remote --file cloudflare/schema.sql
#    Alternative using the versioned migrations: npx wrangler d1 migrations apply guire-sync --remote --config cloudflare/wrangler.jsonc

# 2) Copy the real database_id into cloudflare/wrangler.jsonc, insert admin.html, and deploy
#    (wrangler.jsonc also registers the daily retention cron trigger 17 3 * * *)
node cloudflare/build.mjs
npx wrangler deploy --config cloudflare/wrangler.jsonc

# 3) Store the Steam API key as a Worker secret (recommended)
npx wrangler secret put STEAM_API_KEY --config cloudflare/wrangler.jsonc

# 4) Optional: IGDB credentials as Worker secrets (or configure them later in /admin -> Catálogo IGDB)
npx wrangler secret put IGDB_CLIENT_ID --config cloudflare/wrangler.jsonc
npx wrangler secret put IGDB_CLIENT_SECRET --config cloudflare/wrangler.jsonc
```

> The initial deployment was done via API with the key in D1's `meta.steam_api_key` (it never travels to the client or the repository). The Worker prioritizes `env.STEAM_API_KEY` if you configure the secret with Wrangler.

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Worker status (`version: 1.5.24`) |
| GET | `/igdb/status` | Public catalog status: `{ ok, configured, provider: "IGDB", source }` (never returns credentials) |
| POST | `/igdb/search` | Bearer token - body `{ q, limit? }` (search, or popular when `q` is empty) or `{ id }` (single game by IGDB id); returns normalized games, cached in D1 `igdb_cache` (searches 12 h, popular 6 h, `game:<id>` 7 days) |
| GET | `/social/reviews?appid=` | Bearer token - reviews from the viewer, their Steam friends and own review (Steam appid) |
| GET | `/social/reviews?gameKey=igdb:1020` | Bearer token - reviews from the viewer, their Steam friends and own review for an external catalog game (`igdb:<id>` or `steam:<id>`) from D1 `game_reviews` |
| POST | `/social/reviews` | Bearer token - body `{ appid, rating, text, imported? }` or `{ gameKey, gameName?, gameCover?, gameHeader?, rating, text, imported? }` (1–10, one decimal) - upserts own review; manual text max 4,000 chars, `imported: true` allows up to 50,000; author name/avatar come from Steam |
| DELETE | `/social/reviews?appid=` or `?gameKey=` | Bearer token - deletes own review |
| GET | `/social/challenges` | Bearer token - received/sent challenges, replies and unread counts (`?summary=1` for counts only) |
| POST | `/social/challenges` | Bearer token - body `{ toSteamid, appid, gameName, gameCover?, gameHeader?, gameIcon?, targetType, targetApiname?, targetName, targetIcon?, targetDescription?, targetGlobalPercent?, message? }`; names/avatars are resolved from Steam and duplicate open challenges are rejected atomically (409) |
| POST | `/social/challenges/seen` | Bearer token - marks incoming challenges and reply notifications as seen |
| POST | `/social/challenges/:id/replies` | Bearer token (participant) - body `{ message?, screenshot? }` (data URL, JPEG/PNG/WebP) - completes a challenge when the challenged friend replies; max 50 replies per challenge, 20 screenshots per user/day (200/day global); author name/avatar come from Steam |
| DELETE | `/social/challenges/:id` | Bearer token (creator) - cancels a challenge and its replies |
| GET | `/social/challenges/:id/replies/:replyId/screenshot` | Bearer token (participant) - reply screenshot bytes |
| POST | `/social/presence` | Bearer token - body `{ active, appid?, gameName?, startedAt?, endedAt?, minutes? }` - live presence + finished session |
| GET | `/social/friends-sessions` | Bearer token - active + recent sessions of Steam friends who use Güire |
| GET | `/social/live` | Bearer token - `{ friendsSessions: { active, recent }, unread: { incoming, replies, total } }` in one request (live Home polling) |
| GET | `/usage` | Admin-only (admin session cookie) daily meter: limit, used, remaining, percentage, UTC day, and `resetAt`; rate limited 60/min/IP |
| GET | `/config` | Public configuration: `{ donations: { name, kofi, configured } }` |
| GET | `/updates/latest.json` | Updater manifest mirror: cached 10 min in memory + Cache API (coalesced), GitHub first, D1 `config['updater_manifest']` fallback, D1 written only when the manifest changes; installer URL points to this Worker; 60/min/IP |
| GET | `/updates/download/:version` | Streams `Guire_<version>_x64-setup.exe` from GitHub Releases with a 12 s timeout; 60/min/IP |
| POST | `/feedback` | Body `{ message, screenshot?, version?, page? }` → stores the report; optional Bearer token attributes it (body `steamid` is ignored); 5/10 min/IP, 300/day global, 100 screenshots/day global |
| GET | `/steam/<prefix>/...` | Proxy to `api.steampowered.com` (adds the API key on the server; 8 s timeout; in-memory 1500/5 min/IP) |
| POST | `/auth/link` | Body `{ fields: { "openid.*": "..." } }` → `{ ok, steamid, token }`; durable 20/10 min/IP + 200/10 min global; OpenID fetch 8 s timeout |
| POST | `/sync/playtime` | Bearer token · body `{ date, games: [{ appid, minutes }], events: [{ appid, date, minutes }], skipDeltas?, since? }` → `{ ok, steamid, events, updated, incremental?, since? }`; 120/min/account + 600/min/IP; daily quota; atomic batch |
| POST | `/sync/collection` | Bearer token · body `{ entries: [...], tombstones: [{ source, sourceId, external, deletedAt }] }` → `{ ok, steamid, entries, tombstones, updated, ignored }` (atomic LWW merge across devices; 60/min/account + 600/min/IP; daily quota) |
| POST | `/sync/goals` | Bearer token · body `{ goals: [...], tombstones: [{ uid, deletedAt }] }` → `{ ok, steamid, goals, tombstones, updated, ignored }` (atomic LWW; 60/min/account + 600/min/IP; daily quota) |
| POST | `/sync/sessions` | Bearer token · body `{ sessions: [...] }` → `{ ok, steamid, sessions, updated, ignored }` (atomic LWW; 60/min/account + 600/min/IP; daily quota) |
| POST | `/sync/delete` | Bearer token · deletes the SteamID's data (playtime, reviews, collection, goals, sessions, favorites, profile cover, challenges/replies, presence, sync quota, rate-limit rows), anonymizes `feedback` (`steamid = NULL`) and revokes tokens; 10/hour/account + 30/hour/IP |
| GET | `/admin` | Creator panel (HTML) |
| POST | `/admin/api/login` | Body `{ password }` → 24 h session cookie (secret rotated on login); durable 8/15 min/IP + 40/15 min global; progressive lockout per IP (3/5/8/12 failures → 30 s/5 min/1 h/24 h) |
| POST | `/admin/api/logout` | Signs out and rotates the session secret |
| GET | `/admin/api/overview` | Summary: usage, 14-day history, totals, and reports |
| GET | `/admin/api/igdb` | IGDB configuration status (`configured`, `clientId`, `source`); secret is never returned |
| POST | `/admin/api/igdb` | Body `{ clientId, clientSecret? }` validates against Twitch and saves credentials in D1 `meta`; `{ clear: true }` disconnects |
| POST | `/admin/api/password` | Body `{ current, next }` → changes the password (12–200 chars, 3 character classes) and rotates the session secret |
| POST | `/admin/api/feedback/:id/status` | Body `{ status: "new" \| "resolved" }` |
| GET | `/admin/api/feedback/:id/screenshot` | Report screenshot |
| DELETE | `/admin/api/feedback/:id` | Deletes a report |

## Retention and scheduled cleanup

`worker.js` exports a `scheduled` handler (cron trigger `17 3 * * *` UTC, configured in `wrangler.jsonc`) that runs `runRetentionPurge` once a day. It is idempotent and only deletes rows older than these windows:

| Data | Retention / cleanup |
|---|---|
| `igdb_cache` | Deleted as soon as `expires_at < now` (searches 12 h, popular 6 h, single-game 7 days) |
| `collection_entries` tombstones (`deleted = 1`) | 90 days (`TOMBSTONE_RETENTION_DAYS`) |
| `goals` tombstones (`deleted = 1`) | 90 days |
| `social_sessions` | 30 days after `ended_at` |
| `presence` | 7 days after `updated_at` (active presence still expires after 150 s without heartbeat) |
| `recent_sessions` | 365 days after `updated_at` |
| `rate_limits` | 2 days after `updated_at` |
| `admin_login_locks` | 2 days after `updated_at` once the lock has expired |
| `sync_quota` | 30 days of UTC-day rows |
| `feedback` | Kept for support; `steamid` is anonymized on account deletion, reports can be deleted from the panel or on request |
| `challenge_replies` | Deleted with their challenge or account; max 50 replies per challenge and 20 screenshots per user/day (200/day global) |

Tombstones are kept for 90 days so a device that has been offline for weeks does not resurrect deleted entries; clients that sync after that window should be considered stale. `PRIVACY.md` documents the same retention policy for users.

## Limits and privacy

- Only **hours by day and game** are synced for playtime; the full library, achievements, friends, and Steam profile are re-read from Steam on each device.
- Social data is only visible to the author and their Steam friends (friendship is verified server-side with `ISteamUser/GetFriendList`). Reviews, challenges, replies, collection, goals, sessions, favorites, profile cover and session history are deleted when the account is deleted; problem reports are anonymized (`steamid = NULL`); live presence expires within 150 seconds without a heartbeat.
- Passwords and the Steam API key are not stored in the app.
- `usage_daily` stores only the UTC day and aggregate request/row counters; it does not record IPs or identities. `/usage` now requires an admin session.
- Per-account sync quota: 12,000 requests and 300,000 rows written per UTC day across `/sync/*`; per-request caps are documented in the endpoint table. Exceeding a limit returns 429 with a clear message and `Retry-After` when applicable.
- The creator panel is not linked from the app or the public README; reports and their screenshots are only shown after signing in.
