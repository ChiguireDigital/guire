<div align="center">
  <img src="docs/screenshots/02-inicio.png" alt="Güire — Inicio" width="100%">
</div>

# Güire

Aplicación de escritorio para Windows que reúne tus horas jugadas, logros y biblioteca de Steam en una interfaz sobria y ordenada.

[![Última versión](https://img.shields.io/github/v/release/ChiguireDigital/guire?style=flat-square&color=6E1428&label=descargar)](https://github.com/ChiguireDigital/guire/releases/latest)
[![Licencia](https://img.shields.io/badge/licencia-GPL--3.0--only-6E1428?style=flat-square)](LICENSE)
[![Windows 10/11 x64](https://img.shields.io/badge/Windows-10%2F11%20x64-130A0D?style=flat-square)](#descarga-e-instalación)

[**Descargar para Windows**](https://github.com/ChiguireDigital/guire/releases/latest) · [Guía de uso](docs/GUIA.md) · [Reportar un problema](https://github.com/ChiguireDigital/guire/issues) · [Licencia](LICENSE)

---

## Descripción

Güire se conecta a tu cuenta de Steam mediante **Steam OpenID** y muestra tu actividad en un solo lugar: tiempo jugado por día, semana, mes y año, logros y platinos por año, biblioteca completa, detalle por juego y comparación de bibliotecas con amigos.

También incluye una **cuenta de demostración** con datos de ejemplo para probar la aplicación sin conectar Steam. La interfaz está disponible en **español, inglés, portugués (Brasil), francés y alemán**, con ventana propia sin bordes y un tamaño base de 1200 × 740.

## Capturas

| Inicio | Logros |
|---|---|
| ![Inicio](docs/screenshots/02-inicio.png) | ![Logros](docs/screenshots/09-logros.png) |
| **Mis juegos** | **Detalle del juego** |
| ![Mis juegos](docs/screenshots/10-mis-juegos.png) | ![Detalle](docs/screenshots/11-detalle-juego.png) |
| **Amigos y comparador** | **Ajustes** |
| ![Amigos](docs/screenshots/12-amigos.png) | ![Ajustes](docs/screenshots/14-ajustes.png) |

Más capturas en [`docs/screenshots/`](docs/screenshots): acceso, tiempo por día/semana/mes/año, platinos por año, Casi 100%, comparador de bibliotecas y vistas móviles.

## Descarga e instalación

1. Entra en [**GitHub Releases**](https://github.com/ChiguireDigital/guire/releases/latest) y descarga `Guire_<versión>_x64-setup.exe`.
2. Ejecuta el instalador. Se instala solo para tu usuario en `%LOCALAPPDATA%\Güire` y no requiere permisos de administrador.
3. Abre Güire y elige **Iniciar sesión con Steam** o **Entrar con cuenta demo**.

> **SmartScreen:** el instalador no tiene certificado Authenticode de Microsoft, así que Windows puede mostrar un aviso. Pulsa **Más información → Ejecutar de todas formas**. Las actualizaciones automáticas van firmadas y se verifican antes de instalarse.

Requisitos: Windows 10/11 de 64 bits con WebView2. Para sincronizar tu actividad, tu perfil de Steam y los detalles de juego deben estar en **Público** y conviene desactivar **«Mantener siempre privado mi tiempo total de juego»**. Si esa opción está activada, Steam entrega 0 horas a la API: Güire usa entonces las horas que Steam guarda en el equipo y te avisa para que puedas recuperar el historial completo. La guía explica cómo hacerlo.

### Actualizaciones

Cuando haya una versión nueva, pulsa **Actualizar** en la barra lateral o en **Ajustes → 03 Actualizaciones**. Güire comprueba GitHub Releases, descarga el instalador firmado, lo instala y se reinicia conservando tus datos y tu sesión.

## Funciones

- **Inicio:** resumen con horas totales, juego más jugado, tiempo por día/semana/mes/año con Top 5, logros por año y Casi 100%.
- **Logros:** Mis platinos, Casi 100%, logros por año con detalle de platinos y tabla de juegos con logros.
- **Mis juegos:** biblioteca en cuadrícula de portadas con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis), orden y progreso de logros.
- **Detalle:** ficha del juego con arte, plan de logros y lista de logros con iconos reales.
- **Amigos:** lista con filtro y comparador de bibliotecas (juegos en común, horas y trofeos de ambos).
- **Ajustes:** cuenta de Steam, apoyo opcional, actualizaciones, privacidad, ayuda y sesión.
- **Escritorio:** ventana sin bordes con controles propios, indicador **Jugando** cuando hay un juego abierto, bandeja del sistema, inicio automático con Windows en segundo plano y actualizaciones integradas.
- **Soporte:** formulario dentro de la app para reportar un problema con descripción y captura de pantalla opcional.

## Novedades de la 0.10.2

- **Precios en tu moneda de Steam:** el valor de la biblioteca, el coste por hora y el precio de cada juego se consultan en la tienda del país de tu cuenta de Steam, con su moneda real (soles en Perú, dólares en EE. UU. o Venezuela, euros en España, reales en Brasil, etc.). Si el país no tiene tienda válida o no se puede resolver la moneda, se usa **USD** como moneda global de respaldo.
- **Precios por país:** los precios se guardan por tienda/región en `game_prices` y se actualizan por lotes cada 7 días; así varios usuarios en el mismo PC no se pisan la moneda. El valor de la biblioteca sigue contando solo tus juegos comprados (sin biblioteca familiar ni juegos gratis) y ahora incluye el precio de todos los juegos de la biblioteca que tengan precio en tu tienda.

## Novedades de la 0.10.1

- **Biblioteca familiar de Steam:** Güire lee el grupo familiar que Steam guarda en el cliente y suma a tu biblioteca los juegos que comparten los demás miembros, con la etiqueta **Familiar** en Mis juegos y en la ficha. Las horas que muestra Güire para esos juegos son las tuyas (del cliente de Steam), nunca las del dueño. Los juegos compartidos nuevos entran como línea base sin contar su histórico como horas de hoy, y sus minutos posteriores se registran por día.
- **Marcador de tiempo jugado al día:** Inicio se refresca solo cada 30 segundos y al volver a la ventana, sin reiniciar la app. Al cerrar un juego, el motor local sincroniza al instante y vuelve a hacerlo 30 segundos después para registrar cuanto antes los minutos que Steam acaba de guardar.

## Novedades de la 0.10.0

- **Cinco idiomas:** español, inglés, portugués (Brasil), francés y alemán. El selector está en **Ajustes → Idioma de la aplicación**, se guarda en el equipo y cambia al instante toda la interfaz, los números, las fechas y los nombres de países.
- **Portadas que encajan:** Güire obtiene las cápsulas verticales oficiales de Steam por lotes (incluidos los juegos nuevos con recursos con hash, como *Death Stranding 2* o *Control Resonant*), usa marcos 2:3 y, si solo hay arte horizontal, lo muestra contenido sobre un fondo oscuro sin recortar el título.
- **Tiempo jugado corregido:** si una cuenta pasó de tener las horas ocultas a públicas, el histórico ya no se cuenta como horas jugadas hoy. La primera vez que aparecen las horas se toma como línea base y los minutos nuevos sí se registran por día. También se limpió el historial inflado en la nube.
- **Carga más rápida:** Inicio responde al instante sin esperar a Steam, las imágenes usan versiones ligeras (portada 600×900 y cabecera 2x en lugar de fondos 2x de hasta 2 MB), los avatares se cargan en tamaño medio y solo al ser visibles, las pantallas se dividen por rutas y los datos ya visitados se reutilizan.
- **Seguridad reforzada:** el servidor local solo escucha en `127.0.0.1`, valida `Host` y `Origin`, añade CSP y cabeceras de seguridad, limita el tamaño de las peticiones y protege el inicio de sesión con OpenID y estado de un solo uso. Güire Cloud 1.2.2 añade límites de frecuencia, límites de cuerpo, hash PBKDF2 para el panel de creador y validación estricta de OpenID.
- **Rendimiento:** el indicador **Jugando** se lee de un archivo que actualiza el proceso nativo (sin lanzar `reg query` cada vez), se reducen las consultas periódicas y el arte que falta se completa en segundo plano.

## Novedades de la 0.9.7

- **Horas visibles en cuentas con el tiempo total privado:** si tu cuenta de Steam tiene activada la opción «Mantener siempre privado mi tiempo total de juego», la API de Steam devuelve 0 horas en todos los juegos. Güire ahora lee las horas que el cliente de Steam guarda en el PC y las usa como respaldo, sin pisar nunca las que entrega la API.
- **Aviso claro en Inicio:** cuando Steam oculta el tiempo total, la app lo indica y explica cómo desactivarlo en Steam para recuperar el historial completo en todos los equipos.
- **Sin horas perdidas ni picos falsos:** las horas guardadas ya no pueden retroceder por un fallo puntual de la API, y la primera subida tras recuperar horas ocultas fija la línea base en Güire Cloud sin contarlas como horas jugadas hoy.
- **Recientes y última vez jugado:** también se recuperan del cliente de Steam cuando la API no los entrega.

## Novedades de la 0.9.6

- **Mezcla de estilos pedida:** se conserva el aspecto renovado de **Login**, **menú lateral**, **barra superior**, **Amigos/Comparar** y **Mis juegos** en cuadrícula; **Inicio**, **Logros**, **Detalle de juego**, **Ajustes** y **Primera sincronización** vuelven a la composición y el aspecto de la 0.9.4.
- **Paneles sin esquinas redondeadas:** en las pantallas revertidas las tarjetas, paneles, modales y avisos mantienen la disposición anterior pero con esquinas rectas.
- **Dorado y animaciones de vuelta:** vuelven los acentos dorados en botones y etiquetas (DEMO, OPCIONAL, versión, medallas, anillos, barras) y las animaciones originales de entrada, barras, anillos y portadas.
- **Logo y avatares:** se mantiene la G con diéresis limpia en crema y los avatares circulares en toda la app.
- **Mis juegos en cuadrícula:** se mantiene la vista de portadas en celdas regladas (6 columnas en escritorio, adaptable en móvil) con filtros y barra de progreso.

Historial completo en [`CHANGELOG.md`](CHANGELOG.md).

## Privacidad y datos

- **Inicio de sesión:** Steam OpenID. Güire nunca ve ni guarda tu contraseña.
- **Datos locales:** la biblioteca, los logros, la sesión y tu configuración se guardan en `%LOCALAPPDATA%\Guire\data`, en tu equipo.
- **Sincronización:** entre tus dispositivos solo se comparten las horas por día y juego. La biblioteca, los logros y los amigos se leen de Steam en cada equipo.
- **Eliminar cuenta:** desde **Ajustes → 06 Sesión** se borran los datos locales y los de sincronización.
- **Steam:** Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation. Los datos e imágenes se muestran según la Steam Web API y la tienda de Steam.

## Licencia

Güire es software libre bajo **GNU General Public License v3.0-only**. Puedes usar, estudiar, compartir y mejorar el código; las versiones modificadas deben mantenerse bajo la misma licencia. Consulta [`LICENSE`](LICENSE) y [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Hecho por **Chigüire**.
