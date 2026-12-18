# Güire Cloud (Cloudflare Worker + D1)

Worker público que da soporte a la app instalada **sin que el usuario configure claves**:

- **Proxy de Steam Web API** (`/steam/*`): guarda `STEAM_API_KEY` en el servidor y solo reenvía los prefijos de Steam permitidos (`ISteamUser`, `IPlayerService`, `ISteamUserStats`, `ISteamApps`).
- **Vinculación de cuenta** (`POST /auth/link`): re-valida la aserción OpenID de Steam y emite un token de sincronización (`gsc_…`). En D1 solo se guarda su SHA-256.
- **Horas canónicas multi-dispositivo** (`POST /sync/playtime`): el cliente envía los totales de su biblioteca y sus eventos locales; el Worker calcula una sola vez el delta positivo por `(steamid, appid, día)` y devuelve todos los eventos del usuario para que PC y laptop muestren el mismo historial sin duplicar horas.
- **Borrado** (`POST /sync/delete`): elimina los datos de sincronización del SteamID y revoca sus tokens.
- **Medidor de uso** (`GET /usage`): cuenta las solicitudes diarias (día UTC) en `usage_daily` y devuelve usadas, restantes y hora de reinicio del plan gratuito (100 000 solicitudes/día).
- **Configuración pública** (`GET /config`): sirve los medios de apoyo desde la tabla `config` (clave `donations`) o variables `DONATE_*` del Worker.
- **Reportes de problemas** (`POST /feedback`): guarda mensaje, versión, pantalla, SteamID opcional y captura PNG/JPEG/WebP opcional (máx. ~750 KB) en la tabla `feedback`.

## Producción

- Worker: `https://guire-cloud.chiguiredigital.workers.dev` (plan gratuito).
- Base D1: `guire-sync`; el esquema está en [`schema.sql`](schema.sql).
- La app apunta a esta URL por defecto (`DEFAULT_CLOUD_URL` en `apps/api/src/env.ts`).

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

## Leer reportes de problemas

```sql
SELECT id, datetime(created_at, 'unixepoch') AS fecha, app_version, steamid, page, message,
       screenshot_mime, length(screenshot_b64) AS captura_bytes
FROM feedback ORDER BY created_at DESC LIMIT 50;
```

La captura se puede recuperar como `data:image/<mime>;base64,<screenshot_b64>`.

## Recrear desde cero

Requisitos: cuenta de Cloudflare (plan gratuito) y Node.js 24+.

```powershell
# 1) Crear la base D1 y aplicar el esquema
npx wrangler d1 create guire-sync
npx wrangler d1 execute guire-sync --remote --file cloudflare/schema.sql

# 2) Copiar el database_id real en cloudflare/wrangler.jsonc y desplegar
npx wrangler deploy --config cloudflare/wrangler.jsonc

# 3) Guardar la Steam API key como secreto del Worker (recomendado)
npx wrangler secret put STEAM_API_KEY --config cloudflare/wrangler.jsonc
```

> El despliegue inicial se hizo por API con la clave en `meta.steam_api_key` de D1 (nunca viaja al cliente ni al repositorio). El Worker prioriza `env.STEAM_API_KEY` si configuras el secreto con Wrangler.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del Worker |
| GET | `/usage` | Medidor diario: límite, usadas, restantes, porcentaje, día UTC y `resetAt` |
| GET | `/config` | Configuración pública: `{ donations: { name, yape, plin, paypal, kofi, configured } }` |
| POST | `/feedback` | Body `{ message, screenshot?, version?, page?, steamid? }` → guarda el reporte |
| GET | `/steam/<prefijo>/...` | Proxy a `api.steampowered.com` (añade la API key en servidor) |
| POST | `/auth/link` | Body `{ fields: { "openid.*": "..." } }` → `{ ok, steamid, token }` |
| POST | `/sync/playtime` | Bearer token · body `{ date, games: [{ appid, minutes }], events: [{ appid, date, minutes }] }` → `{ ok, steamid, events, updated }` |
| POST | `/sync/delete` | Bearer token · borra los datos del SteamID |

## Límites y privacidad

- Solo se sincronizan **horas por día y juego**; la biblioteca completa, logros, amigos y el perfil Steam se vuelven a leer desde Steam en cada dispositivo.
- No se guardan contraseñas ni la API key de Steam en la app.
- `usage_daily` solo guarda día UTC y número de solicitudes; no registra IPs ni identidades.
