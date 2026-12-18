# Güire — Sistema de diseño «Oxblood Ledger» (0.7)

> Un registro editorial de tu biblioteca de Steam: tinta crema sobre papel vino casi negro, reglas finas, números de índice y portadas tratadas como objetos físicos. Nada de tarjetas flotantes, neones ni plantillas SaaS.

## 1. Referencias y principios (una sola dirección, no una mezcla)

La dirección toma **principios concretos** de productos reales sin copiar su piel:

- **Linear** → densidad precisa, bordes de un solo píxel, jerarquía por tipografía y no por cajas, transiciones cortas y sobrias.
- **Raycast** → chrome mínimo, atajos de teclado (`/` para buscar), etiquetas en monoespaciada, foco visible e impecable.
- **Arc** → uso editorial y descarado del arte (portadas) como material gráfico principal, titulares grandes, color con intención.
- **Vercel** → restricción: una paleta corta, sin sombras decorativas, sin gradientes porque sí, contraste alto.

Regla madre: **si un elemento no comunica jerarquía, estado o dato, se elimina**.

### Patrones prohibidos (lo que parecía «interfaz generada por IA»)
- Rejillas de tarjetas idénticas con icono en cuadradito de color + título + número + barra.
- Radios de 16–24 px en todo (contenedores, botones, inputs, avatares).
- Gradientes cian→violeta, orbes de neón, brillos y sombras difusas por todos lados.
- Iconos decorativos junto a cada título o etiqueta.
- Pills redondeadas para todo (filtros, estados, etiquetas).
- Secciones que repiten la misma estructura (`card-head` + `pill` + contenido).
- Espacio vacío sin intención o hileras interminables de botones iguales.
- Colores semánticos sin significado (arcoíris de avatares y KPIs).

## 2. Paleta (reducida y con significado)

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#090405` | Lienzo base (vino casi negro) |
| `--bg-2` | `#0E0709` | Sidebar / topbar |
| `--surface` | `#130A0D` | Paneles y superficies elevadas |
| `--surface-2` | `#1A0D12` | Hover, inputs, filas alternas |
| `--line` | `rgba(243,234,226,.09)` | Reglas y bordes de 1 px |
| `--line-2` | `rgba(243,234,226,.16)` | Bordes enfatizados |
| `--line-gold` | `rgba(217,179,108,.28)` | Bordes de platinos/logros |
| `--text` | `#F3EAE2` | Texto principal (crema) |
| `--text-2` | `#CDBAB6` | Texto secundario |
| `--muted` | `#9B8589` | Metadatos |
| `--faint` | `#6E5B5F` | Texto terciario, placeholders |
| `--wine` | `#6E1428` | Superficie de marca / botones de acento |
| `--wine-2` | `#4A0D1B` | Fondos de énfasis |
| `--ember` | `#C22B4C` | Acción, foco, dato activo |
| `--ember-2` | `#E0526C` | Hover de acento |
| `--gold` | `#D9B36C` | **Solo** platinos, logros y cifras trofeo |
| `--gold-2` | `#F0D49A` | Texto/realce dorado |
| `--green` | `#7BC9A0` | Solo estado positivo pequeño |
| `--red` | `#E06C75` | Solo errores / acciones destructivas |

- Acento interactivo: **ember/vino**. El dorado nunca se usa para botones genéricos: solo trofeos, platinos y la cifra estrella.
- Sin degradados decorativos: los únicos degradados permitidos son **scrims** sobre arte (para legibilidad) y el relleno de una barra de progreso.
- Sin sombras difusas: solo `box-shadow` de 1 px interior para bisel y sombras de portada muy contenidas.

## 3. Tipografía

- **Display y logo:** `Bricolage Grotesque Variable` (600–690) — titulares, cifras grandes, nombres de juego destacados y wordmark «Güire».
- **UI / cuerpo:** `Instrument Sans Variable` (400–650) — navegación, párrafos, tablas y botones.
- **Mono:** `JetBrains Mono Variable` (500/600) — etiquetas de sección en mayúsculas, índices (`01`, `02`), fechas, horas, SteamID, porcentajes, columnas de tabla.

| Nivel | Tamaño / peso | Uso |
|---|---|---|
| Display XL | 68–86 px · Bricolage 650 · tracking −3 px | Cifra de horas en Inicio |
| Display L | 40–46 px · Bricolage 650 · tracking −1.4 px | Titular de masthead |
| Display M | 28–34 px · Bricolage 650 · tracking −0.8 px | Héroe de juego, nombre en Casi 100% |
| Título de panel | 19–22 px · Bricolage 650 | Títulos de sección |
| Título de fila | 13–14 px · Instrument Sans 600 | Juegos, amigos, logros |
| Cuerpo | 13.5 px · Instrument Sans 450–500 · 1.5 | Texto general |
| Metadato | 11.5–12.5 px · Instrument Sans 500 · `--muted` | Descripciones cortas |
| Etiqueta mono | 10–11 px · JetBrains Mono 600 · uppercase · tracking .12em | Kickers, cabeceras de tabla, cifras |

Reglas: una sola idea grande por pantalla; los números siempre tabulares; nunca más de 3 tamaños compitiendo en la misma franja.

## 4. Espaciado, retícula y radios

