# Guía de uso de Güire

Güire es una aplicación de escritorio para Windows que reúne tus horas jugadas, logros y biblioteca de Steam en una interfaz sobria y ordenada. Es gratuita y de código abierto.

- **Descarga:** [última versión en GitHub Releases](https://github.com/ChiguireDigital/guire/releases/latest)
- **Código fuente:** [github.com/ChiguireDigital/guire](https://github.com/ChiguireDigital/guire)
- **Licencia:** GNU GPL v3.0-only

---

## 1. Instalación

1. Descarga `Guire_<versión>_x64-setup.exe` desde [Releases](https://github.com/ChiguireDigital/guire/releases/latest).
2. Ejecuta el instalador. Se instala solo para tu usuario en `%LOCALAPPDATA%\Güire` y no pide permisos de administrador.
3. Abre Güire desde el menú Inicio o el acceso directo del escritorio.

> **Aviso de SmartScreen:** el instalador no tiene certificado Authenticode de Microsoft, así que Windows puede mostrar «Windows protegió tu PC». Pulsa **Más información → Ejecutar de todas formas**. Las actualizaciones automáticas van firmadas y se verifican antes de instalarse.

Requisitos: Windows 10/11 de 64 bits con WebView2. No necesitas instalar Node.js, npm ni configurar claves de API.

---

## 2. Primeros pasos

Al abrir Güire por primera vez verás la pantalla de acceso:

- **Entrar con cuenta demo:** abre una cuenta de demostración con 214 juegos, logros y amigos de ejemplo para probar todas las pantallas sin conectar Steam.
- **Iniciar sesión con Steam:** usa **Steam OpenID**. Güire nunca ve ni guarda tu contraseña; solo recibe tu SteamID64.
- Si Güire detecta cuentas de Steam en este equipo, también aparecerán como acceso directo.

### Tu perfil de Steam debe ser público

Para que la sincronización lea tu biblioteca y tus logros:

1. En Steam: tu nombre → **Ver perfil** → **Editar perfil**.
2. En **Privacidad**, pon **Mi perfil** en **Público**.
3. En la misma página, pon **Detalles del juego** en **Público**.
4. En **Detalles del juego**, desmarca también **«Mantener siempre privado mi tiempo total de juego»**. Si está activada, Steam entrega 0 horas a cualquier aplicación; Güire puede usar las horas que Steam guarda en este PC y te muestra un aviso, pero para recuperar el historial completo en todos los equipos conviene desmarcarla.

Güire solo lee datos públicos a través de la Steam Web API. Si tu perfil está privado, la aplicación te lo indicará con un aviso. Si solo está oculto el tiempo total de juego, Güire usa las horas locales de Steam en este PC y te avisa en Inicio para que puedas desactivar esa opción.

### Primera sincronización

Después de iniciar sesión con Steam, Güire abre la pantalla de progreso y sincroniza tu perfil, biblioteca, horas totales, insignias, amigos, logros, precios y arte de los juegos más jugados. La primera vez puede tardar uno o dos minutos según el tamaño de tu biblioteca.

Las sincronizaciones siguientes son automáticas y registran las horas nuevas del día. También puedes forzar una sincronización completa desde **Ajustes → Sincronizar ahora**.

---

## 3. La interfaz

La barra lateral izquierda contiene:

- **Principal:** Inicio, Logros y Amigos.
- **Colección:** Mis juegos y Ajustes.
- **Vitrina:** las portadas de tus cinco juegos más jugados.
- **Actualizaciones:** el botón **Actualizar** (ver sección 5).
- **Apoyo al proyecto:** acceso al apoyo opcional.
- **Tu usuario:** nombre, años en Steam y acceso a Ajustes.

La barra superior muestra la ruta actual, el buscador de juegos y, cuando tienes un juego de Steam abierto, un indicador **Jugando** con el nombre del juego. Pulsa `/` para enfocar el buscador y `Esc` para limpiar o salir.

Cada página tiene su propio encabezado y composición:

- **Inicio (Resumen):** cifra de horas totales, juego más jugado, tiempo jugado por día/semana/mes/año con Top 5, logros por año, ranking de juegos y Casi 100%.
- **Logros:** resumen, Mis platinos, Casi 100%, logros por año (pasa el cursor sobre el medallón ★ para ver los platinos del año) y tabla de juegos con logros.
- **Mis juegos:** biblioteca en cuadrícula de portadas con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis), orden y barra de progreso de logros en cada celda.
- **Detalle del juego:** portada, arte, descripción, plan de logros y lista de logros con iconos reales.
- **Amigos:** roster reglado con filtro y **Comparar bibliotecas** como hoja flotante (juegos en común, horas y trofeos de ambos).
- **Ajustes:** idioma, cuenta, apoyo, actualizaciones, privacidad, ayuda y sesión.

### Idioma

En **Ajustes → Idioma de la aplicación** puedes cambiar el idioma de toda la interfaz entre **español, inglés, portugués (Brasil), francés y alemán**. El cambio es inmediato y se guarda en este equipo. Los nombres de juegos y descripciones que entrega Steam se muestran en el idioma en que Steam los devuelve.

La ventana de Güire no tiene barra de título del sistema. Su tamaño base es **1200 × 740** y puedes moverla arrastrando la barra superior. En la esquina superior derecha están los controles de **minimizar**, **maximizar o restaurar** y **cerrar**. En ventanas estrechas o en móvil, la barra lateral se abre como panel deslizable.

---

## 4. Horas y sincronización

### Cómo se registran tus horas

Steam guarda el total histórico de minutos por juego, pero no un desglose diario. Güire guarda un resumen de tus totales y, cada vez que detecta que un juego subió, registra la diferencia en el día correspondiente. Así obtienes horas por día, semana, mes y año, además de tu historial persistente aunque Steam olvide detalles.

Si tu cuenta tiene activada la opción **«Mantener siempre privado mi tiempo total de juego»**, la Steam Web API devuelve 0 horas en todos los juegos. En ese caso Güire lee las horas que el cliente de Steam mantiene en este PC (`Steam/userdata/<cuenta>/config/localconfig.vdf`) y las usa como respaldo; las horas ya guardadas nunca retroceden. La primera sincronización tras recuperarlas fija la línea base en la nube sin contarlas como horas jugadas hoy. Para recuperar el historial completo (incluidas horas jugadas en otros equipos) desactiva esa opción en Steam.

### Juegos compartidos en familia (Steam Families)

Si tu cuenta pertenece a un grupo familiar de Steam, Güire lee el grupo que el cliente de Steam guarda en `localconfig.vdf` y consulta la biblioteca pública de cada miembro para añadir a **Mis juegos** los juegos que compartes, marcados con la etiqueta **Familiar**. Las horas que muestra Güire para un juego compartido son las tuyas propias (las que Steam guarda en tu cuenta); nunca suma las horas del dueño del juego. La primera vez que aparece un juego compartido con horas ya jugadas se toma como línea base y no se cuentan como horas de hoy; a partir de ahí, cada minuto nuevo se registra por día. Si un miembro deja de compartir un juego o se vuelve privado, Güire conserva lo guardado y actualiza la lista en la siguiente sincronización.

### Moneda y precio de tienda

El **valor de tu biblioteca**, el **coste por hora** y el **precio de cada juego** se muestran en la moneda de la tienda de Steam que corresponde al país de tu cuenta:

- Güire detecta el país de tu cuenta de Steam y consulta los precios en esa tienda (por ejemplo, `S/` en Perú, `$` en Estados Unidos o Venezuela, `€` en España, `R$` en Brasil).
- Si el país no tiene una tienda válida o Steam no devuelve una moneda reconocible, Güire usa **dólares estadounidenses (USD)** como moneda global de respaldo.
- Los precios se guardan por país/región y se actualizan por lotes; un mismo juego puede tener precios distintos para usuarios de países distintos en el mismo PC.
- El valor de la biblioteca y el coste por hora cuentan **solo tus juegos comprados**: no incluyen la biblioteca familiar ni los juegos gratis. Es una estimación con el precio actual de tienda, no lo que pagaste en su momento.
- La demo usa la tienda de Perú (soles) como ejemplo.

### ¿Cuándo sube el marcador de tiempo jugado?

Steam no escribe las horas segundo a segundo: actualiza el tiempo jugado cuando cierras el juego o, durante la partida, en cuanto el cliente de Steam guarda el avance. Güire sincroniza automáticamente cada minuto mientras hay un juego abierto, al detectar que lo cerraste (y otra vez 30 segundos después) y cada cuatro minutos en reposo. La pantalla de **Inicio** se refresca sola cada 30 segundos mientras está visible y al volver a la ventana, así que **no hace falta reiniciar Güire** para ver subir el marcador; si acabas de cerrar un juego, los minutos suelen aparecer en menos de un minuto.

### Sincronización entre dispositivos (PC ↔ laptop)

Güire sincroniza **horas por día y juego** entre todos los equipos donde inicies sesión con la misma cuenta de Steam:

- La primera vez que una cuenta se vincula, se guardan tus totales actuales como línea base y no se inventan horas pasadas.
- Cuando juegas en un equipo, la siguiente sincronización envía los totales y se calcula un único incremento positivo por juego y día.
- Si dos equipos ven el mismo aumento, el incremento se cuenta una sola vez.
- Los eventos locales se importan por el máximo por día/juego, de modo que reintentos y sincronizaciones repetidas no duplican horas.
- Al sincronizar, Güire reemplaza su historial local por el consolidado, así ambos equipos muestran las mismas horas.

Solo se comparten con la nube las horas agregadas por día y juego. La biblioteca, logros, amigos, precios y arte se vuelven a leer de Steam en cada dispositivo. En **Ajustes → Cuenta de Steam** verás **Sincronización en la nube: Activa** cuando la vinculación está funcionando.

### Si no hay internet

Güire sigue funcionando con los datos locales y reintenta la sincronización en la siguiente ocasión. Si la nube no está disponible durante el inicio de sesión, la aplicación valida OpenID en local para que puedas entrar; al volver la conexión se sincronizará.

Si eliminas tu cuenta desde Ajustes en un dispositivo, se borran también los datos de sincronización en la nube y se revocan los tokens. Para volver a usar la sincronización en los demás equipos, cierra sesión e inicia sesión de nuevo con Steam.

---

## 5. Actualizaciones

La app instalada comprueba e instala versiones nuevas desde GitHub Releases sin que tengas que descargar nada manualmente:

1. Pulsa **Actualizar** en la barra lateral o el botón del panel **Ajustes → 03 Actualizaciones**.
2. Verás el estado: **Buscando…** → **Al día** si ya tienes la última versión, o **Nueva versión vX** → **Descargando N%** → **Reiniciando…**.
3. Güire descarga el instalador firmado, cierra su motor local para liberar archivos, lo instala y se vuelve a abrir solo. Tus datos y tu sesión se conservan.

Detalles importantes:

- Las actualizaciones se verifican con **firma Ed25519**. Si la firma no es válida, Güire no instala nada.
- Si estás usando Güire en el navegador (modo desarrollo), el botón de la barra lateral y el panel de Ajustes son enlaces a **GitHub Releases** para descargar el instalador.
- Si prefieres reinstalar a mano, descarga el instalador desde [Releases](https://github.com/ChiguireDigital/guire/releases/latest); tus datos en `%LOCALAPPDATA%\Guire\data` no se borran.

---

## 6. Apoyo al proyecto (opcional)

Güire es gratuito y todas las funciones están disponibles. Si quieres apoyar el proyecto, puedes hacerlo desde el bloque **Apoyo al proyecto** de la barra lateral o desde **Ajustes → 02 Apoyo**.

Los medios de apoyo publicados (Yape, Plin, PayPal o Ko-fi) aparecen en el modal con su número o enlace y, cuando corresponde, un monto de referencia. Si envías tu apoyo, pulsa **Ya apoyé** para registrarlo en tu perfil. El apoyo es opcional y no desbloquea ninguna función.

---

## 7. Inicio automático y registro en segundo plano

Güire se activa con Windows la primera vez que lo abres. Al encender el equipo, la aplicación arranca oculta en la bandeja del sistema y su motor local queda en ejecución para registrar las horas de Steam aunque no abras la ventana:

- Si hay un juego abierto en Steam, la sincronización ligera se hace cada minuto.
- Al cerrar un juego, Güire sincroniza al instante y repite a los 30 segundos para registrar cuanto antes las horas recién guardadas por Steam.
- En reposo, la sincronización se hace cada cuatro minutos.
- Mientras Inicio está visible, el marcador de tiempo jugado se refresca solo cada 30 segundos.
- Al abrir Güire manualmente, la ventana aparece con normalidad.

Puedes activar o desactivar el inicio automático desde el menú de la bandeja: clic derecho en el icono de Güire → **Iniciar con Windows**. Si lo desactivas, Güire recuerda esa preferencia y no vuelve a activarlo por su cuenta.

---

## 8. Reportar un problema

Puedes enviar un reporte desde **Ajustes → 05 Ayuda → Reportar un problema** o desde el enlace **¿Problemas para entrar? Enviar un reporte** de la pantalla de acceso.

El formulario es simple:

1. Describe lo que ocurrió o lo que te gustaría mejorar (hasta 2000 caracteres).
2. Si quieres, adjunta una captura de pantalla (PNG, JPG o WebP; se comprime automáticamente).
3. Pulsa **Enviar reporte**.

El reporte se envía junto con la versión de la aplicación, la pantalla desde la que lo enviaste y tu SteamID si tienes sesión iniciada. Al terminar verás una confirmación.

---

## 9. Bandeja del sistema y ventana

Al cerrar la ventana con el botón **Cerrar** de la barra superior, Güire se oculta en la bandeja del sistema (icono junto al reloj) y sigue disponible para sincronizar. En la bandeja:

- **Clic izquierdo:** muestra u oculta la ventana.
- **Clic derecho:** estado de Steam, Abrir Güire, Abrir y sincronizar, Iniciar con Windows y Salir de Güire.

Usa **Salir de Güire** cuando quieras cerrar la aplicación por completo (y antes de actualizarla manualmente).

---

## 10. Privacidad, datos y desinstalación

### Datos locales

La app instalada guarda todo en `%LOCALAPPDATA%\Guire\data`:

| Archivo | Contenido |
|---|---|
| `guire.db` (con `-wal`/`-shm`) | Base SQLite: usuarios, biblioteca, logros, amigos, horas, sesión y token de sincronización. |
| `server\guire-server.mjs` | Motor local extraído del instalador. |
| `autostart.json` | Preferencia del inicio con Windows (si lo desactivaste desde la bandeja). |
| `backend.log` | Registro técnico del motor local para diagnóstico. |
| `backend-error.txt` | Solo si el motor no pudo arrancar. |

Para hacer una copia de seguridad, cierra Güire desde la bandeja y copia la carpeta `data` (con la aplicación cerrada). Para eliminar los datos por completo, desinstala Güire y borra `%LOCALAPPDATA%\Guire`.

### Qué se sincroniza en la nube

- Tu SteamID64 y un token de sincronización (en la nube solo se guarda el hash SHA-256 del token).
- Eventos de minutos jugados por día y juego, y el último total de minutos por juego para calcular incrementos.
- Al eliminar tu cuenta desde Ajustes, se borran los datos de sincronización y se revocan los tokens.

La clave de la Steam Web API vive únicamente en el servidor; **nunca** se incluye en la aplicación ni en el repositorio. Güire no vende datos ni muestra publicidad.

### Desinstalación

1. Cierra Güire desde la bandeja (**Salir de Güire**).
2. Ve a **Configuración → Aplicaciones → Güire instalado → Desinstalar** (o ejecuta el desinstalador en `%LOCALAPPDATA%\Güire`).
3. Si quieres borrar también tus datos locales, elimina `%LOCALAPPDATA%\Guire` y, si existe, la caché de WebView2 en `%LOCALAPPDATA%\com.guire.desktop`.

---

## 11. Solución de problemas

- **«Tu perfil o los detalles de juego están en privado»:** pon tu perfil y los detalles de juego en Público en Steam y pulsa **Sincronizar ahora** en Ajustes.
- **El inicio de sesión con Steam vuelve a la pantalla de acceso:** comprueba tu conexión e inténtalo de nuevo. Güire no pide tu contraseña en ningún caso.
- **«No pudimos iniciar el motor local»:** cierra Güire desde la bandeja o el Administrador de tareas y vuelve a abrirlo. Si persiste, reinstala la última versión desde Releases. Revisa `%LOCALAPPDATA%\Guire\data\backend.log` y `backend-error.txt`; si tu antivirus bloqueó un archivo incluido, añade una exclusión para la carpeta de instalación.
- **La actualización no avanza o falla:** revisa tu conexión a GitHub. El mensaje de error indicará si es un problema de red o de firma; también puedes descargar el instalador desde Releases.
- **Las horas de otro dispositivo no aparecen:** pulsa **Sincronizar ahora** en Ajustes; si el token se revocó (por ejemplo, tras eliminar la cuenta en otro equipo), cierra sesión y vuelve a iniciar sesión con Steam para reactivar la sincronización.
- **La ventana está en la bandeja:** haz clic izquierdo en el icono de Güire junto al reloj o abre Güire de nuevo desde el menú Inicio.
- **Güire no se abre al encender el equipo:** abre Güire, haz clic derecho en el icono de la bandeja y comprueba que **Iniciar con Windows** esté marcado. Si lo desmarcaste antes, esa preferencia se conserva en `%LOCALAPPDATA%\Guire\data\autostart.json`.

¿Encontraste un fallo o tienes una idea? Usa **Ajustes → 05 Ayuda → Reportar un problema** o abre un issue en [github.com/ChiguireDigital/guire/issues](https://github.com/ChiguireDigital/guire/issues).

---

## 12. Licencia y créditos

Güire es software libre bajo **GNU General Public License v3.0-only**. Puedes usar, estudiar, compartir y mejorar el código; si distribuyes versiones modificadas, deben mantenerse bajo la misma licencia y con el código fuente disponible. Consulta [`LICENSE`](../LICENSE) y [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

Hecho por **Chigüire**. Güire no está afiliado a Valve ni a Steam; Steam es una marca de Valve Corporation. Los datos e imágenes de juegos se muestran según la Steam Web API y la tienda de Steam.
