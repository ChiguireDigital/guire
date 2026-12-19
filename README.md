<div align="center">
  <img src="docs/screenshots/02-inicio.png" alt="Güire — Home" width="100%">
</div>

# Güire

A desktop app for Windows that brings together your Steam playtime, achievements, and library in a clean, orderly interface.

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

Güire connects to your Steam account through **Steam OpenID** and shows your activity in one place: playtime by day, week, month, and year, achievements and platinums by year, your full library, per-game details, and library comparison with friends. Beyond Steam, **Mis juegos** is your personal cross-platform repertoire: search the global catalog (IGDB + Steam store) in **Juegos externos**, add any game, and keep your own status, rating, hours, review and private notes.

It also includes a **demo account** with sample data so you can try the app without connecting Steam. The interface is available in **Spanish, English, Portuguese (Brazil), French, and German**; new installations open in English, and any language already saved on the computer (including Spanish) is kept. The app uses its own borderless window with a base size of 1200 × 740.

## Screenshots

| Home | Achievements |
|---|---|
| ![Home](docs/screenshots/02-inicio.png) | ![Achievements](docs/screenshots/09-logros.png) |
| **My games** | **Game detail** |
| ![My games](docs/screenshots/10-mis-juegos.png) | ![Detail](docs/screenshots/11-detalle-juego.png) |
| **Friends and comparison** | **Settings** |
| ![Friends](docs/screenshots/12-amigos.png) | ![Settings](docs/screenshots/14-ajustes.png) |

More screenshots in [`docs/screenshots/`](docs/screenshots): sign-in, playtime by day/week/month/year, platinums by year, Almost 100%, library comparison, support modal, mobile views, and the taskbar game widget (`18-game-widget.png`).

## Download and installation

1. Click [**Download the latest version for Windows**](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe). The installer downloads directly as `Guire_x64-setup.exe` — you don't need to look for files on GitHub. (To browse all versions, open [GitHub Releases](https://github.com/ChiguireDigital/guire/releases/latest).)
2. Run the installer. It installs only for your user in `%LOCALAPPDATA%\Güire` and does not require administrator permissions.
3. Open Güire and choose **Sign in with Steam** or **Enter with demo account**.

> **SmartScreen:** the installer does not have a Microsoft Authenticode certificate, so Windows may show a warning. Click **More info → Run anyway**. Automatic updates are signed and verified before installation.

Requirements: 64-bit Windows 10/11 with WebView2. To sync your activity, your Steam profile and game details must be set to **Public**, and you should turn off **"Always keep my total playtime private"**. If that option is enabled, Steam returns 0 hours to the API: Güire then uses the hours Steam stores on your computer and notifies you so you can recover the full history. The guide explains how to do this.

### Updates

