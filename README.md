<div align="center">
  <img src="docs/screenshots/v1.0/01-inicio.png" alt="Güire — Home" width="100%">
</div>

# Güire

A free, open-source Windows desktop app that brings your Steam playtime, achievements, library, friends and personal collection into one clean, orderly interface.

[![Latest version](https://img.shields.io/github/v/release/ChiguireDigital/guire?style=flat-square&color=6E1428&label=download)](https://github.com/ChiguireDigital/guire/releases/latest)
[![License](https://img.shields.io/badge/license-GPL--3.0--only-6E1428?style=flat-square)](LICENSE)
[![Windows 10/11 x64](https://img.shields.io/badge/Windows-10%2F11%20x64-130A0D?style=flat-square)](#download-and-installation)

<p align="center">
  <a href="https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe">
    <img src="https://img.shields.io/badge/Download_G%C3%BCire_for_Windows-latest_version-6E1428?style=for-the-badge&labelColor=090405" alt="Download Güire for Windows — latest version">
  </a>
</p>

[**⬇ Download the latest version for Windows (.exe)**](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe) · [User guide](docs/GUIA.md) · [Report an issue](https://github.com/ChiguireDigital/guire/issues) · [License](LICENSE)

---

## Description

Güire connects to your Steam account through **Steam OpenID** and shows your activity in one place: playtime by day, week, month and year, achievements and platinums by year, your full library, per-game details, friends' sessions, library comparison and challenges. Beyond Steam, **Mis juegos** is your personal cross-platform repertoire: search the global catalog (IGDB + Steam store) in **Juegos externos**, add any game, publish public reviews, and keep platform, hours and completion date. A generic CSV importer (**Importar reseñas**) brings games, star ratings and reviews from any spreadsheet and publishes them as public reviews.

The interface is available in **Spanish, English, Portuguese (Brazil), French and German**; new installations open in English, and any language already saved on the computer is kept. The app uses its own borderless window with a base size of 1200 × 740.

## Screenshots

| Home | My games |
|---|---|
| ![Home](docs/screenshots/v1.0/01-inicio.png) | ![My games](docs/screenshots/v1.0/02-mis-juegos.png) |
| **Achievements** | **Game detail** |
| ![Achievements](docs/screenshots/v1.0/03-logros.png) | ![Game detail](docs/screenshots/v1.0/04-detalle-juego.png) |
| **Friends and comparison** | **Settings** |
| ![Friends](docs/screenshots/v1.0/05-amigos.png) | ![Settings](docs/screenshots/v1.0/10-ajustes.png) |

More real-account screenshots in [`docs/screenshots/v1.0/`](docs/screenshots/v1.0): Metas, Retos, external catalog, library comparison and the share card.

## Download and installation

1. Click [**Download the latest version for Windows**](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe). The installer downloads directly as `Guire_x64-setup.exe` — you don't need to look for files on GitHub. (To browse all versions, open [GitHub Releases](https://github.com/ChiguireDigital/guire/releases/latest).)
2. Run the installer. It installs only for your user in `%LOCALAPPDATA%\Güire` and does not require administrator permissions.
3. Open Güire and click **Sign in with Steam**. If Steam accounts are already detected on your computer, they appear as quick sign-in options too.

> **SmartScreen:** the installer does not have a Microsoft Authenticode certificate, so Windows may show a warning. Click **More info → Run anyway**. Automatic updates are signed and verified before installation.

Requirements: 64-bit Windows 10/11 with WebView2. To sync your activity, your Steam profile and game details must be set to **Public**, and you should turn off **"Always keep my total playtime private"**. If that option is enabled, Steam returns 0 hours to the API: Güire then uses the hours Steam stores on your computer and notifies you so you can recover the full history. The guide explains how to do this. Full download details and code signing information: [`docs/DOWNLOAD.md`](docs/DOWNLOAD.md).

### Updates

Güire checks for updates automatically shortly after launch and every 5 minutes (through Güire Cloud's mirror first, with GitHub Releases as fallback). When a new version is available, the sidebar and **Settings → 03 Updates** panel show **Update available**; click it to download the signed installer, install it, and restart while keeping your data and session. Announcements include the release notes, and network errors are shown in your language.

## Features

- **Fast and local-first:** every screen paints from the local SQLite database first and revalidates with Güire Cloud in the background, so navigation does not wait on web requests. Game details open immediately and load reviews right after, feeds/profiles/recent sessions are cached, Mis juegos computes pending reviews with one tiny call, and the embedded UI assets are served Brotli-compressed (main JS ~381 KB → ~112 KB, CSS ~306 KB → ~49 KB) with immutable cache.
- **Home:** total hours, games, achievements and library value, most-played game, playtime by day/week/month/year with Top 5, recent sessions, achievements by year, and Almost 100%.
- **Achievements:** My platinums, Almost 100%, achievements by year with platinum details, and a table of games with achievements.
- **Mis juegos:** personal repertoire in a cover grid with search, filters (All, Played, Unplayed, With achievements, Free), sorting (hours, name, completion, recent, Steam reviews best/worst first), achievement progress and Steam + external games. The notebook button opens the collection editor (platform, hours and optional completion month/day) for any Steam or external game, and **Metas** tracks games finished per period using completion dates. Owned Steam games can keep **Usar horas de Steam** (normal Steam hours with achievement progress) or switch to **Horas personalizadas**, which stores the extra hours (custom total − current Steam hours) and shows **current Steam hours + extra hours**, so custom hours keep growing with new Steam playtime and are used for hours sorting, filters and game detail; switching back to Steam hours restores the normal display. External games and copies keep fixed manual hours. Your collection — including external games and their platform, hours, completion dates and notes — syncs across your devices through Güire Cloud.
- **Juegos externos:** global catalog search (IGDB plus the Steam store) to add any game from any platform to Mis juegos. Steam store games you do not own yet appear alongside their IGDB result as their own **Steam** card (for example *Silver Pines*, Steam appid 2333000) so you can add the Steam version directly, while Steam games already in your library or collection stay as a single card. Games you already own on Steam can also be added as an **external copy** with their own platform, hours, completion date and notes, shown as a separate card without touching Steam hours, achievements or notes; external games and copies sync across your devices. Every catalog card opens a detail page with **friends' reviews** even before adding the game; the external detail hero adds it to the collection or reopens the editor, and offers **Añadir al Top 5** / **Quitar del Top 5** like Steam game pages.
- **Importar reseñas:** fourth tab in Mis juegos to upload a generic CSV (`juego`/title, `estrellas`/stars 1–5 in 0.5 steps, optional `reseña`/review text, optional `url` ignored; UTF-8 BOM, quoted commas and newlines supported; up to 2,000 rows). The preview is two-phase for large libraries: local Steam/existing matches appear immediately and uncached catalog titles are searched in batches with live progress ("Buscando en el catálogo… X/Y"), so there is no hard search limit. Every row gets checkboxes and, when needed, candidate targets: the owned Steam game (including edition matches such as Control vs Control Ultimate Edition, Final Fantasy VII Remake vs Intergrade or Death Stranding vs Director's Cut) or the external catalog game (IGDB + Steam store, including DLCs; edition/localized titles and exact base-game names such as Cars or Genshin Impact are resolved with fallbacks). When an unowned catalog game exists on Steam, both an **IGDB copy** and an external **Steam copy** are offered with the Steam copy focused by default (for example Red Dead Redemption), so you can add the Steam version as an external game and attach your review, platform and hours even before buying it. Imports are saved to Güire Cloud before completion, so switching devices restores the full imported collection and public reviews; **Rush de notas** also includes imported games that still have no public review. Stars convert to Güire's 1–10 scale (stars × 2: 0.5→1 … 5→10) and are published as **public reviews** on the owned Steam game or on the external entry (added to Mis juegos if missing); rows without stars or review only add the external game when it is not in your Steam library, and duplicate rows pointing to the same game are skipped and reported. Existing entries and collection data are preserved, re-importing is idempotent, and nothing is fetched from third-party profile sites: only the CSV you choose is processed. Public review text written in the app supports up to **4,000 characters**; CSV/Backlog-imported reviews longer than 4,000 are accepted as an exception (up to **50,000 characters**, full text preserved). Long reviews collapse with **Leer más / Leer menos** in game details, external details, the reviews feed and profiles.
- **Game detail:** Steam game sheet with hero artwork, achievement plan, achievements with real icons (separated into **Base game** and every extra Steam Achievement Set — DLCs and free/extra sets, keeping their original Steam names in every language — each with its own count and progress, plus an **All** view), Trading Cards, and **reviews** with **Friends’ reviews** / **General reviews** scope buttons, likes, and a paginated likes list (Todos / Amigos tabs, 50 per page), shared through Güire Cloud (by Steam appid or `igdb:<id>` for games without a Steam appid such as *GTA VI*). Includes a **Mapa interactivo** panel (Map Genie official iframe; full catalog of 279 games / 849 maps, with map tabs for multi-map games such as ELDEN RING, ARC Raiders or Final Fantasy XIV) below the achievements and, on external games, between the hero and reviews, with fullscreen overlay, a **Leyenda** button that opens Map Genie's full legend/filters in fullscreen, and an "Abrir en Map Genie" shortcut.
- **Friends:** friends list with search, active/recent sessions, library comparison (shared games, hours and trophies for both), and a **share card** generated at 2400×1520 with the game's wide artwork, square panels, a gold frame and a crisp Güire logo.
- **Reseñas:** a social reviews feed in the main menu (All / Mine / From friends, search, per-tab **Positive / Negative** sorting, likes and likers list) with square-corner cards mixing Steam reviews and external IGDB/Steam games, linked authors and games, counts and pagination. External reviews show the platform saved on the game in your collection (or **Externo** when none is set).
- **Listas:** custom game lists from the sidebar (under Metas) that start empty; add games from your library (instant local search) or the external catalog (Steam/IGDB), remove them, rename or delete the list, and sync everything across devices with Güire Cloud. List cards show the exact game count.
- **Notificaciones:** top-bar bell opens a notification box (no longer jumps straight to Challenges) with unread badge, **Marcar todas como leídas**, pagination and click-through. It covers challenges (new challenge, replies, completed, declined) and likes on your public reviews; read state and challenge seen flags stay in sync, and the list loads 30 at a time. Only challenges and review likes generate notifications for now.
- **Likes list:** the likes count on any review opens a modal with **Todos / Amigos** tabs, per-tab counts, friend tags, and pages of 50 likes with **Ver más**.
- **Amigos:** the local friend roster now syncs up to 1000 Steam friends (previously 150) and serves cached friends immediately while refreshing in the background, with negative backoff when Steam/cloud is unavailable.
- **Profiles:** click any friend (or an author in the feed) to open their profile: Steam profile background cover, review count/average, their **Top 5 favorite games** showcase, common games and hours, their public reviews and a shortcut to the full library comparison. Click your user chip to open **Mi perfil**, with your own reviews, top games and summary, **Editar portada** to drag, zoom (wheel/slider, 100–250%) and save your cover framing to Güire Cloud so friends see it too, and a **Top 5 juegos favoritos** section with five slots. Add or remove any Steam or external game from **Añadir al Top 5 / Quitar del Top 5** on its detail page (when the Top 5 is full the add button is hidden on other game pages; only a passive link to your profile is shown), then pick one entry as your **Favorito de siempre**: it gets a golden border and a small star perched on top, and can be changed or cleared at any time. Your Top 5 and all-time favorite sync across devices through Güire Cloud. Public reviews can be sorted best-first (**Positivas**) or worst-first (**Negativas**) with the two buttons under the review count, both on your profile and on friends' profiles. Animated Steam profile backgrounds play as muted looping videos on your profile and your friends' profiles (the static poster stays as immediate/fallback image, and users with reduced motion see only the image). Profiles fall back to a gradient if the Steam profile has no background or is private.
- **Retos:** challenge a friend to unlock a specific achievement or platinum (the friend picker is searchable and alphabetical, showing only the first 40 matches at a time), reply with messages and screenshots, decline a challenge by replying, and complete it only after **Verify trophy** checks with Steam that the challenged account unlocked the trophy (or every achievement for a platinum); track incoming/outgoing challenges with notifications.
- **Privacy and robustness:** Steam OpenID sign-in (no passwords stored), cloud tokens that expire after 180 days and are revoked on sign-out, automatic database backup before migrations, a local engine that restarts itself, timestamped/rotated logs, account deletion that verifies cloud cleanup, and localized sync errors.
- **Settings → 07 Tus datos:** export your collection as CSV, download a JSON backup (collection, goals, custom lists, preferences), import CSV/JSON files (title, rating, status, platform, hours, completion date, review, notes) with a local preview and merge without duplicates, and open the data folder.
- **Desktop:** borderless window with custom controls, a **Playing** indicator when a game is open, a small always-on-top **game widget** near the taskbar with the game cover and live session timer (toggle with **Alt+A** or in **Settings**), localized system tray, automatic start with Windows in the background (enabled by default; can be turned off in **Settings → Inicio con Windows**), and built-in signed updates.
- **Support:** in-app form to report a problem with a description and an optional screenshot, plus optional support methods such as Ko-fi.
- **Languages:** Spanish, English, Portuguese (Brazil), French and German across the app and installer.

## What's new in 1.2.9

This patch release removes the Banda sonora panel that was included in 1.2.8 without confirmation. Custom hours on owned Steam games keep growing with new Steam playtime, and everything else from 1.2.8, 1.2.7 and earlier remains included.

- **Banda sonora removed from stable:** the soundtrack search-links panel is not included in 1.2.9 while it remains unconfirmed; game details keep their **Mapa interactivo** panel.
- **Growing custom hours from 1.2.8:** **Horas personalizadas** on owned Steam games stores the extra hours (custom total − Steam hours) and displays **current Steam hours + extra hours**. Your existing custom totals stay the same after updating and then grow automatically with new Steam playtime (for example 75 h Steam + 24 h extra = 99 h today; 2 h more on Steam shows 101 h). External games and copies keep fixed manual hours; it syncs across devices through Güire Cloud and works in Mis juegos (cards, hours sorting and filters), game detail and the editor.
- **Everything from 1.2.7 and 1.2.6 included:** Map Genie interactive maps (279 games / 849 maps, **Leyenda** mode), **Positivas / Negativas** review sorting on profiles, the optional **Inicio con Windows** setting and the focus-free game widget from 1.2.6.

It also includes everything from 1.2.4 and 1.2.3: Importar reseñas, the Settings review-CSV redirect, Ko-fi-only support, animated Steam profile backgrounds, the Steam Trading Cards fix and the 5-minute minimum for recent sessions.

It also includes all the 1.2.1 features: cloud sync for goals and recent sessions, Top 5 favorites, CSV review imports and the faster, lighter app.

- **Metas and recent sessions in the cloud:** goals (with their progress from synced completion dates) and completed play sessions now sync between your computers; deleting a goal propagates too. The Home screen shows the same recent sessions everywhere.
- **Top 5 favorite games:** your profile now has a **Top 5 juegos favoritos** showcase with an all-time favorite (golden border and star). Add or remove games from any detail page; it syncs across devices and your friends can see it.
- **Importar reseñas (CSV import):** the fourth tab in **Mis juegos** reads generic game/review CSVs, matches Steam and external catalog games in batches, lets you publish public reviews and add external copies, and includes **Rush de notas** for pending reviews. Imported Backlog/CSV reviews longer than 4,000 characters are accepted up to 50,000 characters with **Leer más / Leer menos**.
- **External catalog:** Steam store games you do not own appear alongside IGDB results (for example *Silver Pines*), and external/copy games can have custom hours.
- **Until Dawn™ review fix:** opening a friend's Steam review for a game that is unavailable in your Steam store region no longer shows "Steam game not available".
- **Faster and lighter:** screens paint from local data first and sync in the background, reviews and profiles are cached, game details load reviews right after painting, and the embedded UI is compressed with Brotli/gzip (about half the initial transfer).

Full version history: [`CHANGELOG.md`](CHANGELOG.md) and [GitHub Releases](https://github.com/ChiguireDigital/guire/releases).

## Privacy and data

- **Sign-in:** Steam OpenID. Güire never sees or stores your password.
- **Local data:** library, achievements, session, settings, and rotating database backups (last 5 pre-upgrade copies and last 7 daily automatic copies) are stored in `%LOCALAPPDATA%\Guire\data`, on your computer.
- **Sync:** hours by day and game plus your personal collection (Steam completion data, external games, platform, hours, completion dates, notes and legacy fields), **Metas** (goals, including progress computed from synced completion dates), **custom lists**, **recent play sessions**, and your profile Top 5, all-time favorite and cover are shared between your devices through Güire Cloud, along with the social features you choose to use (friends' sessions, reviews, likes, challenges). The Steam library itself, achievements, and friends are read from Steam on each device; app preferences (language, widget) and supporter status stay local per PC.
- **Delete account:** **Settings → 06 Session** deletes local and sync data; problem reports are anonymized (SteamID unlinked) and kept for support unless you request deletion.
- **Third-party maps:** optional **Map Genie** interactive maps (`mapgenie.io`) are embedded on some game pages and may load their own ads, analytics and cookies (Legend mode loads the full Map Genie page). Güire itself has no ads, analytics or tracking SDKs.
- **Privacy policy:** [`PRIVACY.md`](PRIVACY.md), also linked from **Settings**.
- **Steam:** Güire is not affiliated with Valve or Steam. Steam is a trademark of Valve Corporation. Data and images are displayed per the Steam Web API and the Steam store.

## Code signing policy

Release installers are built from source in GitHub Actions ([`.github/workflows/build-installer.yml`](.github/workflows/build-installer.yml)).

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [ChiguireDigital](https://github.com/ChiguireDigital)
- Approvers: [ChiguireDigital](https://github.com/ChiguireDigital)
- Privacy policy: [`PRIVACY.md`](PRIVACY.md)

## License

Güire is free software under **GNU General Public License v3.0-only**. You can use, study, share, and improve the code; modified versions must remain under the same license. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Made by **Chigüire**.
