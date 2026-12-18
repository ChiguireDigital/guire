# Güire Cloud (Cloudflare Worker + D1)

Worker público que da soporte a la app instalada **sin que el usuario configure claves**:

- **Proxy de Steam Web API** (`/steam/*`): guarda `STEAM_API_KEY` en el servidor y solo reenvía los prefijos de Steam permitidos (`ISteamUser`, `IPlayerService`, `ISteamUserStats`, `ISteamApps`, `IStoreBrowseService`), con límite de frecuencia por IP.
- **Vinculación de cuenta** (`POST /auth/link`): re-valida la aserción OpenID de Steam y emite un token de sincronización (`gsc_…`). En D1 solo se guarda su SHA-256.
- **Horas canónicas multi-dispositivo** (`POST /sync/playtime`): el cliente envía los totales de su biblioteca y sus eventos locales; el Worker calcula una sola vez el delta positivo por `(steamid, appid, día)` y devuelve todos los eventos del usuario para que PC y laptop muestren el mismo historial sin duplicar horas. Con `skipDeltas: true` (primera subida tras recuperar horas que Steam ocultaba) actualiza el estado como línea base sin crear eventos ese día. La clave `meta` `events_reset:<steamid>` permite una reparación puntual: limpia el historial, ignora los eventos locales obsoletos de esa subida y se borra sola.
- **Endurecimiento (1.2.2):** límites de frecuencia por IP en login admin, reportes, vinculación y proxy; límite de tamaño de cuerpo; validación estricta de campos OpenID (realm/return_to locales); contraseña del panel con PBKDF2-SHA256 (los hashes SHA-256 antiguos se migran al iniciar sesión) y comparaciones en tiempo constante.
- **Borrado** (`POST /sync/delete`): elimina los datos de sincronización del SteamID y revoca sus tokens.
- **Medidor de uso** (`GET /usage`): cuenta las solicitudes diarias (día UTC) en `usage_daily` y devuelve usadas, restantes y hora de reinicio del plan gratuito (100 000 solicitudes/día). La app ya no muestra este medidor; se consulta en el panel de creador.
- **Configuración pública** (`GET /config`): sirve los medios de apoyo desde la tabla `config` (clave `donations`) o variables `DONATE_*` del Worker.
- **Reportes de problemas** (`POST /feedback`): guarda mensaje, versión, pantalla, SteamID opcional y captura PNG/JPEG/WebP opcional (máx. ~750 KB) en la tabla `feedback`.
- **Panel de creador** (`GET /admin`): página web privada con el consumo diario del Worker, el historial de 14 días, métricas de uso y la bandeja de reportes con captura, estados (nuevo/resuelto) y borrado. La contraseña se guarda como hash PBKDF2-SHA256 con sal en `meta.admin_password_hash` (formato `pbkdf2_sha256$iteraciones$sal$hash`); los hashes SHA-256 anteriores se migran automáticamente al iniciar sesión. La sesión usa una cookie HMAC `HttpOnly; Secure; SameSite=Strict` de 7 días. Al cerrar sesión o cambiar la contraseña se rota el secreto de sesión.

## Producción

- Worker: `https://guire-cloud.chiguiredigital.workers.dev` (plan gratuito).
- Panel de creador: `https://guire-cloud.chiguiredigital.workers.dev/admin`.
- Base D1: `guire-sync`; el esquema está en [`schema.sql`](schema.sql).
- La app apunta a esta URL por defecto (`DEFAULT_CLOUD_URL` en `apps/api/src/env.ts`).

## Editar el panel y desplegar

El Worker se despliega como un solo archivo. `admin.html` es la fuente del panel y `build.mjs` la inserta en `worker.js`:

```powershell
node cloudflare/build.mjs
node --check cloudflare/worker.js
```

Después se sube `cloudflare/worker.js` al Worker `guire-cloud` con el binding D1 `DB` → base `guire-sync` y `compatibility_date` `2026-12-18`.

Migración aplicada a `feedback` (también incluida en `schema.sql`):

```sql
ALTER TABLE feedback ADD COLUMN status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE feedback ADD COLUMN resolved_at INTEGER;
```

## Configurar el panel por primera vez

El panel ya está configurado en producción. Para recrearlo desde cero, genera un token de un solo uso, guárdalo en `meta.admin_bootstrap_token` y canjéalo por la contraseña (mínimo 10 caracteres):

```sql
INSERT INTO meta (k, v) VALUES ('admin_bootstrap_token', '<token-largo-aleatorio>')
  ON CONFLICT(k) DO UPDATE SET v = excluded.v;
```

