# Third-party notices

Güire is free software under **GNU GPL v3.0-only** (see [`LICENSE`](LICENSE)). The desktop app includes or distributes the following third-party components, compatible with GPL-3.0:

## Node.js (sidecar included in the desktop app)

- **Node.js 24** — Copyright Node.js contributors. MIT License and dependency licenses included in [`licenses/Node-LICENSE.txt`](licenses/Node-LICENSE.txt).
- The `node.exe` binary is included unmodified alongside the installer so Güire works without asking the user to install Node.js.

## Embedded backend

### Hono

```text
MIT License

Copyright (c) 2021 - present, Yusuke Wada and Hono contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### @hono/node-server

```text
MIT License

Copyright (c) 2022 - present, Yusuke Wada and Hono contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Interface and desktop shell

- **React** and **React DOM** — MIT, Copyright Meta Platforms, Inc.
- **React Router** — MIT, Copyright Remix Software Inc.
- **Lucide** (`lucide-react`) — ISC, Copyright Lucide Contributors.
- **html-to-image** — MIT, Copyright bubkoo.
- **Fonts** (via `@fontsource`): **Bricolage Grotesque** (SIL Open Font License 1.1), **Instrument Sans** (SIL Open Font License 1.1) and **Plus Jakarta Sans** (SIL Open Font License 1.1).
- **Tauri 2** and official plugins (`autostart`, `single-instance`, `shell`, `process`, `updater`) — MIT / Apache-2.0, Copyright Tauri Programme within The Commons Conservancy.
- **Rust crates** used by the shell: see `apps/desktop/src-tauri/Cargo.lock`; their licenses are compatible with GPL-3.0 (MIT, Apache-2.0, BSD, ISC, MPL-2.0, among others).
- **Wry / Tao / WebView2** — MIT / Apache-2.0; WebView2 is distributed by Microsoft as part of Windows.

## Data and trademarks

Güire is not affiliated with Valve, Steam, Twitch, IGDB or Backloggd. Steam is a trademark of Valve Corporation; Twitch and IGDB are trademarks of their respective owners. Game data and images are obtained at runtime from the Steam Web API, the Steam store and (when configured by the creator) the IGDB.com API under the Twitch Developer Services Agreement; they are not redistributed with the app. The global game catalog uses data from **IGDB.com** with attribution in the app's catalog screen. Personal collection data (notes, reviews, ratings, platform and hours added by the user) is stored only in the local SQLite database on the user's device.
