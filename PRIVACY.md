# Güire Privacy Policy

**Last updated:** 2026-12-31

> The canonical, official version of this policy is published in Spanish at **https://guire.app/privacidad** (together with the Terms at https://guire.app/terminos and the Libro de Reclamaciones Virtual at https://guire.app/libro-reclamaciones). This repository copy is provided for transparency; the Spanish version prevails.

Güire is a free, open-source desktop app for Windows (GPL-3.0-only) that brings together your Steam
playtime, achievements, and library. This policy explains what data the app handles, what is sent to
**Güire Cloud** (the project's own Cloudflare Worker and D1 database), and what stays on your computer.

## Summary

- Güire is **local-first**: your library, achievements, sessions, and settings are stored on your PC.
- You sign in with **Steam OpenID**; Güire never sees or stores your Steam password.
- Cloud sync and social features are **optional** and only work with the account you sign in with.
- Güire itself has **no advertising networks, no analytics, and no tracking SDKs**, and does not sell
  or share personal data with third parties for marketing. Optional **Map Genie** interactive maps are
  embedded third-party content that loads its own page, ads, analytics and cookies (see
  [Third-party content: Map Genie](#third-party-content-map-genie)).
- You can delete your account and synced data from **Settings → 06 Session**. That removes your local
  data and the synced cloud data, and anonymizes your problem reports.

## Data stored on your computer

The app keeps a local SQLite database and settings in `%LOCALAPPDATA%\Guire\data`:

- Steam library, playtime, achievements, friends, and profile data read from Steam.
- Your personal collection (status, rating, platform, hours, completion dates, private notes and
  reviews, external games) and play sessions recorded on this PC.
- Preferences (language, game widget, window state, time zone), local session hashes (SHA-256, never raw
  session tokens) and the Güire Cloud sync token encrypted at rest with AES-256-GCM using a local key
  (`.cloud-token.key`) kept next to the database, never in backups.
- Backup copies of the local database, including a copy made before each schema upgrade (last 5
  kept), a safety copy before applying an import or restoring a backup (last 5 kept per kind) and
  rotating automatic daily backups (last 7 kept), all stored locally in
  `%LOCALAPPDATA%\Guire\data\backups`. Backups never contain auth sessions, Cloud sync tokens or
  legacy device tokens, and are only managed by the local owner account after recent Steam sign-in
  and an explicit typed confirmation. These copies are never uploaded; restoring one replaces the
  local database for all local accounts, so everyone signs in again.

Uninstalling the app does not automatically delete `%LOCALAPPDATA%\Guire\data`. You can remove it
manually or use the delete-account option in the app.

## Data sent to Steam

When you sign in and use the app, Güire requests your Steam profile, friends list, owned games,
playtime, achievements, reviews, and store/catalog data from Valve's Steam Web API, Steam store, and
Steam image CDNs. These requests go directly to Steam or through the Güire Cloud proxy, which adds
the project's Steam Web API key on the server. Your use of Steam is governed by Valve's own privacy
policy.

## Data stored in Güire Cloud

When you sign in with Steam, Güire Cloud (hosted on Cloudflare Workers and D1) stores:

- **Account:** your SteamID64, creation date, and a SHA-256 hash of your sync token (the token itself
  is never stored in plaintext).
- **Playtime sync:** total minutes per game and minutes played per day and game.
- **Synced personal data:** your collection sync data (Steam completion data, external games,
  platform, hours, completion dates, notes, and legacy fields), **Metas** (goals), **custom lists**
  (list names and the game snapshots you add, including deletion tombstones), recent play sessions
  (completed sessions of 5 minutes or more), and your profile Top 5 and all-time favorite.
- **Social features you choose to use:** your live presence ("playing now" and friends' recent
  sessions), your profile cover image and position (shown to your Steam friends on your profile),
  reviews you publish in **Reseñas de amigos** (with your Steam name and avatar), **likes** you give
  to reviews (stored as the review target, review author and liker SteamID), **comments** you write
  on reviews (text, author and timestamps), challenges and
  replies you send or receive, including any screenshot you attach to a challenge reply. Published
  reviews are visible to your Steam friends (friends' reviews) and, in **Reseñas generales**, to
  other signed-in Güire users together with the names/avatars of people who liked them. Comments are
  visible on the review they belong to and deleted when you delete them or your account. Challenge
  content is visible to the two participants. To verify a challenge trophy, Güire Cloud asks Steam
  whether the challenged account has unlocked the requested achievement (or all achievements for a
  platinum); this requires the challenged user's Steam profile and game details to be public and
  only the resulting verification status is stored, not the achievement list.
- **Playground and Lanzamientos:** your Playground ballots and battles (personal GOTYs, yearly
  favorites, versus, tier lists and OST battles, including custom tier-list items with their name
  and optional compressed photo, and Community Suggestions) and your **Mi agenda** of upcoming
  releases (saved game identifiers and add/remove timestamps).
- **Libro de Reclamaciones:** when you submit the public virtual complaints book form at
  https://guire.app/libro-reclamaciones we store the consumer details you provide (full name,
  document type and number, address, phone, email; parent/guardian details when the consumer is a
  minor), the claim type (reclamo/queja), detail, request, correlative code, Lima date/time and
  email delivery status, to handle the claim under Peru's Ley N.º 29571 and D.S. N.º 011-2011-PCM.
- **Web cookies and browser storage:** guire_web_session (random session token; only its SHA-256 hash is
  stored in D1, 30 days, HttpOnly/Secure/SameSite=Lax, deleted on sign-out) and the short-lived
  guire_web_state OpenID login cookie; language and timezone preferences in localStorage; and a
  session-only personal cache in `sessionStorage` (`guire_api_v1:<SteamID64>:*`, `guire_me_cache_v1`,
  `guire_cache_user`) holding Steam and Güire data (library, dashboard, collection, friends,
  achievements, profile, goals, lists, own reviews, catalog, Playground and `/api/me`) to paint the UI
  instantly and allow basic offline navigation. It expires after 30 seconds (instant use up to 5
  minutes), is deleted on sign-out/401 and when the tab closes, and is never used for advertising or
  tracking. Cloudflare processes technical request data (IP address, user agent, timestamps) to
  deliver and protect the service and enforce rate limits. Güire uses no advertising cookies or own
  analytics.
- **Problem reports:** the message you write, optional screenshot, app version, screen name, and
  SteamID if you are signed in. When you delete your account, the SteamID link is removed from your
  reports (anonymized); the message and optional screenshot are kept for support unless you ask us
  to delete them.
- **Error diagnostics (web):** if the web app fails, it sends a technical record with the error
  message and stack, route path, app version, browser user agent and, when signed in, your SteamID
  (never form fields or URL query parameters). It is used only to detect and fix failures, kept
  for 30 days and never used for advertising or profiling.
- **Usage meter:** aggregated daily counters (UTC day, request count, database rows read/written, and
  database size) used to keep the service within its free/paid limits. It does not record IP
  addresses or identities.

The full Steam library, achievements, and friends list are not stored in Güire Cloud: they are read
from Steam on each device. App preferences (language, time zone, widget) and supporter status stay local.
Web error diagnostics older than 30 days are removed automatically by the daily retention job.

## Catalog search (IGDB)

When you search the global catalog, only the search text is sent through the Güire Cloud proxy to
IGDB (Twitch). IGDB credentials stay on the server. No Backloggd endpoint is called.

## Third-party content: Map Genie

Some game pages include an optional **interactive map** embedded from [Map Genie](https://mapgenie.io)
in an iframe (`https://mapgenie.io`). The map is loaded lazily when you scroll to that panel, and the
iframe is sent with `referrerPolicy="no-referrer"` so Güire's local URL is not shared as a referrer.

- Map Genie is an independent third-party website. When its map loads, your browser/WebView connects
  to `mapgenie.io`, which receives technical request data (such as your IP address, user agent and
  cookies set by Map Genie) and may set its own cookies or local storage.
- **Legend mode** loads the full Map Genie page inside the panel (in full screen), which includes
  Map Genie's own advertising, analytics and login/PRO prompts. Those are governed by Map Genie's
  terms and privacy policy, not by Güire.
- Güire does not send your Steam library, collection, or SteamID to Map Genie. The map page only
  knows the game/map it is showing from the public URL.
- You can avoid the embedded content entirely: the panel has an **Open on Map Genie** button that
  opens the same map in your normal browser, and the map is never loaded if you do not scroll to it.

## Service providers

- **Cloudflare** hosts Güire Cloud (Workers, D1) and, like any web host, processes technical request
  data (such as IP address, headers, and timestamps) to deliver and protect the service under
  Cloudflare's own policies.
- **Steam / Valve** provides sign-in, game data, and store data.
- **Twitch / IGDB** provides global catalog metadata.
- **Map Genie** (`mapgenie.io`) hosts the optional interactive maps embedded in game pages; its own
  ads, analytics, cookies and account features are governed by Map Genie's policies (see above).
- **GitHub** hosts the source code, releases, and update manifests.
- **Ko-fi** is linked optionally so you can support the project; opening it takes you to Ko-fi's
  site under its own terms and privacy policy. Güire does not track or register contributions.

Güire does not integrate its own advertising networks or third-party analytics SDKs, and does not
sell personal data. Third-party content that you choose to load inside the app (Map Genie maps) is
served by that provider under its own policies.

## Data retention and deletion

- You can deactivate or permanently delete your account in **Settings → 06 Session** (or the
  equivalent screen in your language). Deleting your account removes your local account data from
  this PC (library, achievements, collection, goals, sessions, favorites, profile cover and local
  caches) and requests deletion of your Güire Cloud data: playtime sync, synced collection, goals,
  custom lists, recent sessions, favorites, profile cover, presence, published reviews, review
  likes (given and received), challenges and replies.
- **Problem reports** sent from the app are kept to fix issues. When you delete your account, reports
  linked to your SteamID are anonymized (the SteamID is removed and the text/screenshot is kept for
  support). To have a report deleted entirely, contact us using the details below.
- **Backups** on your PC rotate automatically (last 5 copies per pre-upgrade/import/restore kind and
  last 7 daily automatic copies), never contain tokens or sessions, and remain until rotated out or
  deleted by you. Deleting an account also purges that account's rows from local backups. Backups are
  local files and are not uploaded to Güire Cloud.
- **Automatic cloud cleanup:** Güire Cloud runs a daily retention job that deletes expired IGDB/Steam
  catalog cache entries, expired web cache rows, OST song cache older than 30 days, collection, goal,
  list and Playground deletion tombstones older than 90 days, friends' recent sessions older than 30
  days, presence rows older than 7 days, recent desktop sessions older than 365 days, rate-limit
  counters older than 2 days, daily sync quota rows older than 30 days, expired web sessions/OpenID
  states, error diagnostics older than 30 days, and problem reports older than 180 days. Challenge
  replies are deleted with their challenge or account (at most 50 replies per challenge; at most 5
  screenshots per user per day and 40 globally per day). Tier lists have a 4 MB per-account quota;
  feedback keeps at most 30 screenshots globally per day and is deleted after 180 days.
- **Libro de Reclamaciones:** claim records are kept for 24 months (730 days) to handle the claim and
  evidence compliance, then deleted automatically. The public form only notifies the fixed support
  inbox; it never sends automatic mail to the consumer-supplied address (the receipt offers a
  client-side mailto copy and print/PDF).

## Security

- Cloud tokens are stored hashed on Güire Cloud and revoked on sign-out; local session tokens are
  stored as SHA-256 hashes and the local Cloud sync bearer is encrypted at rest with AES-256-GCM.
  Backup copies exclude sessions and tokens, and failed Cloud revocation never keeps a local bearer.
- The local API rejects non-exact origins, requires a per-launch `X-Guire-CSRF` header and JSON
  Content-Type on mutations, and restricts backup management to the local owner after recent sign-in.
- Production web responses send HSTS (`max-age=31536000; includeSubDomains; preload`),
  Permissions-Policy and Cross-Origin-Opener-Policy.
- Web/API JSON bodies are read with byte caps (413 on excess), public forms have durable global
  limits and telemetry alerts are grouped by route/kind with a global hourly cap.
- The app verifies the Ed25519 signature of every update installer before running it, and CI pins
  actions by commit SHA, fixes the Rust toolchain and isolates signing in a protected environment.
- No API keys or secrets are shipped in the app.

## Children

Güire is not directed to children under 13, and we do not knowingly collect personal data from
them.

## Changes

We may update this policy as the app evolves. Changes are published in this repository with a new
"Last updated" date.

## Contact

Questions or data requests (including deleting a problem report): write to **soporte@guire.app**, use
the in-app problem report form, open an issue at
<https://github.com/ChiguireDigital/guire/issues>, or use the Libro de Reclamaciones Virtual at
<https://guire.app/libro-reclamaciones>. The official policy is published at
<https://guire.app/privacidad> (Spanish; the Spanish version prevails) and support information is at
<https://guire.app/soporte>. You can also read the repository copy at
<https://github.com/ChiguireDigital/guire/blob/main/PRIVACY.md>.