- Base 4 px. Padding de `main`: 24–32 px. Separación entre secciones: 22–28 px.
- Retícula editorial de 12 columnas con composiciones asimétricas (p. ej. 1.7fr / 1fr, 55/45). No todo son 4 columnas iguales.
- Radios: paneles `14px`; controles (botones, inputs, selects) `8px`; portadas/miniaturas `6px`; etiquetas `4px`. Nada de pills salvo contadores puntuales (`999px` solo en tags de estado de 20 px de alto).
- Bordes: 1 px `--line`; los paneles no llevan sombra exterior, solo una línea de luz superior opcional con `::before` muy sutil o nada.
- Sidebar fija de 224 px (panel deslizable en ≤1024 px). Barra superior de 52 px, pegajosa, con ruta mono, buscador y avatar.
- Cada página tiene su **masthead** propio (kicker + titular + subtítulo + meta a la derecha) en lugar de repetir un encabezado genérico.

## 5. Componentes

- **Portada (`Cover`)**: imagen 2:3 (`library_600x900_2x` → `library_600x900` → `headerImage` → `header` → `hero` → icono). Si no hay arte (juegos sintéticos de la demo), se muestra una **placa tipográfica** vino con iniciales en Bricolage Grotesque (como un lomo de libro), nunca un gradiente arcoíris.
- **Libro mayor (`Ledger`)**: franja única con divisores verticales de 1 px para KPIs. Sin iconos en cuadraditos, sin tarjetas individuales.
- **Paneles (`Panel`)**: superficie `--surface` + borde `--line` + radio 14; cabecera con kicker mono y título Bricolage Grotesque; acciones como texto mono o botón pequeño.
- **Pestañas**: texto con subrayado deslizante (2 px) en ember/gold; sin píldoras contenedoras.
- **Botones**: `btn` base 34 px alto, radio 8, Instrument Sans 600 12 px. Primario = papel crema (`--text`) con texto oscuro; acento = vino/ember con borde dorado tenue; fantasma = transparente con borde `--line`; peligro = borde y texto rojo. Hover: cambio de superficie/borde en 140 ms; activo: `translateY(1px)`.
- **Inputs**: fondo `--surface-2`, borde `--line`, radio 8, foco con borde ember y `outline` de 2 px translúcido. Sin sombras.
- **Etiquetas**: rectangulares radio 4, mono 9.5 px uppercase; doradas solo para platinos/100%.
- **Tablas**: cabecera mono sticky con borde inferior; filas con separadores de 1 px; hover `--surface-2`; números alineados a la derecha y en mono/Bricolage tabular.
- **Filas de juego**: portada 2:3, índice mono, nombre Instrument Sans 600, meta 11.5 px, barra de 2 px, cifra a la derecha.
- **Modal**: superficie `--surface`, borde `--line-2`, radio 14, sin blur pesado; cabecera con kicker mono; cierre cuadrado de 32 px.
- **Estados vacíos**: título Bricolage Grotesque 15 px, texto muted 12 px, acción de texto; sin ilustraciones ni círculos gigantes.
- **Carga**: spinner de 1.5 px ember + etiqueta mono parpadeante suave.

## 6. Movimiento e interacción

- Duraciones: 120–180 ms para hover/foco; 280–420 ms para entrada de página; 600–900 ms para arte (crossfade Casi 100%).
- Curvas: `cubic-bezier(.2,.7,.2,1)` (salida suave) para todo.
- Entrada de página: `fade + translateY(6px)` en el contenedor `.page` al cambiar de ruta.
- Filas: hover ilumina la superficie y la portada se eleva 2 px (`translateY(-2px)`) en 180 ms.
- Barras: crecen con `scaleX/scaleY` al montar (stagger por índice con `--i`).
- Casi 100%: capas precargadas con crossfade de 0.9 s + Ken Burns de 11 s; respeta `prefers-reduced-motion`.
- Foco visible siempre (`:focus-visible` con borde ember y halo de 2 px).
- Atajo `/` enfoca el buscador global; `Esc` lo limpia/desenfoca.

## 7. Voz y microcopy

- Español directo, sin signos de admiración decorativos ni emojis en la UI.
- Etiquetas en mono mayúsculas para secciones y datos; frases cortas para descripciones.
- Errores en primera persona del producto («No pudimos…») y siempre con acción siguiente.

## 8. Reglas de composición por pantalla

- **Inicio:** masthead → spread héroe (cifra gigante + juego estrella con arte) → spread dividido (Tiempo jugado | Logros por año) → ranking abierto (Top juegos) + feature Casi 100% con arte. Nunca 4 tarjetas KPI iguales.
- **Logros:** masthead → libro mayor de 3 cifras → Casi 100% (lista) | Mis platinos (estantería) → Logros por año (gráfico + columna de hitos) → tabla de juegos con logros.
- **Mis juegos:** masthead → barra de filtros/orden compacta → índice tabular con portadas y columnas alineadas.
- **Detalle:** migas → dossier héroe con arte + portada + progreso → plan de logros (columna) + logros (lista).
- **Amigos:** masthead → libro mayor de 2 cifras → roster tabular con búsqueda → modal comparador tipo hoja de cálculo.
- **Ajustes:** masthead → secciones numeradas en dos columnas asimétricas (cuenta, apoyo, privacidad, sesión) → pie editorial.
- **Login:** póster editorial a la izquierda (titular, índice de funciones, estantería de portadas) + panel de acceso a la derecha.
