# Backloggd import: technical and legal research (2026-12-19)

This note records the research requested for Güire 0.14.0: whether Güire can build a
"enter your Backloggd username and import every game you rated or played" scraper, and what
was decided.

## Short answer

- **Technically possible?** Yes, with unofficial private endpoints/pages and careful parsing, but
  fragile and rate-limited. Backloggd has **no public developer API** and **no native export yet**.
- **Allowed / recommended?** **No. Not shipped.** Backloggd's Terms of Service and `robots.txt`
  restrict automated access to its pages, internal API and user logs. A built-in username scraper
  would create account-termination, contractual and reputational risk for Güire and its users.
- **What Güire does instead (0.14.0):** uses **IGDB**, the same game-metadata database Backloggd
  uses, through IGDB's official API (proxied by Güire Cloud; credentials stay on the server), plus
  the Steam store search. Users can build their cross-platform repertoire directly in Güire.
- **Compliant migration path (future):** an official CSV/JSON import (for example when Backloggd
  ships the CSV export listed on its roadmap, or from a user's own spreadsheet), or a partnership
  with Backloggd. No scraping automation should be bundled without their permission.

## Sources checked (2026-12-19)

1. **Backloggd — Game Data** (`https://backloggd.com/about/game-data/`):
   > "All game related metadata comes from the community driven database IGDB. This includes all
   > game, company and platform data you see on the site."

   This confirms IGDB is the right official data source for the same global catalog.

2. **Backloggd — Terms of Service** (`https://backloggd.com/about/terms-of-service/`):
   - Conduct → **No malicious use**:
     > "You agree to access the Website through the interface we provide. You must not use the
     > Website for any malicious means, or abuse, harass, threaten, intimidate or impersonate any
     > other user of the Website."
   - Conduct → **Termination of accounts**:
     > "If you do not abide by these Terms, we can terminate your account."

   Automated scraping of user libraries/logs or internal endpoints is not accessing the Website
   through the interface Backloggd provides.

3. **Backloggd — robots.txt** (`https://backloggd.com/robots.txt`), `User-agent: *` section:
   ```text
   Disallow: /u/*/list/*/edit*
   Disallow: /u/*/plays/*
   Disallow: /u/*/logs/*
   Disallow: /u/*/games/*
   Disallow: /u/*/review/*/likes/
   Disallow: /games/*/*/
   Disallow: /logs/*
   Disallow: /api/*
   Disallow: /lists/*
   Disallow: /reviews/friends/*/*/
   Disallow: *__pagy_page__
   ```
   User game lists, logs, game library pages, lists, pagination URLs and `/api/*` are explicitly
   disallowed for generic crawlers. (The file also blocks AI crawlers by name.)

4. **Backloggd — Roadmap** (`https://backloggd.com/roadmap/`): "Exporting — Take your Backloggd
   data to-go with a CSV export tool" and "Importing - CSV" appear as planned/requested features,
   not as shipped functionality. Community transfer scripts therefore rely on undocumented
   internal endpoints.

## Legal context (general information, not legal advice)

- Terms of Service are a contract. Even where scraping *public* pages is not automatically a
  crime (see the US discussions around *hiQ Labs v. LinkedIn* and *Van Buren v. United States*),
  violating contractual/technical restrictions can lead to account termination, IP blocking and
  civil claims. Jurisdictions differ, and Backloggd is a US company (Backloggd LLC).
- Shipping an automated scraper inside Güire (GPL-3.0, distributed publicly) would mean Güire
  distributes the tool and encourages systematic automated access, which increases exposure
  compared with a user manually copying their own data.
- Backloggd's data model and private endpoints can change at any time; a scraper would break
  silently and add maintenance and rate-limit pressure on a small service.
- Users' own ratings and reviews are their content. Clean ways to move them are an official
  export/API (if Backloggd adds one), manual copy, or a data-portability request where applicable.

## Decision for Güire 0.14.0

- **No Backloggd scraper** (neither server-side nor an automated browser flow) is included.
- Global catalog metadata comes from the **IGDB API** (the official Twitch-backed API for the
  data Backloggd uses) and the **Steam store** for Steam search/covers; users can add any game to
  **Mis juegos** with status, rating, platform, hours, review and private notes.
- Backloggd credentials are not requested; no third-party website is called on behalf of a
  Backloggd username.

## Recommended next steps for migration

1. **File import (CSV/JSON)** in a future release: accept a user-selected file with columns such
   as `name/title`, `rating`, `status`, `review`, `platform`, `hours`, optionally `igdbId` or
   `steamAppid`; match names against IGDB/Steam and merge duplicates with the user's library.
   This is ready to use the moment Backloggd ships its roadmap CSV export or for any spreadsheet.
2. **Permission / partnership:** ask Backloggd for an official export endpoint or import
   permission; optionally contact IGDB/Twitch (`partner@igdb.com`) regarding commercial use if
   Güire ever becomes monetized (IGDB is free for non-commercial use under the Twitch Developer
   Services Agreement, with attribution to IGDB.com).
3. **Optional user-run helper (not bundled):** a bookmarklet/userscript that reads a user's own
   log pages in their browser could be offered outside the app only with clear disclosure that
   it is unofficial and may conflict with Backloggd's Terms; this is not recommended as a
   default feature.

## Configuring IGDB in Güire Cloud

1. Create a free Twitch account with 2FA and register an application at
   <https://dev.twitch.tv/console/apps> (name `Güire`, OAuth redirect URL `https://localhost/`
   — Twitch requires HTTPS and IGDB does not use this URL; add it with **Añadir** — category
   `Application Integration`, client type `Confidential`).
