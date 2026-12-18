# Güire 0.8.2 — Alcance, arquitectura y estado

Güire es una app de escritorio libre y gratuita para Windows que registra la historia de una cuenta de Steam (horas por día/semana/mes/año, logros, platinos, biblioteca y comparación con amigos). La **0.8.0 «Autocontenida»** fue la primera versión pública, la **0.8.1 «Actualizador verificado»** habilitó el actualizador en la app instalada y la **0.8.2 «Actualizador blindado»** es la versión recomendada: se instala, se abre y funciona sin servidor local ni claves de API a cargo del usuario, con actualizaciones automáticas firmadas que liberan el sidecar y reinstalan sin bloqueos.

## 1. Objetivos de la versión

- **Cero configuración:** el usuario descarga un instalador, lo ejecuta y entra con Steam OpenID o con la cuenta demo.
- **Gratis y libre:** sin planes, publicidad ni candados; código bajo GPL-3.0-only en un repositorio público.
- **Multi-dispositivo:** las horas por día/juego se sincronizan entre PC y laptop mediante Güire Cloud sin duplicar deltas.
- **Actualización cómoda:** botón **Actualizar** en la app que valida una firma Ed25519 y actualiza desde GitHub Releases.
- **Privacidad:** la clave de Steam vive solo en el servidor; localmente quedan SQLite, sesión y logs; la nube solo almacena horas agregadas.

## 2. Arquitectura

```
┌──────────────────────────── App de escritorio (Windows) ────────────────────────────┐
│  Shell Tauri 2 (Rust)                                                               │
│   ├─ ventana WebView2 → http://127.0.0.1:<puerto libre>                            │
│   ├─ sidecar Node 24 (node.exe incluido) → server/guire-server.mjs                 │
│   │     ├─ API Hono (/api/*) + estáticos de la UI React embebida en base64         │
│   │     └─ SQLite (node:sqlite) en %LOCALAPPDATA%\Guire\data\guire.db              │
│   ├─ bandeja del sistema, autostart, instancia única, detección de Steam local     │
│   └─ plugin updater + process (firma Ed25519, latest.json de GitHub Releases)      │
└─────────────────────────────────────────────────────────────────────────────────────┘
                    │ HTTPS (Steam Web API proxy + sincronización)
                    ▼
┌──────────────────────── Güire Cloud (Cloudflare, plan gratuito) ────────────────────┐
│  Worker «guire-cloud»  →  D1 «guire-sync»                                           │
│   ├─ /steam/*            proxy a api.steampowered.com (guarda STEAM_API_KEY)        │
│   ├─ /auth/link          valida OpenID contra Steam y emite token gsc_…             │
│   ├─ /sync/playtime      deltas canónicos por (steamid, appid, día)                 │
│   └─ /sync/delete        borra datos y revoca tokens del SteamID                    │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

### Por qué híbrido

- El backend local conserva toda la lógica de sincronización con Steam, demo y SQLite (rápido, funciona offline y evita reescribir la app).
- Cloudflare aporta lo que un backend local no puede dar: la API key de Steam fuera del equipo del usuario y sincronización entre dispositivos en el plan gratuito (100 000 solicitudes/día).
- Tauri aporta el instalador nativo, la bandeja, el autostart, el sidecar y el actualizador oficial firmado.

## 3. App autocontenida

- `scripts/build-sidecar.mjs` compila `apps/api/src/index.ts` con esbuild a un único ESM (`apps/desktop/server/guire-server.mjs`) que embebe `apps/web/dist` (HTML, JS, CSS, fuentes e imágenes) como mapa base64 definido en build time (`__GUIRE_EMBEDDED__`). También copia `node.exe` como sidecar con el sufijo del target triple.
- `src-tauri/src/lib.rs` incrusta el bundle del servidor con `include_str!`, lo escribe en `%LOCALAPPDATA%\Guire\data\server\` cuando cambia y lanza el sidecar Node en un puerto libre de `127.0.0.1`.
- La ventana de Tauri carga la URL local del backend; por eso cookies de sesión, redirecciones de OpenID, estáticos y API comparten origen sin CORS.
- Al salir (menú de bandeja, cierre o actualización) se mata el sidecar. Además, en Windows el sidecar se adjunta a un **Job Object con `KILL_ON_JOB_CLOSE`** (`child_guard` en `lib.rs`): aunque el proceso de Güire termine con `std::process::exit(0)` (como hace el actualizador oficial) o sea forzado, Windows cierra el job y mata al sidecar, liberando `node.exe` y `Guire.exe` para que el instalador NSIS pueda reemplazarlos sin bloqueos.
- En modo navegador/desarrollo (`npm run dev`), Vite sirve la UI, el backend sirve `apps/web/dist` desde disco y el botón de actualización se convierte en enlace a GitHub Releases.

## 4. Güire Cloud

### Proxy de Steam

`/steam/<prefijo>/...` solo permite los prefijos `ISteamUser`, `IPlayerService`, `ISteamUserStats` e `ISteamApps`. Añade la API key en el servidor, reenvía la respuesta sin caché y no la expone. El cliente del backend (`apps/api/src/steam.ts`) usa `CLOUD_URL` por defecto (`https://guire-cloud.chiguiredigital.workers.dev`); si se define `GUIRE_CLOUD_URL` se puede apuntar a otro Worker propio. La clave local en `.dev.vars` solo sirve como respaldo de desarrollo.

