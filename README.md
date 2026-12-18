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
- **Mis juegos:** biblioteca en cuadrícula de portadas con búsqueda, filtros (Todos, Jugados, Sin jugar, Con logros, Gratis), orden y progreso de logros.
- **Detalle:** ficha del juego con arte, plan de logros y lista de logros con iconos reales.
- **Amigos:** lista con filtro y comparador de bibliotecas (juegos en común, horas y trofeos de ambos).
- **Ajustes:** seis bandas numeradas para cuenta de Steam, apoyo opcional, actualizaciones, privacidad, ayuda y sesión.
- **Escritorio:** ventana sin bordes con controles propios, indicador **Jugando** cuando hay un juego abierto, bandeja del sistema, inicio automático con Windows en segundo plano y actualizaciones integradas.
- **Soporte:** formulario dentro de la app para reportar un problema con descripción y captura de pantalla opcional.

## Novedades de la 0.9.5

- **Ledger Folio en toda la app:** nueva capa visual inspirada en una hoja contable: reglas de 1 px, columnas y bandas continuas, portadas como láminas impresas y el oxblood reservado para estados y progreso. Se mantienen Bricolage Grotesque, Instrument Sans, JetBrains Mono y la paleta *Oxblood Ledger*.
- **Acceso y primera sincronización:** el acceso usa portadas en fila con pie editorial y cuentas locales en filas regladas; la primera sincronización se muestra como una hoja abierta con porcentaje, etapas y nota de privacidad.
- **Inicio y Logros:** el resumen coloca las cifras en columnas, el juego más jugado como lámina con sombra dura, Logros por año con barras finas y Casi 100% como pieza editorial. Logros reorganiza Casi 100%, Mis platinos, la trayectoria anual y la tabla de juegos.
- **Mis juegos en cuadrícula:** la biblioteca deja la tabla y pasa a una cuadrícula de portadas en celdas regladas (6 columnas en escritorio, adaptable en móvil), con la celda activa en Ledger y filete oxblood.
- **Detalle, Amigos y comparador:** el detalle usa el arte como cabecera editorial con borde de 1 px y lista densa de logros; Amigos es un roster reglado con comparador como hoja flotante de sombra dura.
- **Ajustes en bandas:** las seis secciones se apilan como bandas horizontales numeradas, con los datos de cuenta en dos columnas y el pie de GPL y Chigüire.
- **Logo y avatares:** el logo pasa a ser la G con diéresis limpia en crema, sin placa de fondo, y los avatares se muestran circulares.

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
