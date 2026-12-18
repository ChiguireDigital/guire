# Historial de cambios

Todos los cambios notables de Güire se documentan en este archivo. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado [SemVer](https://semver.org/lang/es/).

## [0.10.2] - 2026-12-18

Corrección de precios: la tienda y la moneda se adaptan al país de la cuenta de Steam, con respaldo global en dólares.

### Añadido

- **Precios en la moneda de la tienda del usuario:** nueva tabla `game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)` y módulo `prices.ts`. `ensurePrices()` resuelve el país de la cuenta (`users.country`), comprueba que StoreBrowse devuelva precios reales para esa tienda, obtiene la moneda ISO con `getStoreCurrency()` (una consulta de referencia cacheada 30 días) y descarga los precios de toda la biblioteca por lotes de 50 con `getStoreItems({ country, assets:false, basic:true })`. Si el país falta, no tiene tienda válida (p. ej. `XX`) o falla la resolución, se usa **US/USD** como respaldo global (con caché negativa de 6 h para países sin tienda).
- **Contexto de precios por usuario:** columnas `users.pricing_country` y `users.pricing_currency`; `/api/dashboard` (KPIs), `/api/games`, `/api/games/:appid` y `topGames()` hacen `LEFT JOIN game_prices` con el país del usuario y devuelven `libraryValueCurrency`, `priceCents` y `priceCurrency` correctos. `getKpis()` y los snapshots suman solo juegos propios (`is_family = 0`) con `gp.price_cents > 0` para el país del usuario.
- **Formato multinacional:** `fmtMoney()` amplía su mapa de símbolos (USD, EUR, PEN, GBP, BRL, MXN, ARS, CLP, COP, JPY, CNY, etc.) y Home pasa `libraryValueCurrency` al valor y al coste por hora; la ficha ya usaba `priceCurrency`.
- **Migración y demo:** los precios antiguos (siempre `cc=pe`, PEN) se copian a `game_prices` para `PE/PEN` y se siembra la caché `pricecur:v2:PE`. La demo (versión de semilla 7) crea su usuario con `pricing_country='PE'`/`PEN` y sus precios en `game_prices`; los precios de juegos reales que inserta la demo quedan marcados como antiguos para que una cuenta real de Perú los refresque desde Steam.

### Corregido

- **Moneda fija en soles:** antes todos los usuarios veían `S/` porque `getAppDetails` usaba `cc=pe` y `fmtMoney` tomaba `PEN` por defecto; ahora los metadatos de `games` se piden con tienda neutral US (sin precios) y los precios van aparte con la tienda del usuario.
- **Cobertura del valor de la biblioteca:** al descargar precios por lotes se actualizan todos los juegos de la biblioteca (antes solo el top 60 por horas), por lo que el valor refleja todos los juegos propios con precio disponible en la tienda del usuario.
- **Mezcla de monedas:** al separar los precios por país y filtrar las consultas por `gp.country`, ya no se mezclan precios de distintos países/usuarios en el mismo PC.

### Pruebas

- `currency-price-test.mjs` (Steam simulado): **9/9** OK — usuario sin país → US/USD y valor 1999; país inválido `XX` → se intenta `XX`, se usa US/USD; usuario de Perú → PE/PEN y valor 3500; detalle con precio inicial/descuento; juegos gratis a 0 en la moneda de cada usuario; `/api/games` con precios por usuario; `game_prices` con filas PE/PEN y US/USD sin pisarse; caché negativa.
- Cuenta real (`country=VE`): 362 precios en `VE/USD` (314 con precio, 32 sin precio en la región), Hades II `$ 8.99` (inicial `$ 14.99`, 40 %), ARC Raiders `$ 19.99`; Home en `$ 1,648.39` y `$ 0.41/h`; demo de Perú sigue en `S/`.
- `family-test.mjs` 15/15; `hidden-playtime-test.mjs` 20/20; `zero-baseline-test.mjs` 10/10; `smoke-09.mjs` 71/71; `shots.mjs` 17 capturas.
- Actualización real **0.10.1 → 0.10.2** desde la app instalada, conservando datos y sesión.

## [0.10.1] - 2026-12-18

Corrección y mejora: biblioteca familiar de Steam y marcador de tiempo jugado que se actualiza solo.

### Añadido

- **Juegos compartidos en familia (Steam Families):** `getLocalSteamContext()` lee el bloque `FamilyGroup` (grupo, nombre y miembros) desde `localconfig.vdf` y `getFamilyLibrary()` consulta `GetOwnedGames` (solo juegos pagados) de cada miembro con una caché en memoria de 10 minutos. `buildLibrary()` combina los juegos propios con los compartidos que el usuario aún no posee y marca `user_games.is_family = 1` (migración ligera incluida). Las horas del usuario actual en esos juegos salen de su propio `localconfig.vdf`; nunca se usan las horas del dueño. Los juegos compartidos nuevos entran como línea base (no generan un evento ese día), los incrementos posteriores sí se registran en `play_events`, y si un juego deja de compartirse se elimina de la biblioteca; si la biblioteca del familiar es privada o falla la API se conserva la última lista buena. En la interfaz aparecen la etiqueta **Familiar** en la cuadrícula y en la ficha, los recuentos separados (`ownedGameCount`, `freeGameCount`, `familyGameCount`) y textos traducidos en los 5 idiomas (530 claves por idioma). El valor de la biblioteca y el coste por hora siguen contando solo los juegos propios.
- **Refresco automático en Inicio:** la pantalla de Inicio consulta `/api/dashboard` cada 30 s mientras está visible y al recuperar el foco o la visibilidad, y sigue el estado de la sincronización ligera hasta que termina, para que el marcador de tiempo jugado se actualice sin cambiar de pantalla ni reiniciar la app.

### Corregido

- **Horas al cerrar un juego:** el bucle de sincronización ligera en segundo plano revisa cada 30 s (sincroniza cada 60 s con un juego abierto y cada 4 min en reposo) y, al detectar que un juego se cerró, fuerza una sincronización inmediata y otra 30 s después. Antes podían pasar hasta 4 minutos antes de registrar los minutos recién guardados por Steam.
- **Juegos familiares que no subían el marcador:** al añadir la biblioteca familiar, jugar un juego compartido ya genera eventos diarios y suma al total y a los intervalos (día/semana/mes/año), igual que un juego propio.

### Pruebas

- `family-test.mjs`: **15/15** OK (grupo en `localconfig.vdf`, línea base sin eventos, horas propias y no del dueño, delta de 5 min en Hoy/Semana y nube, eliminación al dejar de compartir, familiar privado conserva datos).
- `hidden-playtime-test.mjs`: 20/20 OK; `zero-baseline-test.mjs`: 10/10 OK; `worker-122-test.mjs`: OK.
- `node scripts/smoke-09.mjs`: **71/71** OK; `node scripts/shots.mjs`: **17 capturas** actualizadas.
- `npm audit` (producción y completo): 0 vulnerabilidades.
- Actualización real **0.10.0 → 0.10.1** desde la app instalada, conservando datos y sesión: migración `is_family`, 362 juegos (331 propios pagados + 17 gratis + 14 familiares), 239 804 min y 77 eventos intactos, 0 errores de consola y 2 llamadas a `/api/dashboard` en 33 s (sondeo automático activo).
- Consumo en reposo de la app instalada 0.10.1: **0,06 s de CPU en 30 s (0,21 % de un núcleo)**, working set ~496 MB (WebView2 ~388 MB, Node 69 MB, Rust 39 MB), `/api/dashboard` 12 ms y `/api/local/now-playing` 4 ms, `now-playing.json` actualizado y sin `reg.exe`.

## [0.10.0] - 2026-12-18

Actualización grande: cinco idiomas, portadas corregidas, tiempo jugado por intervalos arreglado, carga rápida, seguridad y rendimiento.

### Añadido

- **Idiomas (5):** español, inglés, portugués (Brasil), francés y alemán. El selector está en **Ajustes → Idioma de la aplicación** (`lang-panel`), se guarda en `localStorage.guire_lang`, actualiza `document.documentElement.lang` y cambia al instante toda la interfaz, los formatos de números/fechas y los nombres de países. El español viaja en el paquete principal y los otros cuatro se cargan bajo demanda (~25–28 KB cada uno). 526 claves por idioma verificadas.
- **Portadas oficiales con StoreBrowse:** `getStoreItems()` consulta `/IStoreBrowseService/GetItems/v1/` por lotes de 50 y `ensureGameArt()` guarda `cover_image` (cápsula vertical 300×450/600×900), `card_image` (cabecera 2x de 920×430 para Inicio) y `hero_image` (hero 1920×620). Cubre los juegos con recursos con hash (Death Stranding 2, Control Resonant…) cuyas URLs clásicas dan 404.
- **Marco 2:3 y respaldo contenido:** la cuadrícula usa `aspect-ratio: 2 / 3`; `Cover` muestra arte horizontal o icono con `object-fit: contain` sobre fondo oscuro si no hay portada vertical.
- **Aviso de horas ocultas:** se mantiene el aviso de Inicio cuando Steam oculta el tiempo total de juego, ahora traducido en los cinco idiomas.

### Corregido

- **Tiempo jugado por día/semana/mes/año:** cuando una cuenta pasaba de tener las horas ocultas (todo en 0) a públicas, el histórico completo se contaba como horas jugadas hoy. Ahora la primera aparición de horas desde una biblioteca en cero se trata como línea base (`playtime_zero_baseline`): no genera eventos locales y se sube con `skipDeltas: true`; los minutos nuevos posteriores sí se registran por día.
- **Historial inflado en la nube:** Worker 1.2.2 añade la marca `meta['events_reset:<steamid>']`, que limpia `play_events`, ignora los eventos locales obsoletos del cliente y se borra sola. Se aplicó a la cuenta de prueba para retirar los 65 538 minutos históricos contados el mismo día.
- **Carga bloqueante:** `/api/dashboard` ya no espera a Steam (`kickLightSync` en segundo plano + refresco diferido en Inicio), ni a la tienda de arte; `/api/games` y `/api/games/:appid` tampoco esperan a la tienda. Las imágenes usan versiones ligeras (portada 1x, cabecera 2x en lugar de héroes 2x de hasta 2 MB), una sola imagen de fondo por pantalla, avatares medianos 64×64 y carga diferida.
- **Transiciones de pantalla:** rutas con `React.lazy` + `Suspense`, caché en memoria de respuestas GET (15 s) con `peekCache` para pintar al instante al volver a una pantalla, y arte que falte se completa en segundo plano por lotes (545 juegos en ~3,5 s).
- **Indicador «Jugando»:** Rust publica `now-playing.json` cada 5 s (regex en `OnceLock`) y el backend lo lee sin lanzar `reg query` en cada consulta; el sondeo baja a 20 s y se pausa con la ventana oculta.
- **Casi 100% y Logros:** el fondo del carrusel carga una sola capa (sin precargar 5 héroes); `nearCompleteList` solo consulta el siguiente logro de los juegos visibles y `/api/achievements` indexa por appid con un `Map`.

### Seguridad

- **Servidor local:** `HOST` por defecto `127.0.0.1`; se rechazan `Host` no locales, `Origin` externos y peticiones mutantes `Sec-Fetch-Site: cross-site`; cabeceras CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` y `Cache-Control: no-store` en API; límite de cuerpo de 2 MB; resolución de estáticos con comprobación de prefijo; URLs externas solo `https://`; endpoints sin uso `/api/desktop/token` y `/api/desktop/sessions` eliminados.
- **Sesión y OpenID:** cookies `HttpOnly; SameSite=Strict`; inicio de sesión con cookie de estado de un solo uso (`guire_openid_state`), validación estricta de campos OpenID en local y en el Worker y comprobación de que el SteamID emitido coincide con el `claimed_id`.
- **Escritorio:** la ventana principal de Tauri usa `on_navigation` para permitir solo orígenes locales (más `tauri`/`about`/`data`/`blob`), evitando navegar a sitios externos dentro de la app.
- **Güire Cloud 1.2.2:** límites de frecuencia por IP (feedback 5/10 min, login admin 8/15 min, auth 20/10 min, proxy 1500/5 min), lectura JSON con límite de tamaño, validación de OpenID, contraseña del panel con PBKDF2-SHA256 (60 000 iteraciones, sal; migración automática de hashes SHA-256) y comparaciones en tiempo constante. Proxy habilitado para `IStoreBrowseService`.
- **Dependencias:** `@hono/node-server` actualizado a 2.1.13; `html-to-image` sin uso eliminado; `npm audit` (producción y completo): **0 vulnerabilidades**.

### Pruebas

- `node scripts/smoke-09.mjs`: **71/71** OK (incluye 5 idiomas, persistencia, CSP/cabeceras y rechazo cross-site).
- `zero-baseline-test.mjs`: **10/10** OK (cuenta que pasa de 0 h a horas reales sin eventos inflados y delta posterior de 60 min).
- `hidden-playtime-test.mjs`: **20/20** OK; `worker-122-test.mjs`: OK (reset, `skipDeltas`, PBKDF2 y OpenID); prueba de PBKDF2 en producción y restauración del hash.
- `node scripts/shots.mjs`: **17 capturas** actualizadas.
- `npm audit` (producción y completo): 0 vulnerabilidades; revisión manual de superficie (API local, Worker, Tauri y OpenID) documentada en `docs/MVP.md`.
- Actualización real **0.9.7 → 0.10.0** desde la app instalada, conservando datos y sesión.
- Consumo en reposo de la app instalada: **0,09 s de CPU en 30 s (0,31 % de un núcleo)**, working set ~494 MB (WebView2 ~363 MB, Node 69 MB, Rust 39 MB), `/api/dashboard` 11 ms y `/api/local/now-playing` 3 ms sin lanzar `reg.exe`; Inicio 774 KB de imágenes (antes 1 261 KB) y Amigos 128 KB (antes 1 320 KB) con caché fría.

## [0.9.7] - 2026-12-18

Corrección para cuentas de Steam que ocultaban sus horas jugadas: la app recupera las horas desde el cliente de Steam, evita picos falsos y explica cómo mostrar el historial completo.

### Corregido

- **Horas en 0 en cuentas nuevas:** cuando la cuenta tiene activada la opción de privacidad «Mantener siempre privado mi tiempo total de juego», la Steam Web API devuelve `playtime_forever = 0` en todos los juegos. Hasta ahora la biblioteca se sincronizaba con 0 horas.
- **Respaldo desde `localconfig.vdf`:** Güire lee las horas que el cliente de Steam guarda en este PC (`Steam/userdata/<cuenta>/config/localconfig.vdf`) y las usa cuando la API no las entrega, sin pisar las de la API (se toma el máximo). También usa `Playtime2wks` y `LastPlayed` como respaldo de recientes y última vez jugado.
- **Las horas guardadas ya no retroceden:** la sincronización usa el máximo entre lo almacenado y lo recibido, de modo que un fallo puntual de la API o un cambio de privacidad no borra horas.
- **Sin picos falsos en «Tiempo jugado»:** la primera subida tras recuperar horas ocultas fija la línea base en Güire Cloud (`skipDeltas` en `POST /sync/playtime`, Worker 1.2.1) sin contar el histórico como horas jugadas hoy.
- **Aviso claro en Inicio:** si Steam oculta el tiempo total de juego, la app muestra un aviso con la ruta para desactivar esa opción y recuperar el historial completo.

### Pruebas

- `node scripts/smoke-09.mjs`: **65/65** OK.
- Prueba de integración con nube simulada y `localconfig.vdf` simulado: **20/20** OK (recuperación, línea base sin eventos, delta de 60 min y tolerancia a archivo ausente).
- Prueba del Worker 1.2.1 con SQLite en memoria: `skipDeltas` fija la línea base sin crear eventos y deja pasar los deltas posteriores.
- `node scripts/shots.mjs`: **17 capturas** actualizadas.
- Actualización real **0.9.6 → 0.9.7** desde la app instalada, conservando datos y sesión.

## [0.9.6] - 2026-12-18

Ajuste de diseño acordado tras probar la 0.9.5: se conserva lo nuevo donde funcionó y se recupera la 0.9.4 en el resto, sin esquinas redondeadas, con dorado y animaciones.

### Cambiado

- **Se conserva de 0.9.5:** Login, menú lateral, barra superior (incluido el indicador **Jugando**, búsqueda y controles), Amigos y comparador de bibliotecas, y Mis juegos en cuadrícula de portadas.
- **Vuelve a 0.9.4:** Inicio (Resumen), Logros, Detalle de juego, Ajustes y Primera sincronización (Onboarding), incluidos sus componentes, disposición, gráficos y textos.
- **Paneles sin esquinas redondeadas:** las tarjetas, paneles, modales, alertas y el panel de Onboarding de las pantallas revertidas usan la disposición 0.9.4 con `border-radius: 0`.
- **Dorado de vuelta:** se restauran los tokens dorados originales (`#D9B36C` / `#F0D49A`) en botones, etiquetas, medallas, anillos y barras de las pantallas revertidas; las etiquetas pequeñas llevan borde dorado sutil.
- **Animaciones restauradas:** vuelven `pageIn`, `barGrowX`, `barGrowY`, `ringDraw`, las barras animadas de Logros por año, el dibujado del anillo, el crossfade/Ken Burns de Casi 100% y las transiciones de portadas.
- **Logo y avatares:** se mantienen la G con diéresis limpia en crema y los avatares circulares en toda la aplicación.
- **`styles-095.css` reescrito:** las reglas 0.9.5 quedan limitadas a menú lateral, barra superior, Login, Amigos/comparador y Mis juegos; el resto usa los estilos base 0.9.4.

### Pruebas

- `node scripts/smoke-09.mjs`: **64/64** OK (incluye Mis juegos en cuadrícula, Ajustes 0.9.4 con 6 paneles, responsive 1024×660 y 390×844 y comparador móvil).
- `node scripts/shots.mjs`: **17 capturas** actualizadas.
- Animaciones verificadas por estilo calculado (`pageIn`, `barGrowX`, `barGrowY`, `ringDraw`) y paneles con `border-radius: 0px`.
- Actualización real **0.9.5 → 0.9.6** desde la app instalada, conservando datos y sesión.

## [0.9.5] - 2026-12-18

Nueva capa visual **Ledger Folio** aplicada a todas las pantallas, desde el acceso hasta Ajustes, con la biblioteca en cuadrícula de portadas.

### Añadido

- **Ledger Folio (`styles-095.css`):** hoja contable continua con reglas de 1 px, columnas y bandas, portadas como láminas con keyline y sombra dura, oxblood (`#6A1B24`) reservado para estados activos y progreso, y tipografías Bricolage Grotesque + Instrument Sans + JetBrains Mono.
- **Logo y avatares:** `Logo` pasa a la G con diéresis limpia en crema sin placa de fondo; `Avatar` usa discos circulares.
- **Acceso:** portadas en fila con cabecera editorial y pie «214 JUEGOS / STEAM», cuentas locales en filas regladas y pie de privacidad; se conserva el avatar real de Steam y los controles de ventana.
- **Primera sincronización:** `Onboarding` reorganizado como hoja abierta con porcentaje, barra, etapa actual y las seis etapas; incluye controles de ventana y arrastre.
- **Mis juegos en cuadrícula:** `Games.tsx` pasa de tabla a cuadrícula de portadas en celdas regladas (6 columnas en escritorio, 4/3/2 en anchos menores), con celda activa en Ledger, barra de progreso y porcentaje; los filtros usan subrayado oxblood.
- **Inicio y Logros:** resumen con cifras en columnas, «Más jugado» como lámina con sombra dura, barras finas en Logros por año, Casi 100% como pieza editorial; Logros con Casi 100% y Mis platinos enfrentados, y abajo trayectoria anual + Juegos con logros (6 filas).
- **Detalle de juego:** arte hero con borde de 1 px, ficha compacta con anillo, plan de logros a la izquierda y logros en lista densa a la derecha.
- **Amigos y comparador:** roster reglado con fila activa en Ledger, botones «Comparar bibliotecas →» y comparador como hoja flotante con sombra dura de 4 px (sin desenfoque) en escritorio; en móvil conserva las tarjetas.
- **Ajustes:** seis bandas horizontales numeradas (01–06) con los datos de cuenta en dos columnas y el pie GPL/Chigüire.
- **Barra superior:** indicador **Jugando** con punto crema y pastilla de borde fino; búsqueda y chip de usuario en el mismo lenguaje.

### Cambiado

- **`Charts.tsx`:** altura máxima de las barras ajustada (118/100 px) para el trazado compacto de Ledger; el popover de platinos mantiene su tamaño fijo 288×236.
- **`Ring`:** trazo degradado crema → plomo → oxblood.
- **Capturas:** `docs/screenshots/` regenerado con las 17 capturas a 1200×740 y móvil.
- **Documentación:** README, guía de uso y `docs/MVP.md` actualizados a 0.9.5.

### Pruebas

- `node scripts/smoke-09.mjs`: **64/64** OK; se actualizaron las pruebas de Mis juegos (cuadrícula de 6 columnas, búsqueda por celdas), del indicador «Jugando» y de la versión 0.9.5.
- `node scripts/shots.mjs`: **17 capturas** actualizadas sin errores de consola.
- Actualización real **0.9.4 → 0.9.5** desde la app instalada, conservando datos y sesión.

## [0.9.4] - 2026-12-18

Actualización centrada en el inicio automático con Windows, el registro de horas en segundo plano y el traslado del uso del servicio a un panel privado del creador.

### Añadido

- **Inicio automático con Windows:** la app activa el inicio con Windows la primera vez que se abre (o si nunca se desactivó desde la bandeja) usando `tauri-plugin-autostart` con el argumento `--minimized`; al encender el equipo Güire arranca oculto en la bandeja. El menú de la bandeja permite activarlo o desactivarlo y guarda la preferencia en `%LOCALAPPDATA%\Guire\data\autostart.json`.
- **Registro en segundo plano:** el motor local mantiene la sincronización ligera automática con la ventana oculta; cada minuto si hay un juego abierto en Steam y cada cuatro minutos en reposo.
- **Panel de creador (`/admin`):** el Worker 1.2.0 sirve una página web privada con el consumo diario del Worker (límite, usadas, restantes, porcentaje), historial de 14 días, métricas de cuentas y eventos, y bandeja de reportes con captura, estados nuevo/resuelto, reapertura y borrado. Login con contraseña (hash SHA-256 en `meta`), cookie HMAC `HttpOnly; Secure; SameSite=Strict` de 7 días; cerrar sesión y cambiar la contraseña rotan el secreto de sesión.
- **Esquema D1:** `feedback` añade `status` (por defecto `new`) y `resolved_at`; migración aplicada en producción y reflejada en `schema.sql`.
- **`cloudflare/admin.html` y `cloudflare/build.mjs`:** fuente del panel e inserción en `worker.js` de un solo archivo.

### Cambiado

- **Ajustes:** se eliminó el panel «04 — Uso del servicio», sus estados y el endpoint local `GET /api/usage`; Ajustes queda con seis secciones (01 Cuenta, 02 Apoyo, 03 Actualizaciones, 04 Privacidad, 05 Ayuda, 06 Sesión) y nuevo subtítulo.
- **Primer inicio:** la primera ejecución de la 0.9.4 activa el inicio con Windows también para quienes vienen de versiones anteriores.
- **Capturas:** `scripts/shots.mjs` espera a que carguen los medios de apoyo antes de decidir si genera la captura del modal.

### Pruebas

- `node scripts/smoke-09.mjs`: **64/64** OK (se reemplazaron las dos pruebas del medidor por una comprobación de panel eliminado y `/api/usage` 404).
- `node scripts/shots.mjs`: **17 capturas** actualizadas a 1200 × 740 y móvil; modal de apoyo omitido mientras no haya medios configurados.
- Panel de creador 1.2.0 probado en producción: login, overview, captura, cambio de estado, borrado, 401 sin sesión, cookie invalidada tras cerrar sesión y datos de prueba eliminados.
- Inicio automático y actualización instalada 0.9.3 → 0.9.4 verificados en Windows (registro Run con `--minimized`, arranque oculto, sincronización en segundo plano y actualización desde la app).

## [0.9.3] - 2026-12-18

Actualización de tipografía elegida tras la comparativa de fuentes: **Bricolage Grotesque + Instrument Sans + JetBrains Mono**.

### Cambiado

- **Nueva tipografía en toda la app:** Bricolage Grotesque Variable para títulos, cifras y logo; Instrument Sans Variable para navegación, texto, botones y formularios; JetBrains Mono Variable se mantiene para etiquetas, índices y datos. Pesos de títulos ajustados a 650 y logo a 690 con tracking de -0,5 px.
- **Dependencias de fuentes:** se añadieron `@fontsource-variable/bricolage-grotesque` e `@fontsource-variable/instrument-sans`; se retiraron `sora`, `inter` y `manrope`.
- **Tokens y estilos:** `--font-display`, `--font-body` y `--font-logo` actualizados en `styles-070.css` y `styles-090.css`; bloque de pesos de títulos/cifras para Bricolage.
- **Capturas:** `docs/screenshots/` regenerado con la nueva tipografía.

### Eliminado

- **Video de recorrido:** se borró `docs/media/guire-recorrido.mp4`, su sección del README, las referencias en notas de versión y el asset `Guire-0.9.0-recorrido.mp4` de la release v0.9.0 en GitHub.

### Pruebas

- `node scripts/smoke-09.mjs`: **65/65** OK, con nueva comprobación de familias tipográficas cargadas y aplicadas (Bricolage Grotesque, Instrument Sans, JetBrains Mono).
- Capturas revisadas a 1200 × 740, 1024 × 660 y 390 × 844 sin desbordes.

## [0.9.2] — 2026-12-18

Versión recomendada. Incluye la pantalla de acceso minimalista de la 0.9.1 y añade los controles de ventana en el acceso.

### Añadido

- **Controles de ventana en el acceso:** componente `WindowControls` reutilizable (extraído de `Shell.tsx`) montado también en la pantalla de inicio de sesión, con una franja superior arrastrable (`data-tauri-drag-region`) y botones flotantes de minimizar, maximizar/restaurar y cerrar. En la ventana sin bordes ya se puede arrastrar, minimizar, maximizar y cerrar desde el login.
- **Icono en la barra de tareas:** la ventana Tauri asigna explícitamente `default_window_icon()`; el instalador NSIS fija `installerIcon`/`uninstallerIcon` a `icons/icon.ico` y añade `installer-hooks.nsh` (`SHChangeNotify` + `ie4uinit.exe -show`) para refrescar la caché de iconos de Windows tras actualizar.

### Verificado

- `node scripts/smoke-09.mjs`: **64/64** OK.
- Pantalla de acceso instalada 0.9.1 comprobada con 4 avatares reales cargados y sin el texto anterior; en 0.9.2 se añaden y prueban los controles de ventana en el login.
- Actualización automática real 0.9.0 → 0.9.1 → 0.9.2 mediante el botón **Actualizar**.

## [0.9.1] — 2026-12-18

Actualización de la pantalla de acceso: más minimalista y con avatares reales para las cuentas locales de Steam.

### Cambiado

- **Pantalla de acceso rediseñada:** se eliminaron el titular «Tu cuenta de Steam, en orden», el kicker, el párrafo descriptivo y la cuadrícula 01–04 de funciones. La columna izquierda queda con la marca, una fila de portadas y el aviso legal; la derecha es un panel sin tarjeta ni borde con «Iniciar sesión», una línea breve y las acciones.
- **Lista de cuentas locales:** filas simples con avatar, nombre y un discreto «En línea» para la cuenta activa; sin subtítulos, iconos de flecha ni caja con borde. Se muestran cuatro cuentas por defecto y «Ver todas (N)» despliega la lista completa con scroll interno.
- **Acciones y pie:** botón «Iniciar sesión con Steam», enlace de texto «Entrar con cuenta demo» y pie discreto con «Güire nunca ve tu contraseña» y «Reportar un problema».

### Añadido

- **Avatares de cuentas locales:** `GET /api/local/steam-accounts` consulta `GetPlayerSummaries` a través de Güire Cloud para obtener el avatar público de cada cuenta detectada en el equipo, con caché en memoria de 5 minutos; si la imagen falla o no hay conexión, se muestran las iniciales.
- Hoja `styles-091.css` con estilos propios de la nueva pantalla de acceso (clase `access-page` para no colisionar con estilos heredados).
- **Icono en la barra de tareas:** la ventana Tauri asigna explícitamente `default_window_icon()`; el instalador NSIS fija `installerIcon`/`uninstallerIcon` a `icons/icon.ico` y añade `installer-hooks.nsh` (`SHChangeNotify` + `ie4uinit.exe -show`) para refrescar la caché de iconos de Windows tras actualizar.

### Pruebas

- `node scripts/smoke-09.mjs`: **64/64** OK; nueva comprobación de título «Iniciar sesión», ausencia de textos anteriores y avatares reales en las cuentas locales.
- Capturas actualizadas a 1200 × 740; la captura del modal de apoyo se omite mientras no haya medios publicados.

## [0.9.0] — 2026-12-18

Versión de interfaz y soporte: tono más sobrio, mejor legibilidad, ventana compacta sin bordes, logo nuevo, reportes de problemas, medidor de uso y apoyo configurable.

### Añadido

- **Ventana sin bordes y más compacta:** tamaño base **1200 × 740** (mínimo 1024 × 660), sin barra de título del sistema; la barra superior es arrastrable y se añadieron controles propios de minimizar, maximizar/restaurar y cerrar en la esquina superior derecha.
- **Now Playing en la barra superior:** nuevo endpoint local `GET /api/local/now-playing`; la interfaz muestra «Now playing · <juego>» cuando Steam tiene un juego en ejecución en esta PC.
- **Reporte de problemas desde la app:** modal con descripción (hasta 2000 caracteres) y captura opcional (PNG/JPG/WebP, comprimida en el cliente a JPEG). Se abre desde **Ajustes → 06 Ayuda** y desde la pantalla de acceso. Backend local `POST /api/feedback` y Worker `POST /feedback`; los reportes se guardan en la tabla D1 `feedback` con versión, pantalla y SteamID si hay sesión.
- **Medidor de uso diario:** el Worker cuenta las solicitudes por día UTC en `usage_daily` y expone `GET /usage`; el backend local lo publica en `GET /api/usage`; **Ajustes → 04 Uso del servicio** muestra porcentaje disponible, solicitudes usadas/restantes, barra de progreso y hora de reinicio (19:00 en Perú).
- **Apoyo configurable sin recompilar:** Worker `GET /config` sirve los medios de apoyo guardados en D1 (`config`, clave `donations`) con respaldo de variables `DONATE_*`; `GET /api/support/info` los consulta. El modal admite Yape, Plin, PayPal y Ko-fi, con monto de referencia para Yape/Plin y botones para copiar número o abrir enlace.
- **Logo e iconos nuevos:** monograma G con diéresis sobre fondo vino, wordmark «Güire» en Manrope Variable; iconos de la app, favicon y página de diagnóstico actualizados.

### Cambiado

- **Tono y microcopy:** se eliminaron «Tu historia gamer», «Steam olvida tus horas…», «sin planes ni candados», «año a año» y textos promocionales similares en la interfaz, la pantalla de acceso, el onboarding y la documentación pública. Inicio pasa a titularse **Resumen**.
- **Legibilidad:** se incrementaron los tamaños de fuente pequeños en las hojas «Oxblood Ledger» (mínimo 10–11 px para etiquetas y metadatos) y se ajustaron columnas y cabeceras del comparador para evitar solapamientos.
- **Inicio:** sin punto verde antes de «Conectado con Steam…»; sin la nota técnica bajo «Tiempo jugado»; la etiqueta del juego destacado pasa a «Más jugado».
- **Menú lateral:** sin bandera de país en el chip de usuario (se conserva en **Ajustes → Cuenta de Steam**); bloque de apoyo con texto sobrio; botón de navegador «Descargar app».
- **Ajustes:** siete secciones numeradas (01 Cuenta, 02 Apoyo, 03 Actualizaciones, 04 Uso del servicio, 05 Privacidad, 06 Ayuda, 07 Sesión); pie sobrio con «Hecho por Chigüire», sin el nombre personal ni frases cliché.
- **Marca:** biografía y README del repositorio orientados al usuario, sin secciones técnicas de arquitectura, desarrollo local ni referencias a Güire Cloud; descripción del repositorio más breve. Metadatos de autoría y publisher pasan a «Chigüire».
- **Cloudflare Worker 1.1.0:** nuevas rutas `/usage`, `/config` y `/feedback`; tablas D1 `usage_daily`, `config` y `feedback`; el contador diario se incrementa en cada solicitud.

### Corregido

- **Valor de la biblioteca truncado** en la ventana base de 1200 px: se redistribuyeron las columnas del libro mayor del héroe y se ajustó la cifra.
- **Login en 740 px de alto:** se compactó el panel de acceso y se muestran tres cuentas locales por defecto (con opción de ver todas) para que toda la pantalla entre sin scroll en la ventana base.
- **Cabeceras del comparador:** «Horas» y «Trofeos» ya no se solapan con nombres de amigo largos.

### Pruebas

- `node scripts/smoke-09.mjs`: **63/63** pruebas OK a 1200 × 740 y responsive 1024 × 660 / 390 × 844; sin errores de consola; sin textos menores a 10 px en Inicio y Ajustes.
- Capturas actualizadas a 1200 × 740 en `docs/screenshots/` (la captura del modal de apoyo se genera cuando hay medios publicados).
- App de escritorio compilada y verificada en WebView2: ventana 1200 × 740 sin bordes, controles propios (maximizar/restaurar, minimizar, cerrar a bandeja) y botón Actualizar en modo Tauri.
- Worker probado con `/feedback` (con y sin captura, validación de imagen), `/usage`, `/config` y sincronización; reportes de prueba eliminados de D1.

## [0.8.2] — «Actualizador blindado» — 2026-12-18

Versión de mantenimiento **recomendada para instalar**. Corrige el bloqueo de `node.exe` durante la actualización automática y deja el canal de actualizaciones verificado de extremo a extremo.

### Corregido

- **Bloqueo de `node.exe` al instalar una actualización:** el actualizador oficial de Tauri sale en Windows con `std::process::exit(0)`, que no ejecuta los manejadores de cierre normales, y el comando Tauri para detener el motor local estaba bloqueado por ACL desde el origen `127.0.0.1`. El sidecar Node seguía vivo y el instalador NSIS fallaba con «Error abriendo archivo para escritura: `node.exe`». Ahora el shell adjunta el sidecar a un **Job Object de Windows con `KILL_ON_JOB_CLOSE`**: al terminar el proceso de Güire por cualquier vía (actualización, cierre forzado o caída), Windows mata automáticamente al sidecar y libera `node.exe` y `Guire.exe` para el instalador.
- **Flujo de actualización simplificado:** se retiró el comando `stop_backend` y su invocación desde la UI; el frontend descarga, muestra «Reiniciando…» y llama a `install({ restartAfterInstall: true })`. El instalador actualiza en modo pasivo y reabre Güire.
- **Empaquetado 0.8.2:** versiones sincronizadas en app, backend, Cargo y NSIS; firma Ed25519 y `latest.json` regenerados.

### Verificado

- El Job Object mata al sidecar Node aunque `guire.exe` reciba un cierre forzado (sin procesos huérfanos).
- Salto real **0.8.1 → 0.8.2** con el botón **Actualizar** de la barra lateral: descarga firmada, instalación sin bloqueos, reinicio automático y conservación de sesión, SQLite y vínculo con Güire Cloud.
- La app instalada 0.8.2 responde `/api/health` con versión 0.8.2 y muestra `v0.8.2`.

## [0.8.1] — «Actualizador verificado» — 2026-12-18

Versión de mantenimiento que habilita el actualizador integrado en la app instalada. Incluye todo lo de la 0.8.0.

### Corregido

- **Actualizador bloqueado por ACL en la app instalada:** la capability de Tauri otorgaba `updater:default` y `process:default` solo a orígenes locales, pero la ventana carga la UI desde el motor local (`http://127.0.0.1:<puerto>`), que Tauri considera origen remoto. Se añadió `remote.urls: ["http://127.0.0.1:*"]` con `local: false` para que `plugin:updater|check`, descarga e instalación funcionen en la app instalada.
- **Empaquetado 0.8.1:** versiones sincronizadas en app, backend, Cargo y NSIS; `latest.json` y firma Ed25519 regenerados.

### Verificado

- La app instalada 0.8.1 consulta GitHub Releases y muestra el estado «Al día» cuando no hay versión nueva.
- Al probar el salto 0.8.0 → 0.8.1 se detectó el bloqueo de `node.exe` descrito en la 0.8.2, que se corrigió con el Job Object y se volvió a verificar en el salto 0.8.1 → 0.8.2.

## [0.8.0] — «Autocontenida» — 2026-12-18

Primera versión pública de Güire. La app de escritorio ya no depende de un servidor local ni de configurar una clave de Steam: se instala, se abre y funciona.

### Añadido

- **App de escritorio autocontenida:** el instalador incluye el shell Tauri 2, la UI React compilada, el backend Hono y un sidecar Node 24 con SQLite. Al abrirse, Güire extrae su motor local en `%LOCALAPPDATA%\Guire\data`, elige un puerto libre en `127.0.0.1` y carga la interfaz embebida. No requiere Node, npm ni una API key en el equipo del usuario.
- **Güire Cloud (Cloudflare Worker + D1):** Worker público `https://guire-cloud.chiguiredigital.workers.dev` con proxy de la Steam Web API (la API key de Steam vive solo en el servidor), vinculación mediante Steam OpenID y sincronización de horas por día/juego entre dispositivos.
- **Sincronización multi-dispositivo sin duplicados:** el Worker mantiene el mayor total de minutos por `(steamid, appid)` y calcula un único delta positivo por día; el cliente sube sus eventos locales (importación idempotente por máximo) y reemplaza su historial por el canónico. Funciona entre PC y laptop y al reinstalar.
- **Tokens de sincronización:** se emiten al validar OpenID en el Worker; en D1 solo se guarda su hash SHA-256. El token viaja en `Authorization: Bearer` y se revoca al eliminar la cuenta.
- **Actualizador oficial de Tauri:** plugins `updater` + `process`, artefactos firmados con Ed25519 (`createUpdaterArtifacts`) y manifiesto `latest.json` publicado en GitHub Releases.
- **Botón Actualizar en la barra lateral**, encima de Apoyo: comprueba GitHub Releases, muestra los estados «Buscando», «Al día», «Nueva versión», «Descargando %», «Reiniciando» y error con reintento. En modo navegador funciona como enlace de descarga a Releases.
- **Panel «03 — Actualizaciones» en Ajustes:** estado del canal estable, versión instalada, botón de actualización, notas de versión y enlace de descarga de respaldo.
- **Estado de nube en Ajustes:** fila «Sincronización en la nube» y explicación; `/api/me` expone `cloud: { enabled, linked, steamid }`.
- **Repositorio público y licencia:** código bajo **GNU GPL v3.0-only** (`LICENSE`, metadatos en `package.json`, Cargo y bundle), `CHANGELOG.md`, guía de usuario, avisos de terceros, política de secretos y `.dev.vars.example`.
- **Instalador NSIS en español** (con inglés como alternativa), por usuario, con página de licencia GPL y publisher `ChiguireDigital`.
- **Página de diagnóstico** en la UI embebida si el motor local no llega a arrancar, con indicaciones y ruta de logs (`%LOCALAPPDATA%\Guire\data\backend.log`).

### Cambiado

- **Datos locales:** la app instalada guarda SQLite, sesión, logs y el token de nube en `%LOCALAPPDATA%\Guire\data`. El servidor de desarrollo sigue usando `apps/api/data`.
- **Steam Web API:** con `CLOUD_URL` configurado (por defecto en producción), todas las llamadas pasan por Güire Cloud; `STEAM_API_KEY` local queda solo como respaldo de desarrollo/offline.
- **Login con Steam:** la aserción OpenID se valida una sola vez contra Steam a través del Worker (que además emite el token de nube). Si la nube no responde, se valida en local para permitir el acceso.
- **Eliminar cuenta:** además de borrar los datos locales, revoca los tokens y elimina los datos de sincronización en Güire Cloud.
- **Sincronización completa y ligera:** ambas ejecutan el paso de nube antes de terminar; si el token fue revocado (401), se desvincula la nube y se pide volver a iniciar sesión con Steam.
- **UI:** se conserva el sistema «Oxblood Ledger»; se añaden el bloque de actualizaciones en la barra lateral y el panel en Ajustes con el mismo lenguaje visual (mono, reglas de 1 px, acento granate).
- **Ventana principal:** se muestra automáticamente al abrir Güire; con `--minimized` (autostart) queda solo en la bandeja.

### Corregido

- La ventana principal no se mostraba al iniciar manualmente la app (quedaba oculta esperando un clic en la bandeja).
- El orden de fusión de horas en la nube ya no puede contar dos veces un delta registrado offline: primero se calcula el delta contra el total canónico y después se importan los eventos locales por máximo.
- La app instalada ya no depende de que exista un servidor de desarrollo en `localhost:8787` ni de la carpeta del código fuente.

### Seguridad y privacidad

- `.dev.vars`, bases SQLite, instaladores, notas internas y clave privada del actualizador quedan fuera del repositorio.
- La clave de Steam no se incluye en la app ni en el repositorio; el proxy del Worker limita los prefijos de Steam permitidos y no expone la clave en respuestas ni logs.
- Las actualizaciones se verifican con la clave pública Ed25519 incluida en la app antes de instalar.
- Solo se comparten con la nube las horas por día y juego; logros, amigos, biblioteca y perfil se vuelven a leer de Steam en cada dispositivo.

### Pruebas

- `node scripts/smoke-08.mjs`: **48/48** pruebas funcionales, visuales y responsive (1440, 768 y 390 px).
- `npm run shots`: 18 capturas actualizadas en `docs/screenshots/` (16 escritorio + 2 móvil).
- Probado el sidecar embebido, el instalador NSIS, el arranque real de la app en WebView2 (vía CDP), la sincronización canónica del Worker con cuentas sintéticas y el flujo de actualización firmada.

## [0.7.0] — «Oxblood Ledger» — 2026-12-17

- Rediseño profundo de toda la interfaz con el sistema editorial «Oxblood Ledger» (`DESIGN.md`): Sora, Inter y JetBrains Mono; paleta vino/crema con dorado reservado para logros y platinos.
- Páginas reescritas: Inicio (spread héroe, tiempo jugado por día/semana/mes/año, Top 5, logros por año, Casi 100%), Logros (libro mayor, Mis platinos, años con popover, tabla), Mis juegos (índice tabular y filtros), Detalle (dossier y plan de logros), Amigos (roster y comparador), Ajustes, Login, Onboarding y modal de apoyo.
- `/api/me` añade `vitrine`; `/api/achievements` añade fechas de platinos; iconos de logros reparados (URLs absolutas de `GetSchemaForGame`).
- Capturas y pruebas visuales en 1440×900, 768×1024 y 390×844.

## [0.6.0] — 2026-12-17

- Animación de fondo en Casi 100% (capas precargadas, crossfade y Ken Burns), campanita eliminada, tarjetas retiradas, corrección del comparador de bibliotecas y demo regenerada a diario.

## [0.5.0] — 2026-12-16

- Popover de platinos por año, Inicio con número grande por intervalo y Top 5, responsive completo, Casi 100% con arte hero nítido y sección «Mis platinos».

## [0.4.0] — 2026-12-15

- Platino por año corregido, sync ligero automático, comparador de bibliotecas completo y banderita del país.

## [0.3.0] / [0.2.0] / [0.1.0] — 2026-12-14

- Iteraciones iniciales del MVP: login con Steam OpenID y cuenta demo, biblioteca, horas, logros, amigos y soporte local.

[0.10.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.2
[0.10.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.1
[0.10.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.10.0
[0.9.7]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.7
[0.9.6]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.6
[0.9.5]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.5
[0.9.4]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.4
[0.9.3]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.3
[0.9.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.2
[0.9.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.1
[0.9.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.9.0
[0.8.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.2
[0.8.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.1
[0.8.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.0