```powershell
curl.exe -X POST https://guire-cloud.chiguiredigital.workers.dev/admin/set-password `
  -H "Authorization: Bearer <token-largo-aleatorio>" `
  -H "Content-Type: application/json" `
  --data '{"password":"<contraseña-nueva>"}'
```

El endpoint guarda el hash, crea `admin_session_secret` y borra el token de arranque. La contraseña se puede cambiar luego desde el propio panel.

## Configurar medios de apoyo

Los medios se leen de la tabla `config` de D1 y se pueden cambiar sin recompilar la app. Ejecuta en D1:

```sql
INSERT INTO config (k, v) VALUES ('donations', '{
  "name": "Chigüire",
  "yape": "999999999",
  "plin": "999999999",
  "paypal": "https://paypal.me/tuusuario",
  "kofi": "https://ko-fi.com/tuusuario"
}') ON CONFLICT(k) DO UPDATE SET v = excluded.v;
```

Deja vacíos los medios que no uses; el modal de la app muestra solo los que tengan valor.

## Leer reportes por SQL (alternativa al panel)

```sql
SELECT id, datetime(created_at, 'unixepoch') AS fecha, app_version, steamid, page, message,
       status, resolved_at, screenshot_mime, length(screenshot_b64) AS captura_bytes
FROM feedback ORDER BY created_at DESC LIMIT 50;
```

La captura se puede recuperar como `data:image/<mime>;base64,<screenshot_b64>`.

## Recrear desde cero

Requisitos: cuenta de Cloudflare (plan gratuito) y Node.js 24+.

```powershell
# 1) Crear la base D1 y aplicar el esquema
npx wrangler d1 create guire-sync
npx wrangler d1 execute guire-sync --remote --file cloudflare/schema.sql

# 2) Copiar el database_id real en cloudflare/wrangler.jsonc, insertar admin.html y desplegar
node cloudflare/build.mjs
npx wrangler deploy --config cloudflare/wrangler.jsonc

# 3) Guardar la Steam API key como secreto del Worker (recomendado)
npx wrangler secret put STEAM_API_KEY --config cloudflare/wrangler.jsonc
```

> El despliegue inicial se hizo por API con la clave en `meta.steam_api_key` de D1 (nunca viaja al cliente ni al repositorio). El Worker prioriza `env.STEAM_API_KEY` si configuras el secreto con Wrangler.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del Worker (`version: 1.2.2`) |
| GET | `/usage` | Medidor diario: límite, usadas, restantes, porcentaje, día UTC y `resetAt` |
| GET | `/config` | Configuración pública: `{ donations: { name, yape, plin, paypal, kofi, configured } }` |
| POST | `/feedback` | Body `{ message, screenshot?, version?, page?, steamid? }` → guarda el reporte |
| GET | `/steam/<prefijo>/...` | Proxy a `api.steampowered.com` (añade la API key en servidor) |
| POST | `/auth/link` | Body `{ fields: { "openid.*": "..." } }` → `{ ok, steamid, token }` |
| POST | `/sync/playtime` | Bearer token · body `{ date, games: [{ appid, minutes }], events: [{ appid, date, minutes }], skipDeltas? }` → `{ ok, steamid, events, updated }` |
| POST | `/sync/delete` | Bearer token · borra los datos del SteamID |
| GET | `/admin` | Panel de creador (HTML) |
| POST | `/admin/api/login` | Body `{ password }` → cookie de sesión |
| POST | `/admin/api/logout` | Cierra sesión y rota el secreto de sesión |
| GET | `/admin/api/overview` | Resumen: uso, historial de 14 días, totales y reportes |
| POST | `/admin/api/password` | Body `{ current, next }` → cambia la contraseña |
| POST | `/admin/api/feedback/:id/status` | Body `{ status: "new" \| "resolved" }` |
| GET | `/admin/api/feedback/:id/screenshot` | Captura del reporte |
| DELETE | `/admin/api/feedback/:id` | Elimina un reporte |

## Límites y privacidad

- Solo se sincronizan **horas por día y juego**; la biblioteca completa, logros, amigos y el perfil Steam se vuelven a leer desde Steam en cada dispositivo.
- No se guardan contraseñas ni la API key de Steam en la app.
- `usage_daily` solo guarda día UTC y número de solicitudes; no registra IPs ni identidades.
- El panel de creador no está enlazado desde la app ni desde el README público; los reportes y sus capturas solo se muestran tras iniciar sesión.