2. Copy the **Client ID** and generate a **Client Secret**.
3. Open the creator panel (`https://guire-cloud.chiguiredigital.workers.dev/admin`), section
   **Catálogo IGDB**, paste both values and press **Guardar y probar**. Güire Cloud validates them
   against Twitch immediately and stores the secret in D1 (`meta`); it is never sent to the app.
4. Verify `GET https://guire-cloud.chiguiredigital.workers.dev/igdb/status` returns
   `{"ok":true,"configured":true,...}`. Without credentials the app still searches the Steam
   store and explains that the global IGDB catalog is not connected.


## CSV/JSON importer (implemented in 0.16.0) (Güire)

Backloggd still has no official CSV export (the "Exporting — CSV export tool" item is on its
roadmap). When it ships — or for any user spreadsheet — Güire's importer works fully locally (Settings -> 07 Your data -> Import CSV / JSON; backend `apps/api/src/transfer.ts`, routes `/api/import/preview` and `/api/import/apply`):

1. **Select a file:** the user picks a `.csv` or `.json` file exported from Backloggd (or built
   from the template) in **Mis juegos → Importar**. The file is parsed on the local backend; no
   Backloggd request is made.
2. **Flexible columns (Spanish/English aliases):** `title/name/game`, `rating/score` (accepts
   1–10 or 0.5–5 stars converted ×2), `status` (Played, Playing, Completed, Backlog, Wishlist,
   Dropped, Retired → Güire statuses), `review/notes` (personal notes), `platform`, `hours`,
   `finished/completed date` (day/month/year or month/year), optional `steam_appid`/`igdb_id`.
3. **Preview and match (implemented):** each row is shown in a preview table before anything is written. Rows are matched in this order:
   existing Steam library by appid or normalized title; IGDB search through Güire Cloud's official
   proxy (best match by title/year, with a manual picker for ambiguous names); unresolved rows can
   be skipped or fixed by hand. Only the game title is sent to the IGDB proxy.
4. **Merge without duplicates (implemented):** if a game already has a collection entry it is updated in place
   and the user chooses whether to keep or replace existing notes/ratings; entries are keyed by
   `(user_id, source, source_id)` as today. External games use `source='steam'` or `'igdb'` with
   `external=1`; owned Steam games `external=0`.
5. **Optional social review:** imported private notes/reviews stay in local SQLite; publishing
   them in **Reseñas de amigos** remains a separate explicit action.
6. **Idempotent re-import (implemented, verified):** running the same file again only updates entries by stable key and never duplicates games.

### Implemented details (0.16.0)

- **Settings -> 07 Your data** has **Export collection (CSV)**, **Backup (JSON)** and **Import CSV / JSON**.
- CSV export is UTF-8 with BOM and includes title, status, rating, platform, hours, completed_date, completed_month_only, review, notes, steam_appid, igdb_id, source, source_id, external, release_year, genres, platforms, summary, cover_image, header_image, icon_url and source_url. Importing that same CSV detects it as a Guire export and does not re-convert ratings.
- Backloggd-style CSV: flexible headers (Spanish/English aliases), comma/semicolon/tab delimiters, quoted cells with commas or newlines, ratings 1-10 or 0.5-5 stars (x2 unless it is a Guire export), status words in several languages, completion dates (YYYY-MM-DD, YYYY-MM, DD/MM/YYYY, month names); unmatched rows are skipped with a visible reason; rows with explicit Steam/IGDB ids are matched directly; up to 30 catalog lookups per file.
- Owned Steam library games import status, rating, completion date, review and notes while keeping Steam's platform and hours; external games keep platform, hours and month-only completion dates; new external games take metadata (cover, summary, genres, platforms) from IGDB or the Steam store via the catalog.
- JSON backups (`guireBackup: 1`) preview as Guire format, update existing entries by (source, sourceId) and restore goals that do not already exist.
- Verified with `import-export-ui-test.mjs` (10/10) and the API transfer checks.