### Vinculación de cuenta

1. El usuario pulsa **Iniciar sesión con Steam**; el backend local inicia OpenID 2.0 con `return_to` a `http://127.0.0.1:<puerto>/api/auth/steam/callback`.
2. Steam redirige de vuelta con una aserción firmada. El backend local la envía a `POST /auth/link` del Worker.
3. El Worker valida `check_authentication` contra Steam, obtiene el SteamID64, crea/actualiza el usuario, genera un token `gsc_…` y guarda solo su SHA-256 en D1.
4. El backend local crea la sesión y guarda el token en `cloud_sync` (SQLite local). Si el Worker no está disponible, valida la aserción en local y permite entrar sin nube; si el Worker responde que la aserción es inválida, se rechaza el acceso.
5. Al eliminar la cuenta desde Ajustes se llama a `/sync/delete` (revoca tokens y borra eventos/estado) y se eliminan los datos locales.

### Horas canónicas multi-dispositivo

Tablas D1: `users`, `tokens` (hash), `playtime_state (steamid, appid, playtime)`, `play_events (steamid, appid, date, minutes_delta)` y `meta`.

En cada `POST /sync/playtime` (Bearer token):

1. Se cargan el estado canónico de totales y los eventos del usuario.
2. Para cada juego enviado, si no hay estado previo se guarda como línea base; si el total subió, se calcula `delta = nuevo - canónico`, se actualiza el estado y se **suma** el delta al evento `(appid, hoy)`.
3. Se importan los eventos locales del dispositivo quedándose con el **máximo** por `(appid, fecha)` (idempotente, sin duplicar deltas ya calculados).
4. Se persisten solo los cambios en lotes y se devuelven todos los eventos del usuario.
5. El cliente reemplaza su tabla local `play_events` por los eventos canónicos.

La sincronización completa y la ligera llaman a este paso. Si el Worker responde 401 (token revocado), el cliente borra su vínculo local y Ajustes invita a volver a iniciar sesión con Steam.

## 5. Actualizador

