# Güire 0.10.2 — Alcance, arquitectura y estado

Güire es una app de escritorio libre y gratuita para Windows que reúne las horas jugadas, logros y biblioteca de una cuenta de Steam (horas por día/semana/mes/año, logros, platinos, biblioteca y comparación con amigos). La **0.8.0 «Autocontenida»** fue la primera versión pública, la **0.8.1** habilitó el actualizador en la app instalada, la **0.8.2** corrigió el bloqueo de `node.exe` al actualizar y la **0.9.0** renueva la interfaz y añade soporte: ventana sin bordes de 1200 × 740, logo nuevo, tipografía más legible, Now Playing, medidor de uso diario, reportes de problemas con captura y apoyo configurable (Yape, Plin, PayPal, Ko-fi).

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
- **Ventana (0.9.0):** `WebviewWindowBuilder` usa `inner_size(1200, 740)`, `min_inner_size(1024, 660)`, `decorations(false)` y `center()`. La barra superior lleva `data-tauri-drag-region` y controles propios que invocan `plugin:window|minimize`, `toggle_maximize` y `close` (este último oculta a la bandeja). La capability añade `core:window:allow-minimize`, `allow-toggle-maximize`, `allow-close` y `allow-start-dragging` para el origen `http://127.0.0.1:*`.
- **Endpoints locales 0.9.4:** `GET /api/local/now-playing` (juego en ejecución según el registro de Steam), `POST /api/feedback` (reenvía texto + captura opcional a la nube, con SteamID si hay sesión) y `GET /api/support/info` (lee los medios de apoyo desde `GET /config` del Worker, con respaldo de `DONATE_*`). El antiguo `GET /api/usage` se retiró junto con el medidor de la app.
- **Interfaz 0.9.0:** `styles-090.css` añade logo SVG + wordmark, barra superior con Now Playing/controles, panel de uso, formulario de reporte (`FeedbackModal.tsx`), apoyo con Yape/Plin/PayPal/Ko-fi y ajustes de legibilidad; los tamaños pequeños de `styles-070*.css` se elevaron a un mínimo de 10–11 px.
- **Tipografía 0.9.3:** Bricolage Grotesque Variable (`--font-display`, `--font-logo`), Instrument Sans Variable (`--font-body`) y JetBrains Mono Variable (`--font-mono`), instaladas con `@fontsource-variable/bricolage-grotesque`, `@fontsource-variable/instrument-sans` y `@fontsource-variable/jetbrains-mono`; se retiraron Sora, Inter y Manrope. Pesos de títulos 650, cifras 650 y logo 690 con tracking -0,5 px.
- **Acceso 0.9.1:** `styles-091.css` define la pantalla minimalista (`access-page`, sin colisión con `.login-page` heredado): izquierda con marca, portadas y aviso legal; derecha sin tarjeta con «Iniciar sesión», lista de cuentas locales con avatar real (`avatarUrl` desde `GetPlayerSummaries`, caché de 5 min), «Ver todas (N)» con lista desplazable, botón de Steam, enlace a demo y pie discreto. Si el avatar falla se muestran las iniciales.
- **Icono de Windows 0.9.1/0.9.2:** `WebviewWindowBuilder::icon(app.default_window_icon())` fija el icono de la ventana; `bundle.windows.nsis` usa `installerIcon`/`uninstallerIcon` (`icons/icon.ico`) y `installerHooks: installer-hooks.nsh`, que ejecuta `SHChangeNotify` e `ie4uinit.exe -show` al terminar la instalación para refrescar la caché de iconos del Explorador y la barra de tareas.
- **Controles en el acceso 0.9.2:** `WindowControls.tsx` se comparte entre `Shell.tsx` y `Login.tsx`; en el login se monta como `win-controls-float` junto a una franja fija `access-drag` con `data-tauri-drag-region`, de modo que la ventana sin bordes también se puede arrastrar, minimizar, maximizar y cerrar antes de iniciar sesión.
- **Inicio automático y registro en segundo plano 0.9.4 / 0.10.1:** `ensure_autostart_default` activa `tauri-plugin-autostart` con el argumento `--minimized` la primera vez que se abre la app (o si no existe `autostart.json` con `disabledByUser: true`). El menú de la bandeja actualiza el registro Run y guarda la preferencia. El bucle de auto-sync del motor local revisa cada 30 s y usa `maxAge` de 60 s si `getRunningGame()` detecta un juego abierto y de 240 s en reposo; al pasar de jugando a reposo fuerza dos sincronizaciones (inmediata y 30 s después). Inicio refresca `/api/dashboard` cada 30 s visible y al recuperar foco; funciona con la ventana oculta.
- **Ajustes 0.9.4:** se retiró el panel «04 — Uso del servicio» y sus estilos/estados asociados; quedan seis paneles (Cuenta, Apoyo, Actualizaciones, Privacidad, Ayuda, Sesión).
- **Horas locales de Steam 0.9.7:** `localsteam.ts → getLocalPlaytime(steamid64)` interpreta `Steam/userdata/<accountid>/config/localconfig.vdf` (cuenta derivada del SteamID64) y extrae `Playtime`, `Playtime2wks` y `LastPlayed` por appid. `sync.ts → mergeLocalPlaytime` usa `max(API, local)` para `playtime_forever`, `playtime_2weeks` y `rtime_last_played`, de modo que las cuentas con «Mantener siempre privado mi tiempo total de juego» (API con `playtime_forever = 0` en todo) muestran sus horas reales en este PC. El upsert de `user_games` usa `MAX(guardado, excluido)` para que las horas nunca retrocedan. Al detectar horas ocultas se marca `users.playtime_hidden`, se muestra un aviso en Inicio y la primera subida a la nube lleva `skipDeltas: true` (Worker 1.2.1) para fijar la línea base sin crear eventos; `users.playtime_baseline_pending` reintenta hasta que la nube confirma.
- **Ledger Folio 0.9.5 (histórico):** `styles-095.css` aplicó el lenguaje de hoja contable a todo el recorrido; se retiró en la 0.9.6 de las pantallas revertidas.
- **Mezcla de estilos 0.9.6:** `styles-095.css` queda acotado a Login, menú lateral, barra superior (indicador **Jugando**), Amigos/comparador y Mis juegos (cuadrícula de portadas 6/4/3/2 columnas con celda activa en Ledger). Inicio, Logros, Detalle, Ajustes y Onboarding vuelven a sus componentes y estilos 0.9.4; sobre ellos se aplican `border-radius: 0` en paneles/tarjetas/modales/alertas/Onboarding, se restauran los tokens dorados originales (`--gold`, `--gold-2`, `--line-gold`), el borde dorado en etiquetas pequeñas y las animaciones base (`pageIn`, `barGrowX`, `barGrowY`, `ringDraw`, hover de portadas, Ken Burns). `Charts` recupera `maxH = big ? 190 : 142` y `Ring` el degradado oro→granate; `Logo` (G limpia) y `Avatar` (círculo) se mantienen en toda la app.
- **Idiomas 0.10.0:** `i18n.tsx` + `locales.ts` con 5 idiomas (es, en, pt-BR, fr, de); el español viaja en el paquete principal (`locales/es.ts`) y los demás se cargan bajo demanda (`import()` dinámico, chunks de ~25-28 KB). El selector está en Ajustes (`lang-panel`), guarda `localStorage.guire_lang`, actualiza `document.documentElement.lang` y `format.ts` cambia `Intl.NumberFormat`, `Intl.DateTimeFormat` y `Intl.DisplayNames` al locale activo. Las fechas de Inicio se formatean en cliente desde las claves de período; `timeAgo(ts, t)` y `ladder.ts` usan claves de traducción. 530 claves por idioma verificadas por script.
- **Arte oficial y portadas 0.10.0:** `steam.ts → getStoreItems()` consulta `/IStoreBrowseService/GetItems/v1/` por lotes de 50 (a través del proxy Worker) y `storeAssetUrl()` arma las URLs de `store_item_assets`; `art.ts → ensureGameArt()` guarda `cover_image` (library_capsule 300×450/600×900), `card_image` (header_2x 920×430 para tarjetas de Inicio) y `hero_image` (library_hero 1920×620), con `art_version = 3`; `queueGameArt()` serializa el trabajo en segundo plano. Esto cubre los juegos con recursos con hash (Death Stranding 2, Control Resonant…) cuyas URLs clásicas dan 404. `Cover` prioriza `coverUrl` y renderiza variantes horizontales/icono con `object-fit: contain`; la cuadrícula usa marco 2:3 (`styles-100.css`); `BackdropArt` carga una sola imagen con fallback secuencial (sin descargar 3 fondos a la vez).
- **Línea base cero y reparación 0.10.0:** `mergeLocalPlaytime()` recibe el total previo de `user_games`; si la biblioteca estaba toda en 0 h (`playtime_zero_baseline` o `prevTotal === 0`) y aparecen horas —por ejemplo al desactivar «Mantener siempre privado mi tiempo total de juego»— se trata como línea base (`zeroBaselineJump`): no crea `play_events` locales y envía `skipDeltas: true` a la nube, con `playtime_baseline_pending` para reintentar. El Worker 1.2.2 añade la clave `meta` `events_reset:<steamid>` que limpia `play_events`, ignora los eventos locales obsoletos de esa subida y se borra sola; se aplicó a la cuenta de prueba para retirar el histórico inflado.
- **Carga y rendimiento 0.10.0:** `/api/dashboard` ya no espera `maybeLightSync()` ni `ensureGameArt()`: usa `kickLightSync()` (devuelve `syncing` para un refresco diferido en Inicio) y `queueGameArt()`; `/api/games` y `/api/games/:appid` tampoco esperan a la tienda. `nearCompleteList()` consulta el siguiente logro solo para los juegos visibles; `/api/achievements` indexa por appid con un `Map`. Las rutas de React son `lazy()` + `Suspense`; `api.ts` cachea GET 15 s con `peekCache()` para pintar visitas repetidas al instante; los estilos e imágenes usan versiones ligeras (`fetchPriority` alto solo en la primera fila, `decoding=async`, `Avatar` medium 64×64 y lazy). Rust publica `%LOCALAPPDATA%\Guire\data\now-playing.json` cada 5 s (regex en `OnceLock`) y `localsteam.ts → getRunningGame()` lo lee sin lanzar `reg query` (solo como respaldo en desarrollo); el sondeo de Shell baja a 20 s y se pausa con la ventana oculta.
- **Biblioteca familiar 0.10.1:** `localsteam.ts → getLocalSteamContext()` lee una sola vez `localconfig.vdf` y devuelve las horas locales y el bloque `FamilyGroup` (en la raíz de `UserLocalConfigStore`, junto a `Software`: grupo, nombre y `members[].accountid` convertidos a SteamID64). `sync.ts → getFamilyLibrary()` consulta `GetOwnedGames(steamid, include_played_free_games=0)` de cada miembro distinto al usuario con caché en memoria de 10 min (si la API falla o el perfil es privado conserva la última lista buena y no poda) y `buildLibrary()` añade los juegos compartidos que el usuario no posee con `is_family = 1` (columna nueva en `user_games` con migración ligera), aplicando solo las horas del `localconfig.vdf` del usuario actual. Los juegos nuevos entran como línea base (`before === undefined`, sin `play_events`); los aumentos posteriores generan eventos por día; si un juego deja de compartirse se elimina de `user_games` solo cuando todas las bibliotecas familiares se consultaron correctamente. `/api/games`, `/api/games/:appid` y `Kpis` exponen `isFamily`/`familyGameCount`; el valor de la biblioteca excluye los juegos familiares. La cuadrícula de **Mis juegos** y la ficha muestran la etiqueta **Familiar** (`common.family`, `detail.familyHint`, `games.summaryFamily`, `home.kpiOwnedFamilySub` en los 5 idiomas).
- **Precios por tienda y moneda 0.10.2:** nueva tabla `game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)` y módulo `prices.ts`. `ensurePrices()` toma `users.country` (loccountrycode de Steam), comprueba con StoreBrowse que la tienda de ese país devuelva precios (`storeHasPrices`), obtiene la moneda ISO con `getStoreCurrency()` (appdetails de referencia, caché `pricecur:v2:<CC>` 30 días) y descarga precios por lotes de 50 con `getStoreItems({ country, assets:false, basic:true, strict:true })`; si falta país, no hay tienda válida o falla la resolución, usa **US/USD** como respaldo global (caché negativa `pricefail:v1:<CC>` 6 h). `users.pricing_country`/`pricing_currency` guardan el contexto resuelto; `getKpis()`, topGames, `/api/games` y `/api/games/:appid` hacen `LEFT JOIN game_prices` por país y devuelven `libraryValueCurrency`/`priceCurrency`; el valor y los snapshots suman solo juegos propios (`is_family=0`) con `gp.price_cents > 0`. `games` conserva columnas de precio antiguas solo para migrarlas a `PE/PEN`; los metadatos de appdetails se piden con tienda neutral `US` sin tocar precios. Demo: usuario `PE/PEN`, `game_prices` PE y precios de juegos reales con `fetched_at=1` para que una cuenta real de PE los refresque. `format.ts → fmtMoney()` amplía símbolos de monedas y Home usa `libraryValueCurrency`.
- **Seguridad 0.10.0 (local):** `HOST` por defecto `127.0.0.1`; middleware que exige `Host` local, rechaza `Origin` externo y peticiones mutantes `Sec-Fetch-Site: cross-site`; CSP (`default-src 'self'`, `script-src 'self'`, imágenes solo Steam/flagcdn, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` y `Cache-Control: no-store` en `/api/*`; `bodyLimit` de 2 MB; cookies de sesión `HttpOnly; SameSite=Strict`; OpenID con cookie de estado de un solo uso (`guire_openid_state`) y validación estricta de campos (`openid.ns`, `mode`, `op_endpoint`, `claimed_id`, `identity`, `return_to`, `realm`, `sig`); `decodeURIComponent` protegido y resolución de estáticos con comprobación `startsWith(distRoot)`; URLs externas saneadas a `https://`; se eliminaron los endpoints sin uso `/api/desktop/token` y `/api/desktop/sessions`; la ventana Tauri usa `on_navigation` para permitir solo orígenes locales; `@hono/node-server` 2.1.13 y sin dependencias vulnerables (`npm audit`: 0).

## 4. Güire Cloud

### Proxy de Steam

`/steam/<prefijo>/...` solo permite los prefijos `ISteamUser`, `IPlayerService`, `ISteamUserStats`, `ISteamApps` e `IStoreBrowseService`. Añade la API key en el servidor, reenvía la respuesta sin caché, no la expone y aplica un límite de 1 500 solicitudes por IP cada 5 minutos. El cliente del backend (`apps/api/src/steam.ts`) usa `CLOUD_URL` por defecto (`https://guire-cloud.chiguiredigital.workers.dev`); si se define `GUIRE_CLOUD_URL` se puede apuntar a otro Worker propio. La clave local en `.dev.vars` solo sirve como respaldo de desarrollo.

### Vinculación de cuenta

1. El usuario pulsa **Iniciar sesión con Steam**; el backend local genera un `state` aleatorio, lo guarda en la cookie `guire_openid_state` (10 min, `HttpOnly`, `SameSite=Lax`, path `/api/auth/steam`) e inicia OpenID 2.0 con `return_to` a `http://127.0.0.1:<puerto>/api/auth/steam/callback?state=…`.
2. Steam redirige de vuelta con una aserción firmada. El backend local exige que `state` coincida en tiempo constante, valida los campos OpenID esperados y la envía a `POST /auth/link` del Worker.
3. El Worker valida de nuevo los campos (realm/return_to locales, `claimed_id` de Steam), ejecuta `check_authentication` contra Steam, obtiene el SteamID64, crea/actualiza el usuario, genera un token `gsc_…` y guarda solo su SHA-256 en D1. El backend local comprueba que el `steamid` emitido coincide con el `claimed_id`.
4. El backend local crea la sesión y guarda el token en `cloud_sync` (SQLite local). Si el Worker no está disponible, valida la aserción en local y permite entrar sin nube; si el Worker responde que la aserción es inválida, se rechaza el acceso.
5. Al eliminar la cuenta desde Ajustes se llama a `/sync/delete` (revoca tokens y borra eventos/estado) y se eliminan los datos locales.

### Horas canónicas multi-dispositivo

Tablas D1: `users`, `tokens` (hash), `playtime_state (steamid, appid, playtime)`, `play_events (steamid, appid, date, minutes_delta)` y `meta`.

En cada `POST /sync/playtime` (Bearer token):

1. Se cargan el estado canónico de totales y los eventos del usuario.
2. Para cada juego enviado, si no hay estado previo se guarda como línea base; si el total subió, se calcula `delta = nuevo - canónico`, se actualiza el estado y se **suma** el delta al evento `(appid, hoy)`. Si el body trae `skipDeltas: true` (recuperación de horas ocultas o desde línea base cero), el estado se actualiza sin crear eventos ese día.
3. Se importan los eventos locales del dispositivo quedándose con el **máximo** por `(appid, fecha)` (idempotente, sin duplicar deltas ya calculados). Si existe `meta['events_reset:<steamid>']`, se vacía el historial, se ignoran los eventos locales de esa subida y se borra la marca.
3b. Límite de cuerpo de 4 MB en `/sync/playtime` y `readJsonLimited` en todos los POST (feedback 1,2 MB, auth 64 KB, admin 8 KB); `rateLimit` en memoria por IP: feedback 5/10 min, auth 20/10 min, login admin 8/15 min y proxy 1 500/5 min.
4. Se persisten solo los cambios en lotes y se devuelven todos los eventos del usuario.
5. El cliente reemplaza su tabla local `play_events` por los eventos canónicos.

La sincronización completa y la ligera llaman a este paso. Si el Worker responde 401 (token revocado), el cliente borra su vínculo local y Ajustes invita a volver a iniciar sesión con Steam.

### Servicios de soporte (Worker 1.2.2)

- `GET /usage`: contador diario (día UTC) en `usage_daily`; cada solicitud al Worker incrementa la fila con un UPSERT. Devuelve límite 100 000, usadas, restantes, porcentaje y `resetAt` (medianoche UTC = 19:00 en Perú). La app ya no lo muestra; lo consume el panel de creador.
- `GET /config`: devuelve `donations { name, yape, plin, paypal, kofi, configured }` desde la tabla `config` (clave `donations`, JSON) o desde variables `DONATE_*` del Worker. Se puede actualizar sin recompilar la app.
- `POST /feedback`: valida mensaje (10–2500 caracteres) y captura opcional (data URL PNG/JPEG/WebP, máximo 1 000 000 caracteres y 750 KB decodificados, con verificación de cabecera mágica) y la guarda en `feedback (created_at, app_version, steamid, page, message, screenshot_mime, screenshot_b64, status, resolved_at)`. Las capturas del cliente se comprimen a JPEG (máx. 1280 px, calidad adaptativa, ≤ 850 000 caracteres).
- **Panel de creador (`/admin`, Worker 1.2.2):** `admin.html` se inserta en `worker.js` con `cloudflare/build.mjs`. `POST /admin/api/login` valida la contraseña con PBKDF2-SHA256 (60 000 iteraciones, sal aleatoria, formato `pbkdf2_sha256$iteraciones$sal$hash`; los hashes SHA-256 antiguos se migran al iniciar sesión correctamente), limita intentos a 8/15 min por IP y emite una cookie HMAC `guire_admin` (`HttpOnly; Secure; SameSite=Strict`, 7 días) firmada con `meta.admin_session_secret`. `handleAdminSetKey`, `handleAdminSetPassword` y el cambio de contraseña usan comparación en tiempo constante y el mismo formato PBKDF2. `GET /admin/api/overview` devuelve uso diario, historial de 14 días, totales (`users`, `tokens`, `playtime_state`, `play_events`, `feedback`) y hasta 200 reportes. `POST /admin/api/feedback/:id/status` alterna `new`/`resolved`; `GET /admin/api/feedback/:id/screenshot` sirve la captura; `DELETE /admin/api/feedback/:id` borra el reporte; `POST /admin/api/password` cambia la contraseña y rota el secreto; `POST /admin/api/logout` rota el secreto para invalidar cookies. La configuración inicial usa `POST /admin/set-password` con Bearer `meta.admin_bootstrap_token` (un solo uso). El panel no se enlaza desde la app ni desde el README público.

## 5. Actualizador

- Plugins Rust: `tauri-plugin-updater` (2.14), `tauri-plugin-process` (2.4) y `tauri-plugin-shell` (2.6, sidecar).
- Claves: par Ed25519 generado con `tauri signer generate`; la clave pública está en `tauri.conf.json → plugins.updater.pubkey`; la privada vive fuera del repositorio (`~/.tauri/guire.key`).
- `bundle.createUpdaterArtifacts: true` produce `Güire_<versión>_x64-setup.exe.sig`.
- `scripts/make-release-assets.mjs` renombra el instalador a `Guire_<versión>_x64-setup.exe`, genera `latest.json` (version, notes, pub_date, platforms.windows-x86_64.signature/url) y se sube todo a GitHub Releases. El endpoint de la app es `https://github.com/ChiguireDigital/guire/releases/latest/download/latest.json`.
- Flujo en la UI: `check()` → si hay versión, `download()` con progreso → `install({ restartAfterInstall: true })` (en Windows el plugin lanza el instalador NSIS y sale con `std::process::exit(0)`; el Job Object mata al sidecar y el instalador reabre Güire). Estados: `idle`, `checking`, `up-to-date`, `available`, `downloading`, `restarting`, `error`.
- La capability `default` de Tauri usa `local: false` y `remote.urls: ["http://127.0.0.1:*"]` para autorizar `updater:default`, `process:default` y `core:default` a la UI servida por el motor local (Tauri trata ese origen HTTP como remoto). Sin esa entrada, `plugin:updater|check` queda bloqueado por ACL en la app instalada. Los comandos de aplicación propios no se usan desde la UI remota; por eso el cierre del sidecar se resuelve en Rust con el Job Object y no con un comando Tauri.
- Instalador NSIS por usuario, idiomas español/inglés, página de licencia GPL y publisher `Chigüire`.

## 6. Modelo de datos local (SQLite)

- `users`: perfil Steam, estado de sync, `playtime_hidden`, `playtime_baseline_pending`, `playtime_zero_baseline`, soporte, demo.
- `auth_sessions`: sesiones con cookie `guire_session` (30 días, `HttpOnly; SameSite=Strict`).
- `games` (`cover_image`, `card_image`, `hero_image`, `header_image`, `art_version`), `user_games`, `achievements_catalog`, `user_achievements`, `game_sync_state`: biblioteca, arte, precios y logros. Índice `idx_user_games_user_hours (user_id, playtime_forever DESC)`.
- `play_events`: minutos por usuario/juego/día; fuente de verdad de las horas por intervalo y sincronizada con la nube.
- `snapshots`, `friends`, `badges`, `app_cache`, `supports`, `cloud_sync`, `devices`, `desktop_sessions`.
- La cuenta demo (SteamID sintético `76561198990000001`) se regenera a diario y no se sincroniza con la nube.

## 7. Seguridad y privacidad

- Sin secretos en el repositorio: `.gitignore` excluye `.dev.vars`, bases SQLite, instaladores, notas internas, `docs/mockups/`, sidecar generado, binarios y `target/`.
- En D1 nunca se guarda el token en claro; solo SHA-256. El Worker no registra tokens ni la API key.
- El proxy limita prefijos de Steam y métodos (`GET`).
- La app verifica la firma Ed25519 del instalador de actualización antes de ejecutarlo.
- No se envía a la nube la biblioteca completa, logros, amigos ni perfil: solo SteamID, tokens y eventos de horas. Los reportes de problemas solo incluyen el texto, la captura opcional, la versión, la pantalla y el SteamID si hay sesión.
- El medidor de uso guarda únicamente el día UTC y el número de solicitudes; no registra IPs ni identidades.
- El panel de creador exige sesión para todas las rutas `/admin/api/*` salvo login; la contraseña se guarda como hash SHA-256 y nunca en claro. Los reportes con capturas solo se muestran dentro del panel autenticado.

## 8. Verificación realizada

| Prueba | Resultado |
|---|---|
| `node scripts/smoke-09.mjs` (Edge headless, 1200×740 + 1024×660 + 390×844) | 71/71 OK, sin errores de consola; sin textos < 10 px en Inicio y Ajustes; login con avatares locales; familias tipográficas cargadas; Mis juegos en cuadrícula de 6 columnas; Ajustes con 7 paneles (incluye selector de idioma de 5 idiomas) y `/api/usage` 404; `/api/me` con `playtimeHidden`; cambio ES/EN/PT/FR/DE y persistencia; CSP/cabeceras y rechazo cross-site (403) |
| `npm run shots` | Capturas actualizadas a 1200×740 y móvil (17 archivos; el modal de apoyo se añade al configurar medios) |
| Actualización real 0.9.4 → 0.9.5 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados OK |
| Mezcla de estilos 0.9.6 | `smoke-09.mjs` 64/64; animaciones calculadas (`pageIn`, `barGrowX`, `barGrowY`, `ringDraw`) y paneles con `border-radius: 0px`; 17 capturas |
| Actualización real 0.9.5 → 0.9.6 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados OK |
| Horas ocultas 0.9.7 (nube y `localconfig.vdf` simulados) | 20/20 OK: recuperación, línea base con `skipDeltas` sin eventos, delta de 60 min y tolerancia a archivo ausente. `getLocalPlaytime` probado contra 9 `localconfig.vdf` reales del equipo |
| Worker 1.2.1 con SQLite en memoria | `/health` 1.2.1; `skipDeltas` actualiza estado sin eventos; deltas posteriores normales; importación idempotente intacta |
| Actualización real 0.9.6 → 0.9.7 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados OK |
| Idiomas 0.10.0 / 0.10.1 | 530 claves por idioma (script de verificación sin faltantes); cambio ES/EN/PT/FR/DE, persistencia y formatos verificados en `smoke-09.mjs` (71/71) y prueba dedicada `i18n-check` |
| Portadas y arte 0.10.0 | `getStoreItems` por lotes: 545 juegos en ~3,5 s; DS2, Control Resonant, EA FC 26 y resto con cápsula vertical 2:3; capturas de detalle y grid revisadas; fallback horizontal contenido |
| Línea base cero y reparación 0.10.0 | `zero-baseline-test.mjs` 10/10 (de 0 h a horas reales sin eventos y delta posterior de 60 min); `hidden-playtime-test.mjs` 20/20; reset `events_reset` probado en Worker local y cuenta de prueba reparada en D1 |
| Worker 1.2.2 con SQLite en memoria y en producción | `/health` 1.2.2; reset de eventos, `skipDeltas`, rate limits, PBKDF2 (60 000 iteraciones, login 200 en producción con hash temporal restaurado) y validación OpenID; StoreBrowse por proxy OK |
| Seguridad 0.10.0 | `npm audit` (producción y completo) 0 vulnerabilidades; CSP, Host/Origin/Sec-Fetch-Site, OpenID+state, cookies Strict, bodyLimit, path traversal y `on_navigation` local verificados |
| Biblioteca familiar 0.10.1 (`family-test.mjs`, Steam simulado) | 15/15 OK: grupo en `localconfig.vdf`, 2 compartidos añadidos (14 en la cuenta real), línea base sin eventos, horas propias y no las del dueño, delta de 5 min en Hoy/Semana y nube, 201 eliminado al dejar de compartir, familiar privado conserva 200/125 min y total 425 |
| Refresco del marcador 0.10.1 | Inicio consulta `/api/dashboard` cada 30 s visible y al recuperar foco; bucle de auto-sync cada 30 s con doble sincronización al cerrar juego (inmediata + 30 s); `family-test.mjs` verifica que el delta de 5 min aparece en `ranges.day.current.hours = 0.1` y `week = 0.1`; `visual-0101` sin errores de consola, 362 juegos, 14 etiquetas Familiar, KPI y detalle correctos |
| Moneda y precios por tienda 0.10.2 (`currency-price-test.mjs`, Steam simulado) | 9/9 OK: sin país → US/USD (valor 1999, detalle 1999/2999/33 %, gratis 0 USD); país inválido XX → se intenta XX y cae a US/USD; Perú → PE/PEN (valor 3500, detalle 3500/5000/30 %, gratis 0 PEN); `/api/games` por usuario; `game_prices` con filas PE/PEN y US/USD independientes; caché negativa XX |
| Cuenta real 0.10.2 (dev, `country=VE`) | 362 precios `VE/USD` (314 con precio, 32 sin precio regional); Hades II `$ 8.99` (inicial `$ 14.99`, 40 %), ARC Raiders `$ 19.99`; Home `$ 1,648.39` y `$ 0.41/h`; demo PE sigue en `S/ 9,659.70` y Hades `S/ 69.90`; sin errores de consola |
| Actualización real 0.9.7 → 0.10.0 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados (348 juegos, 239 774 min, 77 eventos); 0.10.0 verificada con CDP (Inicio, Mis juegos, Ajustes, 5 idiomas y cambio EN/ES) |
| Actualización real 0.10.0 → 0.10.1 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados; migración `is_family` aplicada; 362 juegos (331 propios pagados + 17 gratis + 14 familiares), 239 804 min (3 996,7 h) y 77 eventos intactos; Inicio con «14 familiares», 14 etiquetas **Familiar** en Mis juegos, ficha de Hades II con etiqueta y arte cargado, Ajustes con 7 paneles y 5 idiomas (cambio EN/ES), 0 errores de consola; 2 llamadas a `/api/dashboard` en 33 s (sondeo automático activo); D1 con 362 filas de estado para la cuenta principal y 22 para la otra, sin eventos inflados |
| Rendimiento y consumo 0.10.0 (app instalada en reposo) | 0,09 s de CPU en 30 s (0,31 % de un núcleo); working set total ~494 MB (WebView2 ~363 MB, sidecar Node 69 MB, Rust 39 MB); `/api/dashboard` 11 ms y `/api/local/now-playing` 3 ms; sin procesos `reg.exe`; en dev con caché fría: Inicio 774 KB de imágenes (antes 1 261 KB), Amigos 128 KB (antes 1 320 KB), 1 sola capa hero en Casi 100%; `npm audit` 0 |
| Rendimiento y consumo 0.10.1 (app instalada en reposo, con sondeo de Inicio cada 30 s) | 0,06 s de CPU en 30 s (0,21 % de un núcleo); working set total ~496 MB (WebView2 ~388 MB, sidecar Node 69 MB, Rust 39 MB); `/api/dashboard` 12 ms y `/api/local/now-playing` 4 ms; `now-playing.json` presente y actualizado; 9222 cerrado tras relanzar sin CDP; `backend.log` v0.10.1 |
| Worker 1.2.0: `/health`, panel `/admin` (login, overview, captura, estado, borrado, cambio de contraseña, logout con invalidación y 401), `/config`, `/usage`, `/feedback` con captura | OK; datos de prueba eliminados |
| Autostart 0.9.4 (instalada) | Registro Run con `--minimized`, arranque oculto en bandeja y auto-sync en segundo plano verificados |
| Actualización real 0.9.3 → 0.9.4 desde la app instalada | Botón Actualizar, firma, reinicio y datos conservados OK |
| Worker: proxy, auth, sync canónica A/B, idempotencia, historial, borrado y 401 | OK con cuenta sintética; datos de prueba eliminados |
| `cloud.ts` local contra Worker real | Línea base, delta 60, no duplicación, guardia de cuenta y borrado OK |
| Sidecar embebido (`guire-server.mjs`) | Sirve UI embebida, SPA, health 0.9.x y SQLite en carpeta temporal |
| App compilada en WebView2 (CDP) | Ventana 1200×740 sin bordes, controles propios (maximizar/restaurar, minimizar, cerrar), Now Playing, botón Actualizar Tauri |
| Job Object del sidecar | Al forzar el cierre de `guire.exe`, el `node.exe` hijo muere automáticamente |
| Instalador NSIS + actualización 0.8.1 → 0.8.2 | Botón Actualizar real: comprobación, descarga firmada, instalación sin bloqueos y reinicio conservando datos y sesión |

## 9. Licencia

Güire © 2026 Chigüire (ChiguireDigital). Distribuido bajo **GNU GPL v3.0-only**. Avisos de terceros en `THIRD_PARTY_NOTICES.md`; licencia de Node.js en `licenses/Node-LICENSE.txt`.