Güire checks for updates automatically shortly after launch and every 5 minutes (through Güire Cloud's mirror first, with GitHub Releases as fallback). When a new version is available, the sidebar and **Settings → 03 Updates** panel show **Update available**; click it to download the signed installer, install it, and restart while keeping your data and session. Transient connection errors are retried automatically, and any network error is shown in your language instead of as a raw technical message.

## Features

- **Home:** summary with total hours, most-played game, playtime by day/week/month/year with Top 5, achievements by year, and Almost 100%.
- **Achievements:** My platinums, Almost 100%, achievements by year with platinum details, and a table of games with achievements.
- **My games:** personal repertoire in a cover grid with search, filters (All, Played, Unplayed, With achievements, Free), sorting, achievement progress, Steam + external games, and personal status/rating/review badges. External cards show hours played (no percentage bar), status, platform and review snippet; click to open their detail page or use the notebook button to edit notes. The **Rush de notas** tab quickly walks through games without notes, and the **Metas** sidebar section tracks games finished per period using each game's completion date.
- **External games:** global catalog search (IGDB, the same metadata source Backloggd uses, plus the Steam store) to add any game from any platform to **Mis juegos** with status, 1–10 rating, platform, hours, review and private notes. Falls back to Steam store search when IGDB is not configured yet. Every catalog card links to its detail page (**Ver detalle y reseñas**) even before adding the game.
- **Detail:** Steam game sheet with art, achievement plan, achievement list with real icons, and a **Personal note** panel; external games get the same dossier template (hero, tags, rating ring, personal note, actions) without Steam-only blocks, plus **Friends' reviews** shared through Güire Cloud (by Steam appid when available, or by `igdb:<id>` for games without a Steam appid such as *GTA VI*). External details and their reviews can be opened without adding the game to Mis juegos; **Agregar a Mis juegos** from the detail page updates it in place.
- **Friends:** list with filter and library comparison (shared games, hours and trophies for both).
- **Settings:** Steam account, optional support, updates, privacy, help, and session.
- **Desktop:** borderless window with custom controls, a **Playing** indicator when a game is open, a small always-on-top **game widget** near the taskbar with the game cover and live session timer (toggle with **Alt+A** or in **Settings**), system tray, automatic start with Windows in the background, and built-in updates.
- **Support:** in-app form to report a problem with a description and an optional screenshot, plus optional support methods such as Ko-fi.

## What's new in 0.16.4

- **Sharper share card:** the friends share card is now generated at 2× resolution (2400×1520) and the Güire logo is drawn crisp without the shadow that made it look blurry.

## What's new in 0.16.3

- **Friends share card redesigned:** the card now has the game's wide artwork as a dimmed background (never the cover), keeps the cover untouched, drops the footer (logo, "güire" and GitHub link), the date line and the "Trophy comparison" labels, and uses square panels and a square gold frame.

## What's new in 0.16.2

- **Fixed inflated session time:** if Güire had been closed while a game was running, the old start timestamp could be reused when you started the same game again later (for example 26 min shown for a ~5 min session). The saved start is now only reused on an immediate restart while that same game is still running, and discarded as soon as startup sees no game running.

## What's new in 0.16.1

- **Hotfix for the game widget:** on 0.16.0 the lazy widget could freeze the window when a game started and never appear. The widget now loads correctly while a game is running and is destroyed when idle; darting it off/on from Settings recreates it.
- **English metadata for existing libraries:** old Spanish genre/description rows are quietly refreshed to English in the background during light sync (no manual full sync needed).

## What's new in 0.16.0

- **Rush de notas fixed:** the form now resets between games (notes, review, date and rating no longer carry over), and rating is optional again — press **Puntuar** to use the 1–10 review slider or leave the game unrated when you only want to save notes.
- **Better external catalog:** only real games are listed (Steam hardware/software/soundtracks are filtered out), new Steam releases get official covers, cover fallbacks never stay stuck, and there is a source filter (All / IGDB / Steam).
- **Sleep tracking fixed end-to-end:** recorded sessions, “Jugando ahora”, cloud presence and the sessions friends see no longer count time while the PC was asleep.
- **Export, backup and import (Settings → 07 Your data):** export your collection as CSV, download a JSON backup (collection, goals, preferences) and import Backloggd-style CSV/JSON files with a local preview and merge without duplicates.
- **Privacy and robustness:** cloud tokens expire after 180 days and are revoked on sign-out; account deletion retries safely; automatic database backup before upgrades; the local engine restarts by itself if it crashes; timestamped logs and an “Open data folder” shortcut.
- **Accuracy:** free-only Steam accounts are classified correctly, refunded/removed games leave the library (personal notes are kept as external entries), Steam metadata is fetched in English with genres translated in the UI, achievements by year use Lima time, and an explicit completion day 1 is shown as day 1.
- **Performance:** consolidated cloud polling, batched Worker usage counter, lazily loaded Steam Trading Cards, cached reviews and a game widget that only exists while a game is running (lower memory use at idle).
- **Interface:** localized tray menu in 5 languages, a working **Open and sync** tray action, Alt+A only captured while playing, installer in 5 languages, release notes shown in the updates panel, and a personal status filter in Mis juegos.

## What's new in 0.15.2

- **Rush de notas:** the 1–10 score now uses the same slider as the game-detail review form (big value, golden bar with 1–5–10 scale, decimals). Owned Steam games no longer show **Platform** or **Hours played** in Rush or in the personal note editor, because Steam already provides them; those fields appear only for external games.

## What's new in 0.15.1

- **Faster Home & live updates:** `/api/live` and `/api/dashboard` share a live cache with background refresh, so Home loads quickly and the 4-second live poll no longer blocks on a cloud request every time per tab.
- **Instant update detection:** Güire Cloud 1.5.1 removed a forced 30-second cache on the updater manifest, so new versions show up immediately in **Update available**. Includes all 0.15.0 features (playtime day fix, Rush de notas, Metas, completion dates and performance work).

## What's new in 0.15.0

- **Playtime day fix:** playtime deltas are credited to the day the game was last played (Steam `lastPlayed`, Lima time) instead of the day the sync ran, so playing before sleeping no longer shows up as “played today” after waking up. The desktop tracker also excludes PC sleep/hibernation time from the current/recent session timer. Güire Cloud 1.5.0 uses the same date attribution so offline events are not duplicated.
- **Rush de notas:** a third tab in **Colección** that walks you through every game in **Mis juegos** without a note/review/rating (Steam and external games). Fill rating, status, platform, hours, completion month/day, review and private notes, then **Guardar y siguiente** (or `Ctrl + Enter`); **Siguiente sin guardar** skips; progress and remaining count are shown.
- **Metas:** new **Metas** item in the main sidebar. Create goals with a month range (e.g. January–June 2027) and a target number of games; games automatically count when their **completion date** falls inside the period. Cards show progress, status (Active, Upcoming, Completed, Missed), remaining/over-target text and the finished games with covers, dates and ratings.
- **Completion date on every game:** the personal note editor (and Rush de notas) now has **Terminado (mes y año)** + optional day; the date appears as a “Terminado …” tag on Steam and external detail pages and feeds Metas automatically.
- **Performance & resources:** faster SQLite settings and new indexes, cached Steam paid-game IDs and `localconfig.vdf` reads, throttled price/art checks, smaller art batches and less frequent local account reads in the tray thread.
- **Backloggd import (info):** Backloggd has no native CSV export yet (it is on their roadmap); the planned Güire CSV/JSON importer flow is documented in `docs/BACKLOGGD.md`.

## What's new in 0.14.2

- **See external game details without adding them:** in **Juegos externos**, click a card's cover/title or **Ver detalle y reseñas** to open a game's dossier and its **Reseñas de amigos** even if the game is not in your **Mis juegos**. A friend without *GTA VI* in their collection can open its page and read their Steam friends' reviews, and can even publish/update/delete their own social review without auto-adding the game.
- **Add from the detail page:** when the game isn't in your collection, the hero shows **Agregar a Mis juegos** and the personal panel offers **Añadir a mi colección**; saving the editor updates the page in place with your status, rating ring, hours and personal note.
- **Güire Cloud 1.4.2 & local cache:** catalog searches cache metadata locally, and `POST /igdb/search` accepts `{ id }` for single-game IGDB lookups (`game:<id>` D1 cache) so direct detail links resolve even for games never added to your collection; Steam store games fall back to Steam appdetails.
- **Design refinements** across catalog cards, the non-collection external hero/personal panel and review states, with mobile support.

## What's new in 0.14.1

- **Full detail page for external games:** clicking an external game in **Mis juegos** (such as *GTA VI* or *Horizon Forbidden West*) opens the same dossier template as a Steam game: cover/backdrop hero, source/status/rating/genre tags, summary, hours/platform/release year, personal rating ring, **Editar nota** and **Ver en IGDB/Steam**, the **Nota personal** panel and **Reseñas de amigos** at the bottom. Steam-only blocks (Steam review summary, price, trading cards, challenge a friend, last played, achievements/platinum) are omitted.
- **External cards in Mis juegos:** cards now show hours played (`100 h`, no percentage bar), status, platform and review snippet; the notebook button edits the note and clicking the card opens its detail page.
- **Friends' reviews for external games:** you and your Steam friends can publish, update and delete 1–10 reviews with text on external game detail pages. Games with a Steam appid reuse the Steam appid review thread; games without a Steam appid (for example *GTA VI*) use `igdb:<id>` keys stored in Güire Cloud 1.4.1's new `game_reviews` table (only the author and Steam friends can see them).
- **Design refinements** across the external dossier page and review states, with mobile support.

## What's new in 0.14.0

- **Personal collection beyond Steam:** **Colección** now has **Mis juegos** and **Juegos externos**. Search the global catalog (IGDB + Steam store), add any game (including unreleased or console-only titles such as *GTA VI*) to **Mis juegos**, and give it a status (Played, Playing, Completed, Pending, Wishlist, Dropped), 1–10 rating, platform, hours, review and private notes.
- **Notes for every game:** Steam library games can also have personal notes from the notebook button on each card or the **Personal note** panel on the game detail page. External games are merged into the same repertoire view with search, filters, sorting, edit and remove; an IGDB game you already own on Steam merges into your Steam entry instead of duplicating it.
- **Güire Cloud 1.4.0 (IGDB proxy):** the creator panel has a **Catálogo IGDB** section to connect Twitch credentials (validated live, secret stored only in D1 and never sent to the app), with OAuth token cache, 4 req/s throttle and D1 result cache. Without credentials, the app still searches and adds Steam store games and explains that the global catalog is not connected yet.
- **Backloggd import research:** no Backloggd scraper is bundled; Backloggd's Terms of Service and `robots.txt` restrict automated access to its pages and internal API. The research and recommended compliant migration paths (CSV/JSON import, partnership) are documented in [`docs/BACKLOGGD.md`](docs/BACKLOGGD.md).
- **Design refinements** across the collection tabs, catalog cards, entry editor modal and game detail personal-note panel, with responsive layouts.

## What's new in 0.13.3

- **Squared Home focus card:** the **Jugando ahora / Último jugado** card now has sharp corners instead of rounded borders, keeping the same size and live behavior.

## What's new in 0.13.2

- **Último jugado = Más jugado:** the Home focus card now matches the Most played card in size and proportions, with a compact 3-row Recent sessions panel beside it.
- **Jugando ahora / Último jugado live:** while a Steam game is running, the focus card becomes **Jugando ahora** with a green live dot and **Sesión actual: X min**; when the game closes it returns to **Último jugado** with “última vez hace un momento”, without reloading.
- **Top-bar “Jugando” chip removed:** the playing indicator now lives only in the Home focus card.
- **Sidebar:** **Invite friends** moved to the bottom, directly above **Updates**.

## What's new in 0.13.1

- **Live updates:** Home refreshes recents sessions, friends' sessions and challenge notifications every 4 seconds; the Challenges page refreshes live every 4 seconds (new challenges, replies, completed status and screenshots appear without reloading); notification badges also refresh automatically.
- **Challenges fixed and improved:** official game covers load for all challenges (including games outside your library such as *Resident Evil Requiem* and *CONTROL Resonant*), and tapping the trophy row opens a popup with the trophy's icon, name, description, global rarity and a Steam guide link.
- **Friends' sessions covers fixed:** friend sessions from games outside your library now load their cover via StoreBrowse instead of a broken image.
- **Achievements by year:** expanding a year shows its games collapsed; tap a game to expand only that one.

## What's new in 0.13.0

- **Social layer on Güire Cloud 1.3.0:** **Friends' reviews** on every game detail (1–10 with decimals + optional text, only among Steam friends who use Güire), **Challenges** (challenge a friend to a trophy or platinum, notifications in the sidebar/top bar/Home/toast, reply with a screenshot), and **Friends' sessions** on Home (who is playing now + recent sessions of friends who use Güire).
- **Trading Cards on game detail:** a dedicated section below the achievement plan and achievement list with all cards in the set, real card images, owned cards in color, missing cards in gray, progress bar, and a Steam link.
- **Per-game compare/share button:** the comparison sheet no longer uses a game-picker menu; each game row ends with a small button that opens the comparison card. The card was redesigned and can be downloaded as PNG.
- **Recent sessions refresh instantly:** when a running Steam game closes, the top bar and Home sessions update within seconds, without restarting the app.
- **Back from detail:** returning from a game restores your previous library scroll position, search, filter, and sort.
- **Design refinements** across the comparison sheet, share card, game detail, Home, and Challenges.

## What's new in 0.12.0

- **Big feedback update:** expandable achievement years, fairer average completion (games played 30+ min), minutes below one hour everywhere, Last played + Recent sessions on Home, Refresh for the Steam friend list, downloadable comparison share cards, Invite friends in the sidebar, localized trophy names, Steam rating and Trading Cards link on game detail, scroll-preserving back navigation, and a low-resolution widget reposition fix.

## What's new in 0.11.14

- **Ghost game widget fixed:** the running game is now detected through Steam's `RunningAppID` value instead of per-app `Running` flags that could stay stuck after a Steam crash. The widget stays hidden outside a game and shows the correct game name (with a registry-name fallback).

## What's new in 0.11.13

- **Logo update:** the in-app emblem uses the higher-resolution artwork with dark outlines at the same sizes, and the Windows icon is now a circular crop of the full-color logo.

## What's new in 0.11.12

- **Larger logo and wordmark:** the brand mark and **Güire** text are bigger in the sidebar, login, onboarding, and Settings footer.

## What's new in 0.11.11

- **New logo:** inside the app, the emblem (gold circle, figures, and stars) appears on a transparent background without the red tile; the Windows app icon, installer, taskbar, and tray keep the complete artwork with the burgundy background.

## What's new in 0.11.10

- **Widget shortcut changed to Alt+A:** Alt+Z conflicted with NVIDIA's overlay, so the widget now toggles with **Alt+A** (Alt+Z is no longer captured). The Settings badge and the hint under the widget timer were updated in all five languages.

## What's new in 0.11.9

- **Steam sign-in fixed:** clicking your account or **Sign in with Steam** on the login screen now opens Steam's OpenID page instead of being blocked by the window's local-only navigation guard.
- **No widget on the login screen:** the game widget and its timer stay hidden until a user is signed in and hide immediately on sign-out.
- **Login screen design refinements:** small visual cleanup on the sign-in screen.

## What's new in 0.11.8

- **Automatic update checks:** Güire checks for new releases shortly after launch and every 5 minutes. When a newer version exists, the sidebar and Settings update panel show **Update available** (*Actualización disponible*); clicking it downloads, verifies, and installs the update as usual, without downloading automatically.

## What's new in 0.11.7

- **Visual design refinements in Settings:** small visual cleanup, with no functional changes.

## What's new in 0.11.6

- **Reliable updates:** the updater retries transient network failures (3 attempts for the check and for the download), uses a Cloudflare Worker mirror for the update manifest and installer with a D1-cached fallback manifest, and shows clear localized error messages instead of raw `error sending request for url (...)` text.

## What's new in 0.11.5

- **Compact game widget:** 20% smaller (195×69), the green dot next to **Playing** is removed, and a small hint under the timer shows **Alt+Z to hide** (localized in all 5 languages).

## What's new in 0.11.4

- **External links really open in the browser:** added the missing Tauri app-manifest/ACL permission (`allow-open-external`) so Ko-fi, PayPal, Steam, GitHub, release notes, and guide links launch the default browser from the installed app.
- **Alt+Z first-press reliability:** the low-level hook fallback also reads the Alt-down flag from the keyboard event itself.

## What's new in 0.11.3

- **Alt+Z works even when another app owns it:** if Windows reports Alt+Z as already registered (for example by the NVIDIA overlay), Güire uses a low-level keyboard hook while a game is running so Alt+Z still shows/hides the widget and does not open the other overlay at the same time.

## What's new in 0.11.2

- **Widget fits on screen:** the floating game widget now uses the real physical size of the window (including Windows display scaling) to dock at the bottom-right corner inside the work area, so it no longer clips off the right edge on HiDPI displays.
- **Alt+Z shortcut:** a global **Alt+Z** hotkey shows or hides the widget instantly while a game is running.
- **Settings switch:** new **Settings → Game widget** option (enabled by default) to turn the widget on or off, synced with the tray menu and saved in `widget.json`.
- **External links open in the browser:** Ko-fi, PayPal, Steam, GitHub, and guide links now open in the system default browser from the installed app.
- **Support modal simplified:** removed the “I already supported / record support” action and reference amounts; the modal only lists the available support methods with Copy/Open buttons.

## What's new in 0.11.1

- **Saved language now persists:** the installed app uses a random localhost port on every launch, so the language preference is now stored by the local backend (`GET/POST /api/prefs`) instead of relying only on per-origin `localStorage`. Fresh installs open in English and persist it; existing installations with accounts already present keep Spanish, and changing the language in **Settings → App language** survives restarts, updates, and applies to the game widget too.

## What's new in 0.11.0

- **English repository and English-first UI:** all documentation, comments, scripts, Worker/admin text, and desktop messages are now in English. Fresh installations open in English; Spanish (and the other languages) remain available in **Settings → App language**, and anyone who already had Spanish saved keeps it after updating.
- **Taskbar game widget:** while a Steam game is running, a small borderless always-on-top widget docks near the taskbar with the game's cover, its name, a **Playing** indicator, and a live timer for the current session. It hides automatically when the game closes, does not steal focus, and can be toggled from the tray menu (**Game widget**).
- **Recent screenshots in English:** the repository screenshots have been regenerated with the English interface, including the support modal (Ko-fi) and the game widget.
- **Ko-fi support:** the support modal publishes the Ko-fi link configured in Güire Cloud.

## What's new in 0.10.2

- **Prices in your Steam currency:** library value, cost per hour, and the price of each game are looked up in the store of your Steam account's country, in its real currency (soles in Peru, dollars in the U.S. or Venezuela, euros in Spain, reais in Brazil, etc.). If the country has no valid store or the currency cannot be resolved, **USD** is used as the global fallback currency.
- **Prices by country:** prices are stored per store/region in `game_prices` and updated in batches every 7 days, so multiple users on the same PC don't overwrite each other's currency. Library value still counts only your purchased games (no family library or free games) and now includes the price of every game in the library that has a price in your store.

## What's new in 0.10.1

- **Steam Family Library:** Güire reads the family group Steam stores in the client and adds the games shared by the other members to your library, with the **Family** label in My games and on the game page. The hours Güire shows for those games are yours (from the Steam client), never the owner's. New shared games enter as a baseline without counting their history as today's hours, and their subsequent minutes are recorded by day.
- **Daily playtime counter:** Home refreshes on its own every 30 seconds and when you return to the window, without restarting the app. When a game closes, the local engine syncs immediately and does so again 30 seconds later to record the minutes Steam just saved as soon as possible.

## What's new in 0.10.0

- **Five languages:** Spanish, English, Portuguese (Brazil), French, and German. The selector is in **Settings → App language**, is saved on your computer, and instantly switches the entire interface, numbers, dates, and country names.
- **Covers that fit:** Güire fetches official Steam vertical capsules in batches (including new games with hashed assets, such as *Death Stranding 2* or *Control Resonant*), uses 2:3 frames, and, if only horizontal art is available, displays it contained on a dark background without cropping the title.
- **Fixed playtime:** if an account went from hidden hours to public, its history is no longer counted as hours played today. The first time hours appear they are taken as a baseline, and new minutes are recorded by day. The inflated cloud history was also cleaned up.
- **Faster loading:** Home responds instantly without waiting for Steam, images use lightweight versions (600×900 cover and 2x header instead of 2x backgrounds up to 2 MB), avatars load at medium size and only when visible, screens are split by route, and previously visited data is reused.
- **Stronger security:** the local server listens only on `127.0.0.1`, validates `Host` and `Origin`, adds CSP and security headers, limits request size, and protects OpenID sign-in with single-use state. Güire Cloud 1.2.2 adds rate limits, body limits, PBKDF2 hashing for the creator panel, and strict OpenID validation.
- **Performance:** the **Playing** indicator is read from a file updated by the native process (without spawning `reg query` each time), periodic queries are reduced, and missing art is filled in in the background.

## What's new in 0.9.7

- **Visible hours on accounts with total playtime private:** if your Steam account has "Always keep my total playtime private" enabled, the Steam API returns 0 hours for all games. Güire now reads the hours the Steam client stores on the PC and uses them as a fallback, never overwriting the ones the API provides.
- **Clear notice on Home:** when Steam hides total playtime, the app says so and explains how to turn that option off in Steam to recover the full history on all computers.
- **No lost hours or false spikes:** stored hours can no longer go backwards due to a one-off API failure, and the first upload after recovering hidden hours sets the baseline in Güire Cloud without counting them as hours played today.
- **Recent playtime and last played:** they are also recovered from the Steam client when the API does not provide them.

## What's new in 0.9.6

- **Requested style mix:** the refreshed look of **Login**, **sidebar**, **top bar**, **Friends/Compare**, and **My games** in a grid is kept; **Home**, **Achievements**, **Game detail**, **Settings**, and **First sync** return to the layout and look of 0.9.4.
- **Panels without rounded corners:** on the reverted screens, cards, panels, modals, and notices keep the previous layout but with square corners.
- **Gold and animations are back:** gold accents return to buttons and labels (DEMO, OPTIONAL, version, medals, rings, bars) along with the original animations for entry, bars, rings, and covers.
- **Logo and avatars:** the clean cream G with diaeresis and circular avatars are kept throughout the app.
- **My games in a grid:** the cover view is kept in ruled cells (6 columns on desktop, responsive on mobile) with filters and a progress bar.

Full history in [`CHANGELOG.md`](CHANGELOG.md).

## Privacy and data

- **Sign-in:** Steam OpenID. Güire never sees or stores your password.
- **Local data:** library, achievements, session, and settings are stored in `%LOCALAPPDATA%\Guire\data`, on your computer.
- **Sync:** only hours by day and game are shared between your devices. Library, achievements, and friends are read from Steam on each device.
- **Delete account:** **Settings → 06 Session** deletes local and sync data.
- **Steam:** Güire is not affiliated with Valve or Steam. Steam is a trademark of Valve Corporation. Data and images are displayed per the Steam Web API and the Steam store.

## License

Güire is free software under **GNU General Public License v3.0-only**. You can use, study, share, and improve the code; modified versions must remain under the same license. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Made by **Chigüire**.
