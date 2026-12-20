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

Güire connects to your Steam account through **Steam OpenID** and shows your activity in one place: playtime by day, week, month and year, achievements and platinums by year, your full library, per-game details, friends' sessions, library comparison and challenges. Beyond Steam, **Mis juegos** is your personal cross-platform repertoire: search the global catalog (IGDB + Steam store) in **Juegos externos**, add any game, and keep your own rating, hours and completion date.

The interface is available in **Spanish, English, Portuguese (Brazil), French and German**; new installations open in English, and any language already saved on the computer is kept. The app uses its own borderless window with a base size of 1200 × 740.

## Screenshots

| Home | My games |
|---|---|
| ![Home](docs/screenshots/v1.0/01-inicio.png) | ![My games](docs/screenshots/v1.0/02-mis-juegos.png) |
| **Achievements** | **Game detail** |
| ![Achievements](docs/screenshots/v1.0/03-logros.png) | ![Game detail](docs/screenshots/v1.0/04-detalle-juego.png) |
| **Friends and comparison** | **Settings** |
| ![Friends](docs/screenshots/v1.0/05-amigos.png) | ![Settings](docs/screenshots/v1.0/10-ajustes.png) |

More real-account screenshots in [`docs/screenshots/v1.0/`](docs/screenshots/v1.0): Metas, Retos, Rush de notas, external catalog, library comparison and the share card.

## Download and installation

1. Click [**Download the latest version for Windows**](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe). The installer downloads directly as `Guire_x64-setup.exe` — you don't need to look for files on GitHub. (To browse all versions, open [GitHub Releases](https://github.com/ChiguireDigital/guire/releases/latest).)
2. Run the installer. It installs only for your user in `%LOCALAPPDATA%\Güire` and does not require administrator permissions.
3. Open Güire and click **Sign in with Steam**. If Steam accounts are already detected on your computer, they appear as quick sign-in options too.

> **SmartScreen:** the installer does not have a Microsoft Authenticode certificate, so Windows may show a warning. Click **More info → Run anyway**. Automatic updates are signed and verified before installation.

Requirements: 64-bit Windows 10/11 with WebView2. To sync your activity, your Steam profile and game details must be set to **Public**, and you should turn off **"Always keep my total playtime private"**. If that option is enabled, Steam returns 0 hours to the API: Güire then uses the hours Steam stores on your computer and notifies you so you can recover the full history. The guide explains how to do this.

### Updates

Güire checks for updates automatically shortly after launch and every 5 minutes (through Güire Cloud's mirror first, with GitHub Releases as fallback). When a new version is available, the sidebar and **Settings → 03 Updates** panel show **Update available**; click it to download the signed installer, install it, and restart while keeping your data and session. Announcements include the release notes, and network errors are shown in your language.

## Features

- **Home:** total hours, games, achievements and library value, most-played game, playtime by day/week/month/year with Top 5, recent sessions, achievements by year, and Almost 100%.
- **Achievements:** My platinums, Almost 100%, achievements by year with platinum details, and a table of games with achievements.
- **Mis juegos:** personal repertoire in a cover grid with search, filters (All, Played, Unplayed, With achievements, Free), sorting (hours, name, completion, recent, Steam reviews best/worst first, my 1–10 rating highest/lowest first), achievement progress, Steam + external games and personal rating badges. The notebook button opens the collection editor (1–10 rating, platform, hours and optional completion month/day) for any Steam or external game. The **Rush de notas** tab walks through games without a rating with an always-ready rating slider, and **Metas** tracks games finished per period using completion dates.
- **Juegos externos:** global catalog search (IGDB plus the Steam store) to add any game from any platform to Mis juegos. Every catalog card opens a detail page with **friends' reviews** even before adding the game; the external detail hero adds it to the collection or reopens the editor.
- **Game detail:** Steam game sheet with hero artwork, achievement plan, achievements with real icons (separated into **Base game** and each **DLC** set with its own count and progress when Steam provides Achievement Sets, plus an **All** view), Trading Cards, and **friends' reviews** shared through Güire Cloud (by Steam appid or `igdb:<id>` for games without a Steam appid such as *GTA VI*).
- **Friends:** friends list with search, active/recent sessions, library comparison (shared games, hours and trophies for both), and a **share card** generated at 2400×1520 with the game's wide artwork, square panels, a gold frame and a crisp Güire logo.
- **Retos:** challenge a friend to unlock a specific achievement or platinum (the friend picker is searchable and alphabetical, showing only the first 40 matches at a time), reply with messages and screenshots, and track incoming/outgoing challenges with notifications.
- **Privacy and robustness:** Steam OpenID sign-in (no passwords stored), cloud tokens that expire after 180 days and are revoked on sign-out, automatic database backup before migrations, a local engine that restarts itself, timestamped/rotated logs, account deletion that verifies cloud cleanup, and localized sync errors.
- **Settings → 07 Tus datos:** export your collection as CSV, download a JSON backup (collection, goals, preferences), import Backloggd-style CSV/JSON files with a local preview and merge without duplicates, and open the data folder.
- **Desktop:** borderless window with custom controls, a **Playing** indicator when a game is open, a small always-on-top **game widget** near the taskbar with the game cover and live session timer (toggle with **Alt+A** or in **Settings**), localized system tray, automatic start with Windows in the background, and built-in signed updates.
- **Support:** in-app form to report a problem with a description and an optional screenshot, plus optional support methods such as Ko-fi.
- **Languages:** Spanish, English, Portuguese (Brazil), French and German across the app and installer.

## What's new in 1.0.0

- **Official launch release:** Güire 1.0.0 is the first stable version.
- **Steam-only sign-in:** the demo account entry points and the demo auth endpoint were removed.
- **Cleaner game details:** the "Your collection / Personal note" panel was removed from Steam and external detail pages, so Steam games you already own no longer show "Add to my collection".
- **Simpler collection editor:** removed the game status field, its filter in Mis juegos and the personal notes field everywhere (editor and Rush); the completion month field is now marked optional, and the notebook button is simply "Edit in My games".
- **Rush de notas:** the rating slider is always visible and draggable from the first game (optional rating is kept; clearing it leaves the game unrated). The form stays clean after advancing to the next game.
- **Back always goes back:** the detail breadcrumb now reads **Volver / Back** and returns to the previous page (for example Home friends' sessions or Logros), not always to Mis juegos.
- **Centered sidebar profile chip** and a sharper 2× (2400×1520) share card.
- **Güire Cloud 1.5.3:** light sync no longer rewrites unchanged play events and usage writes are batched, keeping D1 usage healthy.

Full version history: [`CHANGELOG.md`](CHANGELOG.md) and [GitHub Releases](https://github.com/ChiguireDigital/guire/releases).

## Privacy and data

- **Sign-in:** Steam OpenID. Güire never sees or stores your password.
- **Local data:** library, achievements, session, and settings are stored in `%LOCALAPPDATA%\Guire\data`, on your computer.
- **Sync:** only hours by day and game are shared between your devices, plus the social features you choose to use (friends' sessions, reviews, challenges). Library, achievements, and friends are read from Steam on each device.
- **Delete account:** **Settings → 06 Session** deletes local and sync data.
- **Steam:** Güire is not affiliated with Valve or Steam. Steam is a trademark of Valve Corporation. Data and images are displayed per the Steam Web API and the Steam store.

## License

Güire is free software under **GNU General Public License v3.0-only**. You can use, study, share, and improve the code; modified versions must remain under the same license. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Made by **Chigüire**.
