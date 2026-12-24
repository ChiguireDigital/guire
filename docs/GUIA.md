# Güire User Guide

Güire is a free, open-source desktop app for Windows that brings together your Steam playtime, achievements, and library in a clean, orderly interface.

- **Download:** [latest version for Windows (direct .exe download)](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe)
- **Source code:** [github.com/ChiguireDigital/guire](https://github.com/ChiguireDigital/guire)
- **License:** GNU GPL v3.0-only

---

## 1. Installation

1. Click [Download the latest version for Windows](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe). The installer downloads directly as `Guire_x64-setup.exe` without navigating GitHub Releases. (You can also browse every version on [Releases](https://github.com/ChiguireDigital/guire/releases/latest).)
2. Run the installer. It installs only for your user in `%LOCALAPPDATA%\Güire` and does not ask for administrator permissions.
3. Open Güire from the Start menu or the desktop shortcut.

> **SmartScreen notice:** the installer does not have a Microsoft Authenticode certificate, so Windows may show "Windows protected your PC". Click **More info → Run anyway**. Automatic updates are signed and verified before installation.

Requirements: 64-bit Windows 10/11 with WebView2. You don't need to install Node.js or npm, or set up API keys.

---

## 2. Getting started

When you open Güire for the first time, you'll see the sign-in screen:

- **Sign in with Steam:** uses **Steam OpenID**. Güire never sees or stores your password; it only receives your SteamID64.
- If Güire detects Steam accounts on this computer, they will also appear as quick sign-in options.

### Your Steam profile must be public

For sync to read your library and achievements:

1. In Steam: your name → **View profile** → **Edit profile**.
2. Under **Privacy**, set **My profile** to **Public**.
3. On the same page, set **Game details** to **Public**.
4. Under **Game details**, also uncheck **"Always keep my total playtime private"**. If it is enabled, Steam returns 0 hours to any application; Güire can use the hours Steam stores on this PC and shows you a notice, but to recover the full history on all devices you should uncheck it.

Güire only reads public data through the Steam Web API. If your profile is private, the app will tell you with a notice. If only total playtime is hidden, Güire uses local Steam hours on this PC and notifies you on Home so you can turn that option off.

### First sync

After signing in with Steam, Güire opens the progress screen and syncs your profile, library, total hours, badges, friends, achievements, prices, and art for your most-played games. The first time may take one or two minutes depending on the size of your library.

Subsequent syncs are automatic and record new hours for the day. You can also force a full sync from **Settings → Sync now**.

---

## 3. The interface

The left sidebar contains:

- **Main:** Home, Achievements, Friends, Reviews, Challenges, **Metas** (goals), and **Listas** (custom lists, directly under Metas).
- **Collection:** My games and Settings.
- **Showcase:** the covers of your five most-played games.
- **Invite friends:** bottom of the sidebar, just above Updates (copy the download link/message or share it on WhatsApp, Telegram, or X).
- **Updates:** the **Update** button (see section 5).
- **Support the project:** access to optional support.
- **Your user:** name, years on Steam, and access to Settings.

The top bar shows the current path, the game search, the Challenges bell and your profile. Press `/` to focus the search and `Esc` to clear or exit. While a Steam game is running, its status is shown live in the Home focus card instead of a top-bar chip.

Each page has its own header and composition:

- **Home (Summary):** total hours figure, **Most played** card, a square-cornered focus card with the same size and proportions that shows **Último jugado** when no game is running and switches live to **Jugando ahora** (green live dot + current session time) while a Steam game is open, returning to **Último jugado** with “última vez…” when the game closes, **Recent sessions** (compact 3-row panel that updates as soon as a game closes, no restart needed), **Friends' sessions** (who is playing now and recent sessions from friends who use Güire, with their game covers), playtime by day/week/month/year with Top 5, achievements by year, game ranking, and Almost 100%. Recent sessions, friends' sessions and challenge notifications refresh automatically every few seconds while Home is visible; you do not need to reload the page.
- **Achievements:** summary, My platinums, Almost 100%, achievements by year (expand a year to see its games; every game starts collapsed and you expand only the ones you want to see its unlocked achievements, icons, dates, and tracked minutes), and table of games with achievements. The **Average completion** KPI counts only games you actually played (30+ minutes).
- **Metas (Goals):** create goals with a name, a month range (for example January–June 2027) and a target number of games to finish. Each game counts automatically when its completion date falls inside the period; cards show progress, percentage, status (Active, Upcoming, Completed, Missed), how many are left or if the goal was exceeded, and the finished games with covers, completion dates and ratings. You can edit or delete goals at any time; goals sync across your devices through Güire Cloud (including deletions), and their progress is computed from the synchronized completion dates of your collection.
- **Listas (Custom lists):** create your own game lists from scratch — for example *Juegos pendientes*, *Jugados este año* or *Mejores juegos de 2026*. A new list starts empty; open it and press **Añadir juegos** to add games from **Mi biblioteca** (owned Steam games and your external games, with instant local search) or from the **Externos** tab (search Steam and IGDB). Each list can hold up to 300 games; remove a game with its X button, rename or delete the list from its header (deletion asks for confirmation). Every game card links to its detail page. Lists sync across your devices through Güire Cloud (including deletions).
- **My games (Colección):** your personal repertoire in a cover grid with four tabs: **Mis juegos** (your Steam library plus every external game you add), **Juegos externos** (global catalog search), **Rush de notas**, and **Importar reseñas** (upload a generic CSV with `juego`/title, `estrellas`/stars 1–5 in 0.5 steps, optional `reseña`/review and optional `url` ignored; preview every row with checkboxes and choose the owned Steam game or external catalog candidate — including DLCs and IGDB copy vs external Steam copy when the game is on Steam, with the Steam copy focused by default — for edition/similarity cases; finished imports are saved to Güire Cloud so the full collection and public reviews follow you to other devices, and imported games without a review also appear in **Rush de notas**; stars convert with ×2 to Güire's 1–10 scale and publish as public reviews, unrated rows only add external games that are not in your library, and re-importing never duplicates games), and **Rush de notas** (a quick one-by-one pass through every game in Mis juegos that still has no rating, including external games added without a note; set the 1–10 rating with the same slider as the game-detail review form and the completion month/day — plus platform and hours only for external games, since Steam already provides those for its games — then **Guardar y siguiente** or `Ctrl + Enter`, or skip with **Siguiente sin guardar**). In the notebook editor for owned Steam games you can choose **Usar horas de Steam** (default) or **Horas personalizadas**, which show a manual hours value on the card like external games and can be switched back to Steam hours at any time. In **Mis juegos** you get search, filters (All, Played, Unplayed, With achievements, Free), sorting (hours, name, completion, recent, Steam reviews best/worst first with review % badges, my 1–10 rating highest/lowest first; games without data go last), an achievement progress bar in each Steam cell, and personal rating badges. External game cards show hours played (for example **100 h**, without a percentage bar), platform and personal rating; the notebook button on any card edits its rating, completion date, platform and hours, and clicking the card opens its detail page. Returning from a game detail restores your scroll position and filters.
- **External games (Juegos externos):** search the global catalog powered by **IGDB** (official IGDB API via Twitch) and the **Steam store**. Results show cover, year, genres, platforms and IGDB score; press **Agregar a Mis juegos** to add a game from any platform (including unreleased titles such as *GTA VI*) with 1–10 rating, platform, hours and completion date. Games you already own on Steam show **En tu biblioteca de Steam** and can receive a rating directly; an IGDB result that belongs to your Steam library is merged into the Steam game entry. Every card's cover/title and the **Ver detalle y reseñas** link open that game's detail page even if you have not added it to Mis juegos: you can read your friends' reviews and publish your own social review without adding it (adding is optional and available from the page itself). If IGDB credentials have not been configured yet, the tab explains it and still searches and adds Steam store games. Steam store games you do not own yet appear alongside their IGDB result as a separate **Steam** card (for example *Silver Pines*, appid 2333000) so you can add the Steam version directly; Steam games already in your library or collection remain a single card, and adding a Steam card saves an external Steam entry.
- **Game detail (Steam):** cover, art, Steam review rating, description, **completion date** (Terminado: month/year + optional day; used by Metas), achievement plan, achievement list with real icons grouped into **Base game** and each **DLC** set with its own count and progress (plus **All**; non-DLC Steam sets are included in Base game), a **Steam Trading Cards** section with every card in the set (owned cards in color, missing cards in gray, using the Steam player's card page), **Reseñas** (1–10 with decimals and optional text): the **Reseñas de amigos** and **Reseñas generales** buttons switch between reviews from your Güire friends and reviews from all Güire users for that game (general reviews load page by page with **Cargar más reseñas**), every review has a **Me gusta** button and a likes count button that opens the list of people who liked it, **Añadir al Top 5 / Quitar del Top 5** (when your Top 5 is full the add button is replaced by a passive **Top 5 completo · Ver mi Top 5** link), and **Challenge a friend** (trophy or platinum).
- **Game detail (external games):** external games open the same dossier template whether or not they are in your **Mis juegos** (from Mis juegos, a catalog card, **Ver detalle y reseñas**, or a direct `/juegos/ext/<source>/<id>` link): breadcrumb back to Mis juegos, cover and backdrop hero, source/status/rating/genre tags, title, summary, hours/platform/release year, personal rating ring, **Editar nota** (or **Agregar a Mis juegos** when not in your collection), **Ver en IGDB/Steam**, the **Nota personal** panel (including completion date), and **Reseñas de amigos** at the bottom. Steam-only information (Steam review summary, price, trading cards, challenge a friend, last played, achievements and platinum progress) is omitted. A game outside your collection shows an add prompt and no personal tags/rating ring/hours, but its friends' reviews and review composer are available; adding it from the page updates the detail in place. Reviews work on external games too: external games with a Steam appid use the same review thread as the Steam game, while games without a Steam appid (such as *GTA VI*) use an `igdb:<id>` key in Güire Cloud. The same **Reseñas de amigos / Reseñas generales** buttons and review likes are available, even if a friend has not added the game to Mis juegos. Like Steam pages, external detail pages include **Añadir al Top 5 / Quitar del Top 5** (hidden when your Top 5 is full and the game is not in it).
- **Top 5 favorites (Mi perfil and friend profiles):** **Mi perfil** shows a **Top 5 juegos favoritos** section under the profile hero with a clean title-only header and five slots (empty slots link to Mis juegos; cards show only the cover and game title, with no rank numbers or Steam/IGDB labels). Use **Elegir favorito** on a card to mark it as your **Favorito de siempre** — the card gets a golden border and a small star perched on its top edge (no extra text badge); choosing another card moves it and clicking the active star clears it. The X button removes a game (freeing a slot so the add button returns on game pages). Add or remove games from any Steam or external detail page. Friend profiles show the same Top 5 read-only (without edit controls) and hide the section if the friend has no favorites. The Top 5 and all-time favorite sync across devices through Güire Cloud.
- **Friends:** ruled roster with search, **Refresh** (also refreshes automatically when empty or older than 15 minutes), **Compare libraries** as a floating sheet (shared games, hours and trophies for both) and a small share button at the end of each game row that opens the redesigned downloadable comparison card.
- **Challenges:** received and sent challenges, pending/completed counters, notifications (bell + sidebar badge + Home banner + toast), and replies with optional screenshots. Replying to a challenge no longer completes it automatically: the challenged friend must press **Verificar trofeo**, and Güire Cloud checks with Steam that the trophy (or every achievement for a platinum) is unlocked before marking the challenge as completed — your Steam profile and game details must be public for verification. The incoming reply window also has **Rechazar reto**, which sends your message back and cancels the challenge as **Cancelado**. The list refreshes live every 10 seconds while the page is visible (new challenges, replies and screenshots appear without reloading). Each challenge shows the game's official cover; tap the trophy row to open a small popup with the trophy's name, description and global rarity (or the platinum requirement) and a link to find a guide on Steam.
- **Reviews (Reseñas):** feed of reviews from you and your friends with **All / Mine / From friends** tabs; each tab remembers its own **Positive / Negative** sorting filter (best or worst score first; the selected sort loads the remaining pages, up to the capped list with a notice) alongside the search box and refresh button. Each review card also shows its like button and likers count.
- **Settings:** language, time zone (system by default, fallback America/Lima; used for daily hours, streaks, goals and displayed dates without rewriting saved dates), widget, account, support, updates, privacy, help, session and **07 Your data** (export collection CSV, download a JSON backup, import CSV/JSON files with a local preview and a pre-import backup, list/restore automatic backups, and a shortcut to open the data folder).

**Rush de notas:** the form starts clean for every game (the previous game's notes, review, date and rating are never carried over). Rating is optional: press **Puntuar** to enable the 1-10 slider (or **Sin puntuación** to clear it); saving only notes leaves the game unrated.

### Language

In **Settings → App language** you can change the language of the entire interface between **Spanish, English, Portuguese (Brazil), French, and German**. New installations open in English; Güire keeps whatever language is already saved on the computer, so anyone who already had Spanish configured continues to see Spanish after updating. The change is immediate and saved on this computer. Game names and descriptions provided by Steam are shown in the language in which Steam returns them.

### Game widget

While a Steam game is running, Güire shows (by default) a small borderless, always-on-top widget docked in the bottom-right corner of the screen, just above the taskbar and tray. It displays the game's small cover, its name, a **Playing** indicator, and a live timer for the current session. It appears automatically when the game starts and hides when the game closes; it does not steal focus and does not appear as a separate taskbar button. Press **Alt+A** while playing to show or hide it at any time. You can also disable the feature from **Settings → Game widget** (switch on by default) or from the tray menu: right-click the Güire icon → **Game widget**.

Güire's window has no system title bar. Its base size is **1200 × 740** and you can move it by dragging the top bar. The top-right corner has the **minimize**, **maximize or restore**, and **close** controls. In narrow windows or on mobile, the sidebar opens as a slide-out panel.

---

## 4. Hours and sync

### How your hours are recorded

Steam stores the all-time total minutes per game, but not a daily breakdown. Güire stores a summary of your totals and, whenever it detects that a game has increased, records the difference on the corresponding day. That gives you hours by day, week, month, and year, plus a persistent history even if Steam forgets details.

If your account has **"Always keep my total playtime private"** enabled, the Steam Web API returns 0 hours for all games. In that case Güire reads the hours the Steam client keeps on this PC (`Steam/userdata/<account>/config/localconfig.vdf`) and uses them as a fallback; hours already stored never go backwards. The first sync after recovering them sets the baseline in the cloud without counting them as hours played today. To recover the full history (including hours played on other computers), turn that option off in Steam.

### Family-shared games (Steam Families)

If your account belongs to a Steam family group, Güire reads the group the Steam client stores in `localconfig.vdf` and queries each member's public library to add the games you share to **My games**, marked with the **Family** label. The hours Güire shows for a shared game are your own (the ones Steam stores in your account); it never adds the game owner's hours. The first time a shared game appears with hours already played, it is taken as a baseline and not counted as today's hours; from then on, every new minute is recorded by day. If a member stops sharing a game or becomes private, Güire keeps what is stored and updates the list on the next sync.

### Store currency and price

Your **library value**, **cost per hour**, and **price of each game** are shown in the currency of the Steam store that corresponds to your account's country:

- Güire detects your Steam account's country and checks prices in that store (for example, `S/` in Peru, `$` in the United States or Venezuela, `€` in Spain, `R$` in Brazil).
- If the country does not have a valid store or Steam does not return a recognizable currency, Güire uses **US dollars (USD)** as the global fallback currency.
- Prices are stored per country/region and updated in batches; the same game can have different prices for users in different countries on the same PC.
- Library value and cost per hour count **only your purchased games**: they do not include the family library or free games. It is an estimate using current store prices, not what you paid at the time.
- The demo uses the Peru store (soles) as an example.

### Playtime attributed to the right day

When Güire detects that a game's total playtime increased, it credits those minutes to the **day you last played the game** (using Steam's last-played timestamp in Peru time), not to the day the sync happened. If you play at night and the computer syncs or wakes up the next day, those minutes stay on the previous day instead of appearing as “played today.” The desktop tracker also ignores PC sleep/hibernation gaps when timing the current/recent session. Days already recorded before this fix are not rewritten automatically.

### When does the playtime counter update?

Steam does not write hours second by second: it updates playtime when you close the game or, during a session, as soon as the Steam client saves progress. Güire syncs automatically every minute while a game is open, when it detects that you closed it (and again 30 seconds later), and every four minutes while idle. The **Home** screen refreshes on its own every 30 seconds while visible and when you return to the window, so **you don't need to restart Güire** to see the counter go up; if you just closed a game, the minutes usually appear in less than a minute.

### Cross-device sync (PC ↔ laptop)

Güire syncs across all computers where you sign in with the same Steam account:

- **Hours by day and game:** the first time an account is linked, your current totals are stored as a baseline and past hours are not invented; positive increases are counted once, local events are merged by maximum per day/game, and both devices end up with the same consolidated history.
- **Personal collection, Metas (goals, including progress from synced completion dates), recent completed play sessions, and your profile Top 5 + all-time favorite:** shared through Güire Cloud with last-write-wins and deletion tombstones where needed.
- **Local-first screens:** reads answer instantly from your local database and refresh from Güire Cloud in the background. When you open **Metas**, **Mis juegos** or **Inicio**, any change made on another device is revalidated automatically within about a second, without making the screen wait on the network. Feeds, profiles and recent sessions are cached locally; opening a game or external detail paints the dossier first and loads reviews right after.

Only aggregated hours by day and game, your collection, goals, recent sessions and social data are shared with the cloud. The Steam library itself, achievements, friends, prices, and art are re-read from Steam on each device; app preferences (language, widget) and supporter status stay local per PC. In **Settings → Steam account** you'll see **Cloud sync: On** when linking is working.

### If there is no internet

Güire keeps working with local data and retries sync the next time. If the cloud is unavailable during sign-in, the app validates OpenID locally so you can sign in; sync will resume when the connection returns.

If you delete your account from Settings on one device, the cloud sync data is also deleted and tokens are revoked. To use sync again on other devices, sign out and sign in again with Steam.

---

## 5. Updates

The installed app checks for and installs new versions without you having to download anything manually (it checks Güire Cloud's mirror first, with GitHub Releases as fallback). Shortly after opening and then every **5 minutes**, Güire checks silently; when a newer release exists, the sidebar and the **Settings → 03 Updates** panel show **Update available** (*Actualización disponible*) in gold.

1. Click **Update available** (or **Update** for an immediate manual check) in the sidebar or the button in the **Settings → 03 Updates** panel.
2. You'll see the status: **Checking…** → **Up to date** if you already have the latest version, or **New version vX** → **Downloading N%** → **Restarting…**.
3. Güire downloads the signed installer, closes its local engine to release files, installs it, and reopens by itself. Your data and session are preserved.

Important details:

- Updates are verified with an **Ed25519 signature**. If the signature is not valid, Güire installs nothing.
- If you're using Güire in the browser (development mode), the sidebar button and the Settings panel are links to **GitHub Releases** to download the installer.
- If you prefer to reinstall manually, download the installer from [Releases](https://github.com/ChiguireDigital/guire/releases/latest); your data in `%LOCALAPPDATA%\Guire\data` is not deleted.

---

## 6. Supporting the project (optional)

Güire is free and all features are available. If you want to support the project, you can do so from the **Support the project** block in the sidebar or from **Settings → 02 Support**.

The published Ko-fi link appears in the modal; use **Open** to launch it in your default browser. Support is optional and does not unlock any features; Güire does not register or track contributions.

---

## 7. Autostart and background tracking

Güire is set to start with Windows the first time you open it. When you turn on your computer, the app starts hidden in the system tray and its local engine keeps running to record Steam hours even if you don't open the window:

- If a game is open in Steam, light sync runs every minute.
- When a game closes, Güire syncs immediately and repeats 30 seconds later to record the hours Steam just saved as soon as possible.
- While idle, sync runs every four minutes.
- While Home is visible, the playtime counter refreshes on its own every 30 seconds.
- When you open Güire manually, the window appears normally.

You can turn autostart on or off from the tray menu: right-click the Güire icon → **Start with Windows**. If you turn it off, Güire remembers that preference and does not turn it back on by itself.

---

## 8. Reporting a problem

You can send a report from **Settings → 05 Help → Report a problem** or from the **Trouble signing in? Send a report** link on the sign-in screen.

The form is simple:

1. Describe what happened or what you'd like to improve (up to 2000 characters).
2. Optionally attach a screenshot (PNG, JPG, or WebP; it is compressed automatically).
3. Click **Send report**.

The report is sent along with the app version, the screen you sent it from, and your SteamID if you are signed in. You'll see a confirmation when it's done.

---

## 9. System tray and window

When you close the window with the **Close** button in the top bar, Güire hides in the system tray (icon next to the clock) and remains available for syncing. In the tray:

- **Left click:** shows or hides the window.
- **Right click:** Steam status, Open Güire, Open and sync, Start with Windows, Game widget, and Quit Güire.

Use **Quit Güire** when you want to close the app completely (and before updating it manually).

---

## 10. Privacy, data, and uninstallation

### Local data

The installed app stores everything in `%LOCALAPPDATA%\Guire\data`:

| File | Contents |
|---|---|
| `guire.db` (with `-wal`/`-shm`) | SQLite database: users, library, achievements, friends, hours, session, sync token, and your personal collection (external games plus ratings, hours and completion dates). |
| `server\guire-server.mjs` | Local engine extracted from the installer. |
| `autostart.json` | Start with Windows preference (if you turned it off from the tray). |
| `widget.json` | Game widget preference (enabled by default; toggled from Settings or the tray). |
| `now-playing.json` | Running Steam game and current session start time, updated by the desktop process every 5 seconds. |
| `backend.log` (and `backend.log.1` after rotation) | Technical log of the local engine with timestamps. |
| `ui-prefs.json` | UI language shared with the native tray menu. |
| `backups\guire-pre-v*.db` | Automatic copy of the database created before a schema upgrade (last 5 kept). |
| `backups\guire-auto-YYYY-MM-DD.db` | Automatic daily backup of the database, created at startup/every 6 hours while the app is open (last 7 kept). |
| `backups\guire-pre-import-*.db` | Safety copy taken automatically before applying an import to the collection (last 5 kept). |
| `backups\guire-pre-restore-*.db` | Safety copy of the current database taken automatically before restoring another backup (last 5 kept). |
| `backend-error.txt` | Only if the engine failed to start. |

To make a backup, open **Settings -> 07 Your data** and download the **JSON backup** (collection, goals, custom lists and preferences) or the **CSV export**; you can also quit Güire from the tray and copy the `data` folder. The same panel lists the automatic and safety copies kept in `%LOCALAPPDATA%\Guire\data\backups` (date and size); **Restore** asks for confirmation, validates `PRAGMA integrity_check`, saves a `guire-pre-restore-*.db` safety copy of your current data first and reloads the app with the restored database. Imports always show a local preview before applying anything and create a `guire-pre-import-*.db` backup automatically. To delete the data completely, uninstall Güire and delete `%LOCALAPPDATA%\Guire` (including its `backups` folder).

### What is synced to the cloud

- Your SteamID64 and a sync token (only the SHA-256 hash of the token is stored in the cloud).
- Played-minute events by day and game, and the latest total minutes per game to compute increases.
- Your profile **Top 5 favorite games** list (up to five games with name, source, source id and cover/header/icon URLs) and optional all-time favorite key, synced last-write-wins and shown read-only to your Steam friends on your profile.
- Your **Metas** (goal title, month range and target count; deletions as tombstones), **Listas** (custom list names and game snapshots you add; deletions as tombstones) and your **recent completed play sessions** (Steam appid, game name, start/end time, minutes and source), synced across devices. Goal progress (completed games, percentage and status) is derived from your synchronized collection completion dates.
- Social data: game reviews (rating and text, including reviews of external catalog games; external games store a game key such as `igdb:<id>` plus basic game name/cover), likes you give to reviews (the review target/author and your SteamID), challenges and their screenshot replies, and live/recent play sessions (live presence expires within 150 seconds without a heartbeat). The server checks Steam friendship before returning friends' social data. Published reviews appear in **Reseñas de amigos** to your Steam friends and in **Reseñas generales** to other signed-in Güire users, along with the list of people who liked them. Challenge trophy verification checks the challenged user's public Steam achievements on the server.
- When you delete your account from Settings, your local account data (library, achievements, collection, goals, lists, sessions, favorites, profile cover and caches) is removed, the sync data, synced collection, goals, lists, recent sessions, favorites, profile cover, Steam and external-game reviews, review likes, challenges, replies, presence, and session history are deleted in Güire Cloud, and tokens are revoked. Problem reports sent from the app are anonymized (the link to your SteamID is removed) and kept for support; ask us if you want a report deleted entirely.

The Steam Web API key lives only on the server; it is **never** included in the app or the repository. IGDB credentials (Twitch Client ID/Secret) live only in Güire Cloud (D1 or Worker secrets) and are never sent to the app. Your personal collection entries (external games, rating, platform, hours, completion dates, notes and reviews) are stored in your local SQLite database and sync across your own devices through Güire Cloud (**Metas**, custom lists, recent sessions, Top 5 favorites and profile cover sync the same way); they are not shown to friends. Reviews you explicitly publish (rating, text and game identifier) are shared with your Steam friends in **Reseñas de amigos** and with other signed-in Güire users in **Reseñas generales**; likes you give or receive and the list of people who liked a review are also stored in Güire Cloud. The **Juegos externos** tab queries the Steam store and, when configured, Güire Cloud's IGDB proxy (only the search text is sent; no account data). Some game pages also embed an optional interactive map from **Map Genie** (`mapgenie.io`); that third-party page may load its own ads, analytics and cookies (especially in Legend mode, which shows the full Map Genie page), and there is an **Open on Map Genie** button to use your browser instead. Güire itself does not sell data or integrate its own advertising or analytics. Full details: [`PRIVACY.md`](../PRIVACY.md).

CSV import: **Mis juegos -> Importar reseñas** uploads a generic CSV (for example `juego,estrellas,reseña,url`; `estrellas` 1–5 in 0.5 steps, `url` ignored) fully locally and publishes the selected rows as public reviews: stars convert to the 1–10 scale (×2), games in your Steam library publish on the owned game, external catalog games (including DLCs) are added to Mis juegos and published on them, and the preview lets you pick rows and choose between edition candidates. Rows without stars or review only add external games that are not in your library. Reviews written manually in the app support up to 4,000 characters; CSV/Backlog-imported reviews longer than 4,000 characters are accepted as an exception (up to 50,000 characters, kept in full). Long reviews collapse with **Leer más / Leer menos** in game details, external details, the feed and profiles. **Settings -> 07 Your data -> Import CSV / JSON** restores Güire backups and collection CSVs (platform, hours, completion date…) with a local preview, merging without duplicates; review-format CSVs (title, stars, review) are detected and redirected to **Mis juegos -> Importar reseñas** so stars and reviews are never stored in hidden fields. Nothing is scraped from third-party sites; only the file you choose is processed; see [`docs/BACKLOGGD.md`](BACKLOGGD.md) for the historical research notes.

### Uninstallation

1. Quit Güire from the tray (**Quit Güire**).
2. Go to **Settings → Apps → Güire installed → Uninstall** (or run the uninstaller in `%LOCALAPPDATA%\Güire`).
3. If you also want to delete your local data, remove `%LOCALAPPDATA%\Guire` and, if it exists, the WebView2 cache in `%LOCALAPPDATA%\com.guire.desktop`.

---

## 11. Troubleshooting

- **"Your profile or game details are private":** set your profile and game details to Public in Steam and click **Sync now** in Settings.
- **Steam sign-in returns to the sign-in screen:** check your connection and try again. Güire never asks for your password under any circumstances.
- **"We couldn't start the local engine":** quit Güire from the tray or Task Manager and open it again. If it persists, reinstall the latest version from Releases. Check `%LOCALAPPDATA%\Guire\data\backend.log` and `backend-error.txt`; if your antivirus blocked an included file, add an exclusion for the installation folder.
- **The update doesn't progress or fails:** Güire retries transient connection errors automatically (3 attempts for the check and 3 for the download). If it still fails, check your internet connection; the message will indicate whether it's a network or signature problem. You can also download the installer from Releases.
- **Hours from another device don't appear:** click **Sync now** in Settings; if the token was revoked (for example, after deleting the account on another device), sign out and sign in again with Steam to reactivate sync.
- **The window is in the tray:** left-click the Güire icon next to the clock or open Güire again from the Start menu.
- **Güire doesn't open when you turn on the computer:** open Güire, right-click the tray icon, and check that **Start with Windows** is checked. If you unchecked it earlier, that preference is kept in `%LOCALAPPDATA%\Guire\data\autostart.json`.

Found a bug or have an idea? Use **Settings → 05 Help → Report a problem** or open an issue at [github.com/ChiguireDigital/guire/issues](https://github.com/ChiguireDigital/guire/issues).

---

## 12. License and credits

Güire is free software under **GNU General Public License v3.0-only**. You can use, study, share, and improve the code; if you distribute modified versions, they must remain under the same license and with the source code available. See [`LICENSE`](../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

Made by **Chigüire**. Güire is not affiliated with Valve or Steam; Steam is a trademark of Valve Corporation. Game data and images are displayed per the Steam Web API and the Steam store.