- Plugins Rust: `tauri-plugin-updater` (2.14), `tauri-plugin-process` (2.4) y `tauri-plugin-shell` (2.6, sidecar).
- Claves: par Ed25519 generado con `tauri signer generate`; la clave pública está en `tauri.conf.json → plugins.updater.pubkey`; la privada vive fuera del repositorio (`~/.tauri/guire.key`).
- `bundle.createUpdaterArtifacts: true` produce `Güire_<versión>_x64-setup.exe.sig`.
- `scripts/make-release-assets.mjs` renombra el instalador a `Guire_<versión>_x64-setup.exe`, genera `latest.json` (version, notes, pub_date, platforms.windows-x86_64.signature/url) y se sube todo a GitHub Releases. El endpoint de la app es `https://github.com/ChiguireDigital/guire/releases/latest/download/latest.json`.
- Flujo en la UI: `check()` → si hay versión, `download()` con progreso → `install({ restartAfterInstall: true })` (en Windows el plugin lanza el instalador NSIS y sale con `std::process::exit(0)`; el Job Object mata al sidecar y el instalador reabre Güire). Estados: `idle`, `checking`, `up-to-date`, `available`, `downloading`, `restarting`, `error`.
- La capability `default` de Tauri usa `local: false` y `remote.urls: ["http://127.0.0.1:*"]` para autorizar `updater:default`, `process:default` y `core:default` a la UI servida por el motor local (Tauri trata ese origen HTTP como remoto). Sin esa entrada, `plugin:updater|check` queda bloqueado por ACL en la app instalada. Los comandos de aplicación propios no se usan desde la UI remota; por eso el cierre del sidecar se resuelve en Rust con el Job Object y no con un comando Tauri.
- Instalador NSIS por usuario, idiomas español/inglés, página de licencia GPL y publisher `ChiguireDigital`.

## 6. Modelo de datos local (SQLite)

- `users`: perfil Steam, estado de sync, soporte, demo.
- `auth_sessions`: sesiones con cookie `guire_session` (30 días).
- `games`, `user_games`, `achievements_catalog`, `user_achievements`, `game_sync_state`: biblioteca, arte, precios y logros.
- `play_events`: minutos por usuario/juego/día; fuente de verdad de las horas por intervalo y sincronizada con la nube.
- `snapshots`, `friends`, `badges`, `app_cache`, `supports`, `cloud_sync`, `devices`, `desktop_sessions`.
- La cuenta demo (SteamID sintético `76561198990000001`) se regenera a diario y no se sincroniza con la nube.

## 7. Seguridad y privacidad

- Sin secretos en el repositorio: `.gitignore` excluye `.dev.vars`, bases SQLite, instaladores, notas internas, `docs/mockups/`, sidecar generado, binarios y `target/`.
- En D1 nunca se guarda el token en claro; solo SHA-256. El Worker no registra tokens ni la API key.
- El proxy limita prefijos de Steam y métodos (`GET`).
- La app verifica la firma Ed25519 del instalador de actualización antes de ejecutarlo.
- No se envía a la nube la biblioteca completa, logros, amigos ni perfil: solo SteamID, tokens y eventos de horas.

## 8. Verificación realizada

| Prueba | Resultado |
|---|---|
| `node scripts/smoke-08.mjs` (Edge headless, 1440×900 + 768 + 390) | 48/48 OK, sin errores de consola |
| `npm run shots` | 18 capturas actualizadas (16 escritorio + 2 móvil) |
| Worker: salud, proxy, auth, sync canónica A/B, idempotencia, historial, borrado y 401 | OK con cuenta sintética; datos de prueba eliminados |
| `cloud.ts` local contra Worker real | Línea base, delta 60, no duplicación, guardia de cuenta y borrado OK |
| Sidecar embebido (`guire-server.mjs`) | Sirve UI embebida, SPA, health 0.8.x y SQLite en carpeta temporal |
| App compilada en WebView2 (CDP) | Ventana real, login demo, sidebar Tauri con botón Actualizar y panel de Ajustes |
| Job Object del sidecar | Al forzar el cierre de `guire.exe`, el `node.exe` hijo muere automáticamente |
| Instalador NSIS + actualización 0.8.1 → 0.8.2 | Botón Actualizar real: comprobación, descarga firmada, instalación sin bloqueos y reinicio conservando datos y sesión |

## 9. Licencia

Güire © 2026 Diego Mayora (ChiguireDigital). Distribuido bajo **GNU GPL v3.0-only**. Avisos de terceros en `THIRD_PARTY_NOTICES.md`; licencia de Node.js en `licenses/Node-LICENSE.txt`.
