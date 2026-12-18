# Historial de cambios

Todos los cambios notables de Güire se documentan en este archivo. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado [SemVer](https://semver.org/lang/es/).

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

[0.8.2]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.2
[0.8.1]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.1
[0.8.0]: https://github.com/ChiguireDigital/guire/releases/tag/v0.8.0
