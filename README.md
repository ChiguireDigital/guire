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

También incluye una **cuenta de demostración** con datos de ejemplo para probar la aplicación sin conectar Steam. La interfaz está disponible en español, con ventana propia sin bordes y un tamaño base de 1200 × 740.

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

Requisitos: Windows 10/11 de 64 bits con WebView2. Para sincronizar tu actividad, tu perfil de Steam y los detalles de juego deben estar en **Público**. La guía explica cómo hacerlo.

### Actualizaciones

Cuando haya una versión nueva, pulsa **Actualizar** en la barra lateral o en **Ajustes → 03 Actualizaciones**. Güire comprueba GitHub Releases, descarga el instalador firmado, lo instala y se reinicia conservando tus datos y tu sesión.

## Funciones

- **Inicio:** resumen con horas totales, juego más jugado, tiempo por día/semana/mes/año con Top 5, logros por año y Casi 100%.
- **Logros:** Mis platinos, Casi 100%, logros por año con detalle de platinos y tabla de juegos con logros.
- **Mis juegos:** biblioteca con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis), orden y valores de tienda.
- **Detalle:** ficha del juego con arte, plan de logros y lista de logros con iconos reales.
- **Amigos:** lista con filtro y comparador de bibliotecas (juegos en común, horas y trofeos de ambos).
- **Ajustes:** cuenta de Steam, apoyo opcional, actualizaciones, uso del servicio, privacidad, ayuda y sesión.
- **Escritorio:** ventana sin bordes con controles propios, indicador **Now Playing** cuando hay un juego abierto, bandeja del sistema, inicio con Windows y actualizaciones integradas.
- **Soporte:** formulario dentro de la app para reportar un problema con descripción y captura de pantalla opcional.

## Novedades de la 0.9.3

- **Tipografía renovada:** **Bricolage Grotesque** en títulos, cifras y logo; **Instrument Sans** en textos, navegación y controles; **JetBrains Mono** en etiquetas, índices y datos. Un conjunto con más carácter y menos aspecto genérico.
- **Acceso minimalista:** nueva pantalla de inicio de sesión, sin titulares ni cuadrícula de funciones. Las cuentas de Steam detectadas en el equipo aparecen en una lista simple con su **foto de perfil real** (o iniciales si no está disponible); la cuenta activa se marca con «En línea». La ventana también se puede arrastrar, minimizar, maximizar y cerrar desde esta pantalla.
- **Icono nuevo en la barra de tareas:** la ventana y el instalador usan el icono nuevo y el instalador refresca la caché de iconos de Windows al actualizar.
- **Interfaz más sobria y legible:** textos y etiquetas más grandes, microcopy más directo, sin frases promocionales ni clichés.
- **Logo nuevo:** marca de Güire con monograma G y diéresis, wordmark en Bricolage Grotesque y nuevos iconos de la aplicación.
- **Ventana rediseñada:** tamaño base 1200 × 740, sin barra de título del sistema y con controles propios de minimizar, maximizar y cerrar.
- **Now Playing:** la barra superior muestra el juego de Steam en ejecución.
- **Medidor de uso:** panel en Ajustes con las solicitudes diarias consumidas, disponibles y la hora de reinicio.
- **Reportes de problemas:** formulario simple con descripción y captura adjunta; se envía desde Ajustes o desde la pantalla de acceso.
- **Apoyo opcional:** modal preparado para Yape, Plin, PayPal y Ko-fi, con montos de referencia y registro del aporte.
- **Detalles:** sin punto verde en el estado de Steam, sin bandera en el menú lateral (se conserva en Cuenta), sin nota técnica bajo el tiempo jugado y pie de Ajustes más serio.

Historial completo en [`CHANGELOG.md`](CHANGELOG.md).

## Privacidad y datos

- **Inicio de sesión:** Steam OpenID. Güire nunca ve ni guarda tu contraseña.
- **Datos locales:** la biblioteca, los logros, la sesión y tu configuración se guardan en `%LOCALAPPDATA%\Guire\data`, en tu equipo.
- **Sincronización:** entre tus dispositivos solo se comparten las horas por día y juego. La biblioteca, los logros y los amigos se leen de Steam en cada equipo.
- **Eliminar cuenta:** desde **Ajustes → 07 Sesión** se borran los datos locales y los de sincronización.
- **Steam:** Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation. Los datos e imágenes se muestran según la Steam Web API y la tienda de Steam.

## Licencia

Güire es software libre bajo **GNU General Public License v3.0-only**. Puedes usar, estudiar, compartir y mejorar el código; las versiones modificadas deben mantenerse bajo la misma licencia. Consulta [`LICENSE`](LICENSE) y [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Hecho por **Chigüire**.
