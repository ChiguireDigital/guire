# Changelog

All notable changes to Güire are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning follows [SemVer](https://semver.org/).

## [Unreleased]

### Added
- **Local robustness (#32):** schema migrations now run inside one transaction with a pre-upgrade backup (`guire-pre-v9-*.db`, last 5 kept); startup runs `PRAGMA integrity_check` and restores the newest valid backup if the database is damaged (keeping the damaged copy as `guire.corrupt-*.db`); a daily rotating backup (`guire-auto-YYYY-MM-DD.db`, last 7 kept) is created automatically; and the sidecar shuts down cleanly (WAL checkpoint + SQLite close) via SIGTERM/SIGINT or the desktop shell's stdin command. The desktop shell now asks the sidecar to stop before killing it and resets its restart counter after 60 s of stable uptime.
- **Privacy alignment (#6):** `PRIVACY.md` now documents Map Genie as third-party embedded content (ads/analytics/cookies, Legend mode), the anonymization of problem reports on account deletion, and the automatic backups; `docs/MVP.md` §7 and `docs/GUIA.md` now describe collection/goals/sessions/favorites/cover sync and the PBKDF2-SHA256 admin password hash; Settings and README link the privacy policy; the Map Genie iframe uses `referrerPolicy="no-referrer"` and a compatible sandbox, with a third-party note in the panel.
- **UI resilience (#10, #26):** localized `ErrorBoundary` at the app root and around every Shell route (lazy chunks retry once before showing the fallback), global 401 handling that clears the session and returns to `/login` without raw backend text, `refreshMe()` keeps the session on network errors, route changes scroll to the top (My games keeps its own restore), failed revalidations show a retry banner over cached data, and initial error states offer Retry.
- **Desktop security hardening (#4):** the static Tauri capability no longer grants anything to `http://127.0.0.1:*`; the main window receives a runtime capability bound to the exact loopback origin (`http://127.0.0.1:<port>/*`) only after the sidecar answers `GET /api/health` with a random per-launch nonce (`GUIRE_NONCE`, constant-time compared in `api_ready`). The remote UI only gets the permissions it uses (event listen/unlisten, window minimize/toggle-maximize/close/start-dragging and app commands); updater and relaunch moved to Rust commands (`update_check`, `update_install` with retries + `guire-update-progress` events, `relaunch_app`), `tauri-plugin-process` was removed, navigation is limited to the exact own origin plus Steam OpenID login paths (`/openid/*`, `/login/*`), the taskbar widget is bound to its own origin, and `tauri.conf.json` defines a CSP coherent with the local API (Map Genie frames and Steam media allowed). The capability is also re-granted for the new origin after a sidecar restart.
- **Configurable time zone (#8):** the effective user time zone is a preference (`/api/prefs` GET/POST `timezone`, stored in `ui_tz:v1`), defaulting to the operating system zone with `America/Lima` as fallback; Settings has a selector (system default or any IANA zone). Every "today"/calendar calculation now uses it: playtime event attribution in full and light syncs (`eventDateFor`), goals (`listGoals`), cloud playtime payload (`date` + `timezone`), achievement year grouping and platinums (replacing the fixed `-5 hours` SQL offset with `yearInTz`), exported file names, and the frontend `fmtDate`, `monthInFormatTz` (Goals current month), `currentYearInFormatTz` and `/api/prefs` bootstrap. Changing it changes future grouping/display without rewriting saved dates. Worker `/sync/playtime` accepts `timezone` and attributes deltas with `dateInTimeZone(ts, tz)`, keeping the old America/Lima behavior for clients that do not send it.
- **Guided backups and restore (#39):** Settings → 07 Your data lists the automatic and safety backups in `%LOCALAPPDATA%\Guire\data\backups` (kind, date, size, folder path and count). `POST /api/backups/restore` validates the backup name and `PRAGMA integrity_check`, writes a `guire-pre-restore-*.db` safety copy of the current database first, swaps the verified copy in while SQLite is closed, reopens/migrates it and clears runtime caches; the UI asks for confirmation with Cancel focused and reloads. Imports keep their preview and now always create a `guire-pre-import-*.db` copy (last 5 kept) before applying, reporting the backup name. `docs/GUIA.md` and `PRIVACY.md` document the copies and restore flow.
- **Accessible dialogs, drawer and map (#12):** new `Modal`/`useDialogA11y` primitive (portal to `document.body`, focus trap, initial focus, focus restore, Escape, inert background, paused `/` shortcut, nested stack support) is used by every modal; `ConfirmDialog` (`role="alertdialog"`, Cancel focused, localized, optional typed word) replaces all six `window.confirm` calls (account deletion requires typing the localized word: DELETE/ELIMINAR/EXCLUIR/SUPPRIMER/LÖSCHEN). The mobile drawer is `inert` + `visibility:hidden` when closed, exposes `aria-controls`/`role="dialog"`/`aria-modal`, focuses the first link on open and returns focus to the menu button on Escape/close. The Map Genie fullscreen panel is a modal dialog with a floating close button that remains clickable while focus is inside the iframe, traps Tab on its own controls, excludes the iframe from the trap, shows a close hint, and restores focus on close.
- **Localized error contract and codes (#18):** every local API JSON error and Worker `err()`/rate-limit response now includes a stable snake_case `code` (central middleware + Worker `errorCodeFor`), while keeping `error` text for old clients; sync status exposes `errorCode` (`private_profile`, `sync_failed`). `api.ts` throws typed `ApiError` (`status`, `code`, `network`, `timeout`, `aborted`); `errorText()` maps codes/status/network/timeout to localized messages (5 locales) and pages no longer display raw `e.message` or compare Spanish text (`Onboarding` uses `errorCode`). New keys: `errors.*`, `common.confirm`, `confirm.typeToConfirm`. Parities kept at 1,197 keys per locale.
- **Pluralization and localized number/date formatting (#23):** `tp(key, n, vars)` uses `Intl.PluralRules` with `.one`/`.other` variants for 28+ counters in es/en/pt/fr/de (no more "1 AMIGOS/JUEGOS/METAS" etc.), `pctLabel`/`fmtDecimal`/`fmtPlaytime` use `Intl.NumberFormat` (localized decimal separators and unit labels; Spanish UI now uses `es-ES` number formatting so decimals are commas), `Friends`/`FriendProfile` replace `toFixed(1)`, and `fmtPlaytime` uses localized minute/hour units.
- **Frontend performance and races (#19):** polling guards (in-flight flags + `AbortController` cleanup) stop overlapping requests for Home dashboard/live, Shell now-playing/challenge summary, and Challenges; Home `/api/live` compares content fingerprints and skips `setData` when sessions/unread did not change; Shell skips identical summary dispatches; `api.ts` dedupes concurrent GETs and invalidates cache selectively per resource (collection/goals/profile/favorites/games/reviews/import/backups), with `/api/challenges/seen` only dropping challenges/live data; Games (60 per page), Achievements year details (30 per page), Friends roster and compare table (40 per page) paginate with keyboard-accessible "Load more" buttons; `ReviewsFeed`, `MyProfile` and `FriendProfile` capture the request id/scope, abort stale requests and discard late `loadMore`/`chooseSort` responses, and profile sorting shows a localized notice when the 2,000-review client sort cap is reached.
- **Accessibility: contrast, type size, targets and live regions (#24, #25):** `--faint` raised to `#8C7A7D` (≥4.8:1 on all dark surfaces), legacy `--dim` to `#7a88a8`, every CSS font-size below 11px raised to 11px; `.near-dot` and `.icon-clear` have ≥24×24px hit areas while keeping the visual 5–6px dot; Home carousel dots are `aria-pressed` buttons inside a group instead of a tablist; Home range, Games collection, GameDetail achievement groups, ReviewsFeed scopes and Map Genie map tabs follow the APG pattern with `role="tablist/tab/tabpanel"`, `aria-controls`, roving `tabIndex` and Arrow/Home/End navigation; CatalogPanel filters and ChallengeModal target buttons use `aria-pressed`; toasts are a polite live region with `role="alert"` for errors, `Loader` and fetch fallbacks expose `role="status"`, and all inline `.alert.err` messages use `role="alert"`.
- **Backend/API hardening (#31, #34):** StoreBrowse art resolves in batches of 50 with up to 4 in flight (`resolveGameArtBatch`); challenge target descriptions/schemas/rarity are batched per appid (one schema + one percentage request per game); `POST /api/friends/:steamid/compare` verifies the friendship live against Steam with a 5-minute cache, removes stale rows/caches for ex-friends and fails closed (503 `friends_unavailable`) when Steam cannot confirm; lightSync refreshes friends at most every 2h (15-minute failure backoff); `pruneAppCache` now covers every expiring cache prefix (steamcards, profilebg, reviewgame, revsearch, paidids, achloc, achgrp, achgrpcanon, friendsSync, friendVerify, friendcommon, syncmark, pricecur/pricefail, chalschema, igdbstatus). CSV export neutralizes formula-leading cells with `'`; favorites share the official Steam/IGDB asset-host allowlist (no arbitrary hosts or embedded credentials); collection `sourceId` is range-validated in every branch; `/api/support/thanks` is retired (`410 support_retired`, writes nothing); non-loopback `HOST` is forced to `127.0.0.1` unless `GUIRE_ALLOW_NON_LOOPBACK=1`; `/api/local/steam-accounts` no longer exposes `AccountName`; mutating widget prefs requires a session; demo challenge screenshots are real PNGs (no SVG data URLs); the admin panel CSP now uses SHA-256 hashes for its single inline `<style>` and `<script>` with no `unsafe-inline` (the `style="width:0%"` attribute was replaced by CSS), and `/usage` remains admin-only.
- **Worker 1.5.24 (next branch, not deployed yet) — schema, limits and retention (#7, #2, #3, #28, #30):** `schema.sql` now includes `tokens.expires_at` plus `rate_limits`, `sync_quota` and `admin_login_locks`; versioned `cloudflare/migrations/0001..0006` and `cloudflare/migrate.mjs` bring old databases to the same schema as fresh ones (idempotent, handles production-like DBs where `expires_at` already exists). Durable D1 rate limits replace in-memory limits for admin login, `/auth/link`, `/feedback`, `/sync/*`, `/social/*`, `/igdb/search`, `/updates/*`, `/usage` and admin overview; per-account daily sync quota (12,000 requests / 300,000 rows) and per-request caps are enforced with clear 429s. A `scheduled` handler (cron `17 3 * * *` in `wrangler.jsonc`) purges expired `igdb_cache`, tombstones older than 90 days, social sessions older than 30 days, presence older than 7 days, recent sessions older than 365 days, rate-limit rows older than 2 days and sync quota rows older than 30 days. Challenge replies are capped at 50 per challenge and 20 screenshots per user/day (200/day global); manual reviews are capped at 4,000 characters while imports flagged `imported: true` may reach 50,000.
- **Worker 1.5.24 — input hardening and admin security (#29, #28):** `readJsonLimited` streams the body counting real bytes and cancels oversized chunked requests with 413; `/feedback` ignores `body.steamid` and attributes reports only from a valid Bearer token (the local API now forwards its cloud token); challenge/reply names and avatars are resolved from Steam (`getSteamProfiles`) and old spoofed rows are overridden on read. Admin passwords use PBKDF2-SHA256 with 600,000 iterations (old 60k PBKDF2 and legacy SHA-256 hashes still verify and upgrade on login), new passwords require 12–200 chars with 3 character classes, sessions last 24 h and rotate the signing secret on every login, failed logins trigger progressive per-IP lockout (3/5/8/12 failures → 30 s/5 min/1 h/24 h), and `/usage` now requires an admin session.
- **Worker 1.5.24 — updater cache, timeouts and incremental sync (#1, #30):** `/updates/latest.json` is cached 10 minutes in isolate memory + Cache API with request coalescing, writes D1 only when the manifest changes, and both `/updates/*` routes are rate limited; all outbound fetches (manifest, download, Steam proxy, OpenID) use `AbortSignal.timeout` with controlled 502/504 errors. Playtime sync accepts optional `since` and returns `incremental: true` with only recent events; the local API keeps a cursor and merges incremental responses, sending only recent events after the first full sync.

### Fixed
- **Sync integrity (#9):** a single per-user lock now coordinates full sync, light sync and close-game achievement refreshes (a full sync requested during a light sync is queued once); `play_events` is unique per `(user, appid, date)` (schema v9 consolidates legacy duplicate rows by summing their minutes) and deltas use an additive upsert, preventing duplicated hours/cloud deltas.
- **Complete account deletion (#5):** `DELETE /api/account` now purges every local cache key tied to the user id or SteamID (feeds, profiles, review keys/caches, live cache, friend caches, profile backgrounds, trading cards, paid ids, sync markers, compare caches, review game metadata), clears all in-memory caches/queues and `cloud_sync`; the Worker's `/sync/delete` now deletes `profile_covers`, own challenge replies and anonymizes `feedback` (`steamid = NULL`). Also fixed `invalidateSocialCaches` deleting another user's `revkeys` key when ids share a prefix.
- **Atomic sync and safe LWW (#30):** playtime, collection, goals, sessions and favorites now write data, admin counters, payload signature and quota in one atomic D1 batch; collection/goals/sessions/favorites use conditional `ON CONFLICT ... WHERE` upserts so concurrent devices cannot lose newer updates, and duplicate open challenges are prevented with an atomic `INSERT ... SELECT ... WHERE NOT EXISTS`. Client timestamps more than 5 minutes in the future are normalized to server time so a bad clock cannot block other devices; the local API sends only recent playtime events after the first sync and merges incremental responses.

### Verification (next branch, pre-release)
- Tandas 1-2: 138 local checks passed (migrations/backups/recovery 42, sync concurrency 27, local account purge + graceful shutdown 25, Worker delete 17, Playwright UI 27).
- Tandas 3-4: 205 local checks passed (schema/migrations 24, updater cache/timeouts 24, sync limits/atomic/LWW/incremental 59, retention 19, security/input hardening 35, Worker regression 33, local cloud changes 11).
- Tandas 5-6: 213 local checks passed (backend helpers/art batching/prune/CSV/favorites/backups/host 58, local API 40, Worker 28, locale parity/plurals/decimals 33, Playwright UI 54); Tandas 1-4 regression suite 343/343 passed (including Worker admin CSP sync via `cloudflare/build.mjs`).
- **1.2.10-next.1 test build:** version bumped to `1.2.10-next.1` on `next` only (`main`, tag `v1.2.9` and GitHub latest stay 1.2.9; Worker 1.5.24 still not deployed). Signed installer `Güire_1.2.10-next.1_x64-setup.exe` 28,280,457 bytes + `.sig` 456 bytes (SHA-256 `B3482A236678DACCE99D4D531055F4237A6ECD299D14F9CACC78C38EF4E2B2F1`) built with `npm run desktop:build` (exit 0, updater signature generated) and installed silently (exit 0) over 1.2.9. Installed app verified with WebView2 CDP (guire pid 54228, sidecar pid 59152, port 62661, `GET /api/health` `1.2.10-next.1` cloud true + nonce, Tauri `get_autostart` invoke returns true): schema migrated v8→v9 with valid `guire-pre-v9-2026-12-24T05-21-36.db` (v8, 211 entries/1 tombstone/1 goal/2 users) and `guire-auto-2026-12-24.db` (v9); data intact vs pre-install baseline (211 entries, 1 tombstone, 1 goal, 1 favorite row, 2 users, 580 games/589 user games, playtime 452,640 min; `play_events` rows consolidated 4,592→4,511 with minutes unchanged at 214,274); backups 16→17 files; Home/Resumen renders, Invite modal traps focus/inerts `#root`/Escape restores focus, Settings shows the timezone selector (`__system__`, America/Lima) and 6 backup rows with the backups folder, 0 console/page errors. Clean relaunch without debugging flags (guire pid 27472, sidecar pid 20368, port 62260, CDP port 9223 closed) is visible, responding and healthy (`1.2.10-next.1`, nonce present); installed `guire.exe` product version `1.2.10-next.1` and `server\guire-server.mjs` includes `/api/backups`.
- `tsc --noEmit`, `npm run build`, `node --check cloudflare/worker.js`, `node cloudflare/build.mjs` (up to date), `node scripts/build-sidecar.mjs` and `cargo check` clean. No production Worker/D1 deploy in this batch.

### Planned (not implemented yet)
- **Store / offers browser with review filters (feedback from JoshuaMyers64 + chriszapato — planned, not implemented):** future **Tienda** tab inside Juegos (**Ofertas** + **Explorar/Buscar**) to browse Steam games and deals with filters for Steam review **quality** (minimum review tier — Mixed or better up to Overwhelmingly Positive — or positive %), **quantity** (minimum review count: 100 / 1,000 / 10,000 / 50,000), minimum discount (25% / 50% / 75%), max price/range in the user's currency and genre/tag, plus sorting by relevance, discount, price, reviews or newest. Cards would show cover, price/discount, Steam review badge (% + count), owned/in-collection state, add to Mis juegos, detail and "View on Steam" (no cart or checkout inside Güire). Agreed first pass: use official featured/specials lists and Steam's public store search, enrich appids in batches via StoreBrowse (review summaries cached 7 days, short cache for prices/offers) and fall back to official lists if store search parsing fails; full Steam-style filtering of the entire catalog is out of scope for the first pass.

## [1.2.9] - 2026-12-22

Patch release: removes the unconfirmed **Banda sonora** panel from the stable release.

### Removed

- **"Banda sonora" search links removed from stable (`soundtracks.ts`, `GameOstPanel.tsx`, `styles-next.css`, `GameDetail.tsx`, `ExternalDetail.tsx`, locales es/en/pt/fr/de):** the 5-game soundtrack panel (Spotify / Apple Music / YouTube Music search links) included in 1.2.8 from the 1.2.8-next.1 test build was not confirmed for release and is removed from game details; the 6 `ost.*` keys and panel styles are removed from all 5 locales. The Map Genie interactive map panel remains in place. Growing custom hours from 1.2.8 and all earlier features remain. No Worker/D1/schema changes (Worker stays **1.5.23**).
- **Verification (pre-release):** `soundtracks.ts` and `GameOstPanel.tsx` deleted; no `GameOstPanel`/`soundtracks`/`ost.*`/`ost-panel` references remain in app code, styles, locales or README; `npm run build` and `tsc --noEmit` clean; `custom-hours-growth-test.mjs` **48/48**, `custom-hours-fresh-device-test.mjs` **7/7**, `worker-01523-hours-test.mjs` **13/13**.

### Changed

- **Release 1.2.9 published and verified:** GitHub release `v1.2.9` published 2026-12-22T20:46:06Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.9_x64-setup.exe` (28,190,458 bytes, SHA-256 `A2E0B94F99D1C531982C02C23045E56EDF26DCD35A66971186CCCCB62027654C`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias, same hash), `.sig` and `latest.json` (2,237 bytes, SHA-256 `86046FDF98437A9696ACE8A6D0A861E423492A349D0EE2700DBD432A1E930D4B`); annotated tag `v1.2.9` on commit `dba6e87` (`main` and `next`). Worker unchanged at **1.5.23** (no D1/schema changes). Güire Cloud updater mirror `/updates/latest.json` serves `1.2.9` from GitHub (`x-guire-update-source: github`, 436-char signature, notes 1,487 chars) and `/updates/download/1.2.9` HEAD 200 / full download 28,190,458 bytes with matching SHA-256; direct latest download HEAD 200 (28,190,458 bytes), GitHub asset HEAD 200 and latest.json HEAD 200 (2,237 bytes). Signed installer installed silently (exit 0) over `1.2.8`; verified with debugging flags (guire.exe pid **21056**, sidecar node pid **55148**, port **55137**) and after a clean relaunch without flags (guire.exe pid **23336**, sidecar node pid **23796**, port **50763**, CDP closed); `/api/health` `1.2.9` cloud true; `verify-installed-129.cjs` **21/21** (health, CSP, data intact vs `preinstall-129-baseline.json`: 211 entries/1 tombstone, goal, favorites 5+MGS2, 574 games/369 user games, 151 play events, 16 backups, sessions 1,842→1,851, playtime 243,543→243,549 min, schema v8; external Horizon 100 h fixed with offset NULL, 0 local offsets; `/api/collection` 211 entries with `hoursOffset`; Worker 1.5.23; `soundtracks.ts`/`GameOstPanel.tsx` deleted and no `GameOstPanel`/`soundtracks`/`ost.*`/`ost-panel` references in web source/styles/locales; 5 locales 1,093 keys each with 0 `ost.*`; growing custom-hours hint present in 5 locales; Mis juegos Horizon 100 h, ARC Raiders 894 h + progress, editor hint; ELDEN RING map + 2 tabs, no OST; Banda sonora absent on all 5 former OST games; ARC Raiders 7 map tabs / PoE2 no map, neither with OST; own profile Positivas 275 sorted; 0 errors). **Real WebView2 CDP check:** maps present on all 5 former OST games, `.ost-panel`/`#banda-sonora`/Spotify/Apple Music/YouTube Music buttons absent on all 5, editor hint updated, 0 page errors. Windows startup ON. Local data untouched (211 entries/1 tombstone, favorites unchanged); production D1 unchanged; `v1.2.8` remains published (not latest). Tags `v1.2.8`, `v1.2.7` and earlier remain published.

## [1.2.8] - 2026-12-22

Minor release: custom hours on owned Steam games now keep growing with new Steam playtime, and the first version of the **Banda sonora** panel adds search links for 5 games.

### Added

- **Growing custom hours on owned Steam games (`db.ts`, `collection.ts`, `sync.ts`, `cloud.ts`, `worker.js`, `schema.sql`, `GameDetail.tsx`, `Games.tsx`, `EntryEditor.tsx`, `NotesRush.tsx`, locales es/en/pt/fr/de):** owned Steam games with **Horas personalizadas** now store the extra hours (`collection_entries.hours_offset` = custom total − current Steam hours, rounded to one decimal, may be negative) instead of a frozen override. Display is **current Steam hours + extra hours** (clamped at 0) in Mis juegos cards, hours sorting and played/unplayed filters, game detail, the editor's initial value and the Notes Rush hours label; external games and external copies keep fixed manual hours (`hours_offset = NULL`). Editing notes or other fields without `hours` preserves the offset; saving new custom hours recomputes it from local Steam playtime; switching to **Usar horas de Steam** clears both `hours` and `hours_offset`; a game removed from Steam freezes its current total as an external entry and clears the offset. `hours` keeps the custom-total snapshot for older builds. Local SQLite schema v8 adds `hours_offset` (with the usual pre-migration backup): existing devices convert legacy owned rows at startup using their stored Steam playtime so the displayed total stays the same today; users with no Steam library yet (fresh device) and legacy rows pulled from the cloud are converted after the first Steam sync by `migrateLegacyOwnedCustomHours` (called after every light/full sync) without bumping `updated_at`. Cloud sync sends `hoursOffset`; the Worker stores/returns it, forces external rows to null and limits it to ±1,000,000. Same-timestamp tie-break keeps an existing offset against legacy/old-client payloads (which omit `hoursOffset`) and adopts an incoming offset on a legacy row, so older builds do not wipe it; a newer edit from an older build clears it to fixed legacy hours until the next 1.2.8 sync migrates it again. Locale hint updated in es/en/pt/fr/de. No global Home/Profile totals change (they stay Steam-only).
- **Banda sonora (`soundtracks.ts`, `GameOstPanel.tsx`, `styles-next.css`, `GameDetail.tsx`, `ExternalDetail.tsx`, locales es/en/pt/fr/de):** first version of the OST feature (search links only, no APIs, no keys, no playback). Curated 5-game list: **ELDEN RING** (`1245620` / IGDB `119133`), **Hollow Knight: Silksong** (`1030300` / `115289`), **Cyberpunk 2077** (`1091500` / `1877`), **Clair Obscur: Expedition 33** (`1903340` / `305152`) and **Grand Theft Auto VI** (external, IGDB `52189`). Panel **Banda sonora** below the map panel with 3 buttons: Spotify (`open.spotify.com/search/<juego> Original Soundtrack`), Apple Music (`music.apple.com/search?term=...`) and YouTube Music (`music.youtube.com/search?q=...`), opened via `openExternal`; any other game shows no panel. 6 `ost.*` keys in es/en/pt/fr/de.
- **Verification (pre-release):** `custom-hours-growth-test.mjs` **48/48** (temp copy of real data, API source, local Worker + mocked Steam, headless Edge: legacy migration offsets ARC Raiders 900→5.9 / Wallpaper Engine 100→22.5 / entry absent from Steam 27→27 / external fixed; UI shows 900 h; save 905→offset 10.9; Steam +2 h grows card and detail to 907 h; real lightSync +3 h grows to 908 h and prunes removed Wallpaper Engine into a fixed 100 h external entry with offset NULL; notes edit preserves offset; Steam-hours mode clears both; negative offset 10 h→-888.1 grows to 11 h; 0 h clamps; external 105 h fixed; cloud sync, old-client same-version preservation, cloud-offset restore, old-client newer edit + runtime migration back to 950 h; 0 errors). `custom-hours-fresh-device-test.mjs` **7/7** (no user_games at startup → legacy row skipped, then first Steam sync migrates 950→offset 52.9 and grows to 951 h). `worker-01523-hours-test.mjs` **13/13** (Worker 1.5.23 health, offset storage/return, negative offset, out-of-range null, external null, same-version keep/adopt, old-client newer clear, tombstone/resurrect, schema and additive ALTER). `worker-regression-01523.mjs` **97/97** (full prior Worker suite), `collection-sync-e2e-test.mjs` **20/20** (two-device collection sync with built sidecar).

### Changed

- **Worker 1.5.23 deployed (2026-12-22 20:30 UTC):** D1 `collection_entries` gained `hours_offset REAL` additively (`ALTER TABLE ... ADD COLUMN`, 555-row backup saved first); counts unchanged (60 owned / 9 with custom hours, 494 external / 62 with hours, 0 offsets until 1.2.8 clients sync). Production `/health` 1.5.23, `/config` Ko-fi only, updater mirror still serves GitHub latest 1.2.7 (`x-guire-update-source: github`, download HEAD 200 28,188,638 bytes). `cloudflare/schema.sql` and `cloudflare/README.md` updated.
- **Release 1.2.8 published and verified:** GitHub release `v1.2.8` published 2026-12-22T20:38:37Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.8_x64-setup.exe` (28,192,257 bytes, SHA-256 `76732CF9AD8B3634053252D699C52475BCAFDE5DD1E73B046FDA2F30525A0E88`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias, same hash), `.sig` and `latest.json` (3,205 bytes, SHA-256 `1D8CD3F947E6BE732FB567AEFBA9D33176CEB1B23E2000AC8F71DE5423049BAA`); annotated tag `v1.2.8` on commit `c51361b` (`main` and `next`). Worker **1.5.23** deployed and D1 `collection_entries.hours_offset REAL` added additively (555-row backup; counts unchanged 60 owned / 9 custom, 494 external / 62 with hours; 0 offsets until clients sync). Güire Cloud updater mirror `/updates/latest.json` serves `1.2.8` from GitHub (`x-guire-update-source: github`, 436-char signature, notes 2,430 chars) and `/updates/download/1.2.8` HEAD 200 / full download 28,192,257 bytes with matching SHA-256; direct latest download HEAD 200 (28,192,257 bytes), GitHub asset HEAD 200 and latest.json HEAD 200 (3,205 bytes). Signed installer installed silently (exit 0) over `1.2.8-next.1`; verified with debugging flags (guire.exe pid **25832**, sidecar node pid **49528**, port **54596**) and after a clean relaunch without flags (guire.exe pid **24760**, sidecar node pid **3940**, port **62037**, CDP closed); `/api/health` `1.2.8` cloud true; schema v8 migrated with automatic backup `guire-pre-v8-2026-12-22T20-35-39.db`; `verify-installed-128.cjs` **22/22** (health, CSP, data intact vs `preinstall-128-baseline.json`: 211 entries/1 tombstone, goal, favorites 5+MGS2, 574 games/369 user games, 151 play events, 16 backups, sessions 1,834→1,842, playtime 243,533→243,543 min; `hours_offset` column present, external Horizon 100 h fixed with offset NULL, 0 local offsets; `/api/collection` 211 entries with `hoursOffset`; Worker 1.5.23; 5 locale hints; OST panel on the 5 games with exact URLs; ELDEN RING map + OST; ARC Raiders map/no OST; PoE2 no panels; own profile Positivas 275 sorted; 0 errors). **Real WebView2 CDP check:** Horizon external card 100 h + Steam pill, ARC Raiders 894 h, editor hint updated, ELDEN RING map panel with 2 tabs + Banda sonora after the map with 3 buttons, 0 page errors. Windows startup ON (registry `--minimized` entry + `autostart.json` `{"disabledByUser":false}`). Local collection entries untouched (211 entries / 1 tombstone, favorites unchanged). Production cloud rows unchanged beyond the additive column (9 owned custom-hours rows on Cb4rba's account will migrate when their client updates to 1.2.8). Tags `v1.2.7`, `v1.2.6` and earlier remain published.

## [1.2.7] - 2026-12-22

Minor release: Map Genie interactive maps (279 games / 849 maps), review sorting on profiles and an optional Windows startup setting.

### Added

- **Map Genie interactive maps in the game detail (`mapgenie-data.ts`, `mapgenie.ts`, `GameMapPanel.tsx`, `styles-map.css`, `styles-next.css`, `GameDetail.tsx`, `ExternalDetail.tsx`, `index.ts`, locales es/en/pt/fr/de):** full catalog of **279 games / 849 maps** (113 multi-map; 241 Steam appids, 274 IGDB ids, aliases for the 3 combined Pokémon entries and manual overrides for remasters/editions such as Skyrim SE, BioShock, Oblivion, Spider-Man, Horizon, Ori, Ghost of Tsushima, Mass Effect, Control, The Forest, ELDEN RING, GTA VI and Silksong) generated from Map Genie's public sitemap. Resolver by Steam appid(s) → IGDB id(s) → unique title/alias; `prettyMapName` with overrides (ELDEN RING The Lands Between / Realm of Shadow DLC, GTA VI Leonida, Silksong Pharloom). Panel below Plan de logros/Logros (before Cromos) on Steam detail and between hero and reviews on external detail; official `?embed=light` iframe lazy-mounted with `IntersectionObserver` (320 px), map tabs with DLC badge, last-map memory in `localStorage`, fullscreen overlay (scroll lock, Esc exits) and **Abrir en Map Genie**. Clean header: title, `MAP GENIE` tag and buttons only (kicker, dynamic subtitle, attribution note and browser footer removed). New **Leyenda** button loads the full Map Genie page in fullscreen (SHOW ALL / HIDE ALL, search, LOCATIONS categories; Map Genie's own login/PRO panel and ads) with the frame visible immediately; Esc / Salir returns to the clean embed. CSP `frame-src https://mapgenie.io` (`frame-ancestors 'none'` kept). No runtime scraping, no Worker/D1/schema changes (Worker 1.5.22).
- **Sort reviews on profiles (`ProfileReviewSort.tsx`, `styles-next.css`, `MyProfile.tsx`, `FriendProfile.tsx`, locales es/en/pt/fr/de):** two buttons under the review count on **Mi perfil** and friend profiles: **Positivas** (best rating first) and **Negativas** (worst first); sorting loads all remaining pages once at 50 per request (own profile 275 reviews, friend Zaxper 104), sorts by rating with `updatedAt` tiebreak and clicking the active button returns to recent order.
- **Optional Windows startup setting (`lib.rs`, `capabilities/default.json`, `permissions/autogenerated/get_autostart.toml`, `set_autostart.toml`, `Settings.tsx`, locales es/en/pt/fr/de):** new Tauri commands `get_autostart` / `set_autostart` share `autostart.json` with the tray checkbox (synced from the tray thread); Settings shows **Sistema · Inicio → Inicio con Windows**, enabled by default, desktop-only.
- **Verification:** `verify-installed-127n5.cjs` **38/38** on the 1.2.7-next.5 test build (health, CSP, data intact, catalog 279/849/113, ELDEN RING base + DLC + legend mode + fullscreen, singles and multi-map games, external IGDB/remaster variants, controls PoE2/CS2, own profile 275 reviews and friend 104 sorted desc/asc/back, autostart ACL/wiring/registry ON, 5 locales, 0 errors) plus real WebView2 CDP checks (ARC Raiders legend with 404 px sidebar, 50 categories, CARGO ELEVATOR toggled, sidebar scroll, Esc back to embed; profile sort; autostart OFF/ON registry + JSON verified, left ON). Release verification recorded below.

### Changed

- **Release 1.2.7 published and verified:** GitHub release `v1.2.7` published 2026-12-22T18:19:08Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.7_x64-setup.exe` (28,188,638 bytes, SHA-256 `63F1A822925B6604AE8E64A58FD2AC5125D3D23A8F41E7321A2643A676378136`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias, same hash), `.sig` and `latest.json` (3,877 bytes, SHA-256 `2A7A2243AAA50AE837577F2ABD43791E3A047485DB211AFBF1336BF05126BAE2`); annotated tag `v1.2.7` on commit `b5c1c86` (`main` and `next`). Worker unchanged at **1.5.22**. Güire Cloud updater mirror `/updates/latest.json` serves `1.2.7` from GitHub (`x-guire-update-source: github`, 436-char signature) and `/updates/download/1.2.7` HEAD 200 (28,188,638 bytes); direct latest download HEAD 200 (28,188,638 bytes) and GitHub asset HEAD 200. Signed installer installed silently (exit 0) over `1.2.7-next.5`; verified with debugging flags (guire.exe pid 4472, sidecar node pid 20768, port 59265) and after a clean relaunch without flags (guire.exe pid **20716**, sidecar node pid **59516**, port **51965**, CDP closed); `/api/health` `1.2.7` cloud true; `verify-installed-127.cjs` **38/38**; local data intact vs `preinstall-127-baseline.json` (211 entries/1 tombstone, goal, favorites 5+MGS2, 574 games/369 user games, 151 play events/4,894 min, 16 backups); Windows startup ON (registry `--minimized` entry + `autostart.json` `{"disabledByUser":false}`). Screenshots of the new map feature saved in `C:\Users\diego\Pictures\Güire 1.2.7\` (ARC Raiders panel, ELDEN RING base + DLC, Leyenda fullscreen, profile sort, startup setting). Production cloud data untouched (no Worker or D1 changes). Tags `v1.2.6`, `v1.2.5`, `v1.2.4` and `v1.2.3` remain published.

## [1.2.6] - 2026-12-22

Patch release: the game widget no longer takes foreground focus from games.

### Fixed

- **Game widget no longer steals focus (`apps/desktop/src-tauri/src/lib.rs`):** `create_widget_window` now sets `.focusable(false)` (tao sets `WS_EX_NOACTIVATE` on Windows) and the widget is shown with `ShowWindow(SW_SHOWNOACTIVATE)` through `show_widget_noactivate` instead of `WebviewWindow::show()` (`SW_SHOW`). Showing/hiding the widget with Alt+A or clicking it no longer activates the widget window, so games that mute on focus loss (for example STAR WARS: Galactic Racer, Unreal Engine 5 `UnfocusedVolumeMultiplier = 0`, PCGamingWiki "Mute on focus lost: always on") keep playing audio. `cargo check` clean.
- **Verification:** installed 1.2.6 over 1.2.5 (exit 0); `verify-installed-126.cjs` **20/20** (previous features and data intact: 211 entries/1 tombstone, goal, favorites 5+MGS2, 1,414 sessions, recent sessions filters, MGS3 13 cards incl. EVA, Roy animated WebM, own cover contract, Importar reseñas tab, Settings review-CSV notice + redirect, Ko-fi-only API/modal, 0 console/page errors). Runtime widget focus check with a focus-sensitive game pending with the user's friend (STAR WARS: Galactic Racer).

### Changed

- **Release 1.2.6 published and verified:** GitHub release `v1.2.6` published 2026-12-22T06:35:04Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.6_x64-setup.exe` (28,157,793 bytes, SHA-256 `0CD50C3A1D584D247BE26BEAE4049F808255131580576640C798C069ECA6383F`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias), `.sig` and `latest.json` (1,996 bytes); tag `v1.2.6` on commit `6788efa` (`main` and `next`). Worker unchanged at **1.5.22**. Güire Cloud updater mirror `/updates/latest.json` serves `1.2.6` from GitHub (`x-guire-update-source: github`) and `/updates/download/1.2.6` HEAD 200 (28,157,793 bytes); direct latest download 200 (28,157,793 bytes). Signed installer installed silently (exit 0) over `1.2.5`; running `guire.exe` pid 38596, sidecar node pid 8088, port 51020; `/api/health` `1.2.6` cloud true; `verify-installed-126.cjs` **20/20**; local data intact (211 entries/1 tombstone, goal, favorites 5+MGS2, 1,414 desktop sessions, recent sessions filter, MGS3 13 cards, Roy animated WebM, own cover, Importar reseñas, Settings review-CSV redirect, Ko-fi only, 0 errors). Production cloud data untouched (no Worker or D1 changes). Tags `v1.2.5`, `v1.2.4` and `v1.2.3` remain published.

## [1.2.5] - 2026-12-21

Patch release: achievements now refresh on their own when a game closes or gets new hours.

### Fixed

- **Achievements refreshed by light sync and on game close (`sync.ts`, `sessions.ts`):** shared `syncPlayerAchievements` helper updates `user_achievements` and `game_sync_state` (`earned`, `total`, `synced_at`, clears `skipped_reason`) and is used by both full sync and light sync. `lightSync` now refreshes achievements for (a) games with new hours (`playtime_forever` increased, excluding baseline-recovery `skipLocalEvents`, up to 8 per sync by delta) and (b) games just closed: the session tracker calls `noteClosedGame(userId, appid)` on close or game switch, which tries an immediate refresh (`refreshClosedGameNow`, 1 `GetPlayerAchievements` call for owned games with stats) and keeps a pending queue as fallback for the next light sync. Post-close light syncs with new hours skip a game refreshed in the last 120 s (no duplicate Steam call). Light sync never re-fetches an existing achievement catalog (`refreshCatalog: false`, only fetches it when empty), so it is 1 Steam call per affected game. The daily snapshot `achievements_unlocked` uses the refreshed count. Full sync still refreshes the full top-100 sweep and the catalog (TTL 30 days).
- **Verification:** `light-ach-test.mjs` **16/16** (hours-new PoE2 8→16 with 1 call and state 16/25; close hook ELDEN RING 7→9 with 1 call and no light sync; post-close light sync with hours records the event without duplicating the call; unowned closed appid 0 calls; no heavy-sync endpoints; snapshot updated); `full-ach-test.mjs` **4/4** (full sync still works through the shared helper); `nilbanas-real-test.mjs` **4/4** with the real Steam API for Nilbanas (`76561198038472328`): stale 13 → 16/25 on close, exact unlock list (incl. Act 5, Act 6 "The Beast", Gem Skull 3), 1 Steam call, no catalog fetch.

### Changed

- **Release 1.2.5 published and verified:** GitHub release `v1.2.5` published 2026-12-21T23:35:33Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.5_x64-setup.exe` (28,148,012 bytes, SHA-256 `254DFADD4CD8F2EE3B93C64EBF00320A8D40D74F94F3CB685339DD80B047077E`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias), `.sig` and `latest.json` (2,001 bytes); tag `v1.2.5` on commit `a79a1c2` (`main` and `next`). Worker unchanged at **1.5.22**. Güire Cloud updater mirror `/updates/latest.json` serves `1.2.5` from GitHub (`x-guire-update-source: github`) and `/updates/download/1.2.5` HEAD 200 (28,148,012 bytes); direct latest download 200 (28,148,012 bytes). Signed installer installed silently (exit 0) over `1.2.4`; running `guire.exe` pid 28740, sidecar node pid 41052, port 58414; `/api/health` `1.2.5` cloud true; `verify-installed-125.cjs` **20/20** (Ko-fi-only support API/modal, 211 entries/1 tombstone, goal, 532 sessions, favorites 5+MGS2, recent sessions filter, MGS3 13 cards incl. EVA, Roy animated WebM, own cover contract, Mis juegos tab "Importar reseñas", `?tab=import`/`?tab=export`, Settings review-CSV notice + redirect, Home no 1–4 min rows, 0 errors, data unchanged). Installed bundle E2E with real Steam data: `nilbanas-sidecar-e2e-test.mjs` **5/5** (built sidecar `guire-server.mjs` 1.2.5; switching/closing Path of Exile 2 refreshed Nilbanas `76561198038472328` from stale 13 to **16/25**, exact unlock list incl. Act 5, Act 6 "The Beast" and Gem Skull 3, exactly 1 `GetPlayerAchievements` call, no catalog re-fetch). Installed data vs `preinstall-125-baseline.json` only `at` differs (211 entries/1 tombstone, 532 desktop sessions, 4,567 play events / 212,277 min, goal `30 juegos Q1 2027`, favorites 5+MGS2, 16 backups). Production cloud data untouched (no Worker or D1 changes). Tags `v1.2.4` and `v1.2.3` remain published.<br>Regressions: `light-ach-test.mjs` **16/16**, `full-ach-test.mjs` **4/4**, `nilbanas-real-test.mjs` **4/4** (real Steam API close hook: 13 → 16/25).

## [1.2.4] - 2026-12-21

Patch release: clearer and safer CSV review imports, and Ko-fi as the only support method.

### Fixed

- **Review CSV through Settings → Import CSV / JSON redirected to Mis juegos → Importar reseñas (`transfer.ts`, `ImportModal.tsx`, `Games.tsx`, locales es/en/pt/fr/de):** pure review-format CSVs (`juego, estrellas, reseña, url`, no collection columns, not a Güire export) now return `reviewCsv: true` from `/api/import/preview` without catalog searches or writes; the import modal shows a notice, hides the apply button and offers **Ir a Importar reseñas** (opens `/juegos?tab=import`). Mixed collection CSVs that also carry stars/review keep importing collection data and show a notice that stars/reviews are not published from there. `estrellas` and `valoracion` are accepted as rating aliases in `transfer.ts` (stars × 2, 4.5★ → 9).
- **“Exportar juegos” renamed to “Importar reseñas” (`Games.tsx`, locales es/en/pt/fr/de, README, docs/GUIA.md):** the fourth tab of Mis juegos is an importer that publishes public reviews; `?tab=import` is accepted as an alias and `?tab=export` still works.
- **Support modal is Ko-fi only (`index.ts`, `store.tsx`, `Settings.tsx`, `worker.js`, `.dev.vars.example`, `cloudflare/README.md`, `docs/GUIA.md`, `docs/MVP.md`, `scripts/smoke-09.mjs`, `scripts/shots.mjs`):** removed the legacy Yape/Plin/PayPal code paths and docs; `/api/support/info` and Worker `/config` return only `name`, `kofi`, `configured`. Production D1 already had only Ko-fi configured.
- **Verification:** `npm run build` clean; `import-settings-fix-test.mjs` **15/15** (API + Playwright UI: review CSV detected and redirected with no rows, mixed CSV parses `estrellas` → 9 + review, Güire CSV export and JSON backup still preview normally, tab renamed, `?tab=import`/`?tab=export` aliases, 0 console errors).

### Changed

- **Release 1.2.4 published and verified:** GitHub release `v1.2.4` published 2026-12-21T22:20:00Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.4_x64-setup.exe` (28,149,775 bytes, SHA-256 `125E19CB9736015B34523A27EE10BF1B7D663E05B90D5997557C216042A55221`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias), `.sig` and `latest.json` (2,908 bytes); tag `v1.2.4` on commit `32b7d99` (`main` and `next`). Worker **1.5.22** deployed 2026-12-21 22:19 UTC (`/health` 1.5.22; `/config` returns only `{ name, kofi, configured }`). Güire Cloud updater mirror `/updates/latest.json` serves `1.2.4` from GitHub and `/updates/download/1.2.4` HEAD 200 (28,149,775 bytes); direct latest download 200 (28,149,775 bytes). Signed installer installed silently (exit 0) over `1.2.3`; running `guire.exe` pid 27612, sidecar node pid 9844, port 52837; `/api/health` `1.2.4` cloud true; `verify-installed-124.cjs` **20/20** (Ko-fi-only support API/modal, 211 entries/1 tombstone, goal, 222 sessions, favorites 5+MGS2, recent sessions filter, MGS3 13 cards incl. EVA, Roy animated WebM, own cover contract, Mis juegos tab "Importar reseñas", `?tab=import`/`?tab=export`, Settings review-CSV notice + redirect, Home no 1–4 min rows, 0 errors, data unchanged). Installed data vs `preinstall-124-baseline.json` only `at` differs (211 entries/1 tombstone, 222 desktop sessions, 4,561 play events / 211,598 min, goal `30 juegos Q1 2027`, favorites 5+MGS2, 16 backups). Production data untouched (212 total/211 live collection, 1 goal, 221 recent sessions, 173 appid + 102 gameKey reviews; Zaxper 107 entries). Tag `v1.2.3` and its release remain published.

## [1.2.3] - 2026-12-21

Minor release: animated Steam profile backgrounds, Steam Trading Cards shown even when the store omits the category, and a 5-minute minimum for recent sessions (yours and friends’).

### Fixed

- **Animated Steam profile backgrounds (`profile.ts`, `ProfileBits.tsx`, `MyProfile.tsx`, `index.ts`):** `extractSteamProfileBackgroundInfo` now reads both the poster image and the animated background `<video>` inside `profile_animated_background` (WebM preferred, MP4 fallback, direct `src` supported, untrusted hosts rejected); new `profilebg:v3` cache stores `{ url, video, fetchedAt }` with the same stale-while-revalidate behavior. `/api/profile` and `/api/friends/:steamid/profile` return `cover.video` (alongside the existing poster `url` and saved zoom/pan framing; video is only attached when the live Steam background is known). `ProfileBits.tsx` renders the animated background as a muted, looping, `playsInline` `<video>` with the poster as immediate/fallback image, same pan/zoom layout, automatic fallback to the poster on video error and poster-only under `prefers-reduced-motion`; `MyProfile.saveCover` preserves the video URL after saving framing; CSP `media-src` now allows Steam hosts instead of `none`. No Worker or D1 schema changes (Worker stays 1.5.21). **Tests:** new `animated-bg-test.mjs` **13/13** (unit extraction: poster + WebM preferred, MP4 fallback, static image + video null, evil hosts rejected; friend Roy `76561199093071361` profile API returns real poster + WebM 243 ms then 4 ms cached; `profilebg:v3` cache stores video; own profile contract; UI `<video>` muted/looping/playing currentTime 1.81 s with poster and 0 CSP errors; reduced-motion shows only poster image; own static profile shows image only); installed `verify-installed-123n2.cjs` **8/8**. **Build/install:** signed `Güire_1.2.3-next.2_x64-setup.exe` **28,133,978 bytes** + `.sig` 452 bytes (SHA-256 `7FEE076522A497ACEA7DCA8A4BDC099E02ED6167248FD99734E9F4A0070F319B`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over `1.2.3-next.1`; running `guire.exe` pid **2680**, sidecar node pid **22444**, port **53087**; `/api/health` `1.2.3-next.2` cloud true; installed data vs `preinstall-123n2-baseline.json` only `at` differs (212 entries/0 tombstones, 112 desktop sessions, 4,552 play events, goal, favorites 5+MGS2 intact); friend profile UI plays Roy’s animated background in the installed app, own profile shows the current static background cleanly, 0 console/page errors. `main`, tag `v1.2.2` and GitHub latest remain stable 1.2.2; `next` only.

- **Steam Trading Cards fallback when the store omits the category + 5-minute minimum for recent sessions (Worker 1.5.21) (`index.ts`, `social.ts`, `GameDetail.tsx`, `worker.js`):** **Trading cards:** Steam store categories for *METAL GEAR SOLID 3: Snake Eater - Master Collection Version* (appid `2131650`) omit “Steam Trading Cards” even though the Steam Community gamecards page has 13 cards (NAKED SNAKE, ZERO, PARA-MEDIC, SIGINT, EVA…). `loadTradingCards` no longer treats a missing store category as “no cards”: `/api/games/:appid/cards` always probes the Steam Community page (positive cache 6 h + negative cache 6 h under `steamcards:<steamid>:<appid>:<lang>[:none]`), the detail response returns cached cards when available, and `GameDetail.tsx` probes `/api/games/:appid/cards` lazily even when `hasTradingCards` was false, revealing the cards panel + header tag once cards arrive (no-cards games stay clean). **5-minute recent sessions:** own recent sessions (`getRecentSessions`) exclude completed sessions under 5 minutes while keeping the active session for “Jugando ahora”; friends’ recent sessions are filtered both in Worker 1.5.21 (`collectFriendsSessions` requires `minutes >= 5`, and `POST /social/presence` no longer stores ended sessions under 5 minutes in `social_sessions`) and in `enrichFriendSessions` (older cached payloads). **Worker 1.5.21 deployed** (`/health` verified `1.5.21`; no D1 schema changes). **Tests:** new `next31-cards-min5-test.mjs` **11/11** (MGS3 probe returns 13 cards incl. EVA in ~0.4–0.5 s, second call 2 ms + detail returns cached cards, unknown appid negative cache 2 ms, own recent sessions exclude 1/4-min and keep 5/6-min + active, friends recent hides 1-min and keeps 6-min, UI cards panel 13 tiles + Home no 1-min rows, 0 errors), `worker-01519-test.mjs` updated for 1.5.21 **97/97** (friend 1-min session filtered, presence 1-min not stored, 5-min stored), `session-restart-test.mjs` **7/7**, `goals-sessions-sync-e2e-test.mjs` **23/23**; web `tsc --noEmit` clean. **Build/install:** signed `Güire_1.2.3-next.1_x64-setup.exe` **28,138,531 bytes** + `.sig` 452 bytes (SHA-256 `C3877E90F7FFA9F840D7F411EF543DF014535E078776856E2CBD382D773CCCBB`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over 1.2.2; running `guire.exe` pid **20328**, sidecar node pid **9632**, port **60665**; `/api/health` `1.2.3-next.1` cloud true; `verify-installed-123n1.cjs` **9/9** (health, data intact, own recent sessions exclude all <5 min while active session kept, production friends recent sessions all ≥5 min, MGS3 UI cards panel with 13 cards incl. EVA, Home no 1-min rows, 0 errors, data unchanged); installed data vs `preinstall-123n1-baseline.json` only `at` differs (212 entries/0 tombstones, 571 games, 366 user games / 240,661 min, 3,031 achievements, 111 friends, goal `30 juegos Q1 2027`, 80 desktop sessions incl. 69 short sessions kept in DB but hidden from recent lists, 4,552 play events / 211,215 min, favorites 5+MGS2, 16 backups). `main`, tag `v1.2.2` and GitHub latest remain stable 1.2.2; `next` only.



### Changed

- **Release 1.2.3 published and verified:** GitHub release `v1.2.3` published 2026-12-21T19:48:11Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.3_x64-setup.exe` (28,134,570 bytes, SHA-256 `3267EFB6624DC1A8BC2ACDFA6B08561408CF99AE39C2E9110401C303F3AE1844`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias), `.sig` and `latest.json` (2,272 bytes); tag `v1.2.3` on commit `f81f6a1` (`main` and `next`). G?ire Cloud updater mirror `/updates/latest.json` serves `1.2.3` from GitHub and `/updates/download/1.2.3` HEAD 200 (28,134,570 bytes); direct latest download is 1.2.3. Signed installer installed silently (exit 0) over `1.2.3-next.2`; running `guire.exe` pid 37492, sidecar node pid 18380, port 51851; `/api/health` `1.2.3` cloud true; `verify-installed-123.cjs` **13/13** (health, 212 entries/0 tombstones, goal + sync_id, 211 sessions, favorites 5+MGS2, own recent sessions exclude completed <5 min, production friends recent all ≥5 min, MGS3 detail + UI cards panel 13 cards incl. EVA, friend Roy animated WebM profile video playing, own animated background video playing 0.21 s, Home no 1–4 min rows, 0 console/page errors, data unchanged). Installed data vs `preinstall-123-baseline.json` only `at` differs (212 entries/0 tombstones, 571 games, 366 user games, 3,031 achievements, 111 friends, goal `30 juegos Q1 2027`, 211 desktop sessions incl. short sessions kept in DB but hidden from recent lists, 4,560 play events / 211,594 min, favorites 5+MGS2, 16 backups). Worker stays 1.5.21; production data untouched by the release; tag `v1.2.2` and its release remain published.

## [1.2.2] - 2026-12-21

Patch release: play sessions are no longer cut to 1 minute when G?ire restarts or updates while a game is still running.

### Fixed

- **Play sessions survive restarts/updates while a game keeps running (`sessions.ts`):** `startSessionTracker()` now reads the running game and the shell-preserved `startedAt` from `now-playing.json` and keeps a matching open `desktop_sessions` row open (applying pending sleep shifts) instead of capping every open row to `started_at + 60` / 1 minute. `tick()` now reopens an existing closed row with the same `(user_id, appid, started_at)` when that same run is still live (recovering sessions already capped to 1 minute by 1.2.1 or earlier builds) instead of ignoring the rest of the session; genuinely stale open rows with no matching running game are still capped to 1 minute. No schema change (v7), no Worker change (1.5.20).
- **Recovered real session + verification:** repaired the Path of Exile 2 session that had been capped to 1 min after the app was restarted during play: backup `guire-pre-session-repair-2026-12-21T08-41-34-329Z.db`, session `id 18` restored to `started_at=1797828914`, `ended_at=1797842325`, `minutes=224` (3.7 h), `updated_at=1797842494`, synced to production `recent_sessions` with the same fields. New isolated `session-restart-test.mjs` **7/7** (running game creates an open session with the shell start; restarting while the game runs keeps it OPEN with no duplicate; when the game closes the full 15 min are recorded and synced to cloud; a closed 1-min row with the same appid + start time reopens while the game is still running and closes with the full 20 min; a genuine crash-left open session with no running game is still capped to 1 min).


### Changed

- **Release 1.2.2 published and verified:** GitHub release `v1.2.2` published 2026-12-21T08:50:26Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.2_x64-setup.exe` (28,140,452 bytes, SHA-256 `D9D0DFA09D28A6C0B66850C641D87411A33106B2053D1870C73A4DD487B31622`), `.sig` (436 bytes), `Guire_x64-setup.exe` (stable alias), `.sig` and `latest.json`; tag `v1.2.2` on commit `33d7894` (`main` and `next`). G?ire Cloud updater mirror `/updates/latest.json` serves `1.2.2` from GitHub and `/updates/download/1.2.2` HEAD 200 (28,140,452 bytes); direct latest download is 1.2.2. Signed installer installed over 1.2.1 (retry after fully stopping the old app; exit 0); running `guire.exe` pid 3808, sidecar node pid 10708, port 59176; `/api/health` `1.2.2` cloud true; `verify-installed-122.cjs 59176` **16/16** (health, schema v7, 212 entries/0 tombstones, goal + sync_id, favorites 5+MGS2, 275 review keys, Brotli/gzip assets, lazy Until Dawn detail + 7.6 friend review, Home/Metas/Mis juegos/Rese?as/Perfil UI, 0 errors, **Home shows repaired Path of Exile 2 session 3.7 h**). Installed data preserved vs `preinstall-122-baseline.json` (only `at` differs; 212 entries/0 tombstones, 571 games, 366 user games / 240,113 min + 223 min play event, 3,031 achievements, 111 friends, goal, 13 desktop sessions incl. repaired `id 18` 224 min, favorites 5+MGS2, 2 auth sessions, prefs es, widget enabled, 4,520 play events, 16 backups incl. `guire-pre-session-repair-2026-12-21T08-41-34-329Z.db`). Production D1: 212 live collection / 0 tombstones, 228 reviews + 110 game_reviews, 1 cover, 1 favorite, 1 live goal, 13 recent_sessions with Path of Exile 2 `started_at=1797828914`, `ended_at=1797842325`, `minutes=224`, `updated_at=1797842494`. Regressions: new `session-restart-test.mjs` **7/7**; `goals-sessions-sync-e2e-test.mjs` **23/23**. Worker stays 1.5.20; tag `v1.2.1` and its release remain published.

## [1.2.1] - 2026-12-21

Minor release: cloud sync for **Metas** (goals, including progress) and **recent play sessions**, profile **Top 5 + all-time favorite**, **Exportar juegos** CSV import with long imported reviews, richer external catalog results, a performance pass (local-first reads, social/detail caches, lazy details, compressed assets, Worker 1.5.20), and the Until Dawn? review detail fix.

### Added

- **Performance & optimization pass (local-first reads, social/detail caches, lighter assets, Worker 1.5.20):** every screen now paints from local SQLite first and revalidates with Güire Cloud in the background instead of blocking on Worker round-trips. **Local-first freshness (`cloud.ts`, `index.ts`):** `ensureCloudCollectionFresh` / `ensureCloudGoalsFresh` / `ensureCloudSessionsFresh` now return `{ pending }`, start ONE coalesced background sync when stale and never block existing local data (only a new device with no local rows and no persistent `syncmark:v1:*` marker waits once); `?fresh=1` is a forced stale-while-revalidate (3 s coalescing window) and `?refresh=1` awaits the sync explicitly (used by sync tests). Removed the `ensureCloudCollectionFresh(..., 0)` full 430 KB `/sync/collection` round-trip that ran on every `/api/games`, `/api/collection` and `/api/goals` visit (plus the sequential collection+goals wait on `/api/goals`). `GET /api/games`, `/api/collection`, `/api/goals`, `/api/dashboard` return `syncing`; Goals, Mis juegos and Home revalidate shortly after (max 5 tries, 550 ms; Home follow-ups 900 ms) so cross-device changes still appear automatically. **Caching (`profile.ts`, `index.ts`, `db.ts`):** feed pages (`feedcache:v2:*`), own profile pages (`profilecache:v2:*`) and own review keys (`revkeys:v1:*`) are cached in `app_cache` with 15 s stale-while-revalidate + coalesced background refresh, served instantly on revisits/restarts, and invalidated on review save/delete, favorites/cover changes, imports, sign-in link and sign-out (epoch guard prevents stale writes). Live snapshot (friends' sessions + challenge unread) is persisted (`livecache:v2:*`) and served from memory/SQLite (refresh every 12 s); dashboard friend sessions never block. Steam profile background uses cached URL instantly and refreshes in the background (no more blocking on `steamcommunity.com`); sessions freshness on `/api/dashboard` is SWR (10 s) while `/api/live` refreshes. Game reviews are cached as v2 envelopes (20 s SWR, 7-day stale fallback). **Lazy details (`index.ts`, `GameDetail.tsx`, `ExternalDetail.tsx`):** `?lazy=1` returns owned and external game dossiers instantly with cached reviews or `reviewsPending:true`; new lightweight endpoints `GET /api/games/:appid/reviews` and `GET /api/collection/detail/:source/:sourceId/reviews` load reviews right after the page paints (cached reviews render immediately); the default non-lazy detail contract is unchanged. **Mis juegos / Notes Rush (`Games.tsx`, `profile.ts`, `cloud.ts`, Worker 1.5.20):** replaced the sequential feed paging loop (6 Worker calls × 50 reviews per visit for 275 reviews) with one compact cached `GET /api/reviews/mine/keys` call → **Worker 1.5.20 `GET /social/reviews/keys`** returns `{ appids, gameKeys }` for the signed-in account (2.6 KB / 275 keys in production), cached and invalidated on review changes/imports. **Lighter assets (`scripts/build-sidecar.mjs`, `embedded.ts`, `index.ts`):** text assets are pre-compressed at build time with Brotli + gzip and embedded compressed (raw bytes materialized only for identity clients); sidecar serves `Content-Encoding: br` (or gzip fallback) + `Vary: Accept-Encoding` + immutable cache for hashed assets, 1-day cache for images. Sidecar bundle **2,244,190 → 1,514,610 bytes (−32.5%)**; main JS **381,256 → 112,226 bytes br** (gzip 119,240), CSS **306,257 → 48,785 bytes br**, Spanish locale **55,084 → 15,752 bytes br**. Cold Home transfer (fresh browser, real cloud) **1,045 KB → 482 KB (−54%)**. **Worker 1.5.20 (deployed 2026-12-21 04:45 UTC):** additive read-only `GET /social/reviews/keys`; no D1 schema changes; `/health` verified `1.5.20`; existing data preserved (212 live collection / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 cover, 1 favorite, 1 live goal, 12 recent sessions). Local schema stays **v7** (no migration, no new backup). **Measured results (installed next.11, real cloud, same machine, Chromium headless):** warm API medians `/api/games` **573 → 8 ms**, `/api/collection` **567 → 6 ms**, `/api/goals` **818 → 1 ms**, `/api/profile` **901 → 3 ms**, `/api/reviews/feed` **483 → 1 ms**, `/api/reviews/mine/keys` **1 ms** (275 keys), owned lazy detail **2 ms**, Until Dawn lazy detail **1 ms** (was 470 ms); 12+ repeated collection/games/goals reads triggered **0** extra `/sync/collection` calls and warm navigation across 8 endpoints triggered **0** extra Worker requests. SPA navigation: Mis juegos **1,369 → 270–333 ms** (loads with one compact keys call, no feed paging), Metas **1,349 → 49–93 ms**, Reseñas **847 → 51–55 ms** warm, Perfil **1,353 → 56–87 ms** warm, Logros **50 → 45–53 ms**, Inicio **24 → 24–30 ms** (first-ever feed/profile visits still do one cloud round-trip, then cache); cold Home hero ~0.95 s (webview boot/parse dominated; transfer −54%). **Verified:** new isolated `next11-opt-test.mjs` **21/21** (Brotli/gzip/identity assets, local-first `syncing` + revalidation, repeated reads 0 extra syncs, keys endpoint + cache, feed/profile cache + explicit refresh, owned/external lazy detail + reviews endpoints, live snapshot persisted, review mutation invalidation, warm 8-endpoint navigation 0 Worker calls, temp data intact), `worker-01519-test.mjs` updated for 1.5.20 **94/94** (incl. keys auth/405/per-account/new-review visibility), `goals-sessions-sync-e2e-test.mjs` **23/23** (uses real pre-v7 backup fixture for v6→v7 migration + explicit `?refresh=1` pulls), `collection-sync-e2e-test.mjs` **20/20**, `top5-e2e-test.mjs` **56/56**, `import-long-review-test.mjs` **13/13**, `review-detail-fallback-test.mjs` (Until Dawn 200, cache fallback 200, unknown 404); web `tsc --noEmit` clean; locales unchanged (1,068 keys). **Build/install:** signed `Güire_1.2.1-next.11_x64-setup.exe` **28,138,758 bytes** + `.sig` 456 bytes (SHA-256 `61D63B609B0A1F24F0ADC3858817DA76AE48CB9237F9040021676746E3B63EB3`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over next.10; running guire.exe pid **15844**, sidecar node pid **15532**, port **60972**; `/api/health` `1.2.1-next.11` cloud true; `verify-installed-121n11.cjs 60972` **16/16** (health, schema v7/data intact, Brotli/gzip assets, 275 real review keys, goal+progress, dashboard sessions, 212 entries, Top 5+MGS2 favorite, Until Dawn feed review + lazy detail/reviews UI, Home/Metas/Mis juegos/Reseñas/Perfil UI with 0 errors, local data unchanged); installed data preserved vs `preinstall-121n11-baseline.json` (only `at` differs; 212 entries/0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal `30 juegos Q1 2027` + sync_id, 12 sessions, favorites 5+MGS2 updated_at 1797824185, user 2, 2 auth sessions, prefs es, widget enabled, 4,520 play events / 210,667 min); production D1 unchanged (212 live collection / 0 tombstones, 228 reviews + 110 game_reviews, 1 cover, 1 favorite, 1 live goal, 12 sessions). `main`, tag `v1.2.0` and GitHub latest remain stable 1.2.0; `next` only.
- **Goals + recent sessions cloud sync (schema v7, Worker 1.5.19) + Steam review detail fallback (`db.ts`, `goals.ts`, `sessions.ts`, `cloud.ts`, `sync.ts`, `index.ts`, `collection.ts`, `worker.js`, `schema.sql`):** **Metas** and **sesiones recientes** now persist in Güire Cloud and sync across devices, including goal progress. Local SQLite **schema v7** adds `goals.sync_id` (existing goals backfilled with random hex uid so each device keeps the same identity), `goal_tombstones (user_id, sync_id, deleted_at)` for cross-device deletions, and `desktop_sessions.updated_at` (backfilled from ended/started timestamps); automatic `guire-pre-v7-*.db` backup. Goal create/update/delete use monotonic timestamps and tombstones. **Worker 1.5.19 (deployed):** D1 tables `goals` (steamid, uid, title, start_date, end_date, target_count, created_at, updated_at, deleted; LWW + tombstones, validation, live-over-tombstone tie) and `recent_sessions` (steamid, appid, started_at, game_name, ended_at, minutes, source, updated_at; LWW per appid+started_at, completed sessions only), endpoints `POST /sync/goals` (128 KB body, max 300) and `POST /sync/sessions` (400 KB body, max 500, returns 500 newest); `/sync/delete` deletes both tables; `/health` verified `1.5.19`; existing cloud data preserved (212 live collection / 0 tombstones, 228 reviews + 110 game_reviews, 1 cover, 1 favorite) and user's migrated goal + 12 sessions uploaded (D1: 1 live goal `30 juegos Q1 2027`, 12 recent sessions). Local `syncCloudGoals`/`syncCloudSessions` use coalesced queues, push/pull LWW, run in full/light sync, kick after goal mutations/import and session close (tracker close/stale cleanup), and `ensureCloudGoalsFresh`/`ensureCloudSessionsFresh` are awaited by `GET /api/goals` (after collection freshness, so progress reflects synced completion dates), `/api/profile` (active goal), `/api/dashboard` (10 s TTL) and `/api/live` (15 s TTL); only completed sessions sync (open local sessions stay local until closed, avoiding ghost “playing now” states). Goal progress (`completedCount`, `remaining`, `pct`, `status`, finished `games` list) is computed from synced collection completion dates and matches on every device. **Until Dawn™ review detail fix (`collection.ts`):** friend Steam reviews for games the user does not own and whose Steam appdetails fails in their region (e.g. appid 2172010 in VE returns `success:false`, while US succeeds) no longer land on «No se pudo abrir este juego / Steam game not available»: `steamAppDetails` retries metadata against the US store and StoreBrowse when the primary country has no data, and `resolveExternalGame` falls back to the feed's cached review game metadata (`reviewgame:v1:<appid>`) if Steam metadata is unavailable; unknown appids still return 404. Locales unchanged (1,068 keys in parity). Verified with new isolated `goals-sessions-sync-e2e-test.mjs` **23/23** (v6→v7 migration + backup + goal sync_id + session updated_at + entries preserved, A→cloud→B goal pull with identical progress, create/edit/delete propagation + tombstone + local marker, completion date added on A → B goal progress 1/3 33% with finished game, 12 sessions uploaded/pulled matching recentSessions, live tracked Balatro session on A not synced while open then closed → pushed to cloud → pulled by B as newest recent session, Metas UI shows goal+progress and Home shows Balatro; 0 errors), `worker-01519-test.mjs` **89/89** (goals auth/LWW/older ignored/newer edit/tombstone/stale no-resurrect/resurrect/invalid ignored/account isolation; sessions auth/LWW/newer edit/idempotent/invalid/open rejected/account isolation; `/sync/delete` cleanup; all previous tests), `review-detail-fallback-test.mjs` (Until Dawn 2172010 detail 200 name/header/cover; cached review-meta fallback for unknown 999123 200; unknown 999124 404), regressions `top5-e2e-test.mjs` **56/56**, `collection-sync-e2e-test.mjs` **20/20**, `import-long-review-test.mjs` **13/13**; web `tsc --noEmit` clean. **Build/install:** signed `Güire_1.2.1-next.10_x64-setup.exe` 27,840,953 bytes + `.sig` 456 bytes (SHA-256 `2EC533A2A77420F06A00DA59FA7A27AA202EF4E2769CB0A756EF0CD26D88BB98`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over next.9; running guire.exe pid 2352, sidecar node pid 22060, port 65315; `/api/health` `1.2.1-next.10` cloud true; backup `guire-pre-v7-2026-12-21T04-13-03.db`; `verify-installed-121n10.cjs 65315` **11/11** (schema v7 + backup + goal sync_id/session updated_at, 212 entries/0 tombstones, Top 5+MGS2 favorite preserved, existing goal 30 juegos Q1 2027 with progress pushed to cloud, 12 recent sessions match local and pushed to cloud, Until Dawn feed review detail API 200 with 7.6 friend review and installed UI page shows title + review with no error, Metas UI shows goal, 0 console/page errors, local data unchanged); installed data preserved vs `preinstall-121n10-baseline.json` (only `at`, `userVersion` 6→7, `backupsDir` + pre-v7 backup differ; 212 collection entries exact, 0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal `30 juegos Q1 2027` unchanged + sync_id, 12 sessions unchanged, favorites 5+MGS2 unchanged, user 2 unchanged, 2 auth sessions, prefs es, widget enabled, 12 desktop sessions / 4,520 play events). `main`, tag `v1.2.0` and GitHub latest remain stable 1.2.0; `next` only.
- **Backlog/CSV imported reviews longer than 4,000 characters accepted as an exception (`reviewImport.ts`, `worker.js`, Worker 1.5.18):** CSV importer parse/preview/apply now keeps long Backlog reviews instead of slicing at 4,000: `REVIEW_IMPORT_MAX_CHARS` raised to **50,000** characters (preview shows the real character count, e.g. «Reseña · 5123 caracteres»; apply sends the full text). **Worker 1.5.18 (deployed):** `POST /social/reviews` accepts texts up to **50,000** characters (hard cap, both Steam appid and `gameKey` external reviews) and its JSON body limit was raised from 32 KB to **256 KB**; stored and returned reviews keep the full text. **Manual reviews keep the 4,000-character limit** unchanged (GameDetail/ExternalDetail/Rush textareas `maxLength=4000`, local review endpoints still slice to 4,000, NotesRush trims to 4,000): the longer limit applies only when importing from CSV/Backlog. Long imported reviews render in full with the existing **Leer más / Leer menos** toggle in detail, external detail, feed and profile rows. No D1 schema change. Locales unchanged (1,068 keys in parity). Verified with new isolated `import-long-review-test.mjs` **13/13** (temp copy + real Worker 1.5.18 + built sidecar + Playwright: CSV preview rows of 5,123 and 4,321 chars intact with markers, owned Steam appid and external IGDB `gameKey` targets, apply publishes 2 reviews with 0 errors, game detail/feed return full texts, manual endpoints still cap at 4,000, UI preview shows 5123/4321 chars, GameDetail renders full 5,123-char imported review with Leer más/Leer menos and textarea maxLength 4000, 0 console/page errors), `worker-01518-test.mjs` **70/70** (4000 intact, 4500 accepted intact, 50000 accepted with 256 KB body, 56000 capped at 50000, plus all previous Worker tests), and regressions `steam-copy-hours-test.mjs` **26/26**, `review-import-e2e-test.mjs` **125/125**, `review-import-large-csv-test.mjs` **30/30**; production `/health` verified **`1.5.18`**, existing data untouched (212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 cover, 1 favorites row). **Build/install:** signed `Güire_1.2.1-next.9_x64-setup.exe` 27,850,687 bytes + `.sig` 452 bytes (SHA-256 `A1DAF879616B4F6A7D933DA5DCFC4CC16140A0D7B4F8F36B7A1C03CE2D56A51D`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over next.8; running guire.exe pid 6252, sidecar node pid 11792, port 62109; `/api/health` `1.2.1-next.9` cloud true; `verify-installed-121n9.cjs 62109` **13/13** (title-only Top 5 header, preserved 5 favorites + MGS2 favorite golden 2px border + star with no ranks/badges/source labels, full-state detail behavior for non-member ARC Raiders and member MGS2, installed Exportar juegos preview of a 4,663-char Backlog review accepted without truncation and not applied, Silver Pines 3 cards + Steam filter, Rush 302/28 matches UI and «Juego 1 de 302», read-only favorites/updatedAt unchanged, 0 console/page errors); installed data preserved vs `preinstall-121n9-baseline.json` (only `at` differs: schema v6, 212 collection entries exact, 0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal id 2, cloud linked, 2 auth sessions, prefs es, widget enabled, 12 desktop sessions / 4,520 play events, user 2 unchanged; Top 5 row 5 items + favorite MGS2 `updated_at=1797824185` unchanged locally and in production D1). `main`, tag `v1.2.0` and GitHub latest remain stable 1.2.0; `next` only.
- **Top 5 showcase cleanup + Rush de notas imported-game confirmation (`TopFive.tsx`, `FriendProfile.tsx`, `styles-social.css`, locales es/en/pt/fr/de):** removed from the profile Top 5 header the `TOP 5 · FAVORITOS` kicker, the `n/5` counter badge on the right and the subtitle («Tus cinco juegos imprescindibles. Elige uno como tu favorito de siempre.»; the friend-profile subtitle is gone too), so the header now shows only **Top 5 juegos favoritos**. Removed from each card the `01`–`05` rank badge on the cover, the «Favorito de siempre» badge shown when a game is marked favorite, and the `STEAM`/`IGDB` source label under the title. The all-time favorite keeps its **2 px golden border + small gold star perched on the top edge** and the active **Favorito** star button; cards stay clickable to their detail pages and add/remove/favorite controls are unchanged. Removed 5 now-unused locale keys (`favorites.kicker`, `favorites.ownSub`, `favorites.friendSub`, `favorites.countTag`, `favorites.allTimeBadge`; **1,068 keys** in parity across es/en/pt/fr/de). Verified with updated `top5-e2e-test.mjs` **56/56** (title-only header with a single H2; no kicker/subtitle/counter; 0 rank/badge/source elements on cards; golden border + star geometry still verified; add/remove, full/empty states, favorite move/clear, reload persistence, cross-device sync and friend read-only view; 0 errors) and isolated `catalog-steam-search-test.mjs` **10/10**. **Rush de notas imported-game confirmation (code unchanged from next.6):** `Games.tsx` builds `allGames` from the owned Steam library plus **every external collection entry** (imported games are `external=1`), dedupes by review key (`appid:` or `gameKey:igdb:/steam:`), excludes only games with an existing own public review, waits for the fresh `/api/collection` load (`colReady`) and only then mounts `NotesRush`; imported external entries without a public review are therefore part of Rush and can be reviewed/published there. Re-verified with `cloud-import-rush-test.mjs` **11/11** (fresh device pulls 212/212 entries with 0 field diffs + 275 own reviews from production read-only; pending **302**, of which **28 are external/imported** including Tape Us Out, Genshin Impact, Borderlands 3, Cities: Skylines; direct Rush shows **Juego 1 de 302**; isolated imported unreviewed Steam copy Tape Us Out is Rush 1/1 and publishing saves its 8.5 review with text to the public feed). On the installed app (read-only check on the user's real data) Rush shows `Rush de notas 302`, «Juego 1 de 302», «Quedan 301 sin reseña» with pendingExternal=28 matching the API. **Build/install:** signed `Güire_1.2.1-next.8_x64-setup.exe` 27,848,654 bytes + `.sig` 452 bytes (SHA-256 `B9489669DEF901DBD871452C3C2709DCAE9235D46E593C2C4B05E7AE0CB9F890`) in `%USERPROFILE%\Downloads`; installed silently (exit 0) over next.7; running guire.exe pid 25876, sidecar node pid 16484, port 55824; `/api/health` `1.2.1-next.8` cloud true; `verify-installed-121n8.cjs 55824` **13/13** (title-only Top 5 header, user's preserved Top 5 5 cards with MGS2 favorite golden 2px border + star and no ranks/badges/source labels, full-state detail behavior for non-member/member, Silver Pines 3 cards + Steam filter, Rush 302/28 matches UI, read-only favorites/updatedAt unchanged, 0 console/page errors); installed data preserved vs `preinstall-121n8-baseline.json` (only `at` differs: schema v6, 212 collection entries exact, 0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal id 2, 2 auth sessions, prefs es, widget enabled, 12 desktop sessions / 4,520 play events unchanged; user Top 5 row 5 items + MGS2 favorite `updated_at=1797824185` unchanged locally and in production D1; production D1 212 live collection entries / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 cover, 1 favorites row). `main`, tag `v1.2.0` and GitHub latest remain stable 1.2.0; `next` only.
- **Top 5 favorite games on profiles + unowned Steam store results in Juegos externos (`favorites.ts` new, `db.ts`, `index.ts`, `profile.ts`, `cloud.ts`, `collection.ts`, `worker.js`, `schema.sql`, `TopFive.tsx` new, `MyProfile.tsx`, `FriendProfile.tsx`, `GameDetail.tsx`, `ExternalDetail.tsx`, `styles-social.css`, locales es/en/pt/fr/de, Worker 1.5.17):** profiles now have a **Top 5 favorite games** showcase with an optional all-time favorite; local SQLite **schema v6** adds `profile_favorites (user_id PK, data JSON, favorite_key, updated_at)` with an automatic pre-v6 backup (additive; existing tables untouched). The showcase on **Mi perfil** shows five portrait slots (empty placeholders and counter 0/5–5/5 when incomplete), lets the user remove a game (X) and choose one card as **Favorito de siempre** (clicking the active star clears it); the all-time favorite card is highlighted with a **2 px golden border, glow, a small gold star medallion perched on its top edge and a “Favorito de siempre” badge**, and selection moves from one card to another persistently. Friend profiles show the same showcase read-only (no remove/favorite controls or placeholders) and hide it when the friend has no favorites. **Game detail pages (Steam and external)** show **Añadir al Top 5** when the list has fewer than 5 games and **Quitar del Top 5** when the game is already in it; when the Top 5 is full the add button is **not rendered** on other game pages (only a passive **Top 5 completo · Ver mi Top 5** link to `/perfil`), while member pages still offer remove. Favorite identity follows the catalog rules (`owned:steam:<appid>` for owned Steam library games, `ext:<source>:<sourceId>` for external Steam/IGDB entries). Local API adds `GET/PUT /api/favorites` (server-side validation: max 5, dedupe by key, invalid source/id/name rejected, favorite must belong to the list, sanitized artwork) and returns `favorites` in `/api/profile`; sync uses pull-before-write so explicit edits from a device with a stale timestamp still win, while reads/edits propagate across devices. **Worker 1.5.17 (deployed):** `POST /social/favorites` (Bearer auth, rate-limited, LWW by `updatedAt`, canonical sanitized response), `GET /social/profile/:steamid` includes `favorites`, `POST /sync/delete` also removes `profile_favorites`; production D1 `profile_favorites` table created, `/health` verified `1.5.17`, existing cloud data untouched (212 live collection entries / 0 tombstones; 228 `reviews` + 110 `game_reviews`; 1 cover; 0 favorites). **Juegos externos search fix (`collection.ts → searchCatalog`):** Steam store results are no longer dropped just because an IGDB result shares the same `steamAppid`; for unowned games not yet in Mis juegos the Steam store card is placed right after its IGDB counterpart (e.g. **Silver Pines**: IGDB 313597 + Steam appid 2333000 → 3 cards under Todas, 1 under Steam), while owned library games and games already saved in the collection stay as a single card to avoid duplicates (after adding the Steam card, the duplicate collapses to one IGDB card marked En Mis juegos). Steam-only/artbook/soundtrack filtering via StoreBrowse item type is preserved. Locales es/en/pt/fr/de updated (1,073 keys in parity). Verified with new isolated `top5-e2e-test.mjs` **56/56** (schema v5→v6 migration + backup + entries preserved, API validation/6th-game rejection/favorite normalization/duplicate dedupe/host sanitization, Worker 401 + LWW + 6-item 400, pull-before-write stale edit, two-device sync, profile empty state, add from Steam owned + IGDB + external Steam + owned + IGDB pages, full state hides add button on Steam/external non-members and keeps remove on members, remove/re-add from detail, profile 5 cards, favorite golden border + star geometry + badge, move favorite, reload persistence, remove card, free slot → detail add returns, clear favorite, cross-device favorite change, friend read-only showcase and empty hide, 0 console/page errors), new isolated `catalog-steam-search-test.mjs` **10/10** (Silver Pines returns IGDB + Steam store card adjacent with 3 cards/Steam filter 1, owned ARC Raiders and collected Horizon stay single cards, Steam-only Tape Us Out appears, adding from Steam card saves `source=steam`, `source_id=2333000`, `steam_appid=2333000`, `external=1`, then duplicate collapses, 0 errors), `worker-01517-test.mjs` **68/68**, `collection-sync-e2e-test.mjs` **20/20**, `steam-copy-hours-test.mjs` **26/26**, `review-import-e2e-test.mjs` **125/125**, `review-import-large-csv-test.mjs` **30/30**; web `tsc --noEmit` clean. Signed installer `Güire_1.2.1-next.7_x64-setup.exe` 27,855,360 bytes + `.sig` 452 bytes (SHA-256 `C496B2187CDEF3BBD4649A9CB9A3666757444A079C8C0C3A2F711D10E79DE67A`) in `%USERPROFILE%\Downloads`; installed silently over next.6 without touching user data, launch guire.exe pid 17516 / sidecar node pid 37836 port 52587, `/api/health` `1.2.1-next.7` cloud true, installed verification **11/11** (profile Top 5 0/5 + 5 empty slots, add buttons on ARC Raiders and Clair Obscur, Silver Pines catalog 3 cards + Steam filter, 0 errors, 0 data writes); **installed data preserved** vs `preinstall-121n7-baseline.json` (only diffs `userVersion` 5→6 and `guire-pre-v6-2026-12-21T03-26-26.db` backup; 212 collection entries exact, 0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal id 2, 2 sessions, prefs es, widget enabled, 12 desktop sessions and 4,520 play events unchanged, user 2 unchanged). `next` only; `main`, tag `v1.2.0` and GitHub latest remain stable 1.2.0.
- **Imports guaranteed in Güire Cloud, Steam-copy default focus, Rush de notas includes imported games (`index.ts`, `cloud.ts`, `reviewImport.ts`, `ReviewImport.tsx`, `Games.tsx`, `styles-100.css`, locales es/en/pt/fr/de):** `POST /api/review-import/apply` now **awaits** `syncCloudCollection` (25 s timeout, one retry) when external games are added, so the import is persisted in the user's cloud collection before success is reported; the result screen shows «Guardado en la nube: tu importación se sincroniza entre tus dispositivos» (or a warning if cloud sync failed). Verified on the user's real imported library without deleting anything: 212 collection entries and 275 public reviews are in production cloud; a fresh device with an empty local collection pulls all **212 entries with 0 field differences** plus all 275 cloud reviews. Preview option priority now places owned/existing matches first, then matching external **Steam copies** (the default/focused option, e.g. Red Dead Redemption → Steam copy appid 2668510 instead of IGDB), then IGDB candidates, then other Steam copies; existing Steam copies are matched by appid even when the Steam/localized name differs from the CSV title (e.g. «Resident Evil 4: Caminos distintos», DAVE THE DIVER content packs), fixing re-import recognition, and Steam copies inherit the IGDB release year when missing. **Rush de notas** now waits for the fresh `/api/collection` load before mounting, so opening/refreshing the Rush tab directly includes every imported external game without a public review (28 external pending on the user's fresh-device pull, 302 total queue) and imported Steam copies can be rated and published from Rush (verified with isolated «Tape Us Out» Steam copy). Locales es/en/pt/fr/de updated (1,050 keys in parity). Verified with `steam-copy-hours-test.mjs` **26/26** (RDR1 Steam copy first/focused by default in API and UI; cloud-synced confirmation note; external Steam copy review + custom hours regressions), new `cloud-import-rush-test.mjs` **11/11** (production read-only fresh-device pull: 212/212 entries 0 diffs, 275 cloud reviews, 28 external pending, direct Rush shows «Juego 1 de 302»; local Worker isolated Rush: imported unreviewed Steam copy Tape Us Out is queue item 1/1 and publishes review 8.5 to public feed; 0 page/console errors), `review-import-e2e-test.mjs` **125/125** (updated for default Steam copies and locale/appid existing-entry matching), `review-import-large-csv-test.mjs` **30/30**, `collection-sync-e2e-test.mjs` **20/20**, `round2-ui-test-120.mjs` **25/25**, `verify-copy-cleanup.cjs` **18/18**, `worker-01516-test.mjs` **68/68**; web `tsc --noEmit` clean. User's 1.2.1-next.5 import was preserved untouched (no cleanup/delete of collection entries or reviews).
- **Steam copies in Exportar juegos + custom hours for owned Steam games (`reviewImport.ts`, `EntryEditor.tsx`, `Games.tsx`, `GameDetail.tsx`, `NotesRush.tsx`, `styles-100.css`, locales es/en/pt/fr/de):** the CSV preview now offers an explicit **Steam copy** (`source: steam`, external Steam appid) alongside the **IGDB copy** for unowned catalog results that exist on Steam, so games such as Red Dead Redemption (Steam appid 2668510) can be added as an external Steam copy even if not purchased; choosing it creates the external Steam entry in Mis juegos and publishes the public review against the same Steam appid (IGDB copy option remains available; owned games keep their Biblioteca de Steam candidate), and the entry can store platform, hours, note/review normally. Owned Steam games in **Mis juegos** now have an editable hours mode in the collection editor: **Usar horas de Steam** (default, unchanged card with Steam hours + achievement progress) or **Horas personalizadas** (stores a manual hours value in the existing owned `collection_entries.hours` field, shown on the card like external-game hours without the achievement progress line, used for hours sorting/filters, GameDetail hero hours and Rush de notas; clearing back to Steam hours sets `hours = null`); validation requires a value in custom mode. No schema/Worker changes are needed: collection sync already carries `hours` for owned entries. Locales es/en/pt/fr/de updated (1,048 keys in parity). Verified with new isolated `steam-copy-hours-test.mjs` **24/24** (temp data + real Worker 1.5.16 code/D1 shim + built sidecar + Playwright: RDR1 preview shows IGDB options + external Steam copy appid 2668510; choosing Steam copy saves 1 public review on appid:2668510 + 1 external Steam entry; RDR1 external copy hours/platform PS3 35.5 h saved and card shows 35.5 h; ARC Raiders owned Steam default uses Steam hours + achievement progress; editor offers Steam hours / custom hours with hint; custom 77.5 h saved on owned entry external=false, card shows 77.5 h like external games and hides progress, GameDetail shows 77.5 h; reopening editor shows custom checked; switching back to Steam hours clears hours=null, restores card progress and Steam hours in GameDetail; empty custom hours shows validation error; 0 page/console errors), `collection-sync-e2e-test.mjs` **20/20** (extended: owned Steam custom hours 12.5 sync from device A → cloud → device B), `review-import-e2e-test.mjs` **125/125** (updated for new Steam-copy options on DLC/external rows), `review-import-large-csv-test.mjs` **30/30**, `round2-ui-test-120.mjs` **25/25** (updated Steam editor labels: Horas jugadas + Terminado + Día), `verify-copy-cleanup.cjs` **18/18**, `worker-01516-test.mjs` **68/68**; web `tsc --noEmit` clean; 1,048 locale keys in parity.
- **Exportar juegos large CSV preview without search cap, sharper catalog matching and duplicate-row handling (`reviewImport.ts`, `ReviewImport.tsx`, `index.ts`, `styles-100.css`, locales es/en/pt/fr/de, Worker 1.5.14–1.5.16):** removed the hard 160-search preview budget that left later CSV rows showing "Sin coincidencia" even when IGDB had them (Red Dead Redemption, Red Dead Redemption: Undead Nightmare, Call of Duty: Black Ops III/II/6). Preview is now two-phase: `POST /api/review-import/preview` resolves Steam library, existing collection and cached catalog searches synchronously; uncached titles come back as `pendingTitles` and the UI calls `POST /api/review-import/search` in batches of 12 with live progress ("Buscando en el catálogo… X/Y"), retries incomplete IGDB answers, and has no hard cap up to 2,000 rows. Matching improvements: multilingual edition suffixes (Spanish/French/Portuguese/German Steam store titles such as "Edición Definitiva"), fallback search using the edition base title when the exact edition query returns nothing (Injustice: Gods Among Us – Ultimate Edition, Dark Souls III: The Fire Fades Edition, Final Fantasy XV: Royal Edition, Metal Gear Solid V: The Definitive Experience, Mafia III: Definitive Edition), a conservative prefix fallback only when strict matching is empty ("Bad Parenting" → "Bad Parenting 1: Mr. Red Face"), and Worker IGDB exact-name lookup so base entries buried by relevance results are always present ("Cars", "Genshin Impact"; new `search:v3` cache key). Apply dedupes rows resolving to the same target (for example repeated CSV rows or Death Stranding vs Director's Cut sharing an appid): unique reviews/external entries are counted, duplicates are reported in the result and shown as "N filas duplicadas se omitieron porque apuntaban al mismo juego". **Worker 1.5.14 (deployed):** IGDB search and review save rate limits raised to 600/min for large imports. **Worker 1.5.15/1.5.16 (deployed):** exact-name IGDB fallback (without the `version_parent` filter) and v3 search cache key. Locales updated in all 5 languages (1,044 keys in parity). Verified with new isolated `review-import-large-csv-test.mjs` **30/30** on the 323-row real CSV (temp data + real Worker 1.5.16 code/D1 shim + built sidecar + Playwright: two-phase preview immediate, 218 unique pending titles resolved in 19 batches with 0 incomplete, 0 unmatched rows, RDR1/Undead Nightmare ×2, CoD Black Ops III/II/6, Injustice, Cars, MGS V Definitive Experience, Mafia III, Bad Parenting, Dark Souls III, FF XV, Genshin Impact all matched, duplicate targets resolve, apply of 5 rows with 1 duplicate → 4 reviews + 4 external entries + 1 duplicate skipped, collection exact, UI shows 323 rows with progress and 0 unmatched, 0 console/page errors), `review-import-e2e-test.mjs` **125/125** (updated for two-phase preview; duplicate targets MGS3 ×2 and Death Stranding/Director's Cut reported separately from unchanged no-ops), `worker-01516-test.mjs` **68/68**; existing regressions unchanged from next.3.
- **Exportar juegos generic CSV import, public reviews up to 4,000 characters with expandable long text (`reviewImport.ts`, `ReviewImport.tsx`, `ReviewText.tsx`, `Games.tsx`, `index.ts`, `transfer.ts`, `GameDetail.tsx`, `ExternalDetail.tsx`, `ReviewsFeed.tsx`, `ProfileReviewRow.tsx`, `NotesRush.tsx`, `styles-100.css`, `styles-social.css`, locales es/en/pt/fr/de, Worker 1.5.12 + 1.5.13):** new fourth tab/button **Exportar juegos** in Mis juegos (`?tab=export`) with a fully generic CSV importer independent of third-party profile sites (no scraping/branding/URL use; the CSV `url` column is ignored). Accepts aliases (`juego`/`title`/`name`…, `estrellas`/`stars`/`rating`…, `reseña`/`review`…), UTF-8 BOM, CRLF, quoted commas, doubled quotes and quoted newlines; `estrellas` 1–5 in 0.5 steps converts with stars × 2 to Güire's 1–10 scale (0.5→1 … 5→10), invalid ratings are flagged, empty titles skipped, file up to 1.5 MB / 2,000 rows. Preview (`POST /api/review-import/preview`) lists all rows with checkboxes and candidate targets: exact owned Steam library match first; edition/similarity cases (Control vs Control Ultimate Edition, Final Fantasy VII Remake vs Intergrade, Death Stranding vs Director's Cut, Alan Wake Remastered, Disco Elysium: The Final Cut, Metal Gear Solid editions…) show both the owned Steam candidate and external catalog candidates (IGDB + Steam store, DLCs via IGDB such as Control: AWE / The Foundation, Resident Evil 4: Separate Ways, Dave the Diver DLCs) so the user picks; distinct games are never merged (Control Resonant maps only to its own appid, never Control); existing external entries are offered as **En tu colección**. Apply (`POST /api/review-import/apply`) publishes selected rows as **public reviews** (owned Steam → `saveCloudReview` with no duplicate external entry; external → added/updated in Mis juegos via `resolveExternalGame`/`upsertCollectionEntry(forceExternalCopy)` then `saveCloudReview` for entries with a Steam appid or `saveCloudCatalogReview` (`igdb:<id>`) otherwise; existing collection fields preserved; invalidates `revcache`), unrated rows add external games only when not in the library and do nothing for owned games, re-importing is idempotent, and failures are reported per row. Public review limit raised from 1,200 to **4,000 characters** across local API (`/api/games/:appid/reviews`, `/api/collection/detail/:source/:sourceId/reviews`), Worker and UI textareas (GameDetail, ExternalDetail, NotesRush); long reviews are clamped with localized **Leer más / Leer menos** toggles (`ReviewText`) in game details, external details, the reviews feed and profile rows. Old Settings importer copy no longer mentions third-party sites. Locales updated in all 5 languages (1,040 keys in parity). **Worker 1.5.12 (deployed):** review text slice 4,000; review POST rate limit 300/min and IGDB search 240/min for imports. **Worker 1.5.13 (deployed):** public review saves assign strictly increasing per-user `updated_at` timestamps atomically (max of `reviews`/`game_reviews` + 1, at least current time) so burst/imported reviews stay paginable in the feed/profile without same-second skipping; review response returns the stored timestamp. Verified with new isolated end-to-end `review-import-e2e-test.mjs` **125/125** (temp data + real Worker 1.5.13 code with in-memory D1 + built sidecar + Playwright: synthetic BOM/aliases/quoted CSV edge cases, Control Resonant distinct from Control, 96-row sample preview with owned/external candidates and DLCs, uncheck rows, RE4 (2023) candidate choice, apply 91 selected rows → 83 public reviews + 59 external entries, collection preservation, feed checks incl. six >1,200-char reviews up to 2,970 intact, idempotent re-import 0 new external entries, synthetic apply for existing/owned/error rows, 4,000-char local API + Worker round-trip with truncation, long-review expand/collapse on GameDetail/ExternalDetail/ReviewsFeed/ProfileReviewRow, feed pagination across burst timestamps, NotesRush maxLength 4000, 0 console/page errors, 0 third-party requests/mentions), `worker-01513-test.mjs` **68/68** (incl. 4,000 accepted / 4,500 truncated, burst timestamps strictly increasing, limit=2 feed pagination returns all burst reviews), plus `rush-public-review-test.mjs` 23/23 (updated for 4 tabs), `round2-ui-test-120.mjs` 25/25 (updated 4 tabs + maxLength 4000), `collection-sync-e2e-test.mjs` 20/20, `verify-copy-cleanup.cjs` 18/18, external copy API 19/19, UI 13/13, transfer 9/9, `local-api-cover-test.mjs` 9/9; web `tsc --noEmit` clean.
- **Personal collection sync across devices + modal copy fix (`cloud.ts`, `collection.ts`, `sync.ts`, `index.ts`, `db.ts`, `EntryEditor.tsx`, locales es/en/pt/fr/de, Worker 1.5.11 + production D1 migration):** the personal library now syncs between devices through Güire Cloud. **Worker 1.5.11 (deployed):** new authenticated `POST /sync/collection` merges the full local collection (`entries`) and deletions (`tombstones`) last-write-wins by `updatedAt` (newer wins; equal timestamp keeps the live row over a tombstone, then deterministic payload tie-break), sanitizes/validates every field, writes only changed rows in batches, returns canonical `{ entries, tombstones }`, rate-limits calls and removes the user's collection rows on `/sync/delete`; D1 table `collection_entries` (same fields as local + `deleted` tombstone flag, PK `(steamid, source, source_id, external)`) and index `idx_collection_steamid_updated` applied to production `guire-sync` (`cloudflare/schema.sql` updated). Backward-compatible for 1.1.x/1.2.0 clients. **Local API:** SQLite schema **v5** adds `collection_tombstones` (automatic pre-v5 backup `guire-pre-v5-*.db` before upgrading); `upsertCollectionEntry` uses a strictly newer `updated_at` than the previous row and any local tombstone (clearing the tombstone when a deleted game is re-added); `deleteCollectionEntry` records tombstones; `pruneRemovedGames` propagates owned→external conversion/removal with tombstones and fresh timestamps; `syncCloudCollection` pushes local entries/tombstones and applies the cloud merge with tombstones kept as local version markers (so a re-add always beats a remote deletion), coalesces concurrent calls with a queued extra pass, unlinks on 401 and is called by full/light sync; `ensureCloudCollectionFresh` runs before `/api/collection`, `/api/games` and `/api/goals` reads, and `kickCloudCollectionSync` fires after collection PUT/POST/DELETE and import apply. **UI copy:** collection modal no longer says "Solo tú ves estos datos" / "Privado: se guarda solo en este dispositivo"; it now reads **Datos de tu biblioteca personal. Se sincroniza entre tus dispositivos** with a cloud icon (localized in es/en/pt/fr/de; 1,007 keys in parity), and README privacy text reflects collection sync. Verified with Worker test `worker-01511-test.mjs` **63/63** (LWW, tombstones, stale live rejection, resurrection, same-timestamp live/tie-break, validation/sanitization, account isolation, account delete cleanup, all previous 1.5.10 tests), cross-device end-to-end `collection-sync-e2e-test.mjs` **20/20** (two temp devices + real Worker 1.5.11 code/D1 shim + built sidecar: initial 4-entry sync, add external game async push → device B sees platform/hours/completion/notes, B edits → A sees, owned Steam completion sync, delete tombstone propagation, re-add resurrection, owned delete propagation, modal copy + cloud icon, 0 page errors), plus `rush-public-review-test.mjs` 23/23, `round2-ui-test-120.mjs` 25/25 (updated for modal copy), `social-e2e-test.mjs` 37/37, `social-more-test.mjs` 6/6, `verify-copy-cleanup.cjs` 18/18, `test-external-copy-api.mjs` 19/19, `test-external-copy-ui.cjs` 13/13, `test-external-copy-transfer.mjs` 9/9, `local-api-cover-test.mjs` 9/9; web `tsc --noEmit` clean; production health/`/admin` 1.5.11 and `/sync/collection` 401/405 verified.
- **Rush de notas restored for public reviews (`NotesRush.tsx`, `Games.tsx`, `styles-100.css`, locales es/en/pt/fr/de):** new third tab **Rush de notas** in Mis juegos (`?tab=rush`) with a pending count of unique games without my own public review. Loads all own public reviews from `GET /api/reviews/feed?scope=mine&limit=50&before=…` (paginated) and dedupes owned Steam cards + external copies by Steam appid or `igdb:<id>`/`steam:<id>` game key. Each card is a public review composer: required 1–10 slider (default 8.5, 0.1 steps) + optional review text (1200 chars), reusing `POST /api/games/:appid/reviews` for Steam library games and `POST /api/collection/detail/:source/:sourceId/reviews` for external entries; saving publishes the review (same public feed/profile score), shows **Reseña publicada**, updates pending counts and advances; **Siguiente sin publicar** skips without POST and resets the form; Ctrl+Enter submits; the done panel distinguishes all caught up from skipped games still remaining; loading/unlinked/error+retry states included. Owned Steam games show only public review + **Terminado (mes y año, opcional)** + **Día (opcional)** (no platform/hours; hours come from Steam) and save completion via `PUT /api/collection/steam/:appid` (`external:false`, only when an entry exists or a completion date was entered, preserving legacy hidden fields). External entries show public review + **Terminado/Día** + **Plataforma** + **Horas jugadas**, prefilled from the existing collection entry (`platform`, `hours`, `completedDate`/`completedMonthOnly`) for editing; saving updates the entry first via `PUT /api/collection/:source/:sourceId` (`external:true`, so external copies of owned Steam games stay separate) and then posts the review so the updated platform is forwarded to the Worker cloud review. External copies of Steam-owned games still share the owned game's single public review (one queue item, owned card first). Updated Rush copy in all 5 locales to public review wording, removed 7 unused old Rush keys and added finished/loadError keys (1,007 keys in parity). Rush itself required no Worker/API changes (Worker 1.5.11 was deployed separately for collection sync in next.2). Verified with new built-sidecar Playwright + mock-Worker test `rush-public-review-test.mjs` **23/23** (3 tabs/pending count, paginated 57-review feed, Steam form only nota/reseña/terminado/día + prefill existing completion and save 2025-04-15, skip/reset, external GTA VI prefill platform + save 42.5 h/2026-05-08 + gameKey review with platform forwarded, Horizon prefill PS5/100 h/2024-06-15 + edit PC/111.5 h/2024-07-20 + appid review via Ctrl+Enter, skip + re-entry, Clair Obscur dedupe/month-only 2025-11 + external copy untouched, reload persistence, 61 own reviews across 2 feed pages, 0 console errors), plus `round2-ui-test-120.mjs` 25/25, `social-e2e-test.mjs` 37/37, `social-more-test.mjs` 6/6, `verify-copy-cleanup.cjs` 18/18, `test-external-copy-api.mjs` 19/19, `test-external-copy-ui.cjs` 13/13, `test-external-copy-transfer.mjs` 9/9, `local-api-cover-test.mjs` 9/9; web `tsc --noEmit` clean.


### Changed

- **Release 1.2.1 published and verified:** GitHub release `v1.2.1` published 2026-12-21T04:59:57Z as latest (non-draft, non-prerelease) with 5 assets: `Guire_1.2.1_x64-setup.exe` (28,140,142 bytes, SHA-256 `D5A35201003CCE841C038004F4627515A6FDBDC3020E66B7087C57BBA28B66BB`), `Guire_1.2.1_x64-setup.exe.sig`, `Guire_x64-setup.exe` (stable alias), `Guire_x64-setup.exe.sig` and `latest.json`; tag `v1.2.1` on commit `cd3149d` (`main` and `next`). G?ire Cloud updater mirror `/updates/latest.json` serves `1.2.1` from GitHub with URL `/updates/download/1.2.1` (HEAD 200, 28,140,142 bytes) and signature matching the `.sig` (436 chars); direct `releases/latest/download/Guire_x64-setup.exe` is 1.2.1. Signed installer installed silently (exit 0) over `1.2.1-next.11`; running `guire.exe` pid 37276, sidecar node pid 21816, port 51879; `/api/health` reports `1.2.1` with cloud enabled; `verify-installed-121.cjs 51879` **16/16** (health, schema v7, 212 entries/0 tombstones, goal `30 juegos Q1 2027`, favorites 5+MGS2 updated_at 1797824185, Brotli/gzip assets, 275 real review keys, lazy Until Dawn detail + 7.6 friend review, Home/Metas/Mis juegos/Rese?as/Perfil UI, 0 console/page errors). Installed data preserved vs `preinstall-121-baseline.json` (only `at` and the real *Path of Exile 2* session recorded while the app was running changed: 13 desktop sessions, 1 minute; collection 212/0 tombstones, 571 games, 366 user games / 240,113 min, 3,031 achievements, 111 friends, goal + sync_id, favorites 5+MGS2, 2 auth sessions, prefs es, widget enabled, 4,520 play events / 210,667 min all intact). Production D1: 212 live collection / 0 tombstones, 228 `reviews` + 110 `game_reviews`, 1 cover, 1 favorite, 1 live goal, 13 `recent_sessions` (the new Path of Exile 2 session synced). `main`, `next` and GitHub latest now at 1.2.1; tag `v1.2.0` and stable 1.2.0 installer remain published.

## [1.2.0] - 2026-12-20

Minor release: social reviews feed, friend and own profiles with cover framing editor, external review platforms, UI copy polish, external copies of Steam-owned games and Steam profile background refresh.

### Added

- **Reseñas — social reviews feed (`ReviewsFeed.tsx`, `App.tsx`, `Shell.tsx`, Worker 1.5.9/1.5.10):** new **Reseñas** item in the main vertical menu between **Amigos** and **Retos** (`/resenas`, topbar crumb Reseñas). Shows real reviews from you and your verified Steam friends — Steam appids and external `gameKey` reviews mixed together — newest first, with **Todas / Mías / De amigos** tabs (counts from the Worker), search by game/author/text, sort by **Más recientes / Mejor valoradas**, pagination via **Cargar más reseñas** (`before` cursor) and a refresh button. Review cards have square corners (no border-radius) with the game header/cover (or initials fallback for missing art), square score badge `/10`, source tag (`STEAM`, or the external game's saved platform — `Externo` when none is set), author chip linked to the profile, **Tú** marker, date and **Ver reseña** link to the owned detail or external catalog page. Includes loading/error/empty/no-results states and a linked-cloud notice.
- **Friend profile pages (`FriendProfile.tsx`, `/amigos/:steamid`, Worker 1.5.9/1.5.10 + `apps/api/src/profile.ts`):** clicking a friend's name/avatar in **Amigos** (or an author chip in the feed) opens their profile. Hero uses the friend's public **Steam profile background** (animated background poster or static `background-image` extracted server-side from the public Steam profile HTML, cached briefly (refreshed on profile open, see 1.2.0 changes)) behind the avatar/header with a readable dark gradient and no overline/tag/credit captions; falls back to the app gradient if the profile is private or has no background. The sub line shows only friend-since and years in list, with separator dots placed solely between remaining items, and **Ver perfil de Steam** / **Comparar bibliotecas** sit slightly higher near the top of the hero. KPIs show review count, review average, common games and hours in common. Main panel lists their public reviews (Steam + external, paginated, rectangular no-border-radius thumbnails, score, text, date, game link, empty state). Side rail shows up to 3 common games with rectangular covers and hours for both, a featured review and the friends-only privacy note. **Comparar bibliotecas** links to `/amigos?compare=<steamid>` and auto-opens the existing compare modal. Non-friends are rejected server-side (403) and show a not-found panel; opening your own SteamID under `/amigos/` redirects to `/perfil`.
- **Own profile + cover framing editor (`MyProfile.tsx`, `ProfileBits.tsx`, `/perfil`):** the sidebar user chip now opens **Mi perfil** (active chip highlight, `Mi perfil` crumb, no primary nav item active). Shows real data: review count/average, library games, achievements, total hours/minutes, public reviews list, top 3 most-played games, profile summary (achievements, Steam friends, collection count, active goal) and privacy note. Hero has no overline/tag/sub tagline or cover credit caption; the sub line keeps SteamID and account age with a single separator dot. **Editar portada** enables cover editing on the real Steam profile background: drag with mouse/touch, mouse-wheel zoom, zoom slider + `−`/`+` buttons (100%–250%), **Restablecer**, **Cancelar**, **Guardar portada** with live normalized framing (`zoom` 1–2.5, pan `x`/`y` −1..1) stored in Güire Cloud (`profile_covers`: `cover_url`, `zoom`, `offset_x`, `offset_y`) through `PUT /api/profile/cover` → Worker `PUT /social/profile/cover`; friends receive the saved framing via `GET /social/profile/:steamid`. Falta de fondo/privacidad → degradado de respaldo; errores de guardado visibles en el editor.
- **Worker 1.5.9/1.5.10 + local API social endpoints:** `GET /social/reviews/feed?scope=all|mine|friends&limit&before` (with per-scope counts), `GET /social/profile/:steamid?limit&before` (self or verified friend only; profile, saved cover framing, reviews, stats) and `PUT /social/profile/cover` (validated `steamstatic/steampowered/akamaihd` URL, zoom/pan bounds, rate-limited). D1 adds `profile_covers`, indexes on `reviews`/`game_reviews` `(steamid, updated_at)` and `(updated_at)`, and `game_reviews.platform` (Worker 1.5.10; migrations applied to production `guire-sync`). Local API adds `/api/reviews/feed`, `/api/profile`, `PUT /api/profile/cover` and `/api/friends/:steamid/profile`; enriches Steam reviews via local `games` rows + StoreBrowse (cached 30 days), extracts Steam backgrounds, computes common games per friend (6 h cache), passes collection platforms on external review saves and keeps existing local demo/review behavior. UI copy translated in es/en/pt/fr/de. Local SQLite-backed Worker tests `worker-0159-test.mjs` 45/45 and `worker-01510-test.mjs` 50/50; built-sidecar Playwright `social-e2e-test.mjs` 37/37, `social-more-test.mjs` 6/6, local API bridge `local-api-cover-test.mjs` 8/8, `round2-ui-test.mjs` 25/25; web `tsc --noEmit` clean. Released in 1.2.0.

### Changed

- **Steam profile background refresh (`apps/api/src/profile.ts`):** updating the Steam profile background now shows in Güire right away. The old 12 h background cache (`profilebg:v1`) is replaced by a v2 cache (15 min by default, bypassed on each profile page open; failed Steam fetches fall back to the last known URL), and the saved Cloud cover framing (`profile_covers` zoom/x/y) no longer pins the old background URL: `effectiveCover` prefers the fresh Steam background while keeping the saved framing, and opening **Mi perfil** with a saved cover automatically updates `profile_covers.cover_url` to the new Steam background (preserving zoom/x/y) so friends also receive it. Verified with updated `local-api-cover-test.mjs` (stale v1 cache ignored, old saved cover URL replaced by live Steam background, framing kept, Cloud cover row refreshed once), `social-e2e-test.mjs` and the installed app showing the new background.
- **External copies of Steam-owned games (`db.ts`, `collection.ts`, `index.ts`, `transfer.ts`, `sync.ts`, `CatalogPanel.tsx`, `ExternalDetail.tsx`, `EntryEditor.tsx`, `Goals.tsx`, locales es/en/pt/fr/de):** games in your Steam library can now be added from **Juegos externos** as a separate **external copy** with their own platform, hours, completion date and notes, while the Steam library game keeps its Steam hours, achievements and personal Steam note. Local SQLite schema **v4** rebuilds `collection_entries` with `PRIMARY KEY (user_id, source, source_id, external)` (automatic backup `guire-pre-v4-*.db` before migrating) so an external copy (`external = 1`) can coexist with the owned Steam note (`external = 0`) for the same game. Catalog results for owned games now show `En tu biblioteca de Steam` + **Añadir copia externa**, and cover/title/Ver detalle open the external detail `/juegos/ext/<source>/<id>` instead of jumping to Steam; external detail no longer redirects for owned games, shows the `En tu biblioteca de Steam` tag, a **Ver ficha de Steam** link to the Steam detail, and the add/edit external-copy editor with Plataforma/Horas. `PUT /api/collection/:source/:sourceId` accepts an explicit `external: true` flag for copies (legacy requests without it keep folding owned IGDB/Steam games into the owned Steam entry), `DELETE` accepts `?external=1|0` (legacy clients delete the external row if present else the owned note), and catalog search matches existing external copies by exact identity or `steamAppid`. Export/import JSON and CSV round-trip both rows; when a Steam game is removed from the library, an existing external copy absorbs any personal fields from the owned note instead of colliding. New copy strings translated in es/en/pt/fr/de (1,011 keys in parity). Verified with new dedicated tests: `test-external-copy-api.mjs` 19/19, built-sidecar Playwright external-copy flow 13/13 (owned catalog card, external detail no redirect, add PS5/12.5 h copy, two cards in Mis juegos, Steam detail intact, edit, Steam-route resolution by appid, delete only copy, catalog add button), export/import round-trip `test-external-copy-transfer.mjs` 9/9, plus active regressions `round2-ui-test-120.mjs` 25/25, `social-e2e-test.mjs` 37/37, `social-more-test.mjs` 6/6, `verify-copy-cleanup.cjs` 18/18 and `local-api-cover-test.mjs` 8/8; web `tsc --noEmit` clean.
- **Copy cleanup from blue-marked review (`Home.tsx`, `Achievements.tsx`, `Charts.tsx`, `Friends.tsx`, `ReviewsFeed.tsx`, `Challenges.tsx`, `Goals.tsx`, `GameDetail.tsx`, `ExternalDetail.tsx`, `FriendProfile.tsx`, `ProfileReviewRow.tsx`, locales es/en/pt/fr/de):** removed the marked explanatory labels and captions: Home `INICIO` overline, connected-Steam masthead line and `STEAM CONECTADO` tag; Home `ACTIVIDAD DE AMIGOS` overline, years note, Casi 100% `A N LOGROS` tag and the `1 de N ·` prefix of the counter (now only `faltan N logros`); Logros `SECCIÓN 02 · LOGROS`, `A POCOS LOGROS`, `POR AÑO`, chart popover `100% COMPLETADOS` (kept on the Mis platinos panel) and the years explanation paragraph; Amigos subtitle, `con la fecha de amistad` and roster subtitle; compare modal lead; Reseñas `COMUNIDAD · RESEÑAS`; Retos `DUELOS AMISTOSOS` and trophy modal `PLATINO DEL RETO` / `TROFEO DEL RETO`; Metas `COLECCIÓN · METAS`, status tag (`PRÓXIMA` etc.), small `{done} / {target} juegos` label and empty-games message; detail `RUTA AL 100%`, `CROMOS DE STEAM` and the sentence `Los que faltan se ven en gris.` (kept `Tienes X de Y cromos de este set.`), reviews `RESEÑAS DE AMIGOS EN GÜIRE`, long review subtitle and `Se permiten decimales (por ejemplo 8.5)` hint; friend-profile empty reviews helper text (kept `Aún no hay reseñas`); and `Solo puntuación, sin texto` in the feed and profile review rows. Removed 37 now-unused locale keys plus `feed.noText` (1,010 keys in parity across es/en/pt/fr/de). Verified with `tsc --noEmit` clean, `round2-ui-test.mjs` 25/25, `social-e2e-test.mjs` 37/37, `social-more-test.mjs` 6/6 and a dedicated Playwright copy-cleanup check 18/18 (DOM absence/presence + updated layout screenshots, 0 console errors).
- **Profile cleanup + external review platforms (`ProfileBits.tsx`, `FriendProfile.tsx`, `MyProfile.tsx`, `ReviewArt.tsx`, `ProfileReviewRow.tsx`, `ReviewsFeed.tsx`, Worker 1.5.10):** removed friend/own hero kickers (`PERFIL DE AMIGO` / `TU PERFIL`), pill tags (`AMIGO DE STEAM` / `EN GÜIRE`), taglines (`Comparte reseñas contigo en Güire` / `Así te ven tus amigos en Güire`) and the `FONDO DEL PERFIL DE STEAM` cover credit; cleaned leftover separator dots by rendering them only between remaining metadata items; raised the friend profile action buttons. External reviews store the platform set on the local collection entry in D1 `game_reviews.platform`; `POST /social/reviews` cleans/truncates it, is backward-compatible with 1.1.x clients that omit `platform` (existing value preserved on edit, new rows default to none) and accepts explicit empty/null to clear it. Feed, per-game and profile endpoints return `platform`; the local API forwards the collection platform on external review saves and enriches own legacy rows from the local collection entry when the cloud value is empty. Feed cards, review badges and profile review footers display the saved platform or **Externo** (localized `External` / `Externo` / `Externe` / `Extern`) when not set; long platform labels ellipsize inside the badge. Removed 10 obsolete profile/feed locale keys (117 social keys in parity across es/en/pt/fr/de). Production backfill: own existing GTA VI review row set to its local `PlayStation 5` platform without changing rating, text or timestamp.
- **Release 1.2.0 published and verified:** GitHub release `v1.2.0` published 2026-12-20T20:16:34Z as latest (non-draft/non-prerelease) with 5 assets: `Guire_1.2.0_x64-setup.exe` 27,815,976 bytes (SHA-256 `9A153F5924E50F638E5E7314030A02ED5D3F2D41D0D190812F97433F773D9DA0`), its `.sig` (436 bytes), stable alias `Guire_x64-setup.exe` (same hash) + `.sig`, and `latest.json` 2,003 bytes (SHA-256 `A21603A00CD3C5B9942CFBDA85FAF05415F368AAB2B4631835F213D65ADE88A0`); release name/body match the approved Spanish notes; Worker 1.5.10 serves `/updates/latest.json` for 1.2.0 with mirror URL `https://guire-cloud.chiguiredigital.workers.dev/updates/download/1.2.0` and the matching signature, and `/updates/download/1.2.0` HEAD 200 (27,815,976 bytes) / GET byte-identical installer; `verify-release-120.mjs` **14/14**. Installed stable 1.2.0 over `1.2.0-next.5` and verified data preserved **14/14** (schema v4, 571 games, 366 user games / 240,113 min, 4 collection entries incl. Clair Obscur: Expedition 33 external copy PS5 122 h, GTA VI PS5, Zelda, Horizon legacy 9.3/"Gran juego!", goal id 2, 1,686 achievements, 97 friends, catalog 8,789, 2 auth sessions, cloud linked, prefs es, widget enabled, backups intact, sessions/events preserved), live Steam cover + saved framing shown, 0 console or backend errors.

## [1.1.2] - 2026-12-20

Patch release: DLC and achievement set names keep their original Steam names in every app language instead of being translated.

### Fixed

- **Steam Achievement Set names stay untranslated (`apps/api/src/sync.ts`, `apps/api/src/index.ts`):** DLC and extra set names now use Steam's original English/canonical group names in every UI language instead of Steam's localized group names, and the detail view backfills them once per existing game via the `achgrpcanon:v1:<appid>` marker while ignoring legacy `achievement_groups_i18n` rows (localized achievement titles, descriptions and UI copy remain localized). Hollow Knight: Silksong now shows **Sea of Sorrow** (not "Mar del Pesar"); Halls of Torment shows **The Boglands**, **The Lost Archives** and **Bardcore** (not "El cenagal", "El archivo perdido", "Bardobaridad"); Call of Duty groups use official English names such as "Co-op Campaign" and "Zombies" (not "Campaña cooperativa" / "Zombis"). Verified with `round2-ui-test.mjs` 25/25 on a temp copy of the 1.1.1 database (existing localized group rows updated to canonical names on first open, `achgrpcanon` markers stored, 0 console errors).

## [1.1.1] - 2026-12-20

Patch release: every Steam Achievement Set (including extra non-DLC sets) is shown separately, the private collection rating is removed leaving only the public friends' review score, and the creator dashboard now monitors all Workers Paid limits (Worker 1.5.7/1.5.8, already live).

### Changed

- **Creator dashboard — all Workers Paid limits (Worker 1.5.8, deployed, no app update needed):** the creator panel and `GET /usage` now monitor every included Workers Paid limit over a rolling 30-day UTC window instead of one daily request meter: Worker requests (10M/month, +$0.30/M), Worker CPU (30M ms/month, +$0.02/M ms; official Cloudflare metric only, shown as "Medido en Cloudflare" because the Worker has no reliable local CPU counter), D1 rows read (25B/month, +$0.001/M), D1 rows written (50M/month, +$1.00/M) and D1 storage (5 GB, +$0.75/GB-month). A metered D1 proxy samples 1 in 5 Worker requests (weight +5) and captures `rows_read`/`rows_written`/`size_after` into new `usage_daily` columns (`rows_read`, `rows_written`, `db_size`; production D1 migrated with `ALTER TABLE`), flushing batched writes via `ctx.waitUntil`. Every metric uses the 70% watch / 85% critical / 95% emergency / 100% out thresholds; the panel replaces the daily ring with five limit cards, shows the worst metric in the sidebar, top KPIs, banner and nav dot, and rewrites the emergency plan with the Cloudflare Spend Management link (Workers spending limit covers requests/CPU only, not D1), D1 Metrics and Notifications steps. Cloudflare budget alerts: existing default `$10/$20/$50/$100` kept plus a new `$6` early-warning budget alert policy to the account email. Local SQLite-backed Worker test 25/25; panel Playwright test 14/14; production health 1.5.8, `/admin` v1.5.8, and sampled D1 metrics persisted to production `usage_daily`.

- **One global score per game — personal collection rating removed (`EntryEditor.tsx`, `Games.tsx`, `ExternalDetail.tsx`, `Goals.tsx`, locales):** the private 1–10 collection rating ("nota personal") is no longer shown or edited anywhere: the collection editor keeps platform/hours and completion month/day, **Mis juegos** drops the personal-rating badges, the "Mi puntuación" sort options and the **Rush de notas** tab (old `?tab=rush` links fall back to Mis juegos, and a saved `rating_desc` sort falls back to hours), **Metas** no longer shows rating badges, and the external game hero ring now displays the public friends' review average (or "Aún no hay reseñas") instead of the private score. The public **Reseñas de amigos** panel (1–10 with decimals + up to 1200 characters) remains the only score and review on Steam and external game pages. Legacy `rating` values stay untouched in SQLite, exports and imports (saving the editor without a rating preserves existing data); active collection/goals/settings copy no longer mentions the personal rating or notes, updated across es/en/pt/fr/de. Verified with `round2-ui-test.mjs` 25/25 on a temp copy of real data (no personal rating in Mis juegos, sort dropdown, external/Steam editors, external hero or Metas; Horizon legacy 9.3/"Gran juego!" hidden but preserved; public review form/textarea intact; 0 console errors).

### Fixed

- **Worker 1.5.7 — D1 free-tier reads/writes recovery (deployed, no app update needed):** the creator dashboard no longer runs `COUNT(*)` scans over `playtime_state`/`play_events` on every 20 s auto-refresh (meta row counters are initialized once and maintained incrementally by sync/delete/reset); friend sessions use a single `json_each(?)` parameter instead of chunked `IN (?,?,…)` placeholders and are cached 20 s (Cache API + isolate memory); `POST /sync/playtime` stores a canonical payload signature and skips the `playtime_state` scan/writes when nothing changed (the exact cause of the 2026-12-19 rows-written exhaustion, alongside the 1.5.3 play-event guard and batched usage); the request meter samples 1 in 10 requests with weight +10 to stop per-isolate D1 writes. Local SQLite-backed Worker test 19/19; production health 1.5.7. D1 free daily reads/writes reset at 00:00 UTC (19:00 Peru) or immediately with Workers Paid.

- **Steam Achievement Sets — every Steam group shown separately (`apps/api/src/index.ts`):** game detail now keeps every non-zero group returned by Steam as its own tab instead of merging groups whose `dlcappid` is 0 into the base game. Hollow Knight: Silksong now shows **Todos 56 / Juego base 52 / Mar del Pesar 4** (Steam returns "Sea of Sorrow" as group 1 with `dlcappid: 0`), and Halls of Torment shows **Todos 666 / Juego base 500 / El cenagal 74 (DLC) / El archivo perdido 66 (DLC) / Bardobaridad 26** (extra set without the DLC badge). Base group 0 stays first, DLC groups keep Steam order, non-DLC extra sets follow and only groups with `dlcappid > 0` show the DLC badge; empty-base games (Call of Duty: 13 DLC tabs) and flat games (Balatro: 31, no tabs) are unchanged. No schema or Worker change needed: already-stored groups are used. Verified with `round2-ui-test.mjs` 25/25 and API checks on the three real games.

## [1.1.0] - 2026-12-20

Second stable release: Steam Achievement Sets grouped by base game and DLCs on game details, new sorting options in Mis juegos, a searchable friend picker in Retos, a simpler collection without the private review field, and creator-dashboard improvements already live on the Worker.

### Added

- **Game detail — achievements separated into base game and DLC groups (`GameDetail.tsx`, `sync.ts`, `steam.ts`, `db.ts`, schema v3):** uses Steam's official `IPlayerService/GetGameAchievements` Web API (Achievement Sets) to store group metadata (`achievement_groups`, `achievement_groups_i18n`, `achievements_catalog.group_id/archived`) and show tabs inside the achievements panel: **All**, **Base game**, and each DLC set with its own name, count and progress. Non-DLC Steam sets are merged into Base game; games without sets keep the previous flat list unchanged. On a set game the panel opens on **Base game** and switching tabs resets the expanded list; games whose base set is empty omit the Base tab. `ensureAchCatalog` now syncs English catalog + groups + global % in one call (with legacy schema fallback) and removes stale catalog rows; `ensureAchGroups` lazily syncs structure/localized names per game/language; the existing Worker 1.5.6 already allows the `/IPlayerService/` proxy path, so no Worker deploy is needed. Schema v3 is additive and creates an automatic pre-migration backup. New locale keys in all 5 languages.

- **Mis juegos — sort by Steam reviews and by personal rating (`Games.tsx`, `/api/games/reviews`, `steam.ts`):** two new sorting criteria in the Mis juegos sort dropdown: **Steam reviews: best first / worst first** (official StoreBrowse review score 1–9 — Abrumadoramente negativas … Abrumadoramente positivas — tie-broken by positive %, games without data last) and **My rating: highest first / lowest first** (personal 1–10 rating, unrated games last). When sorting by Steam reviews, cards show a compact `★ %` review badge with label/count tooltip, and a loading/error hint with retry is shown while the library summaries load. The new `GET /api/games/reviews` endpoint batches missing appids in parallel groups of 50, caches each summary under `steamreviews:<appid>` for 7 days (shared with the game detail page) and includes external entries with a linked `steamAppid`. New locale keys in all 5 languages.

- **Creator dashboard — linked Steam accounts (`/admin`, Worker 1.5.5, deployed):** new **Cuentas vinculadas** section (sidebar item + count badge) listing every Steam account linked to Güire Cloud, newest first: SteamID64 linked to its Steam profile, link date, last activity and whether the account has an active session/token. Included in the dashboard 20 s auto-refresh; reads only `users`, `tokens` and `presence`. Worker-only change (no app update needed for users).

### Changed

- **Private collection review removed (`EntryEditor.tsx`, `NotesRush.tsx`, `Games.tsx`):** the private "Reseña" field in the collection editor and Rush de notas, and its snippet on Mis juegos cards, are gone. The only review is now the public friends' review on the game detail page ("Reseñas de amigos", 1–10 + up to 1200 characters). Rush now queues games without a rating and saves rating + completion date only; legacy private review values remain in SQLite/export/import for compatibility but are no longer shown or edited. Unused locale keys `collection.reviewLabel` / `collection.reviewPlaceholder` removed and collection/Rush copy updated in all 5 languages.

- **Creator dashboard — linked accounts names + search (`/admin`, Worker 1.5.6, deployed):** the linked accounts table now shows the Steam persona name and avatar for each account (resolved server-side via the cached `getSteamProfiles` → `GetPlayerSummaries`; falls back to "Steam user" + initials), and includes a search box filtering by name or SteamID (case/accent-insensitive) with a "Mostrando X de Y" counter, clear button and empty-results state. `/admin` CSP updated to allow Steam avatar hosts.
- **Retos — friend picker (`ChallengeModal.tsx`):** the "Reta a un amigo" friend selector is now a searchable combobox. Friends are sorted alphabetically (locale-aware, case/accent-insensitive), a search box filters by name as you type, only the first 40 matches are rendered at a time (with a "Showing X of Y" hint; Enter picks the first match), each row shows the friend's avatar, and the list is only mounted while the dropdown is open. Escape closes the dropdown before the modal and clicking outside closes it. New locale keys in all 5 languages.

## [1.0.0] - 2026-12-19

Official launch release.

### Changed

- **Demo account removed:** login page no longer shows "Enter demo account", Settings no longer offers "Try demo account", and the API no longer exposes `POST /api/auth/demo` (the app is Steam-only from 1.0.0).
- **Game detail pages:** removed the "YOUR COLLECTION / Personal note" (`personal-panel`) section from Steam and external detail pages; owned Steam games no longer show "Add to my collection". Collection entries stay editable from the notebook button in **Mis juegos** and the hero action on external games.
- **Back navigation:** the detail breadcrumb label changed from "My games" to **Back / Volver** and now returns to the previous history entry (Home friends' sessions, Logros, etc.) with `/juegos` as fallback.
- **Collection editor simplified (EntryEditor / Rush):** removed the game **status** field (and the status filter in Mis juegos, plus status pills on cards), removed the **personal notes** field from the editor and Rush, and marked "Finished (month & year)" as optional alongside the optional day. Legacy status/notes values stay in SQLite for compatibility but are no longer shown or edited; API requests omit those fields so existing values are preserved.
- **Collection wording:** catalog cards for owned Steam games now say "Add to My games" instead of "Add note", the external detail hero says "Edit in My games", and the delete confirmation no longer mentions personal notes.
- **Rush de notas rating slider:** the 1–10 slider is always rendered and draggable (neutral muted state at 5 until dragged; optional rating preserved, "Sin puntuación" clears it) instead of hiding behind a "Puntuar" button.
- **Sidebar user chip:** avatar, name and Steam age are centered inside the chip with balanced padding and a 10 px radius.
- **README:** rewritten for launch — current features and real-account screenshots only; older "What's new" sections live in this changelog and the release notes.
- **Güire Cloud Worker 1.5.4:** the creator dashboard (`/admin`) auto-refreshes every 20 s (paused while the tab is hidden, refreshed on focus/visibility, reports list rebuilt only when data changes, IGDB edits preserved) and shows the last update time + cadence; no app update required.
- **Güire Cloud Worker 1.5.3:** `handleSyncPlaytime` only upserts `play_events` rows that actually changed (unchanged events were rewritten on every light sync, exhausting D1's daily rows-written limit and causing HTTP 500); the usage counter flushes to D1 every 20 s or 50 requests. Token TTL, revoke and cap behavior from 1.5.2 unchanged.
- **Sharper share card (0.16.4):** 2× canvas (2400×1520) and logo drawn crisp without shadow; includes the 0.16.3 share card redesign.

## [0.16.4] - 2026-12-19

Sharper friends share card: 2× resolution and a crisp logo.

### Fixed

- **Share card resolution (`Friends.tsx`):** the canvas is now rendered at 2× (`SCALE = 2`, 2400×1520 px) with the same 1200×760 logical layout via `ctx.setTransform(2, 0, 0, 2, 0, 0)`, so text, numbers, avatars and artwork stay sharp on high-DPI displays, full-screen or zoomed.
- **Blurry logo:** the top-left logo is drawn with `imageSmoothingQuality = 'high'` and without the drop shadow (which softened its gold lines); the "Güire" and title text shadows were reduced.
- **Download:** `guire-comparison-<appid>.png` is now 2400×1520 (~3.4 MB).

## [0.16.3] - 2026-12-19

Friends share card redesign.

### Changed

- **Share card background (`Friends.tsx`):** full-bleed wide game artwork (Steam library hero, falling back to the header image — never the cover) drawn at `globalAlpha = 0.52` over a dark base with horizontal/vertical readability washes. The cover keeps its exact position, size, shadow, fade and rounded frame.
- **Share card cleanup:** removed the footer (logo, "güire", GitHub link and bottom kicker), the top-right "Comparativa de trofeos" pill, the "STEAM · date" line, and the old radial glow blobs and dotted texture. The brand is shown only once, at the top left; the trophy rows remain in each player panel.
- **Square geometry:** gold outer frame and subtle inner frame, player panels, accent top bars, dividers, progress bars and the VS badge are sharp 90° rectangles; only the cover keeps its radius 16. With a one-line title the panels align their bottom edge with the cover; two-line titles move them down 40 px.
- **Compare API (`index.ts`):** demo and real compare payloads now include `heroImage` from `games.hero_image` (client falls back to `steamHeroUrl(appid)` then `headerImage` for old cached payloads).

## [0.16.2] - 2026-12-19

Hotfix for stale saved-session reuse (wrong session duration, e.g. 26 min for a ~5 min Balatro session).

### Fixed

- **Saved session reuse (Rust tray thread, `lib.rs`):** `read_saved_session` now returns `(appid, startedAt, writtenAt)`. The saved start is reused only on the first tick after launch when the same game is already running and the file was written within 45 s; when startup sees no game running the saved session is discarded (`None => { saved_session = None; None }`). Prevents a stale `now-playing.json` from setting a new session's start in the past (which inflated Home "Jugando ahora", the widget timer and recent-session minutes).
- **Regression test:** `tray-saved-session-test.mjs` 3/3 (stale session discarded after idle startup; immediate restart with the same game keeps continuity; file older than 45 s never reused).
- **Data:** the affected Balatro session (id 11) was corrected to 5 minutes in the local DB and in D1 `social_sessions`/`presence`.

## [0.16.1] - 2026-12-19

Hotfix for the 0.16.0 game widget and background metadata refresh.

### Fixed

- **Lazy game widget deadlock (Rust):** creating the widget webview synchronously on the main thread (0.16.0) blocked the event loop. `sync_widget_window` now serializes work on a worker thread (`WIDGET_SYNC_LOCK`), creates the window only when `widget_wanted` (enabled + running + signed in + not hidden), positions/shows it, and hides/destroys it when not needed. Verified: idle app has only the main renderer; with a running game the /widget target loads and the window is visible & docked; toggling the widget off in Settings destroys the webview and toggling it back recreates it.
- **Existing-install metadata refresh (`sync.ts`):** `enrichGameDetails(appid, now)` helper shared by full sync and the new `queueStaleDetailRefresh(userId)` called from `lightSync`; refreshes up to 15 stale (`details_lang != 'english'`) games ordered by playtime every 5 minutes in the background, so legacy Spanish metadata rows migrate to English without a manual full sync.

## [0.16.0] - 2026-12-19

Audit release: Rush fixes, catalog covers, sleep tracking, data export/import, reliability, privacy and performance. Worker 1.5.2.

### Fixed

- **Rush de notas (`NotesRush.tsx`):** form now resets on every game change (`useEffect` keyed on `current` instead of the missing `current?.key`); rating starts empty and is optional ("Puntuar" enables the 1–10 slider, "Sin puntuación" clears it; notes-only saves store `rating = null`).
- **External catalog (`collection.ts`, `Bits.tsx`, `CatalogPanel.tsx`):** Steam results enriched with StoreBrowse assets (`storeBrowseSteamGame`, `storeBrowseGames`) and filtered to real games (Steam `type === 0`, excludes hardware/software/soundtracks); `Cover` deduplicates candidate URLs (identical `headerImage`/`steamHeaderUrl` stalled the fallback); source filter (All/IGDB/Steam), error banner on stale-data failures, persisted query.
- **Sleep tracking (`sessions.ts`):** the corrected `startedAt` from `now-playing.json` updates `desktop_sessions.started_at` for the open session, so recorded sessions, "playing now" minutes and cloud presence exclude sleep time.
- **Library correctness (`steam.ts`, `sync.ts`):** `getOwnedGames` distinguishes public empty libraries (`game_count: 0` → `[]`) from private/failed (`null`); free-only accounts no longer mark free games as paid (`resolvePaidIds` handles empty paid lists and cached/DB fallback); refunded/removed games are pruned (`pruneRemovedGames`) and personal notes kept as external entries; metadata fetched in English with `games.details_lang`.
- **Achievements by year (`index.ts`):** grouped with Lima offset (`'-5 hours'`) and `todayLima` for platinum years; `currentYear()` replaces the module-load `YEAR` constant.
- **Completion date precision (`db.ts`, `collection.ts`, `transfer.ts`, UI):** new `completed_month_only` column (migration backfills existing day-01 rows), accepts `YYYY-MM` as month-only, explicit day 1 now displays "1 feb. 2027"; JSON/CSV include `completedMonthOnly`.
- **Confirmations:** delete collection entry/note (`EntryEditor`), goal (`Goals`), published review (`GameDetail`, `ExternalDetail`) and cancel challenge (`Challenges`) now ask before deleting; `InviteModal` closes with Escape; goal partial updates accept missing months.
- **Localized sync errors** in Onboarding and Settings; `fmtRating(null)` returns "—".

### Added

- **Export / backup / import (`transfer.ts`, `/api/export`, `/api/import/preview`, `/api/import/apply`, `ImportModal.tsx`, Settings → 07 Tus datos):** CSV export (UTF-8 BOM), JSON backup (collection + goals + prefs), Backloggd-style CSV/JSON import with local preview, matching against Steam library/existing entries/catalog (bounded IGDB/Steam lookups), merge without duplicates and idempotent re-import.
- **API hardening:** cloud tokens expire after 180 days, max 20 per account, `/auth/revoke` on local sign-out (Worker 1.5.2 `handleAuthRevoke`), batched usage counter (`bumpUsage`/`flushUsage` with `ctx.waitUntil`), `tokens.expires_at` D1 migration and one-time cleanup of stale tokens.
- **Robustness (Rust/API):** pre-migration DB backups in `data/backups` (`SCHEMA_VERSION = 2`, `PRAGMA user_version`); sidecar auto-restart with window reload (`spawn_sidecar`, `handle_sidecar_terminated`, `BackendState::replace`); timestamped + rotated `backend.log`; `open_data_folder` command (Settings/Feedback buttons); cloud account deletion returns error if the cloud cannot be reached; account deletion purges personal `app_cache` rows.
- **Lazy game widget (Rust):** widget webview created only while needed (`WidgetBase`, `sync_widget_window`, `create_widget_window`) and destroyed when idle; Alt+A registered only while a game is running; tray menu/status localized in 5 languages from `ui-prefs.json`; "Open and sync" emits `guire-open-sync` and starts a sync.
- **Performance:** `/api/challenges/summary` reuses `liveCache` via `getLiveSnapshot`; live refresh window 10 s; Shell summary 30 s, Retos 10 s, Home duplicate summary call removed; catalog cache writes in a single transaction; unlinked IGDB status cached 10 min; review cache (`revcache:v1`, 60 s + stale fallback); lazy trading cards (`/api/games/:appid/cards`); throttled scroll persistence; `pruneAppCache()` at startup and daily; `igdbstatus:v1`.
- **UI:** personal status filter in Mis juegos; updater shows release notes (`update.body`); localized genres (`localizeGenre`); NSIS languages Spanish/English/PortugueseBR/French/German; locales at 936 keys × 5 languages.

## [0.15.2] - 2026-12-19

Rush de notas polish: review-style rating slider and Steam-only field cleanup.

### Added/Changed

- **Rush rating slider (`NotesRush.tsx`):** replaced the number input with the game-detail review slider (`.rating-row`/`.rating-big`/`.rating-control`/`.rating-scale`, range 1–10 step 0.1, golden `--pct` fill); defaults to 8.5 when there is no rating and prefills existing rating; saves rounded rating. CSS `.rush-rating-field` / `.rush-rating-row`; side meta no longer uppercases values.
- **Platform/hours only for external games:** `NotesRush.tsx` hides Plataforma and Horas jugadas for owned Steam library games (`!isExternal`) and omits them from the PUT body; external entries keep and save those fields. `EntryEditor.tsx` hides the same fields when `isOwned` (owned Steam notes; `showPlatformHours = !isOwned`), adjusts the grid (2 cols instead of 3), validates hours only when shown and omits platform/hours from the body for owned Steam so existing values are preserved.
- **Tests:** `goals-rush-ui-test.mjs` 15/15 (slider present, no platform/hours for Steam, save without platform/hours); `collection-ui-test.mjs` 22/22 (owned Steam editor hides platform/hours, saves rating/review/notes/completion date; external modal still shows platform/hours).
- **Docs/version:** app 0.15.2; Worker unchanged at 1.5.1. README/GUIA/MVP updated.

## [0.15.1] - 2026-12-19

Home loading/live performance and immediate update detection.

### Added/Changed

- **Shared live cache (stale-while-revalidate):** `/api/dashboard` and `/api/live` now share `liveCache` + `liveInflight` (`refreshLivePayload`). Dashboard reuses cached friend sessions for up to 30 s; `/api/live` returns the cached snapshot instantly and refreshes in the background when older than 5 s (in-flight requests deduped), instead of blocking every 4 s poll on a Worker request. Fallback empty payloads remain when offline/unlinked.
- **Güire Cloud 1.5.1:** removed `cf: { cacheTtl: 30, cacheEverything: true }` from the updater manifest fetch so newly published versions appear immediately in the Worker mirror; health 1.5.1; admin footer auto-updated.
- **Tests:** `smoke-09.mjs` 75/75 (0.15.1); goals API 15/15; goals/rush UI 15/15. Installed verification recorded in `docs/MVP.md`.

## [0.15.0] - 2026-12-19

Playtime attribution fix + sleep handling, **Rush de notas**, **Metas** with completion dates, and performance optimizations.

### Added/Changed

- **Playtime day fix:** `sync.ts` (`runSync` and `lightSync`) and Worker 1.5.0 `/sync/playtime` attribute positive deltas to the game's last-played day in Lima time (`lastPlayed` sent per game from `user_games.rtime_last_played`; Worker helper `limaDateFromTs`) instead of the sync/upload date; missing/future timestamps fall back to the provided date. Local event import uses max per `(appid, date)`, so the same day key avoids double counting. Rust tray thread imports `Instant`, tracks elapsed wall time and shifts `session_started` by `elapsed - 5` when elapsed > 20 s (PC sleep/hibernation) so sleep is not counted in active/recent sessions; local accounts are cached and refreshed every 6 ticks (~30 s).
- **Rush de notas:** third tab in Colección (`?tab=rush`, `NotesRush.tsx`), pending queue = Steam + external games where `entry` has no `review`, `notes` or `rating` (`hasPersonalNote`), inline form (status, rating, platform suggestions, hours, completion month/day, review, notes), progress bar/count, **Guardar y siguiente**, **Siguiente sin guardar**, `Ctrl+Enter`, done state, `onEntries` updates collection state; `steamGames` in `Games.tsx` now carries `source/sourceId/steamAppid/igdbId` so the rush can save them. Pending count shown as tab badge and "Quedan N sin nota".
- **Metas (`/metas`, `Goals.tsx`, `goals.ts`):** sidebar Principal item **Metas** (`Target` icon), `goals` table (`id, user_id, title, start_date, end_date, target_count, created_at, updated_at`), `GET/POST /api/goals`, `PUT/DELETE /api/goals/:id`. Goals use month ranges (`startMonth`/`endMonth` YYYY-MM → first/last day of month), target count 1–100000, auto progress from collection entries whose `completed_date` is within range, statuses `active`/`upcoming`/`done`/`missed`, games list with covers/dates/ratings linking to details, create/edit modal, delete, empty state, toast messages; local-only data.
- **Completion date:** migration `ALTER TABLE collection_entries ADD COLUMN completed_date TEXT` (+ index) after schema; `CollectionEntry.completedDate`; `upsertCollectionEntry` validates `YYYY-MM-DD` (1950–2100) and allows clearing with null; EntryEditor and NotesRush add **Terminado (mes y año)** (`type=month`) + **Día (opcional)** (day defaults to 1); detail personal panels (Steam + external) show a gold **Terminado {date}** tag (`fmtCompletedDate`: month/year when day = 1, day+month+year otherwise).
- **Performance:** SQLite `synchronous=NORMAL`, `cache_size=-8000`, `temp_store=MEMORY`; new indexes `idx_desktop_sessions_user(user_id, started_at DESC)`, `idx_user_ach_user_app(user_id, appid)`, `idx_goals_user(user_id)`, `idx_collection_user_completed(user_id, completed_date)`. `lightSync` caches paid game IDs in `app_cache paidids:v1:<steamid>` (2 h, refreshed by `runSync`) to skip the second Steam library call, caches `getLocalSteamContext` by file mtime/size (120 s), throttles price checks to 10 min, and `enqueueOwnedArt` only queues ≤48 outdated/missing-art games once per 5 min. Rust tray loop caches accounts (~30 s).
- **Worker 1.5.0:** `/sync/playtime` lastPlayed attribution; health 1.5.0; admin footer auto-updated. No D1 schema changes.
- **I18n:** 60 new keys per locale (goals, rush, completion date) → 870 keys per language, no duplicates.
- **Docs:** `docs/BACKLOGGD.md` adds the planned CSV/JSON importer design (no native Backloggd export yet); README/GUIA/MVP/cloudflare README updated.

### Tests

- `goals-api-test.mjs` 15/15 (CRUD, validation, auto-fill, status, clearing date); `goals-rush-ui-test.mjs` 15/15 (goal creation 30 games Jan–Jun 2027, completion date day/month via editor and month-only external tag, auto progress, done at 100%, superada, Rush tab + pending count + external no-note inclusion, skip, save & next, completion date joins goal, leave). Worker playtime harness 7/7 (yesterday attribution, fallback, no duplicate, future guard), Worker IGDB 17/17, reviews 13/13. Full regression/installed verification recorded in `docs/MVP.md`.

## [0.14.2] - 2026-12-19

External game details can now be opened and reviewed without adding the game to Mis juegos.

### Added/Changed

- **Catalog links + "Ver detalle y reseñas":** catalog cards in **Juegos externos** now link their cover and title to the detail page (owned Steam games link to `/juegos/<appid>`) and add a secondary `Ver detalle y reseñas` link below the add/edit button, so any game's detail can be opened before adding it.
- **External detail without collection entry (`ExternalDetail.tsx`):** when `inCollection` is false the page renders the dossier hero from catalog metadata (source + genres tags, IGDB score tag when available, title, summary, platforms/release year meta, source link), shows **Agregar a Mis juegos** / **Añadir a mi colección** actions and an empty no-comp rating placeholder, hides status/personal rating ring/hours, keeps the **Notas personal** add prompt and **Reseñas de amigos** fully visible and publishable. Saving the editor from the page updates the hero/ring/personal panel in place (`inCollection: true`); deleted entries return to Mis juegos. Owned Steam details redirect via `owned: true` / `redirectAppid`.
- **Local API resolution (`collection.ts`):** `resolveExternalGame` checks the local collection entry, redirects owned Steam appids, then resolves metadata from `appcache cataloggame:v1:<source>:<id>` (written by every `/api/catalog/search` run), IGDB by id via `getCloudIgdbGame` (linked users) or Steam `appdetails` (cached 24 h). `GET /api/collection/detail/:source/:sourceId` returns `{ entry, game, inCollection, owned, redirectAppid, reviewMode, reviewAppid, gameKey, reviews }`; `POST/DELETE .../reviews` resolve the game the same way and work without a collection entry (social review only; doesn't auto-add). Steam-appid external games share the `reviews` appid thread; others use `game_reviews` with `igdb:<id>`.
- **Güire Cloud 1.4.2:** `POST /igdb/search` accepts `{ id }` (`fields ...; where id = <id>; limit 1;`) with D1 cache key `game:<id>` (7 days); health 1.4.2; admin footer auto-updated. No D1 schema changes.
- **I18n/CSS:** new key `catalog.viewDetail` in 5 locales (locale keys now 810 each; `reviews.errNotFoundCollection` added in 0.14.1); catalog link/title/detail-link styles; no-comp placeholder reused for non-collection external detail.

### Tests

- `smoke-09.mjs` 75/75; web `tsc --noEmit` clean; shots 19 no console errors; regressions prefs 11/11, family 15/15, currency 9/9, hidden 20/20, zero 10/10; collection API 21/21; collection UI 21/21; external detail API 15/15; external detail UI 14/14; non-collection API 10/10; non-collection linked IGDB path 12/12; non-collection UI 12/12; responsive 20/20; Worker IGDB harness 17/17; Worker reviews harness 13/13.
- Real update 0.14.1 → 0.14.2 and installed verification recorded in `docs/MVP.md`.

## [0.14.1] - 2026-12-19

External games get the full game-detail template and social reviews shared with Steam friends.

### Added/Changed

- **External game detail (`/juegos/ext/:source/:sourceId`, `ExternalDetail.tsx`):** clicking an external card in **Mis juegos** opens a detail page mirroring the Steam dossier (crumbs, backdrop/cover hero, tags for source/status/rating/genres, title, summary, hours/platform/release year, personal rating ring, Editar nota / Ver en IGDB/Steam actions, Nota personal panel, Reseñas de amigos with composer + list). Steam-only blocks (Steam review summary, price, trading cards, challenge a friend, last played, achievements/plan) are omitted; external Steam games with `steamAppid` open the page directly, owned Steam entries are not routed here.
- **External cards in Mis juegos:** card body is now a link to the detail page; the notebook button opens the note editor. Meta line shows hours (`fmtPlaytime(hours)` or `—`) with no percentage bar; the personal line shows status + platform, then the review/notes snippet. `gp-platform` style added.
- **External detail API (`apps/api/src/index.ts`):** `GET /api/collection/detail/:source/:sourceId` returns the entry, review mode (`appid` when `steamAppid` exists, otherwise `gameKey` = `igdb:<id>`/`steam:<id>`) and reviews; `POST/DELETE .../reviews` validate rating 1–10/text ≤1200 chars, save to demo stores or Güire Cloud (`saveCloudReview` for appid, `saveCloudCatalogReview` for gameKey), and return updated reviews. Demo social data extended with `getDemoCatalogReviews` / `saveDemoCatalogReview` / `deleteDemoCatalogReview`; `decorateCloudReviews` supports both appid and gameKey rows. New key `reviews.errNotFoundCollection` in 5 locales.
- **Güire Cloud 1.4.1:** `/social/reviews` handles `gameKey` on GET/POST/DELETE (`cleanGameKey` `/^(igdb|steam):\d{1,10}$/`, asset URL allowlist for IGDB/Steam images), stores rows in new D1 table `game_reviews` (`game_key`, metadata, rating, text, author fields, timestamps; PK `steamid, game_key`; index `game_key, updated_at`), keeps legacy `reviews` appid flow intact, and `/sync/delete` deletes `game_reviews` too. Table added to `schema.sql` and created in production D1 (existing tables preserved).
- **Docs:** release notes, README, GUIA, MVP, cloudflare README updated for 0.14.1 / Worker 1.4.1.
- **Smoke test:** version expects 0.14.1 (still 75/75 assertions).

### Tests

- `smoke-09.mjs` 75/75; web `tsc --noEmit` clean; shots 19 with 0 console errors; API regressions prefs 11/11, family 15/15, currency 9/9, hidden 20/20, zero 10/10; collection API 21/21; collection UI 21/21; external detail API 15/15; external detail UI 14/14; responsive 20/20; linked external detail cloud path 10/10; Worker IGDB harness 16/16; Worker reviews harness 13/13; admin IGDB UI 7/7.
- Real update 0.14.0 → 0.14.1 and installed verification recorded in `docs/MVP.md`.

## [0.14.0] - 2026-12-19

Big collection update: **Mis juegos** becomes a personal cross-platform repertoire and **Juegos externos** adds a global IGDB + Steam catalog with notes, reviews and tracking.

### Added/Changed

- **Collection tabs:** `/juegos` now has **Mis juegos** (Steam library + added external games) and **Juegos externos** (global catalog search), backed by `GET /api/collection`, `PUT/DELETE /api/collection/:source/:sourceId`, `POST /api/collection` and `GET /api/catalog/search`.
- **Personal collection (`collection_entries`):** local SQLite table storing status (`played`, `playing`, `completed`, `backlog`, `wishlist`, `dropped`), 1–10 rating, platform, hours, review, private notes, source (`steam` / `igdb`), art/metadata and timestamps. Owned Steam games (`external = 0`) attach notes to the library game; other games (`external = 1`) form the external repertoire. IGDB results with a `steamAppid` owned on Steam merge into the Steam entry. Inputs are validated/sanitized (rating/hours/status, allowed image/source hosts, length caps).
- **Steam games get personal notes:** notebook button on every card in **Mis juegos** and a **Nota personal** panel on the game detail page (`/api/games/:appid` returns `collectionEntry`; `/api/games` returns `entry` per game).
- **Global catalog UI:** debounced search with popular results on empty query (IGDB popular + Steam top sellers), source badges (IGDB / Steam), owned/in-collection states, "Agregar a Mis juegos" / "Añadir nota" / "Editar en Mis juegos", responsive 5→4→3→2→1 column grid, IGDB attribution (`Datos de juegos: IGDB.com · Steam`) and clear notices when IGDB is not configured/linked or one source fails. Catalog results are deduplicated by Steam appid (IGDB result wins).
- **Entry editor modal:** cover + metadata, status select, rating, platform suggestions, hours, review, private notes, save/delete, validation, Escape/overlay close, mobile layout. New i18n keys in es/en/pt/fr/de (one extra key `collection.openSource`).
- **Güire Cloud 1.4.0:** `GET /igdb/status`, `POST /igdb/search` (Bearer token, 90 req/min per IP, 4 req/s IGDB throttle, Twitch OAuth token cache in `meta`, D1 `igdb_cache` with 12 h search / 6 h popular TTL), `GET/POST /admin/api/igdb` (Twitch credential validation, secret kept in D1, optional `IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET` Worker secrets). Creator panel adds **Catálogo IGDB** section and nav item with connection status/help/steps. `igdb_cache` table added to `schema.sql` and created in production D1.
- **CSP:** local API allows IGDB images (`https://images.igdb.com`).
- **Backloggd:** research only; no scraper bundled (Terms of Service "access through the interface we provide" and robots.txt disallow user game/log/API paths). Documented in `docs/BACKLOGGD.md`.
- **Docs:** release notes, README, GUIA, MVP, THIRD_PARTY_NOTICES, cloudflare README and `.dev.vars.example` updated. 808 locale keys per language (+76 keys per locale over 0.13.3).
- **Smoke test:** expects 0.14.0 and adds a 75th assertion: **Collection: External games tab opens the global catalog search**.

### Tests

- `smoke-09.mjs` 75/75; web `tsc --noEmit` clean; collection API 21/21; collection UI 21/21; linked IGDB path 10/10; responsive 20/20; Worker IGDB harness 16/16; admin IGDB UI 7/7; `shots.mjs` 19 with 0 console errors.
- Installed update 0.13.3 → 0.14.0 and final relaunch recorded in `docs/MVP.md`.

## [0.13.3] - 2026-12-19

- **Home focus card squared:** `.home-recent .last-played-card` now uses `border-radius: 0` (the Jugando ahora / Último jugado card has sharp corners instead of rounded borders). Size, alignment and live playing/closed switching are unchanged.
- Tests: `smoke-09.mjs` 74/74; web `tsc --noEmit` clean; computed `border-radius: 0px` on the installed app; real update 0.13.2 → 0.13.3.

## [0.13.2] - 2026-12-19

Home focus card matching Most played and live playing/closed states; top-bar playing chip removed.

### Added/Changed

- **Focus card matches Most played:** `.home-recent` uses the same column proportions and 28 px gap as `.home-hero`, so `.last-played-card` has the same width as `.hero-game` (562.4 px at 1440, 444 px at 1200, 752 px at 1920); both cards are 236 px high. Recent sessions panel is 236 px tall with compact 3-row layout (`recentSessions.slice(0, 3)`).
- **Jugando ahora:** Home tracks the running game from Shell's `/api/local/now-playing` polling (`guire:game-state` now carries `{ playing, game }`; poll every 4 s) and from active backend sessions. While playing, the focus card shows kicker **Jugando ahora** with green live dot, the game's art, total hours and `Sesión actual: X min` (`home.currentSession` key in 5 locales); when the game closes it flips back to **Último jugado** with `última vez…`. Instant live poll on state change; no reload.
- **Top bar:** removed `.tb-now` rendering from Shell and the `nowPlaying` state; Shell still polls `/api/local/now-playing` only to dispatch state changes.
- **Sidebar:** **Invitar amigos** moved out of the Main navigation to the bottom of the sidebar, directly above Actualizaciones (`side-invite-wrap` between `side-spacer` and `SidebarUpdate`), keeping its icon button styling and modal.
- **Backend:** `getRecentSessions()` returns `playtimeHours` (join `user_games` in real sessions; demo uses `playtime_forever`).
- **Smoke test:** replaced the old top-bar “Jugando” assertion with: no `.tb-now` chip and focus card shows **Jugando ahora** while a mocked Steam game runs.
- **Docs:** release notes, README, GUIA, MVP updated for 0.13.2. 732 locale keys per language.

### Tests

- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; web `tsc --noEmit` clean.
- Layout: 1440 → most/last 562.4×236; 1200 → 444×236; 1920 → 752×236; Recent sessions 236 px with 3 rows; no horizontal overflow. Simulated playing: `JUGANDO AHORA`, `Sesión actual: 1 min`, green live dot; stopped: `ÚLTIMO JUGADO`, `última vez hace 1 h`; no `.tb-now`.
- Real update 0.13.x → 0.13.2 and installed verification recorded in `docs/MVP.md`.

## [0.13.1] - 2026-12-19

Live updates, challenge covers + trophy popup, friend-session covers, and collapsed games by year. Güire Cloud 1.3.2.

### Added

- **Live snapshot + polling:** Worker `GET /social/live` returns friends' sessions + challenge unread counts in one request; local `GET /api/live` enriches and caches it for 2.5 s; Home polls `/api/live` every 4 s while visible and dispatches `guire:challenges-data` so Shell badges/toast update; Challenges polls `GET /api/challenges?lang=` every 4 s while visible and still marks incoming items seen; Shell summary poll reduced to 10 s. `Cover` now shows its initials plate when every image candidate fails instead of repeating the last broken `<img>`.
- **Challenge covers + trophy metadata:** D1 `challenges` adds `game_cover`, `game_header`, `game_icon`, `target_description`, `target_global_percent`; Worker stores/returns them; `ChallengeModal` sends selected achievement description/global percent and game art; local `enrichChallenges()` resolves local/StoreBrowse art (`resolveGameArt`, 7-day `gameart:<appid>` cache) and catalog/Steam schema + global percentages (`chaltarget:*` cache) for older challenges and games not in the library; `/api/challenges?lang=` returns cover/header/icon, target description/global percent and `viewerUnlocked`.
- **Trophy popup:** challenge target row is a button (target icon thumbnail + name + chevron); `TrophyModal` shows icon/platinum medal, name, game with cover, description, global rarity (hidden when unavailable), type, "You already have it" tag when unlocked, and a Steam guide link. 11 new locale keys × 5 languages (731 per locale).
- **Friend session art:** `enrichFriendSessions()` resolves StoreBrowse covers for friend sessions outside the library (e.g. Scritchy Scratchy); Home passes art props to `Cover`.

### Changed/Fixed

- **Achievements by year:** games inside an expanded year start collapsed (`openGames` state keyed by year:appid); clicking a game header/chevron toggles only that game; switching years resets collapsed; separate arrow link still opens game detail.
- **Demo data:** sample outgoing challenges include target descriptions/global percentages; demo create stores art/target metadata.
- **Docs:** release notes, README, GUIA, MVP, cloudflare README/schema updated for Cloud 1.3.2.

### Tests

- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden 20/20; zero baseline 10/10; web `tsc --noEmit` clean; Worker `node --check` + `/health` 1.3.2.
- UI: Achievements 2026 collapsed (57 games, 0 open), one game open (1 list, 36 ach), two open, close first leaves 1, switching year resets 0; demo challenge covers 300×450 loaded for 3 cards; trophy popups for platinum and achievement; live reply appeared without reload in ~4.6 s; Home 6 friend covers loaded and `/api/live` polled.
- Real cloud: *Resident Evil Requiem* incoming challenge enriched with StoreBrowse cover, description “Lanza un arma que se le haya caído a un enemigo.” and rarity 86.9%; *CONTROL Resonant* outgoing cover + rarity 79.5%; live `/api/live` with real friends' active sessions and covers.
- Installed verification of these 0.13.1 changes was performed together with 0.13.2 (real update 0.13.0 → 0.13.2): see `docs/MVP.md`.

## [0.13.0] - 2026-12-19

Social layer, Steam Trading Cards section, redesigned comparison card and fixes for sessions and back navigation.

### Added

- **Friends' reviews (cloud):** `reviews` table + Worker `/social/reviews` (`GET` friends + self, `POST` upsert, `DELETE` own); local `GET /api/games/:appid?lang=` includes a `reviews` payload and `POST`/`DELETE /api/games/:appid/reviews`; GameDetail shows friends' reviews with avatar, 1–10 rating with one decimal and text, a 1–10 slider (step 0.1), save/update/delete, average summary, and demo sample reviews.
- **Challenges (cloud):** `challenges` and `challenge_replies` tables + Worker `/social/challenges*` endpoints; local `/api/challenges*` endpoints; new `/retos` (Challenges) page, `ChallengeModal` on GameDetail (trophy or platinum, friend picker, optional message), notifications (sidebar + top bar bell badges, Home banner, toast), reply modal with client-side compressed screenshot (JPEG max ~1 MB) and screenshot serving endpoint; demo fallback dataset with sample challenge and reply.
- **Friends' sessions (cloud presence):** `presence` and `social_sessions` tables + Worker `/social/presence` and `/social/friends-sessions`; local session tracker mirrors active/ended sessions to the Worker (serialized per user, 25 s heartbeat, 150 s staleness window); Home shows friends playing now and recent sessions via `dashboard.friendSessions`, with demo samples.
- **Steam Trading Cards section:** `getTradingCards()` parses the signed-in user's Steam badge page (owned/unowned class, card name, image, position) with 6 h cache per user/app/language; GameDetail shows cards below plan/achievements with progress bar, owned/missing styling, real images and fallback tiles; demo gets synthetic card sets.
- **Worker version 1.3.0:** social endpoints with Bearer token auth, server-side Steam friendship verification, account-deletion cleanup, screenshot MIME sniffing; D1 tables added to `cloudflare/schema.sql` and production D1.

### Changed/Fixed

- **Friends comparison:** removed the share-card game selector; each game row has a small share/compare icon button that opens the card; comparison sheet header/columns refined (no overlapping labels on any language/length); share card canvas redesigned (cover, avatars, player panels, VS medallion, double frame, glows, branded footer) and uses loaded app fonts.
- **Recent sessions refresh:** session ticker runs every 2.5 s and is also triggered by `/api/dashboard`; Shell polls now-playing every 8 s and dispatches `guire:game-state` on change; Home reloads sessions immediately on that event (plus a 2.5 s follow-up).
- **Back from detail:** Games library persists scroll in `scrollRef` + sessionStorage on card click and restores it for up to 2.2 s while layout settles, cancelling on user interaction; fixed 0.12.0 regression where the old 120 ms restore could land at the top.
- **Design refinements** and 720 locale keys per language (138 new keys × 5 languages: cards, reviews, challenges, friend sessions, cancel).

### Tests

- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; web typecheck clean; Worker `node --check` + live `/health` 1.3.0.
- UI social flow (demo): Home friends sessions 2 active / 4 recent + challenge banner/badges/toast; detail cards 8 (3 owned / 5 missing); review save 8.7 + update; challenge modal platinum/trophy; challenges page reply with generated screenshot → completed + screenshot; compare 0 selects / 22 per-row buttons; share card canvas 1200×760 and PNG download.
- Real cloud (production D1/Worker): review save/detail/delete; outgoing challenge create/list/delete; incoming challenge (D1 test row) seen + screenshot reply + completed + screenshot proxy; friends' sessions active/recent with Nilbanas test rows; local session tracker pushed presence active → ended social session (test rows cleaned afterward).
- Responsive: 390×844 and 1920×1080 no horizontal overflow on Home, detail, Challenges; 1920 fullscreen cards/reviews visual review.
- Real installed app update 0.12.0 → 0.13.0 and data preserved (see `docs/MVP.md` verification row).

## [0.12.0] - 2026-12-19

Big feedback batch: expandable achievement years, fairer completion, minutes formatting, sessions, share cards, invite dialog, friend refresh, localized trophies, ratings and more.

### Added

- **Achievements by year detail:** `GET /api/achievements/year/:year` returns games (unlocked achievements + tracked minutes) and every achievement with icon/date; the Achievements timeline now has expandable year rows.
- **Home – last played and recent sessions:** dashboard returns `lastPlayed` and `recentSessions`; `sessions.ts` tracks local desktop sessions from `now-playing.json` into `desktop_sessions`; Home shows a Last played card and a Recent sessions panel (demo gets sample sessions).
- **Share comparison card:** Friends comparison has a game picker and a canvas-rendered PNG card with hours, trophies and completion bars, downloadable as `guire-comparison-<appid>.png`.
- **Invite friends:** sidebar entry and `InviteModal` with copy/download-link and WhatsApp/Telegram/X share actions.
- **Steam rating & trading cards:** game detail shows Steam review summary via StoreBrowse `include_reviews` (`getAppReviewSummary`, cached 7 days) and a Steam Trading Cards link when the game has that category.
- **Localized achievements:** `achievements_i18n` table + `ensureAchLocale(appid, lang)` fetch schema names/descriptions per UI language on demand; `/api/games/:appid?lang=xx` and year detail use them.
- **Friends refresh:** `refreshFriends()` reloads Steam friends; `/api/friends` auto-refreshes when the list is empty or older than 15 minutes, plus `?fresh=1` and a Refresh button.

### Changed/Fixed

- **Average completion:** only games with `playtime_forever >= 30` minutes count toward the KPI average (added `averageGames`); yearly average remains based on years with unlocks.
- **Minutes below 1 h:** new `fmtPlaytime()` shows `42 min` instead of `0.7 h` across Home, library, detail, friends and share cards.
- **Back navigation:** library UI state (search/filter/sort/scroll) persists in `sessionStorage` and is restored when returning from a game.
- **Widget low resolution:** tray loop re-docks the visible widget every 5 s into the current work area.
- **Fullscreen:** `.page` max-width 1600 px; responsive Home grids at wide sizes.
- **Invite locale keys + new detail/home/friends/rating keys** added to all 5 locales (582 keys per locale).

### Tests

- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden 20/20; zero baseline 10/10.
- UI checks: Home 1200×740 and 1920×1080 no overflow; year expansion 57 demo games / 264 achievements; share card canvas ready; invite dialog; back scroll 500 → 500; Steam rating Hades `9 / 97% / 289240`; real update **0.11.14 → 0.12.0** kept Spanish/data.

### Not included

- Achievement partial progress (not exposed by Steam Web API), cloud reviews, challenges/notifications/screenshot replies, friends' sessions. Death counter and points excluded by request.

## [0.11.14] - 2026-12-18

Fix: widget could stay visible outside a game with a wrong app name because of a stale Steam registry flag.

### Fixed

- **Running-game detection:** `running_game()` in `lib.rs` and `getRunningGame()` in `localsteam.ts` now read `HKCU\Software\Valve\Steam\RunningAppID` first; `0` means no game. Scanning `Apps\<id>\Running` only happens as a fallback when `RunningAppID` is missing, and accepts an app only when a manifest or registry name exists, ignoring stale flags such as `1973170`.
- **Name resolution:** both `game_name()` and `getGameName()` fall back to the Steam registry `Apps\<id>\Name` value before using the generic `App <id>` label.

### Tests

- Registry simulation (stale `Apps\1973170\Running=1`, `RunningAppID=0`): `getRunningGame()` → `null`; `RunningAppID=1145360` → `{ appid: 1145360, name: "Hades" }`; registry restored after the test.
- Installed 0.11.14 same simulation: widget hidden/`now-playing.json` game `null` with stale flag; visible with Hades when `RunningAppID=1145360`; hidden again at `0`. `smoke-09.mjs` 74/74; `shots.mjs` 19; `npm audit` 0; real update **0.11.13 → 0.11.14** kept Spanish/data.

## [0.11.13] - 2026-12-18

Updated logo artwork and circular Windows icon.

### Changed

- **In-app logo:** `apps/web/public/logo-mark.png` regenerated from the higher-resolution artwork with dark outlines (gold circle, figures, white stars, transparent background); same sizes as 0.11.12.
- **Windows icon/favicon:** desktop icons regenerated with `tauri icon` from a circular crop of the full-color logo (burgundy background and all artwork inside a round icon with transparent corners); `apps/web/public/favicon.png` synced to the 128 px icon.

### Tests

- Updated screenshots reviewed; Windows icon extracted from the installed `guire.exe` is circular; `smoke-09.mjs` 74/74; `shots.mjs` 19; `npm audit` 0. Real update **0.11.12 → 0.11.13** kept Spanish and data.

## [0.11.12] - 2026-12-18

Design refinements: larger logo and wordmark across the app.

### Changed

- **Logo/text sizing:** `.side-logo .logo-mark` 25 → **36 px**, `.side-logo .logo-word` 20 → **27 px**, `.side-logo .logo` gap 9 → 11 px; `.login-brand .logo-mark` 27 → **36 px**, `.login-brand .logo-word` 22 → **27 px**, gap 10 → 12 px. `Logo` default wordmark ratio 0.6 → 0.75; Onboarding uses `size={36}`, Settings footer uses `size={34}`, Shell and Login pass 36.

### Tests

- Screenshots at 1200×740 reviewed for layout balance; `smoke-09.mjs` 74/74; `shots.mjs` 19 screenshots; real update **0.11.11 → 0.11.12** kept Spanish and data.

## [0.11.11] - 2026-12-18

New brand logo: transparent emblem inside the app and complete icon for Windows.

### Changed

- **In-app logo:** `Logo` in `components/Bits.tsx` now renders `/logo-mark.png` (transparent PNG with the gold broken circle, the two figures, and the white stars; no red background) instead of the old inline SVG "G" mark. `styles-095.css` adds `object-fit: contain` and `user-select: none` to `.logo-mark`. Used in login, sidebar, onboarding, and Settings footer.
- **Windows icons:** `apps/desktop/src-tauri/icons/` regenerated with `tauri icon` from the proposed artwork: full burgundy rounded-square icon with gold circle/figures/stars in `icon.ico`, `icon.icns`, `icon.png`, `32x32`, `64x64`, `128x128`, `128x128@2x`, `Square*Logo.png`, and `StoreLogo.png`.
- **Web favicon:** `apps/web/public/favicon.png` (full icon) replaces `favicon.svg`; `index.html` links to the PNG.

### Tests

- Preview and installed app: `/logo-mark.png` served with transparency, rendered via `<img class="logo-mark">` in login and sidebar; Windows icon files contain the full logo. `smoke-09.mjs` 74/74; `shots.mjs` 19 screenshots; `npm audit` 0. Real update **0.11.10 → 0.11.11** kept Spanish and data.

## [0.11.10] - 2026-12-18

Widget shortcut changed from Alt+Z to Alt+A to avoid conflicts with NVIDIA's overlay.

### Changed

- **Hotkey Alt+Z → Alt+A:** in `apps/desktop/src-tauri/src/lib.rs`, `RegisterHotKey` now uses `VK_A = 0x41` instead of `VK_Z = 0x5A`; the low-level hook checks `vkCode == 0x41` and uses `HOTKEY_A_DOWN`. Alt+Z is no longer registered or consumed.
- **UI and locales:** the Settings → Game widget badge shows **Alt+A**; `widget.hint` and `widget.hideHint` updated in all 5 languages (`Alt+A to hide`, `Alt+A para ocultar`, `Alt+A para ocultar`, `Alt+A pour masquer`, `Alt+A zum Ausblenden`).

### Tests

- Installed 0.11.10 with forced running game (signed-in account): widget visible; Alt+A toggles hidden ↔ visible; Alt+Z leaves visibility unchanged; DOM hint `Alt+A para ocultar`; Settings badge `Alt+A`; widget rect `L=1501 T=833 R=1696 B=902` inside `1707×912`; update from 0.11.9 → 0.11.10 kept Spanish and data; final normal relaunch v0.11.10 with 9222 closed.
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; 537 locale keys aligned; `shots.mjs` 19 screenshots; `npm audit` 0.

## [0.11.9] - 2026-12-18

Steam sign-in fix (account selection on the login screen) and small design refinements on the login screen.

### Fixed

- **Steam sign-in blocked by the main-window navigation guard:** `on_navigation(local_navigation_allowed)` only allowed `127.0.0.1`/`localhost`, so `/api/auth/steam`'s redirect to `https://steamcommunity.com/openid/login` was rejected and clicking any local account or "Sign in with Steam" kept the app on `/login`. Added `main_navigation_allowed()` in `apps/desktop/src-tauri/src/lib.rs`, which allows local navigation plus HTTPS `steamcommunity.com`, `*.steamcommunity.com`, `steampowered.com`, and `*.steampowered.com`; the main window uses it while the widget window keeps `local_navigation_allowed`.
- **Game widget no longer appears before sign-in:** added `logged_in: AtomicBool` to `WidgetRuntime`, included in `apply_widget_visibility()`, `toggle_widget_with_hotkey()`, and the low-level hook. New Tauri command `set_widget_logged_in` (managed via `WidgetState`, declared in `build.rs`/`capabilities/default.json` as `allow-set-widget-logged-in`) lets `store.tsx`'s `refreshMe()` call `syncWidgetAuth(true/false)`; the widget stays hidden on the login screen and hides on sign-out, and Alt+Z is passed through while logged out.
- **Login screen design:** small visual design refinements on the sign-in screen.

### Tests

- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; 537 locale keys aligned; `shots.mjs` 19 screenshots; `npm audit` 0.
- Installed 0.11.8 → 0.11.9: automatic check detected 0.11.9 while running and displayed **Actualización disponible** in the sidebar and Settings; clicking it downloaded and installed 0.11.9 keeping Spanish and data. Login screen on 0.11.9: clicking a local Steam account navigates to `https://steamcommunity.com/openid/login?...`; with a forced running game the widget shows while signed in and hides after sign-out on the login screen.

## [0.11.8] - 2026-12-18

Automatic update checks every 5 minutes with an "Update available" prompt.

### Added

- **Background update polling:** `UpdateProvider` now runs a silent check 4 seconds after launch (`UPDATE_CHECK_INITIAL_DELAY_MS = 4000`), every 5 minutes (`UPDATE_CHECK_INTERVAL_MS = 300000`), and when the page becomes visible again. `autoCheck()` shares `checkWithRetry()` (3 retries), closes unused update handles, and never displays errors or interrupts manual flows (`busyRef`/`autoBusyRef`).
- **Persistent `update-available` phase:** `apps/web/src/update-logic.ts` adds the `update-available` phase. `resolveAutoCheckState()` leaves `checking`, `available`, `downloading`, and `restarting` untouched; switches idle/up-to-date/error to `update-available` with the remote version when a newer release exists; and switches to `up-to-date` with the installed version when there is none. Unlike the transient `available` phase, `update-available` is not `busy`, so the button stays clickable to start the normal download/install flow.
- **Localized prompt:** new keys `update.availableReady` (**Actualización disponible** / **Update available** / **Atualização disponível** / **Mise à jour disponible** / **Update verfügbar**) and `update.statusAvailableReady` (**Actualización disponible (v{version}). Pulsa para descargar e instalar.**, etc.); 538 keys per locale. Gold highlight styles for `.phase-update-available` in the sidebar and Settings panel.

### Tests

- `update-logic` unit tests: 18 assertions covering interval/delay constants, background state transitions, non-interruption of manual flows, and label/status mapping.
- Installed 0.11.8 (real update 0.11.7 → 0.11.8): automatic check updates the sidebar to **Al día** with no click (~4 s); when 0.11.9 was published while 0.11.8 was open, the background check detected it and produced **Actualización disponible** in the sidebar and **Actualización disponible (v0.11.9). Pulsa para descargar e instalar.** in Settings (`phase-update-available`, button enabled, 0 console errors); clicking it installed 0.11.9.
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `npm audit` 0.
- Real update **0.11.7 → 0.11.8** from the installed app, keeping Spanish preference and data.

## [0.11.7] - 2026-12-18

Small visual design refinements in Settings.

### Changed

- **Design polish:** minor visual cleanup in the Settings panel headers. No functional changes; the interface, language selector, and all five languages work exactly as before.

### Tests

- `smoke-09.mjs` 74/74 (including the five-language selector test); `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `shots.mjs` 19 screenshots regenerated; `npm audit` 0.
- Real update **0.11.6 → 0.11.7** from the installed app, keeping Spanish preference and data.

## [0.11.6] - 2026-12-18

Reliable updates: automatic retries, a Cloudflare mirror for the updater manifest and installer, and clear localized error messages.

### Fixed

- **Updater network failures and raw error text:** `check()` failed with `error sending request for url (https://github.com/ChiguireDigital/guire/releases/latest/download/latest.json)` when GitHub was transiently unreachable, and the UI printed that raw reqwest error because `friendlyUpdateError` did not match "error sending request". `apps/web/src/update.tsx` now retries the check 3 times (15 s timeout, 900/2200 ms backoff) and the download 3 times (800/2000 ms backoff, resetting progress); `apps/web/src/update-errors.ts` classifies errors (signature → `update.errSignature`, network/reqwest/JSON/timeout/TLS failures → `update.errNetwork`, unknown → `update.errRetry`) and never shows raw errors; the raw failure is logged with `console.warn('[update] failed', e)`.
- **Updater mirror (Worker 1.2.3):** new `GET /updates/latest.json` fetches the latest GitHub manifest, validates it, rewrites the installer URL to the Worker, and caches the manifest in D1 `config['updater_manifest']`; if GitHub fails it serves the cached manifest with `x-guire-update-source: cache`. New `GET /updates/download/<version>` streams `Guire_<version>_x64-setup.exe` from GitHub Releases with immutable cache headers. `tauri.conf.json` lists the Worker endpoint first and GitHub Releases second. Tauri still verifies the Ed25519 signature of every installer locally.
- **Localized update copy:** `update.statusChecking` now says "Checking for updates…" and `update.errNetwork` refers to the update server instead of only GitHub, in all 5 languages.

### Tests

- Worker 1.2.3 live: `/health` → `1.2.3`; `/updates/latest.json` → current manifest with mirror URL and signature; `/updates/download/0.11.5` HEAD `200` (`content-length: 27422114`) and GET starts with the PE `MZ` header; in-memory test simulated a GitHub outage and the Worker served the D1-cached manifest (`x-guire-update-source: cache`); `/config` (Ko-fi) and `/steam/*` proxy verified.
- `update-errors` unit tests 9/9.
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `shots.mjs` 19 screenshots; `npm audit` 0.
- Real update **0.11.5 → 0.11.6** from the installed app (Worker mirror endpoints, `content-length` matches GitHub asset `27417558`): status sequence `Nueva versión v0.11.6 disponible` → `Descargando Güire v0.11.6…` → `Instalando y reiniciando Güire. Tus datos se conservan.`; after restart `v0.11.6`, Spanish kept (`lang=es`, "Resumen"), prefs `{"language":"es","widgetEnabled":true}`, data preserved (362 games, 239,878 min); clicking Update on 0.11.6 shows the localized up-to-date message (`Tienes la última versión (v0.11.6).`) with 0 console errors; Worker daily usage incremented 2940→2948 across startup/update; normal relaunch v0.11.6 with 9222 closed and widget hidden.

## [0.11.5] - 2026-12-18

Compact game widget: 20% smaller, no green dot, and a small Alt+Z hint.

### Changed

- **Widget size and content:** `WIDGET_WIDTH`/`WIDGET_HEIGHT` go from 244×86 to **195×69** (20% smaller width and height). Widget CSS scales the card (padding 4px, gap 7px, radius 10px), cover (32×47), kicker (8.5px), name (11px), timer (15px), and adds a small `.gw-hint` line (`Alt+Z to hide`) under the timer. The green `.gw-dot` and its pulse animation were removed.
- **Localized hint:** new key `widget.hideHint` in all 5 locales (EN `Alt+Z to hide`, ES/PT `Alt+Z para ocultar`, FR `Alt+Z pour masquer`, DE `Alt+Z zum Ausblenden`); 537 keys per locale.

### Tests

- `/widget` preview at 195×69 with a long game name in English and Spanish: card 187×61 inside the viewport, no vertical/horizontal overflow (`scrollHeight = clientHeight = 48`), cover loaded, timer ticking, hint visible, no green dot, 0 console errors.
- Installed 0.11.5 at 150% scaling: widget size 195×69 logical, positioned inside the work area; Alt+Z toggles it; Settings switch and `widget.json` work; Spanish preference kept; `shots.mjs` regenerated 19 screenshots (English widget preview updated).
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `npm audit` 0.
- Real update **0.11.4 → 0.11.5** from the installed app, keeping Spanish preference and data.

## [0.11.4] - 2026-12-18

External links ACL fix and Alt+Z first-press reliability.

### Fixed

- **`open_external` blocked by Tauri ACL:** the command existed since 0.11.2, but Tauri rejected IPC calls on the remote `http://127.0.0.1:*` origin with `Command open_external not allowed by ACL`. `build.rs` now uses `tauri_build::try_build(Attributes::new().app_manifest(AppManifest::new().commands(&["open_external"])))` to generate `allow-open-external`, and `capabilities/default.json` adds it to the main window permissions. Ko-fi and all other external links now launch the system default browser via `ShellExecuteW`.
- **Alt+Z first press:** the low-level keyboard hook fallback now checks `LLKHF_ALTDOWN` (0x20) from `KBDLLHOOKSTRUCT.flags` in addition to `GetAsyncKeyState(VK_MENU)`, so fast Alt+Z presses are detected from the first press.

### Tests

- Installed 0.11.4 (real NVIDIA Alt+Z conflict): `window.__TAURI_INTERNALS__.invoke('open_external', ...)` succeeds (no ACL error) and the Ko-fi link opens the default browser; Alt+Z toggles the widget reliably; widget stays inside the work area at 150% scaling; Settings switch persists in `widget.json` and the tray thread reflects it.
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `shots.mjs` 19 screenshots; `npm audit` 0.
- Real update **0.11.3 → 0.11.4** from the installed app, keeping Spanish preference and data.

## [0.11.3] - 2026-12-18

Alt+Z reliability fix: the widget shortcut works even when another app already owns Alt+Z.

### Fixed

- **Alt+Z taken by another app (NVIDIA overlay, etc.):** Windows `RegisterHotKey(MOD_ALT|MOD_NOREPEAT, VK_Z)` returned error 1409 on the test PC because the NVIDIA overlay already registered Alt+Z. `spawn_widget_hotkey_thread()` now falls back to a low-level keyboard hook (`SetWindowsHookExW(WH_KEYBOARD_LL)`) when the standard hotkey cannot be registered: Alt+Z toggles the widget while a game runs (`enabled && running`), consumes the key while handling so the other overlay does not open simultaneously, ignores key repeats via `HOTKEY_Z_DOWN`, and passes Alt+Z through when no game is running or the widget is disabled.

### Tests

- Installed 0.11.3 (real NVIDIA hotkey conflict reproduced and handled): Alt+Z hides the widget (`Visible=False`) and shows it again; widget geometry fixed at `L=1453 T=816 R=1697 B=902` inside the `1707×912` logical work area at 150% scaling; Settings switch writes `widget.json` and the tray sync hides/shows the widget within 5 s. External-link opening from the installed app was completed in 0.11.4.
- `smoke-09.mjs` 74/74; `prefs-test.mjs` 11/11; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `shots.mjs` 19 screenshots; `npm audit` 0.
- Real update **0.11.2 → 0.11.3** from the installed app, preserving Spanish preference and data.

## [0.11.2] - 2026-12-18

Widget positioning, global Alt+Z shortcut, widget toggle in Settings, external links in the default browser, and support modal cleanup.

### Fixed

- **Widget clipped off the right edge on HiDPI displays:** `position_widget()` in `lib.rs` now measures the real physical `outer_size()` of the widget window and scales the margin/taskbar offset with `scale_factor()` before subtracting from the physical work area (`SystemParametersInfoW(SPI_GETWORKAREA)`). Previously it subtracted logical design dimensions (244×86) from physical work-area coordinates, so at 150% scaling the real 366×129 window overflowed the right edge.
- **Ko-fi (and other external links) did not open:** the installed webview blocks remote navigation. Added Tauri command `open_external(url)` (validates `http`/`https`, runs Windows `ShellExecuteW("open", url)`) and `apps/web/src/external.ts → openExternal()`, used by the support modal, Settings, Game Detail guide links, and sidebar update fallback. In browser mode it falls back to `window.open`. (The installed desktop app needed the explicit `allow-open-external` ACL permission added in 0.11.4.)
- **Support registration removed:** the support modal no longer shows reference amounts, the “I already supported / record support” button, or the thank-you box; it only lists copy/open actions for the configured methods. `recordSupport` was removed from the app context and the modal copy in all 5 languages no longer mentions recording support.
- **Game widget off-screen / keyboard / settings:**
  - Global Windows hotkey **Alt+Z** (`RegisterHotKey(MOD_ALT|MOD_NOREPEAT, VK_Z)` on a dedicated message-loop thread) toggles widget visibility while a game is running; `WidgetRuntime` shares `enabled`, `running`, and `hidden_by_hotkey` state between the tray thread, tray menu, and hotkey thread. The per-session hidden flag resets when the game changes/stops.
  - New **Settings → Game widget** panel (`widget-panel`, 8th `.set-panel`) with a `role="switch"` toggle, enabled by default; `GET/POST /api/prefs` now include `widgetEnabled`, validated and persisted in `widget.json` (shared with Rust). The tray thread syncs the file preference and menu checkbox every 5 s.
  - New locale keys `widget.kicker`, `widget.title`, `widget.toggleLabel`, `widget.hint`, `widget.on`, `widget.off` in all 5 languages (536 keys per locale).

### Tests

- `prefs-test.mjs`: **11/11** OK, including widget enabled by default, `POST /api/prefs {widgetEnabled:false}` → `widget.json {"enabled":false}`, and 400 for invalid widget values.
- `smoke-09.mjs`: **74/74** OK, including the Settings widget switch default-on/persist, support modal without registration, and external-link popup in browser mode.
- `shots.mjs`: **19 screenshots** regenerated in English (Settings with Game widget panel, simplified support modal, widget preview); 0 console errors.
- Real installed 0.11.2: widget positioned inside the work area at 150% scaling (logical right edge ≤ 1707, no clipping); Alt+Z hides and shows the widget while a simulated game runs; Settings switch hides/shows via `widget.json`; Ko-fi opens the default browser via `open_external`.
- `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10; `npm audit`: 0 vulnerabilities.
- Real update **0.11.1 → 0.11.2** from the installed app, keeping Spanish preference and data.

## [0.11.1] - 2026-12-18

Language preference persistence fix: fresh installs open in English and existing installations keep Spanish across restarts and updates.

### Fixed

- **Saved language lost on each launch:** the desktop app serves the UI from a different random `127.0.0.1` port on every start, so `localStorage.guire_lang` belonged to an old origin and was empty on the next launch. Language is now persisted by the local backend in `app_cache` (`ui_lang:v1`) through `GET /api/prefs` and `POST /api/prefs`, shared by the main window and the game widget independently of the port.
- **Initial preference:** with no stored preference, `initialUiLanguage()` returns `en` for a fresh database (no users) and `es` for an existing installation (users already present, including demo-only), persisting the choice on first read.
- **Settings changes:** `I18nProvider` loads `/api/prefs` on startup before rendering, falls back to `localStorage` and then English if the request fails, and saves every change with `POST /api/prefs` (validated against `es/en/pt/fr/de`).

### Tests

- `prefs-test.mjs`: **8/8** OK (fresh install → English persisted; invalid language 400; save Spanish; restart keeps Spanish; save English; existing installation with users → Spanish persisted).
- `smoke-09.mjs`: **73/73** OK; `shots.mjs`: **19 screenshots** in English; `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10.
- Real update **0.11.0 → 0.11.1** from the installed app: existing account kept Spanish via stored `/api/prefs`, data preserved, game widget verified with a simulated running game, 0 console errors.

## [0.11.0] - 2026-12-18

English repository and English-first interface, preserving Spanish for existing users; adds the taskbar game widget.

### Added

- **Taskbar game widget:** a second borderless Tauri/WebView2 window (`widget`) that docks at the bottom-right corner of the work area (just above the taskbar/tray), stays always on top, does not appear in the taskbar, and does not steal focus. It shows the game's small cover, name, a **Playing** indicator, and a live timer for the current session (`HH:MM` or `H:MM:SS`). The Rust tray thread now tracks the running appid and `startedAt`, persists it in `now-playing.json`, reuses it once across app restarts, shows the widget automatically when a Steam game starts, hides it when the game stops, and publishes the `Game widget` check item in the tray menu (preference saved in `widget.json`, enabled by default). `/api/local/now-playing-info` (backed by `widgetinfo.ts`) returns the running game with cached cover/header art; the lightweight `/widget` React view renders the card without session/update checks.
- **English repository:** README, DESIGN, THIRD_PARTY_NOTICES, docs/GUIA, docs/MVP, cloudflare/README, CHANGELOG, all release notes, code comments, console/log/API/Worker messages, Cloudflare admin panel, scripts, desktop tray/status strings, diagnostics page, and demo sample data are now written in English.
- **English-first interface:** `locales.ts` bundles English (`MESSAGES_EN`) in the main package; Spanish, Portuguese, French, and German load on demand. `detectLang()` falls back to `en` when no valid `guire_lang` value is stored, while any saved language (including `es` for users who already had Spanish) is preserved. `<html lang="en">` and the default `format.ts` locale (`en-US`) match the new default.
- **Recent English screenshots:** `scripts/shots.mjs` now runs the default English UI, includes the support modal (Ko-fi configured in Güire Cloud) and the game widget preview; repository screenshots regenerated in English.
- **Ko-fi support:** the production D1 `config['donations']` entry publishes `https://ko-fi.com/chiguirefeo` (name Chigüire), so the optional support modal shows Ko-fi without recompiling.

### Changed

- **Demo data (seed version 8):** sample genres, achievement names, descriptions, and sample status text translated to English; prices remain in the Peru demo store (PEN).
- **Documentation fixes:** README badge anchor now points to `#download-and-installation`; changelog link points to Keep a Changelog English; localconfig placeholder `<cuenta>` became `<account>`.

### Tests

- `smoke-09.mjs`: **73/73** OK, including fresh-install default English and saved-Spanish preservation, plus the existing Spanish UI coverage.
- `family-test.mjs` 15/15; `currency-price-test.mjs` 9/9; hidden playtime 20/20; zero baseline 10/10.
- `shots.mjs`: **19 screenshots** regenerated in English (including `15-apoyo-modal.png` and `18-game-widget.png`).
- Widget: browser preview verified cover, "Playing" label, and 1-second timer ticks; installed app verified the real floating window docked above the taskbar with the Rust session timer and tray toggle.
- `npm audit` (production and full): **0 vulnerabilities**.
- Real update **0.10.2 → 0.11.0** from the installed app, preserving data, session, and the saved Spanish language preference.

## [0.10.2] - 2026-12-18

Price fix: the store and currency now adapt to the Steam account's country, with a global US-dollar fallback.

### Added

- **Prices in the user's store currency:** new `game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)` table and `prices.ts` module. `ensurePrices()` resolves the account's country (`users.country`), verifies that StoreBrowse returns actual prices for that store, gets the ISO currency with `getStoreCurrency()` (one reference lookup cached for 30 days), and downloads prices for the entire library in batches of 50 using `getStoreItems({ country, assets:false, basic:true })`. If the country is missing, has no valid store (e.g., `XX`), or resolution fails, **US/USD** is used as the global fallback (with a 6-hour negative cache for countries without a store).
- **Per-user pricing context:** `users.pricing_country` and `users.pricing_currency` columns; `/api/dashboard` (KPIs), `/api/games`, `/api/games/:appid`, and `topGames()` perform a `LEFT JOIN game_prices` using the user's country and return the correct `libraryValueCurrency`, `priceCents`, and `priceCurrency`. `getKpis()` and snapshots sum only owned games (`is_family = 0`) with `gp.price_cents > 0` for the user's country.
- **Multinational formatting:** `fmtMoney()` expands its symbol map (USD, EUR, PEN, GBP, BRL, MXN, ARS, CLP, COP, JPY, CNY, etc.), and Home passes `libraryValueCurrency` to the value and to the cost per hour; the details view already used `priceCurrency`.
- **Migration and demo:** legacy prices (always `cc=pe`, PEN) are copied to `game_prices` for `PE/PEN`, and the `pricecur:v2:PE` cache is seeded. The demo (seed version 7) creates its user with `pricing_country='PE'`/`PEN` and its prices in `game_prices`; the prices of real games inserted by the demo are marked as legacy so that a real Peruvian account refreshes them from Steam.

### Fixed

- **Hardcoded soles currency:** previously all users saw `S/` because `getAppDetails` used `cc=pe` and `fmtMoney` defaulted to `PEN`; now `games` metadata is requested from the neutral US store (without prices), and prices are fetched separately using the user's store.
- **Library value coverage:** batch price downloads now update every game in the library (previously only the top 60 by playtime), so the value reflects all owned games with a price available in the user's store.
- **Mixed currencies:** by separating prices by country and filtering queries by `gp.country`, prices from different countries/users are no longer mixed on the same PC.

### Tests

- `currency-price-test.mjs` (mocked Steam): **9/9** OK — user without a country → US/USD and value 1999; invalid country `XX` → tries `XX`, falls back to US/USD; Peruvian user → PE/PEN and value 3500; details with initial price/discount; free games at 0 in each user's currency; `/api/games` with per-user prices; `game_prices` with PE/PEN and US/USD rows that do not overwrite each other; negative cache.
- Real account (`country=VE`): 362 prices in `VE/USD` (314 with a price, 32 without a price in the region), Hades II `$ 8.99` (initial `$ 14.99`, 40%), ARC Raiders `$ 19.99`; Home at `$ 1,648.39` and `$ 0.41/h`; Peru demo still in `S/`.
- `family-test.mjs` 15/15; `hidden-playtime-test.mjs` 20/20; `zero-baseline-test.mjs` 10/10; `smoke-09.mjs` 71/71; `shots.mjs` 17 screenshots.
- Real update **0.10.1 → 0.10.2** from the installed app, preserving data and session.

## [0.10.1] - 2026-12-18

Fix and improvement: Steam family library and a playtime counter that updates on its own.

### Added

- **Family-shared games (Steam Families):** `getLocalSteamContext()` reads the `FamilyGroup` block (group, name, and members) from `localconfig.vdf`, and `getFamilyLibrary()` queries `GetOwnedGames` (paid games only) for each member with a 10-minute in-memory cache. `buildLibrary()` combines owned games with shared games the user does not yet own and sets `user_games.is_family = 1` (lightweight migration included). The current user's playtime in those games comes from their own `localconfig.vdf`; the owner's playtime is never used. Newly shared games enter as a baseline (they do not generate an event that day), later increases are recorded in `play_events`, and if a game is no longer shared it is removed from the library; if the family member's library is private or the API fails, the last good list is kept. The UI displays the **Family** label in the grid and on the details view, the separate counts (`ownedGameCount`, `freeGameCount`, `familyGameCount`), and translated text in all 5 languages (530 keys per language). Library value and cost per hour still count owned games only.
- **Automatic refresh on Home:** the Home screen polls `/api/dashboard` every 30 s while visible and when regaining focus or visibility, and tracks the lightweight sync status until it finishes, so the playtime counter updates without switching screens or restarting the app.

### Fixed

- **Playtime after closing a game:** the background lightweight sync loop checks every 30 s (syncing every 60 s while a game is running and every 4 min while idle) and, upon detecting that a game has closed, forces an immediate sync and another one 30 s later. Previously, it could take up to 4 minutes to record the minutes Steam had just saved.
- **Family games not increasing the counter:** with the family library added, playing a shared game now generates daily events and adds to the total and to the intervals (day/week/month/year), just like an owned game.

### Tests

- `family-test.mjs`: **15/15** OK (group in `localconfig.vdf`, baseline with no events, own playtime rather than the owner's, 5-minute delta in Today/Week and cloud, removal when sharing stops, private family member preserves data).
- `hidden-playtime-test.mjs`: 20/20 OK; `zero-baseline-test.mjs`: 10/10 OK; `worker-122-test.mjs`: OK.
- `node scripts/smoke-09.mjs`: **71/71** OK; `node scripts/shots.mjs`: **17 screenshots** updated.
- `npm audit` (production and full): 0 vulnerabilities.
- Real update **0.10.0 → 0.10.1** from the installed app, preserving data and session: `is_family` migration, 362 games (331 owned paid + 17 free + 14 family), 239,804 min and 77 events intact, 0 console errors and 2 calls to `/api/dashboard` in 33 s (automatic polling active).
- Idle resource usage of the installed 0.10.1 app: **0.06 s CPU over 30 s (0.21% of one core)**, working set ~496 MB (WebView2 ~388 MB, Node 69 MB, Rust 39 MB), `/api/dashboard` 12 ms and `/api/local/now-playing` 4 ms, with `now-playing.json` updated and without running `reg.exe`.

## [0.10.0] - 2026-12-18

Major update: five languages, fixed cover art, fixed playtime by interval, fast loading, security, and performance.

### Added

- **Languages (5):** Spanish, English, Portuguese (Brazil), French, and German. The selector is in **Settings → App language** (`lang-panel`), is stored in `localStorage.guire_lang`, updates `document.documentElement.lang`, and instantly switches the entire interface, number/date formats, and country names. Spanish ships in the main bundle, and the other four load on demand (~25–28 KB each). 526 keys per language verified.
- **Official cover art via StoreBrowse:** `getStoreItems()` queries `/IStoreBrowseService/GetItems/v1/` in batches of 50, and `ensureGameArt()` stores `cover_image` (vertical capsule 300×450/600×900), `card_image` (2x header 920×430 for Home), and `hero_image` (1920×620 hero). It covers games with hashed assets (Death Stranding 2, Control Resonant…) whose legacy URLs return 404.
- **2:3 frame and contained fallback:** the grid uses `aspect-ratio: 2 / 3`; `Cover` displays horizontal art or an icon with `object-fit: contain` on a dark background when there is no vertical cover.
- **Hidden playtime notice:** the Home notice shown when Steam hides total playtime is retained, now translated into all five languages.

### Fixed

- **Playtime by day/week/month/year:** when an account went from hidden playtime (everything at 0) to public, the entire history was counted as playtime today. Now the first appearance of playtime from an all-zero library is treated as a baseline (`playtime_zero_baseline`): it generates no local events and is uploaded with `skipDeltas: true`; subsequent new minutes are recorded by day.
- **Inflated cloud history:** Worker 1.2.2 adds the `meta['events_reset:<steamid>']` flag, which clears `play_events`, ignores obsolete local events from the client, and deletes itself. It was applied to the test account to remove the 65,538 historical minutes counted on the same day.
- **Blocking load:** `/api/dashboard` no longer waits for Steam (`kickLightSync` in the background + deferred refresh on Home) or for the art store; `/api/games` and `/api/games/:appid` do not wait for the store either. Images use lightweight versions (1x cover, 2x header instead of 2x heroes up to 2 MB), a single background image per screen, medium 64×64 avatars, and lazy loading.
- **Screen transitions:** routes use `React.lazy` + `Suspense`, an in-memory cache for GET responses (15 s) with `peekCache` to render instantly when returning to a screen, and missing art is filled in the background in batches (545 games in ~3.5 s).
- **“Playing” indicator:** Rust writes `now-playing.json` every 5 s (regex in `OnceLock`), and the backend reads it without running `reg query` on every request; polling drops to 20 s and pauses when the window is hidden.
- **Almost 100% and Achievements:** the carousel background loads only one layer (no preloading 5 heroes); `nearCompleteList` only queries the next achievement for visible games, and `/api/achievements` indexes by appid with a `Map`.

### Security

- **Local server:** `HOST` defaults to `127.0.0.1`; non-local `Host` headers, external `Origin` headers, and mutating `Sec-Fetch-Site: cross-site` requests are rejected; CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`, and `Cache-Control: no-store` headers on the API; 2 MB body limit; static file resolution with a prefix check; external URLs only `https://`; unused `/api/desktop/token` and `/api/desktop/sessions` endpoints removed.
- **Session and OpenID:** `HttpOnly; SameSite=Strict` cookies; sign-in with a single-use state cookie (`guire_openid_state`), strict validation of OpenID fields locally and in the Worker, and verification that the issued SteamID matches `claimed_id`.
- **Desktop:** the main Tauri window uses `on_navigation` to allow only local origins (plus `tauri`/`about`/`data`/`blob`), preventing navigation to external sites inside the app.
- **Güire Cloud 1.2.2:** per-IP rate limits (feedback 5/10 min, admin login 8/15 min, auth 20/10 min, proxy 1500/5 min), JSON reading with a size limit, OpenID validation, panel password hashed with PBKDF2-SHA256 (60,000 iterations, salt; automatic migration from SHA-256 hashes), and constant-time comparisons. Proxy enabled for `IStoreBrowseService`.
- **Dependencies:** `@hono/node-server` updated to 2.1.13; unused `html-to-image` removed; `npm audit` (production and full): **0 vulnerabilities**.

### Tests

- `node scripts/smoke-09.mjs`: **71/71** OK (includes 5 languages, persistence, CSP/headers, and cross-site rejection).
- `zero-baseline-test.mjs`: **10/10** OK (account going from 0 h to real playtime without inflated events and a subsequent 60-min delta).
- `hidden-playtime-test.mjs`: **20/20** OK; `worker-122-test.mjs`: OK (reset, `skipDeltas`, PBKDF2, and OpenID); PBKDF2 test in production and hash restoration.
- `node scripts/shots.mjs`: **17 screenshots** updated.
- `npm audit` (production and full): 0 vulnerabilities; manual surface review (local API, Worker, Tauri, and OpenID) documented in `docs/MVP.md`.
- Real update **0.9.7 → 0.10.0** from the installed app, preserving data and session.
- Idle resource usage of the installed app: **0.09 s CPU over 30 s (0.31% of one core)**, working set ~494 MB (WebView2 ~363 MB, Node 69 MB, Rust 39 MB), `/api/dashboard` 11 ms and `/api/local/now-playing` 3 ms without running `reg.exe`; Home 774 KB of images (previously 1,261 KB) and Friends 128 KB (previously 1,320 KB) with a cold cache.

## [0.9.7] - 2026-12-18

Fix for Steam accounts that hid their playtime: the app recovers playtime from the Steam client, avoids false spikes, and explains how to show the full history.

### Fixed

- **Playtime at 0 on new accounts:** when the account has the “Always keep my total playtime private” privacy option enabled, the Steam Web API returns `playtime_forever = 0` for every game. Until now, the library was synced with 0 hours.
- **Fallback from `localconfig.vdf`:** Güire reads the playtime the Steam client stores on this PC (`Steam/userdata/<account>/config/localconfig.vdf`) and uses it when the API does not provide it, without overwriting API values (the maximum is taken). It also uses `Playtime2wks` and `LastPlayed` as a fallback for recent playtime and last played.
- **Stored playtime no longer goes backward:** sync uses the maximum of stored and received values, so a temporary API failure or a privacy change does not erase playtime.
- **No false spikes in “Playtime”:** the first upload after recovering hidden playtime sets the baseline in Güire Cloud (`skipDeltas` in `POST /sync/playtime`, Worker 1.2.1) without counting the history as playtime today.
- **Clear notice on Home:** if Steam hides total playtime, the app shows a notice with the path to disable that option and recover the full history.

### Tests

- `node scripts/smoke-09.mjs`: **65/65** OK.
- Integration test with a mocked cloud and simulated `localconfig.vdf`: **20/20** OK (recovery, baseline with no events, 60-min delta, and tolerance for a missing file).
- Worker 1.2.1 test with in-memory SQLite: `skipDeltas` sets the baseline without creating events and lets later deltas through.
- `node scripts/shots.mjs`: **17 screenshots** updated.
- Real update **0.9.6 → 0.9.7** from the installed app, preserving data and session.

## [0.9.6] - 2026-12-18

Design adjustment agreed after testing 0.9.5: new elements are kept where they worked, and 0.9.4 is restored everywhere else, with no rounded corners, and with gold accents and animations back.

### Changed

- **Kept from 0.9.5:** Login, sidebar, top bar (including the **Playing** indicator, search, and controls), Friends and library comparison, and My games in a cover grid.
- **Back to 0.9.4:** Home (Overview), Achievements, Game details, Settings, and First sync (Onboarding), including their components, layout, charts, and text.
- **Panels without rounded corners:** cards, panels, modals, alerts, and the Onboarding panel on reverted screens use the 0.9.4 layout with `border-radius: 0`.
- **Gold returns:** the original gold tokens (`#D9B36C` / `#F0D49A`) are restored on buttons, labels, medals, rings, and bars on reverted screens; small labels get a subtle gold border.
- **Animations restored:** `pageIn`, `barGrowX`, `barGrowY`, `ringDraw`, the animated bars in Achievements by year, the ring draw, the crossfade/Ken Burns in Almost 100%, and cover transitions are back.
- **Logo and avatars:** the clean cream G with diaeresis and circular avatars are kept throughout the app.
- **`styles-095.css` rewritten:** 0.9.5 rules are limited to the sidebar, top bar, Login, Friends/comparison, and My games; the rest uses the 0.9.4 base styles.

### Tests

- `node scripts/smoke-09.mjs`: **64/64** OK (includes My games in a grid, 0.9.4 Settings with 6 panels, 1024×660 and 390×844 responsive layouts, and mobile comparison).
- `node scripts/shots.mjs`: **17 screenshots** updated.
- Animations verified via computed style (`pageIn`, `barGrowX`, `barGrowY`, `ringDraw`) and panels with `border-radius: 0px`.
- Real update **0.9.5 → 0.9.6** from the installed app, preserving data and session.

## [0.9.5] - 2026-12-18

New **Ledger Folio** visual layer applied to every screen, from sign-in to Settings, with the library in a cover grid.

### Added

- **Ledger Folio (`styles-095.css`):** continuous ledger sheet with 1 px rules, columns, and bands; covers as plates with a keyline and hard shadow; oxblood (`#6A1B24`) reserved for active states and progress; and Bricolage Grotesque + Instrument Sans + JetBrains Mono typefaces.
- **Logo and avatars:** `Logo` becomes the clean cream G with diaeresis and no background plate; `Avatar` uses circular discs.
- **Sign-in:** covers in a row with an editorial header and the footer “214 GAMES / STEAM”, local accounts in ruled rows, and a privacy footer; the real Steam avatar and window controls are kept.
- **First sync:** `Onboarding` reorganized as an open sheet with percentage, bar, current stage, and all six stages; includes window controls and dragging.
- **My games in a grid:** `Games.tsx` changes from a table to a cover grid in ruled cells (6 columns on desktop, 4/3/2 at narrower widths), with an active cell in Ledger style, progress bar, and percentage; filters use an oxblood underline.
- **Home and Achievements:** summary with figures in columns, “Most played” as a plate with a hard shadow, thin bars in Achievements by year, Almost 100% as an editorial piece; Achievements with Almost 100% and My platinums facing each other, and below, annual trajectory + Games with achievements (6 rows).
- **Game details:** hero art with a 1 px border, compact card with ring, achievement plan on the left, and achievements in a dense list on the right.
- **Friends and comparison:** ruled roster with an active row in Ledger style, “Compare libraries →” buttons, and the comparison as a floating sheet with a 4 px hard shadow (no blur) on desktop; mobile keeps the cards.
- **Settings:** six numbered horizontal bands (01–06) with account data in two columns and the GPL/Chigüire footer.
- **Top bar:** **Playing** indicator with a cream dot and a thin-bordered pill; search and user chip in the same language.

### Changed

- **`Charts.tsx`:** maximum bar height adjusted (118/100 px) for Ledger's compact layout; the platinums popover keeps its fixed 288×236 size.
- **`Ring`:** gradient stroke cream → lead gray → oxblood.
- **Screenshots:** `docs/screenshots/` regenerated with the 17 screenshots at 1200×740 and mobile.
- **Documentation:** README, user guide, and `docs/MVP.md` updated for 0.9.5.

### Tests

- `node scripts/smoke-09.mjs`: **64/64** OK; tests were updated for My games (6-column grid, search by cell), the “Playing” indicator, and version 0.9.5.
- `node scripts/shots.mjs`: **17 screenshots** updated without console errors.
- Real update **0.9.4 → 0.9.5** from the installed app, preserving data and session.

## [0.9.4] - 2026-12-18

Update focused on auto-start with Windows, background playtime tracking, and moving service usage to a private creator panel.

### Added

- **Auto-start with Windows:** the app enables auto-start with Windows the first time it opens (or if it was never disabled from the tray) using `tauri-plugin-autostart` with the `--minimized` argument; when the computer starts, Güire launches hidden in the tray. The tray menu lets users enable or disable it and saves the preference in `%LOCALAPPDATA%\Guire\data\autostart.json`.
- **Background tracking:** the local engine keeps lightweight sync running automatically while the window is hidden; every minute if a game is open in Steam, and every four minutes while idle.
- **Creator panel (`/admin`):** Worker 1.2.0 serves a private web page with daily Worker usage (limit, used, remaining, percentage), 14-day history, account and event metrics, and a report inbox with screenshot, new/resolved statuses, reopening, and deletion. Password login (SHA-256 hash in `meta`), 7-day `HttpOnly; Secure; SameSite=Strict` HMAC cookie; signing out and changing the password rotate the session secret.
- **D1 schema:** `feedback` adds `status` (default `new`) and `resolved_at`; migration applied in production and reflected in `schema.sql`.
- **`cloudflare/admin.html` and `cloudflare/build.mjs`:** panel source and injection into the single-file `worker.js`.

### Changed

- **Settings:** the “04 — Service usage” panel, its states, and the local `GET /api/usage` endpoint were removed; Settings now has six sections (01 Account, 02 Support, 03 Updates, 04 Privacy, 05 Help, 06 Session) and a new subtitle.
- **First launch:** the first run of 0.9.4 enables auto-start with Windows for users coming from earlier versions as well.
- **Screenshots:** `scripts/shots.mjs` waits for support media to load before deciding whether to generate the modal screenshot.

### Tests

- `node scripts/smoke-09.mjs`: **64/64** OK (the two usage-meter tests were replaced with a check that the panel is gone and `/api/usage` returns 404).
- `node scripts/shots.mjs`: **17 screenshots** updated for 1200 × 740 and mobile; support modal omitted while no media is configured.
- Creator panel 1.2.0 tested in production: login, overview, screenshot, status change, deletion, 401 without a session, cookie invalidated after signing out, and test data removed.
- Auto-start and installed update 0.9.3 → 0.9.4 verified on Windows (Run registry entry with `--minimized`, hidden launch, background sync, and in-app update).

## [0.9.3] - 2026-12-18

Typeface update chosen after comparing fonts: **Bricolage Grotesque + Instrument Sans + JetBrains Mono**.

### Changed

- **New typefaces across the app:** Bricolage Grotesque Variable for headings, figures, and the logo; Instrument Sans Variable for navigation, body text, buttons, and forms; JetBrains Mono Variable remains for labels, indices, and data. Heading weights adjusted to 650 and logo to 690 with -0.5 px tracking.
- **Font dependencies:** added `@fontsource-variable/bricolage-grotesque` and `@fontsource-variable/instrument-sans`; removed `sora`, `inter`, and `manrope`.
- **Tokens and styles:** `--font-display`, `--font-body`, and `--font-logo` updated in `styles-070.css` and `styles-090.css`; heading/figure weight block for Bricolage.
- **Screenshots:** `docs/screenshots/` regenerated with the new typefaces.

### Removed

- **Walkthrough video:** removed `docs/media/guire-recorrido.mp4`, its section from the README, references in release notes, and the `Guire-0.9.0-recorrido.mp4` asset from the v0.9.0 GitHub release.

### Tests

- `node scripts/smoke-09.mjs`: **65/65** OK, with a new check for loaded and applied font families (Bricolage Grotesque, Instrument Sans, JetBrains Mono).
- Screenshots reviewed at 1200 × 740, 1024 × 660, and 390 × 844 with no overflow.

## [0.9.2] — 2026-12-18

Recommended version. Includes the minimalist sign-in screen from 0.9.1 and adds window controls to sign-in.

### Added

- **Window controls on sign-in:** reusable `WindowControls` component (extracted from `Shell.tsx`), also mounted on the login screen, with a draggable top strip (`data-tauri-drag-region`) and floating minimize, maximize/restore, and close buttons. In the borderless window, users can now drag, minimize, maximize, and close from login.
- **Taskbar icon:** the Tauri window explicitly sets `default_window_icon()`; the NSIS installer sets `installerIcon`/`uninstallerIcon` to `icons/icon.ico` and adds `installer-hooks.nsh` (`SHChangeNotify` + `ie4uinit.exe -show`) to refresh the Windows icon cache after updating.

### Verified

- `node scripts/smoke-09.mjs`: **64/64** OK.
- Installed 0.9.1 sign-in screen verified with 4 real avatars loaded and without the previous text; in 0.9.2, window controls are added and tested on the login screen.
- Real automatic update 0.9.0 → 0.9.1 → 0.9.2 via the **Update** button.

## [0.9.1] — 2026-12-18

Sign-in screen update: more minimalist and with real avatars for local Steam accounts.

### Changed

- **Sign-in screen redesigned:** the headline “Your Steam account, in order”, the kicker, the descriptive paragraph, and the 01–04 feature grid were removed. The left column now has the brand, a row of covers, and the legal notice; the right column is a panel with no card or border containing “Sign in”, a short line, and the actions.
- **Local account list:** simple rows with avatar, name, and a discreet “Online” label for the active account; no subtitles, arrow icons, or bordered box. Four accounts are shown by default, and “View all (N)” expands the full list with internal scrolling.
- **Actions and footer:** “Sign in with Steam” button, “Continue with demo account” text link, and a discreet footer with “Güire never sees your password” and “Report a problem”.

### Added

- **Local account avatars:** `GET /api/local/steam-accounts` queries `GetPlayerSummaries` through Güire Cloud to get the public avatar for each account detected on the machine, with a 5-minute in-memory cache; if the image fails or there is no connection, initials are shown.
- `styles-091.css` stylesheet with styles specific to the new sign-in screen (`access-page` class to avoid colliding with inherited styles).
- **Taskbar icon:** the Tauri window explicitly sets `default_window_icon()`; the NSIS installer sets `installerIcon`/`uninstallerIcon` to `icons/icon.ico` and adds `installer-hooks.nsh` (`SHChangeNotify` + `ie4uinit.exe -show`) to refresh the Windows icon cache after updating.

### Tests

- `node scripts/smoke-09.mjs`: **64/64** OK; new check for the “Sign in” title, absence of previous texts, and real avatars on local accounts.
- Screenshots updated to 1200 × 740; the support modal screenshot is omitted while no media is published.

## [0.9.0] — 2026-12-18

UI and support release: more restrained tone, improved legibility, compact borderless window, new logo, issue reports, usage meter, and configurable support.

### Added

- **Borderless, more compact window:** base size **1200 × 740** (minimum 1024 × 660), with no system title bar; the top bar is draggable, and custom minimize, maximize/restore, and close controls were added in the top-right corner.
- **Now Playing in the top bar:** new local `GET /api/local/now-playing` endpoint; the UI displays “Now playing · <game>” when Steam has a game running on this PC.
- **In-app issue reporting:** modal with a description (up to 2000 characters) and an optional screenshot (PNG/JPG/WebP, compressed client-side to JPEG). It opens from **Settings → 06 Help** and from the sign-in screen. Local backend `POST /api/feedback` and Worker `POST /feedback`; reports are stored in the D1 `feedback` table with version, screen, and SteamID if signed in.
- **Daily usage meter:** the Worker counts requests per UTC day in `usage_daily` and exposes `GET /usage`; the local backend publishes it at `GET /api/usage`; **Settings → 04 Service usage** shows available percentage, used/remaining requests, progress bar, and reset time (19:00 in Peru).
- **Configurable support without rebuilding:** Worker `GET /config` serves support media stored in D1 (`config`, key `donations`) with `DONATE_*` variables as fallback; `GET /api/support/info` fetches it. The modal supports Yape, Plin, PayPal, and Ko-fi, with a reference amount for Yape/Plin and buttons to copy the number or open the link.
- **New logo and icons:** G monogram with diaeresis on a wine background, “Güire” wordmark in Manrope Variable; app icons, favicon, and diagnostics page updated.

### Changed

- **Tone and microcopy:** “Your gamer story”, “Steam forgets your hours…”, “no plans or locks”, “year after year”, and similar promotional copy were removed from the UI, sign-in screen, onboarding, and public documentation. Home is now titled **Overview**.
- **Legibility:** small font sizes were increased in the “Oxblood Ledger” stylesheets (minimum 10–11 px for labels and metadata), and comparison columns and headers were adjusted to prevent overlap.
- **Home:** no green dot before “Connected to Steam…”; no technical note under “Playtime”; the featured game label becomes “Most played”.
- **Sidebar:** no country flag in the user chip (it is kept in **Settings → Steam account**); support block with restrained copy; browser button “Download app”.
- **Settings:** seven numbered sections (01 Account, 02 Support, 03 Updates, 04 Service usage, 05 Privacy, 06 Help, 07 Session); restrained footer with “Made by Chigüire”, without the personal name or clichés.
- **Brand:** user-oriented repository bio and README, with no technical architecture or local development sections and no references to Güire Cloud; shorter repository description. Author and publisher metadata become “Chigüire”.
- **Cloudflare Worker 1.1.0:** new `/usage`, `/config`, and `/feedback` routes; D1 `usage_daily`, `config`, and `feedback` tables; the daily counter increments on every request.

### Fixed

- **Truncated library value** in the base 1200 px window: the hero ledger columns were redistributed and the figure was adjusted.
- **Login at 740 px height:** the sign-in panel was compacted, and three local accounts are shown by default (with an option to view all) so the entire screen fits without scrolling in the base window.
- **Comparison headers:** “Hours” and “Trophies” no longer overlap with long friend names.

### Tests

- `node scripts/smoke-09.mjs`: **63/63** tests OK at 1200 × 740 and responsive 1024 × 660 / 390 × 844; no console errors; no text smaller than 10 px on Home and Settings.
- Screenshots updated to 1200 × 740 in `docs/screenshots/` (the support modal screenshot is generated when media is published).
- Desktop app built and verified in WebView2: borderless 1200 × 740 window, custom controls (maximize/restore, minimize, close to tray), and Update button in Tauri mode.
- Worker tested with `/feedback` (with and without a screenshot, image validation), `/usage`, `/config`, and sync; test reports removed from D1.

## [0.8.2] — “Hardened Updater” — 2026-12-18

Maintenance release **recommended for installation**. Fixes `node.exe` being locked during automatic updates and leaves the update channel verified end to end.

### Fixed

- **`node.exe` lock when installing an update:** Tauri's official updater exits on Windows via `std::process::exit(0)`, which does not run normal shutdown handlers, and the Tauri command to stop the local engine was blocked by ACL from the `127.0.0.1` origin. The Node sidecar stayed alive, and the NSIS installer failed with “Error opening file for writing: `node.exe`”. Now the shell attaches the sidecar to a **Windows Job Object with `KILL_ON_JOB_CLOSE`**: when the Güire process exits by any means (update, forced close, or crash), Windows automatically kills the sidecar and frees `node.exe` and `Guire.exe` for the installer.
- **Simplified update flow:** the `stop_backend` command and its invocation from the UI were removed; the frontend downloads, shows “Restarting…”, and calls `install({ restartAfterInstall: true })`. The installer updates in passive mode and reopens Güire.
- **0.8.2 packaging:** versions synchronized across app, backend, Cargo, and NSIS; Ed25519 signature and `latest.json` regenerated.

### Verified

- The Job Object kills the Node sidecar even if `guire.exe` is force-closed (no orphan processes).
- Real **0.8.1 → 0.8.2** update with the **Update** button in the sidebar: signed download, installation without locks, automatic restart, and preservation of session, SQLite, and Güire Cloud link.
- The installed 0.8.2 app responds on `/api/health` with version 0.8.2 and displays `v0.8.2`.

## [0.8.1] — “Verified Updater” — 2026-12-18

Maintenance release that enables the built-in updater in the installed app. Includes everything from 0.8.0.

### Fixed

- **Updater blocked by ACL in the installed app:** the Tauri capability granted `updater:default` and `process:default` only to local origins, but the window loads the UI from the local engine (`http://127.0.0.1:<puerto>`), which Tauri treats as a remote origin. `remote.urls: ["http://127.0.0.1:*"]` was added with `local: false` so that `plugin:updater|check`, download, and installation work in the installed app.
- **0.8.1 packaging:** versions synchronized across app, backend, Cargo, and NSIS; `latest.json` and Ed25519 signature regenerated.

### Verified

- The installed 0.8.1 app checks GitHub Releases and shows the “Up to date” state when there is no new version.
- When testing the 0.8.0 → 0.8.1 update, the `node.exe` lock described in 0.8.2 was detected; it was fixed with the Job Object and re-verified in the 0.8.1 → 0.8.2 update.

## [0.8.0] — “Self-contained” — 2026-12-18

First public release of Güire. The desktop app no longer depends on a local server or configuring a Steam API key: install it, open it, and it works.

### Added

- **Self-contained desktop app:** the installer includes the Tauri 2 shell, the compiled React UI, the Hono backend, and a Node 24 sidecar with SQLite. On launch, Güire extracts its local engine to `%LOCALAPPDATA%\Guire\data`, picks a free port on `127.0.0.1`, and loads the embedded interface. It requires no Node, npm, or API key on the user's machine.
- **Güire Cloud (Cloudflare Worker + D1):** public Worker at `https://guire-cloud.chiguiredigital.workers.dev` with a Steam Web API proxy (the Steam API key lives only on the server), linking via Steam OpenID, and playtime sync by day/game across devices.
- **Duplicate-free multi-device sync:** the Worker keeps the highest total minutes per `(steamid, appid)` and computes a single positive delta per day; the client uploads its local events (idempotent import by maximum) and replaces its history with the canonical one. It works between PC and laptop and when reinstalling.
- **Sync tokens:** issued when OpenID is validated in the Worker; in D1 only their SHA-256 hash is stored. The token travels in `Authorization: Bearer` and is revoked when the account is deleted.
- **Official Tauri updater:** `updater` + `process` plugins, artifacts signed with Ed25519 (`createUpdaterArtifacts`), and a `latest.json` manifest published in GitHub Releases.
- **Update button in the sidebar**, above Support: checks GitHub Releases and shows the states “Checking”, “Up to date”, “New version”, “Downloading %”, “Restarting”, and an error state with retry. In browser mode, it works as a download link to Releases.
- **“03 — Updates” panel in Settings:** stable channel status, installed version, update button, release notes, and backup download link.
- **Cloud status in Settings:** “Cloud sync” row and explanation; `/api/me` exposes `cloud: { enabled, linked, steamid }`.
- **Public repository and license:** code under **GNU GPL v3.0-only** (`LICENSE`, metadata in `package.json`, Cargo, and bundle), `CHANGELOG.md`, user guide, third-party notices, secrets policy, and `.dev.vars.example`.
- **NSIS installer in Spanish** (with English as an alternative), per-user, with a GPL license page and publisher `ChiguireDigital`.
- **Diagnostics page** in the embedded UI if the local engine fails to start, with instructions and the log path (`%LOCALAPPDATA%\Guire\data\backend.log`).

### Changed

- **Local data:** the installed app stores SQLite, session, logs, and the cloud token in `%LOCALAPPDATA%\Guire\data`. The development server still uses `apps/api/data`.
- **Steam Web API:** with `CLOUD_URL` configured (the default in production), all calls go through Güire Cloud; a local `STEAM_API_KEY` remains only as a development/offline fallback.
- **Steam login:** the OpenID assertion is validated once against Steam through the Worker (which also issues the cloud token). If the cloud does not respond, it is validated locally to allow access.
- **Delete account:** in addition to deleting local data, it revokes tokens and deletes sync data in Güire Cloud.
- **Full and lightweight sync:** both run the cloud step before finishing; if the token was revoked (401), the cloud is unlinked and the user is asked to sign in with Steam again.
- **UI:** the “Oxblood Ledger” system is retained; the updates block in the sidebar and the Settings panel are added in the same visual language (mono, 1 px rules, burgundy accent).
- **Main window:** shown automatically when Güire opens; with `--minimized` (autostart), it stays in the tray only.

### Fixed

- The main window did not appear when the app was started manually (it stayed hidden waiting for a click in the tray).
- The cloud playtime merge order can no longer double-count a delta recorded offline: the delta is calculated against the canonical total first, and then local events are imported by maximum.
- The installed app no longer depends on a development server running at `localhost:8787` or on the source code folder.

### Security and privacy

- `.dev.vars`, SQLite databases, installers, internal notes, and the updater private key stay out of the repository.
- The Steam key is not included in the app or the repository; the Worker proxy restricts the allowed Steam prefixes and does not expose the key in responses or logs.
- Updates are verified with the Ed25519 public key bundled in the app before installing.
- Only playtime by day and game is shared with the cloud; achievements, friends, library, and profile are read again from Steam on each device.

### Tests

- `node scripts/smoke-08.mjs`: **48/48** functional, visual, and responsive tests (1440, 768, and 390 px).
- `npm run shots`: 18 screenshots updated in `docs/screenshots/` (16 desktop + 2 mobile).
- Tested the embedded sidecar, NSIS installer, actual app launch in WebView2 (via CDP), the Worker's canonical sync with synthetic accounts, and the signed update flow.

## [0.7.0] — “Oxblood Ledger” — 2026-12-17

- Deep redesign of the entire interface with the “Oxblood Ledger” editorial system (`DESIGN.md`): Sora, Inter, and JetBrains Mono; wine/cream palette with gold reserved for achievements and platinums.
- Rewritten pages: Home (hero spread, playtime by day/week/month/year, Top 5, achievements by year, Almost 100%), Achievements (ledger, My platinums, years with popover, table), My games (tabular index and filters), Details (dossier and achievement plan), Friends (roster and comparison), Settings, Login, Onboarding, and support modal.
- `/api/me` adds `vitrine`; `/api/achievements` adds platinum dates; achievement icons fixed (absolute URLs from `GetSchemaForGame`).
- Screenshots and visual tests at 1440×900, 768×1024, and 390×844.

## [0.6.0] — 2026-12-17

- Background animation in Almost 100% (preloaded layers, crossfade, and Ken Burns), notification bell removed, cards removed, library comparison fixed, and demo regenerated daily.

## [0.5.0] — 2026-12-16

- Platinums popover by year, Home with large number per interval and Top 5, full responsive layout, Almost 100% with crisp hero art, and “My platinums” section.

## [0.4.0] — 2026-12-15

- Platinum by year fixed, automatic lightweight sync, full library comparison, and country flag icon.

## [0.3.0] / [0.2.0] / [0.1.0] — 2026-12-14

- Initial MVP iterations: Steam OpenID login and demo account, library, playtime, achievements, friends, and local support.

[1.0.0]: https://github.com/ChiguireDigital/guire/releases/tag/v1.0.0
[0.16.4]: https://github.com/ChiguireDigital/guire/releases/tag/v0.16.4
[0.16.3]: https://github.com/ChiguireDigital/guire/releases/tag/v0.16.3
[0.16.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.16.2
[0.16.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.16.1
[0.16.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.16.0
[0.15.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.15.2
[0.15.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.15.1
[0.15.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.15.0
[0.14.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.14.2
[0.14.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.14.1
[0.14.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.14.0
[0.13.3]: https://github.com/ChiguireDigital/guire/releases/tag/v0.13.3
[0.13.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.13.2
[0.13.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.13.1
[0.13.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.13.0
[0.12.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.12.0
[0.11.14]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.14
[0.11.13]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.13
[0.11.12]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.12
[0.11.11]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.11
[0.11.10]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.10
[0.11.9]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.9
[0.11.8]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.8
[0.11.7]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.7
[0.11.6]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.6
[0.11.5]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.5
[0.11.4]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.4
[0.11.3]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.3
[0.11.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.2
[0.11.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.1
[0.11.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.11.0
[0.10.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.2
[0.10.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.1
[0.10.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.0
[0.9.7]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.7
[0.9.6]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.6
[0.9.5]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.5
[0.9.4]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.4
[0.9.3]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.3
[0.9.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.2
[0.9.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.1
[0.9.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.0
[0.8.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.2
[0.8.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.1
[0.8.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.0
