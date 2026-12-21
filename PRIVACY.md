# Güire Privacy Policy

**Last updated:** 2026-12-21

Güire is a free, open-source desktop app for Windows (GPL-3.0-only) that brings together your Steam
playtime, achievements, and library. This policy explains what data the app handles, what is sent to
**Güire Cloud** (the project's own Cloudflare Worker and D1 database), and what stays on your computer.

## Summary

- Güire is **local-first**: your library, achievements, sessions, and settings are stored on your PC.
- You sign in with **Steam OpenID**; Güire never sees or stores your Steam password.
- Cloud sync and social features are **optional** and only work with the account you sign in with.
- Güire has **no advertising, no analytics, and no tracking SDKs**, and does not sell or share personal
  data with third parties for marketing.
- You can delete your account and synced data from **Settings → 06 Session**.

## Data stored on your computer

The app keeps a local SQLite database and settings in `%LOCALAPPDATA%\Guire\data`:

- Steam library, playtime, achievements, friends, and profile data read from Steam.
- Your personal collection (status, rating, platform, hours, completion dates, private notes and
  reviews, external games) and play sessions recorded on this PC.
- Preferences (language, game widget, window state) and backup copies of the local database.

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
  platform, hours, completion dates, notes, and legacy fields), **Metas** (goals), recent play
  sessions (completed sessions of 5 minutes or more), and your profile Top 5 and all-time favorite.
- **Social features you choose to use:** your live presence ("playing now" and friends' recent
  sessions), reviews you publish in **Reseñas de amigos** (with your Steam name and avatar), and
  challenges and replies you send or receive, including any screenshot you attach to a challenge
  reply. Published reviews and challenge content are visible to your Steam friends who use Güire
  (friendship is verified on the server).
- **Problem reports:** the message you write, optional screenshot, app version, screen name, and
  SteamID if you are signed in.
- **Usage meter:** aggregated daily counters (UTC day, request count, database rows read/written, and
  database size) used to keep the service within its free/paid limits. It does not record IP
  addresses or identities.

The full Steam library, achievements, and friends list are not stored in Güire Cloud: they are read
from Steam on each device. App preferences (language, widget) and supporter status stay local.

## Catalog search (IGDB)

When you search the global catalog, only the search text is sent through the Güire Cloud proxy to
IGDB (Twitch). IGDB credentials stay on the server. No Backloggd endpoint is called.

## Service providers

- **Cloudflare** hosts Güire Cloud (Workers, D1) and, like any web host, processes technical request
  data (such as IP address, headers, and timestamps) to deliver and protect the service under
  Cloudflare's own policies.
- **Steam / Valve** provides sign-in, game data, and store data.
- **Twitch / IGDB** provides global catalog metadata.
- **GitHub** hosts the source code, releases, and update manifests.
- **Ko-fi** is linked optionally so you can support the project; opening it takes you to Ko-fi's
  site under its own terms and privacy policy. Güire does not track or register contributions.

Güire does not use advertising networks or third-party analytics, and does not sell personal data.

## Data retention and deletion

- You can deactivate or permanently delete your account in **Settings → 06 Session** (or the
  equivalent screen in your language). Deleting your account removes your local data and requests
  deletion of your Güire Cloud data (playtime sync, synced collection, goals, sessions, favorites,
  presence, published reviews, and challenges).
- Problem reports are kept to fix issues and are removed on request.
- Backups on your PC remain until you delete them.

## Security

- Cloud tokens are stored hashed, expire, and are revoked on sign-out.
- The app verifies the Ed25519 signature of every update installer before running it.
- No API keys or secrets are shipped in the app.

## Children

Güire is not directed to children under 13, and we do not knowingly collect personal data from
them.

## Changes

We may update this policy as the app evolves. Changes are published in this repository with a new
"Last updated" date.

## Contact

Questions or data requests: open an issue at
<https://github.com/ChiguireDigital/guire/issues> or use the in-app problem report form.
