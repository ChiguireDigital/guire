<div align="center">
  <img src="docs/screenshots/02-inicio.png" alt="Güire — Inicio: Tu historia gamer" width="100%">
</div>

# Güire — Tu historia gamer

**Steam olvida tus horas, pero no tus logros.** Güire recupera lo que Steam ya recuerda de tu cuenta y guarda lo que olvida, desde hoy y para siempre. Es una app de escritorio **libre, gratuita y sin planes** para Windows.

[![Última versión](https://img.shields.io/github/v/release/ChiguireDigital/guire?style=flat-square&color=6E1428&label=descargar)](https://github.com/ChiguireDigital/guire/releases/latest)
[![Licencia](https://img.shields.io/badge/licencia-GPL--3.0--only-6E1428?style=flat-square)](LICENSE)
[![Windows 10/11 x64](https://img.shields.io/badge/Windows-10%2F11%20x64-130A0D?style=flat-square)](#descarga-e-instalación)

[**Descargar para Windows**](https://github.com/ChiguireDigital/guire/releases/latest) · [Guía de uso](docs/GUIA.md) · [Historial de cambios](CHANGELOG.md) · [Arquitectura](docs/MVP.md) · [Reportar un problema](https://github.com/ChiguireDigital/guire/issues)

---

## Qué es Güire

Güire conecta tu cuenta de Steam mediante **OpenID** y la **Steam Web API** y la convierte en un registro editorial de tu historia gamer: horas por día, semana, mes y año, logros y platinos, biblioteca, detalle por juego y comparación de bibliotecas con amigos.

La **0.8.2 «Actualizador blindado»** es la versión recomendada para instalar: incluye todo lo de la 0.8.0 «Autocontenida» y la 0.8.1, y deja el actualizador integrado funcionando de extremo a extremo. Se instala, se abre y funciona:

- **Sin configurar claves de API.** La clave de Steam vive solo en el servidor (Güire Cloud); la app instalada no necesita ninguna.
- **Sin instalar Node, npm ni dependencias.** El instalador incluye todo lo necesario (shell Tauri 2, UI React, backend Hono y un sidecar Node 24 con SQLite).
- **Con sincronización entre dispositivos.** Tus horas por día y juego se comparten entre PC y laptop sin duplicar deltas.
- **Con actualizaciones integradas.** Pulsa **Actualizar** en la barra lateral y Güire descarga, verifica la firma Ed25519, instala y se reinicia.
- **Gratis y libre.** Sin planes, publicidad ni funciones bloqueadas. Código bajo GNU GPL v3.0-only.

## Novedades de la 0.8.2

- **Actualizador blindado y verificado:** el sidecar Node se adjunta a un Job Object de Windows con `KILL_ON_JOB_CLOSE`, así que muere automáticamente al terminar Güire (incluido el `exit(0)` del actualizador). El instalador puede reemplazar `node.exe` y `Guire.exe` sin bloqueos; el salto real **0.8.1 → 0.8.2** con el botón **Actualizar** se probó de extremo a extremo conservando sesión, SQLite y vínculo con la nube.
- **Permisos del actualizador para la UI local:** la capability remota de Tauri autoriza `updater:default`, `process:default` y `core:default` al origen `http://127.0.0.1:*` donde sirve la interfaz el motor local.
- **App de escritorio autocontenida:** UI embebida en el bundle, sidecar Node 24, backend y SQLite local en `%LOCALAPPDATA%\Guire\data`. Puerto local dinámico y página de diagnóstico si el motor no arranca.
- **Güire Cloud (Cloudflare Worker + D1):** proxy de la Steam Web API, vinculación con Steam OpenID, tokens de sincronización (solo se guarda su SHA-256 en D1) y borrado completo al eliminar la cuenta.
- **Horas canónicas PC ↔ laptop:** el Worker mantiene el mayor total de minutos por juego y calcula un único delta positivo por día; la importación de eventos locales es idempotente por máximo.
- **Actualizador oficial de Tauri:** plugins `updater` y `process`, artefactos firmados, `latest.json` en GitHub Releases y botón **Actualizar** con estados «Buscando», «Al día», «Nueva versión», «Descargando %» y «Reiniciando».
- **Ajustes renovados:** nuevo panel **03 — Actualizaciones**, fila de estado de nube, enlaces a Releases y mención a la licencia GPL con enlace al código fuente.
- **Repositorio público y documentación:** licencia GPL-3.0-only, guía de usuario, avisos de terceros, `.dev.vars.example` y política de secretos fuera de git.
- **Corrección:** la ventana principal ahora se muestra al abrir Güire manualmente (antes quedaba oculta en la bandeja).

Detalle completo en [`CHANGELOG.md`](CHANGELOG.md).

## Capturas

| Inicio | Logros |
|---|---|
| ![Inicio](docs/screenshots/02-inicio.png) | ![Logros](docs/screenshots/09-logros.png) |
| **Mis juegos** | **Detalle del juego** |
| ![Mis juegos](docs/screenshots/10-mis-juegos.png) | ![Detalle](docs/screenshots/11-detalle-juego.png) |
| **Amigos y comparador** | **Ajustes** |
| ![Amigos](docs/screenshots/12-amigos.png) | ![Ajustes](docs/screenshots/14-ajustes.png) |

Más capturas en [`docs/screenshots/`](docs/screenshots): login, tiempo jugado por día/semana/mes/año, popover de platinos, Casi 100%, comparador de bibliotecas, modal de apoyo y vistas móviles.

## Descarga e instalación

1. Entra en [**GitHub Releases**](https://github.com/ChiguireDigital/guire/releases/latest) y descarga `Guire_<versión>_x64-setup.exe`.
2. Ejecuta el instalador. Se instala **solo para tu usuario** (no requiere administrador) en `%LOCALAPPDATA%\Güire`.
3. Abre Güire desde el menú Inicio o el escritorio y pulsa **Iniciar sesión con Steam** o **Explorar con cuenta demo**.

> **SmartScreen:** el instalador no tiene certificado Authenticode de Microsoft, así que Windows puede avisar «Windows protegió tu PC». Pulsa **Más información → Ejecutar de todas formas**. Las actualizaciones automáticas sí van firmadas con Ed25519 y se verifican antes de instalarse.

Requisitos: Windows 10/11 de 64 bits con WebView2 (incluido en Windows 11). Para que la sincronización lea tus datos, tu perfil de Steam y los detalles de juego deben estar en **Público** (la guía explica cómo). Instrucciones completas en [`docs/GUIA.md`](docs/GUIA.md).

### Actualizaciones integradas

Cuando haya una versión nueva publicada en GitHub Releases, pulsa **Actualizar** en la barra lateral (encima de Apoyo) o en **Ajustes → 03 Actualizaciones**. Güire comprobará `latest.json`, descargará el instalador firmado, detendrá su motor local, lo instalará y se volverá a abrir conservando tus datos y tu sesión. Si estás en el navegador, ese botón es un enlace directo a Releases.

## Cómo funciona

```
App de escritorio (Tauri 2)
 ├─ WebView2 → UI React servida por el backend local en 127.0.0.1:<puerto libre>
 ├─ Sidecar Node 24 → backend Hono + SQLite (%LOCALAPPDATA%\Guire\data\guire.db)
 └─ Updater oficial de Tauri (firma Ed25519 + latest.json de GitHub Releases)

Güire Cloud (Cloudflare Worker + D1, plan gratuito)
 ├─ /steam/*       proxy de la Steam Web API (la API key vive solo aquí)
 ├─ /auth/link     valida Steam OpenID y emite el token de sincronización
 ├─ /sync/playtime totales canónicos y eventos de horas por día/juego
 └─ /sync/delete   borra los datos de nube y revoca tokens
```

- **Steam OpenID:** Güire nunca ve ni guarda tu contraseña. El Worker valida la aserción contra Steam y emite un token `gsc_…`; en D1 solo se guarda su hash SHA-256.
- **Horas sin duplicados:** Steam guarda totales históricos por juego, no un desglose diario. Güire guarda el total canónico por `(steamid, appid)` y registra un único delta positivo por día cuando el total sube. Los eventos locales se importan por máximo por día/juego, de modo que sincronizar varias veces o desde dos equipos no duplica horas.
- **Privacidad:** a la nube solo viajan SteamID, tokens y eventos de horas agregadas. Biblioteca, logros, amigos, precios y arte se vuelven a leer de Steam en cada dispositivo. La clave de Steam nunca se incluye en la app ni en el repositorio.
- **Local primero:** si no hay internet, Güire sigue funcionando con SQLite local y reintenta la sincronización después. Al eliminar la cuenta desde Ajustes se borran también los datos de nube y se revocan los tokens.

Arquitectura y decisiones completas en [`docs/MVP.md`](docs/MVP.md); detalles del Worker en [`cloudflare/README.md`](cloudflare/README.md).

## Funciones

- **Inicio:** cifra gigante de horas, juego estrella con arte, tiempo jugado por día/semana/mes/año con Top 5 y mejor periodo, logros por año con platinos, ranking de juegos y Casi 100%.
- **Logros:** Mis platinos con portadas y fechas, Casi 100%, logros por año con popover de platinos y tabla de juegos con logros.
- **Mis juegos:** índice tabular con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis), orden y valores de tienda.
- **Detalle:** dossier con arte hero, plan de logros y lista con iconos reales (color para desbloqueados, gris para pendientes).
- **Amigos:** roster con filtro y comparador de bibliotecas (juegos en común, horas y trofeos de ambos).
- **Ajustes:** cuenta de Steam, apoyo opcional, actualizaciones, privacidad, sesión, estado de nube y eliminación de cuenta.
- **Escritorio:** bandeja del sistema, autostart, instancia única, detección de cuentas locales de Steam y estado «Jugando a…».
- **Detalles de diseño:** sistema «Oxblood Ledger» documentado en [`DESIGN.md`](DESIGN.md) — Sora, Inter y JetBrains Mono; paleta vino/crema con dorado reservado a logros; atajo `/` para buscar y `Esc` para limpiar; animaciones respetuosas con `prefers-reduced-motion`.

## Desarrollo local

Requisitos: Node.js 24+, Rust 1.92+ (probado con 1.98.1), MSVC Build Tools y WebView2 en Windows 10/11.

```powershell
git clone https://github.com/ChiguireDigital/guire.git
cd guire
npm install

# Opcional para desarrollo: copia .dev.vars.example a .dev.vars y añade tu clave de Steam
# (la app y el servidor usan Güire Cloud por defecto, así que no es obligatorio).

npm run build      # compila la UI React en apps/web/dist
npm start          # sirve la app en http://localhost:8787 (backend Hono + estáticos)
npm run dev        # modo desarrollo: API :8787 + Vite :5173 con recarga en caliente
npm run shots      # genera las 18 capturas de docs/screenshots (requiere servidor en :8787)
node scripts/smoke-08.mjs   # smoke test funcional/visual/responsive (48 pruebas)
```

### Compilar la app de escritorio

`npm run desktop:build` compila la UI, genera el backend autocontenido con la UI embebida (`scripts/build-sidecar.mjs`), copia `node.exe` como sidecar y ejecuta `tauri build` con el actualizador firmado.

Para firmar tus propias compilaciones necesitas un par de claves Ed25519:

```powershell
npx tauri signer generate -w "$env:USERPROFILE\.tauri\guire.key"
# Copia el contenido de guire.key.pub en tauri.conf.json → plugins.updater.pubkey
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\guire.key"
npm run desktop:build
npm run release:prepare -- --version 0.8.2
```

- La **clave privada** nunca se sube al repositorio. Si se pierde, las apps ya publicadas no podrán recibir actualizaciones automáticas.
- `release:prepare` deja en `.release/` el instalador con nombre ASCII (`Guire_<versión>_x64-setup.exe`), su `.sig` y `latest.json` con la URL de GitHub Releases. Esos tres archivos se adjuntan a la release `v<versión>` (no se versionan en git).
- Si solo quieres probar el shell sin actualizador, pon `createUpdaterArtifacts: false` y retira el bloque `plugins.updater` de `apps/desktop/src-tauri/tauri.conf.json`.
- La carpeta de datos de la app instalada es `%LOCALAPPDATA%\Guire\data`; para pruebas aisladas puedes definir `GUIRE_DATA_DIR` antes de abrir `guire.exe`.

### Güire Cloud

El Worker de producción vive en `https://guire-cloud.chiguiredigital.workers.dev` y su código fuente está en [`cloudflare/`](cloudflare) (`worker.js`, `schema.sql`, `wrangler.jsonc`). Para desplegar tu propio Worker con Wrangler o la CLI de Cloudflare, sigue [`cloudflare/README.md`](cloudflare/README.md) y define `GUIRE_CLOUD_URL` si quieres apuntar la app a otra URL.

## Estructura del repositorio

```text
guire/
├─ apps/
│  ├─ api/src/            # Backend Hono: index.ts (rutas y stats), sync.ts, steam.ts, cloud.ts,
│  │                      # demo.ts, art.ts, localsteam.ts, embedded.ts, db.ts (SQLite), env.ts
│  ├─ web/src/            # UI React 19 + Vite: Home, Logros, Mis juegos, Detalle, Amigos,
│  │                      # Ajustes, Login, Onboarding; update.tsx, version.ts, componentes y estilos
│  └─ desktop/
│     ├─ src-tauri/       # Shell Tauri 2 (Rust): sidecar, bandeja, updater, autostart, single-instance
│     └─ ui/index.html    # Página de diagnóstico si el motor local no arranca
├─ cloudflare/            # Güire Cloud: Worker, esquema D1, configuración Wrangler y guía de despliegue
├─ docs/                  # GUIA.md, MVP.md, DESIGN.md, releases/ y screenshots/
├─ licenses/              # Node-LICENSE.txt (MIT y licencias de sus dependencias)
├─ scripts/               # build-sidecar.mjs, make-release-assets.mjs, smoke-08.mjs, shots.mjs, set-steam-key.mjs…
├─ CHANGELOG.md · LICENSE · README.md · THIRD_PARTY_NOTICES.md · .dev.vars.example
```

## Privacidad y datos

- **Datos locales:** `%LOCALAPPDATA%\Guire\data\guire.db` (SQLite), `backend.log` y el token de nube. Se pueden borrar desinstalando y eliminando `%LOCALAPPDATA%\Guire`.
- **Datos en la nube:** SteamID64, hash del token de sincronización, último total de minutos por juego y eventos agregados de minutos por día/juego. Nada más.
- **Eliminar cuenta:** desde **Ajustes → 05 Sesión → Eliminar mi cuenta y datos** se borran los datos locales, los de Güire Cloud y se revocan los tokens.
- **Secretos:** `.dev.vars`, bases SQLite, instaladores, notas internas, `docs/mockups/`, claves privadas y artefactos de build están excluidos por `.gitignore`. El repositorio no contiene ninguna clave de Steam ni de firma.
- **Steam:** Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation. Los datos e imágenes se muestran según la Steam Web API y la tienda de Steam; las imágenes no se redistribuyen con la app.

## Apoyo

Güire es gratis, sin planes ni candados. Si te sirve, puedes apoyar al creador de forma opcional desde la barra lateral o **Ajustes → 02 Apoyo**. Las donaciones no desbloquean nada: todas las funciones ya son tuyas.

## Licencia y créditos

- **Güire** © 2026 **Diego Mayora (ChiguireDigital)**. Software libre bajo [GNU General Public License v3.0-only](LICENSE).
- Avisos de componentes de terceros en [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md); licencia de Node.js en [`licenses/Node-LICENSE.txt`](licenses/Node-LICENSE.txt).
- Gracias a Steam por recordar lo que recuerda, y a quienes prueban y reportan bugs para que Güire mejore.
