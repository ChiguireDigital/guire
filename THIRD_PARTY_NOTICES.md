# Avisos de terceros

Güire es software libre bajo **GNU GPL v3.0-only** (ver [`LICENSE`](LICENSE)). La app de escritorio incluye o distribuye los siguientes componentes de terceros, compatibles con GPL-3.0:

## Node.js (sidecar incluido en la app de escritorio)

- **Node.js 24** — Copyright Node.js contributors. Licencia MIT y licencias de dependencias incluidas en [`licenses/Node-LICENSE.txt`](licenses/Node-LICENSE.txt).
- El binario `node.exe` se incluye sin modificar junto al instalador para que Güire funcione sin pedir al usuario instalar Node.js.

## Backend embebido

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

## Interfaz y shell de escritorio

- **React** y **React DOM** — MIT, Copyright Meta Platforms, Inc.
- **React Router** — MIT, Copyright Remix Software Inc.
- **Lucide** (`lucide-react`) — ISC, Copyright Lucide Contributors.
- **html-to-image** — MIT, Copyright bubkoo.
- **Fuentes** (vía `@fontsource`): **Inter** (SIL Open Font License 1.1), **Sora** (SIL Open Font License 1.1) y **JetBrains Mono** (SIL Open Font License 1.1).
- **Tauri 2** y plugins oficiales (`autostart`, `single-instance`, `shell`, `process`, `updater`) — MIT / Apache-2.0, Copyright Tauri Programme within The Commons Conservancy.
- **Rust crates** utilizados por el shell: consulta `apps/desktop/src-tauri/Cargo.lock`; sus licencias son compatibles con GPL-3.0 (MIT, Apache-2.0, BSD, ISC, MPL-2.0, entre otras).
- **Wry / Tao / WebView2** — MIT / Apache-2.0; WebView2 es distribuido por Microsoft como parte de Windows.

## Datos y marcas

Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation. Los datos e imágenes de juegos se obtienen de la Steam Web API y de la tienda de Steam y no se redistribuyen con la app.
