# Guía de uso de Güire

Güire es una app de escritorio **gratis y libre** para Windows que convierte tu cuenta de Steam en un registro personal: horas jugadas por día, semana, mes y año, logros y platinos, biblioteca y comparación con amigos.

- **Descarga:** [última versión en GitHub Releases](https://github.com/ChiguireDigital/guire/releases/latest)
- **Código fuente:** [github.com/ChiguireDigital/guire](https://github.com/ChiguireDigital/guire)
- **Licencia:** GNU GPL v3.0-only

---

## 1. Instalación

1. Descarga `Guire_<versión>_x64-setup.exe` desde [Releases](https://github.com/ChiguireDigital/guire/releases/latest).
2. Ejecuta el instalador. Se instala **solo para tu usuario** (no pide permisos de administrador) en `%LOCALAPPDATA%\Güire`.
3. Al terminar, abre Güire desde el acceso directo del menú Inicio o del escritorio.

> **Aviso de SmartScreen:** el instalador no tiene certificado Authenticode de Microsoft, así que Windows puede mostrar «Windows protegió tu PC». Pulsa **Más información → Ejecutar de todas formas**. Las actualizaciones automáticas sí van firmadas con Ed25519 y se verifican antes de instalarse.

Requisitos: Windows 10/11 de 64 bits con WebView2 (incluido en Windows 11; el instalador lo resuelve si falta). No necesitas instalar Node.js, npm ni configurar ninguna clave de API.

---

## 2. Primeros pasos

Al abrir Güire por primera vez verás la pantalla de acceso:

- **Explorar con cuenta demo:** entra al instante con una biblioteca de ejemplo para probar todas las pantallas sin conectar Steam.
- **Iniciar sesión con Steam:** usa **Steam OpenID**. Güire nunca ve ni guarda tu contraseña; solo recibe tu SteamID64.
- Si Güire detecta cuentas de Steam en este PC, también aparecerán como acceso directo.

### Tu perfil de Steam debe ser público

Para que la sincronización lea tu biblioteca y tus logros:

1. En Steam: tu nombre → **Ver perfil** → **Editar perfil**.
2. En **Privacidad**, pon **Mi perfil** en **Público**.
3. En la misma página, pon **Detalles del juego** en **Público**.

Güire solo lee datos públicos a través de la Steam Web API. Si tu perfil está privado, la app te lo indicará con un aviso.

### Primera sincronización

Tras iniciar sesión con Steam, Güire abre la pantalla de progreso y sincroniza:

- perfil, biblioteca, horas totales, recientes e insignias;
- amigos y logros (incluidos los juegos con estadísticas públicas);
- precios, géneros y arte de los juegos más jugados;
- un snapshot diario y la vinculación con **Güire Cloud**.

La primera sincronización puede tardar uno o dos minutos según el tamaño de tu biblioteca. Después, Güire hace sincronizaciones ligeras automáticas para registrar las horas nuevas del día. También puedes forzar una sincronización completa desde **Ajustes → Sincronizar ahora**.

---

## 3. La interfaz

La barra lateral izquierda tiene:

- **Principal:** Inicio, Logros y Amigos.
- **Colección:** Mis juegos y Ajustes.
- **Vitrina:** las portadas de tus cinco juegos más jugados.
- **Actualizaciones:** el botón **Actualizar** (ver sección 5).
- **Apoyo:** el bloque opcional para apoyar al creador.
- **Tu usuario:** avatar, años en Steam, país y acceso a Ajustes.

En la barra superior tienes el buscador de juegos: pulsa `/` para enfocarlo y `Esc` para limpiar o salir. Cada página tiene su propio encabezado y composición:

- **Inicio:** cifra gigante de horas, juego estrella, tiempo jugado por día/semana/mes/año con Top 5, logros por año, ranking de juegos y Casi 100%.
- **Logros:** resumen, Mis platinos, Casi 100%, logros por año (pasa el cursor sobre la medallón ★ para ver los platinos del año) y tabla de juegos con logros.
- **Mis juegos:** índice tabular con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis) y orden.
- **Detalle del juego:** portada, arte, descripción, plan de logros y lista de logros con iconos reales.
- **Amigos:** roster con filtro local y **Comparar bibliotecas** (juegos en común, horas y trofeos de ambos).
- **Ajustes:** cuenta, apoyo, actualizaciones, privacidad y sesión.

En ventanas estrechas o móvil, la barra lateral se abre como panel deslizable.

---

## 4. Horas, sincronización y nube

### Cómo se registran tus horas

Steam guarda el total histórico de minutos por juego, pero no un desglose diario. Güire guarda un snapshot de tus totales y, cada vez que detecta que un juego subió, registra la diferencia en el día correspondiente. Así obtienes horas por día, semana, mes y año, además de tu historial persistente aunque Steam olvide detalles.

### Sincronización entre dispositivos (PC ↔ laptop)

Güire Cloud sincroniza **horas por día y juego** entre todos los equipos donde inicies sesión con la misma cuenta de Steam:

- La primera vez que una cuenta se vincula, el Worker guarda tus totales actuales como línea base y no inventa horas pasadas.
- Cuando juegas en un equipo, la siguiente sincronización envía los totales y el Worker calcula un único delta positivo por juego y día.
- Si dos equipos ven el mismo aumento, el delta se cuenta una sola vez.
- Los eventos locales se importan por el máximo por día/juego, de modo que reintentos y sincronizaciones repetidas son idempotentes.
- Al sincronizar, Güire reemplaza su historial local por el canónico de la nube, así ambos equipos muestran las mismas horas.

Solo se comparten con la nube las horas agregadas por día y juego. La biblioteca, logros, amigos, precios y arte se vuelven a leer de Steam en cada dispositivo. En **Ajustes → Cuenta de Steam** verás **Sincronización en la nube: Activa** cuando la vinculación está funcionando.

### Si no hay internet

Güire sigue funcionando con los datos locales y reintenta la sincronización en la siguiente ocasión. Si la nube no está disponible durante el inicio de sesión, la app valida OpenID en local para que puedas entrar; al volver la conexión se sincronizará.

Si eliminas tu cuenta desde Ajustes en un dispositivo, se borran también los datos de sincronización en la nube y se revocan los tokens. Para volver a usar la nube en los demás equipos, cierra sesión e inicia sesión de nuevo con Steam.

---

## 5. Actualizaciones

La app instalada comprueba e instala versiones nuevas desde GitHub Releases sin que tengas que descargar nada manualmente:

1. Pulsa **Actualizar** en la barra lateral (encima de Apoyo) o el botón del panel **Ajustes → 03 Actualizaciones**.
2. Verás el estado: **Buscando…** → **Al día** si ya tienes la última versión, o **Nueva versión vX** → **Descargando N%** → **Reiniciando…**.
3. Güire descarga el instalador firmado, detiene su motor local para liberar archivos, lo instala y se vuelve a abrir solo. Tus datos y tu sesión se conservan.

Detalles importantes:

- Las actualizaciones se verifican con **firma Ed25519** (Tauri Updater). Si la firma no es válida, Güire no instala nada.
- Si estás usando Güire en el navegador (modo desarrollo), el botón de la barra lateral y el panel de Ajustes son enlaces a **GitHub Releases** para descargar el instalador.
- Si prefieres reinstalar a mano, descarga el instalador desde [Releases](https://github.com/ChiguireDigital/guire/releases/latest); tus datos en `%LOCALAPPDATA%\Guire\data` no se borran.

---

## 6. Apoyo al creador (opcional)

Güire es gratis, sin planes, publicidad ni funciones bloqueadas. Si te sirve, puedes apoyar al creador desde el bloque **Apoyar a Güire** de la barra lateral o desde **Ajustes → 02 Apoyo**. Los métodos de donación disponibles (Yape, Plin, PayPal, Ko-fi) se muestran en el modal; si no hay ninguno configurado, el apoyo se registra de forma simbólica. Apoyar no desbloquea nada porque todo ya está disponible para todos.

---

## 7. Bandeja del sistema

Al cerrar la ventana con la X, Güire se oculta en la bandeja del sistema (icono junto al reloj) y sigue disponible para sincronizar. En la bandeja:

- **Clic izquierdo:** muestra u oculta la ventana.
- **Clic derecho:** estado de Steam, Abrir Güire, Abrir y sincronizar, Iniciar con Windows y Salir de Güire.

Usa **Salir de Güire** cuando quieras cerrar la app por completo (y antes de actualizarla manualmente).

---

## 8. Privacidad, datos y desinstalación

### Datos locales

La app instalada guarda todo en `%LOCALAPPDATA%\Guire\data`:

| Archivo | Contenido |
|---|---|
| `guire.db` (con `-wal`/`-shm`) | Base SQLite: usuarios, biblioteca, logros, amigos, horas, sesión y token de nube. |
| `server\guire-server.mjs` | Motor local extraído del instalador. |
| `backend.log` | Registro técnico del motor local para diagnóstico. |
| `backend-error.txt` | Solo si el motor no pudo arrancar. |

Para hacer una copia de seguridad, cierra Güire desde la bandeja y copia la carpeta `data` (con la app cerrada). Para eliminarla por completo, desinstala Güire y borra `%LOCALAPPDATA%\Guire`.

### Qué viaja a Güire Cloud

- Tu SteamID64 y un token de sincronización (en D1 solo se guarda el hash SHA-256 del token).
- Eventos de minutos jugados por día y juego, y el último total de minutos por juego para calcular deltas.
- Al eliminar tu cuenta desde Ajustes, se borra todo lo anterior en la nube y se revocan los tokens.

La clave de la Steam Web API vive únicamente en el servidor de Güire Cloud; **nunca** se incluye en la app ni en el repositorio. Güire no vende datos ni muestra publicidad.

### Desinstalación

1. Cierra Güire desde la bandeja (**Salir de Güire**).
2. Ve a **Configuración → Aplicaciones → Güire instalado → Desinstalar** (o ejecuta el desinstalador en `%LOCALAPPDATA%\Güire`).
3. Si quieres borrar también tus datos locales, elimina `%LOCALAPPDATA%\Guire` y, si existe, la caché de WebView2 en `%LOCALAPPDATA%\com.guire.desktop`.

---

## 9. Solución de problemas

- **«Tu perfil o los detalles de juego están en privado»:** pon tu perfil y los detalles de juego en Público en Steam y pulsa **Sincronizar ahora** en Ajustes.
- **El inicio de sesión con Steam vuelve a la pantalla de acceso:** comprueba tu conexión e inténtalo de nuevo. Güire no pide tu contraseña en ningún caso.
- **«No pudimos iniciar el motor local»:** cierra Güire desde la bandeja o el Administrador de tareas y vuelve a abrirlo. Si persiste, reinstala la última versión desde Releases. Revisa `%LOCALAPPDATA%\Guire\data\backend.log` y `backend-error.txt`; si tu antivirus bloqueó `node.exe`, añade una exclusión para la carpeta de instalación.
- **La actualización no avanza o falla:** revisa tu conexión a GitHub. El mensaje de error te indicará si es un problema de red o de firma; también puedes descargar el instalador desde Releases.
- **Las horas de otro dispositivo no aparecen:** pulsa **Sincronizar ahora** en Ajustes; si el token se revocó (por ejemplo, tras eliminar la cuenta en otro equipo), cierra sesión y vuelve a iniciar sesión con Steam para reactivar la nube.
- **La ventana está en la bandeja:** haz clic izquierdo en el icono de Güire junto al reloj o abre Güire de nuevo desde el menú Inicio.

¿Encontraste un fallo o tienes una idea? Abre un issue en [github.com/ChiguireDigital/guire/issues](https://github.com/ChiguireDigital/guire/issues).

---

## 10. Licencia y créditos

Güire es software libre bajo **GNU General Public License v3.0-only**. Puedes usar, estudiar, compartir y mejorar el código; si distribuyes versiones modificadas, deben mantenerse bajo la misma licencia y con el código fuente disponible. Consulta [`LICENSE`](../LICENSE) y [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

Hecho por **Diego Mayora (ChiguireDigital)**. Güire no está afiliado a Valve ni a Steam; Steam es una marca de Valve Corporation. Los datos e imágenes de juegos se muestran según la Steam Web API y la tienda de Steam.
