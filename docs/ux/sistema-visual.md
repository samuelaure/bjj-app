# Sistema visual «Tatami»

Definido en `apps/web/src/index.css`, con los componentes en `apps/web/src/components/`.

## Dirección

Sobria, deportiva y con identidad propia. Neutros cálidos de papel y tinta casi negra, con un
único acento: el **rojo de la punta del cinturón negro**. Ese rojo es la marca (logotipo,
indicador de la sección activa, etiqueta «Ahora»). Los botones principales son de tinta, nunca
rojos, para que el rojo no se confunda con «atrasado».

## Tipografía

- **Archivo Variable,** autoalojada (`@fontsource-variable/archivo`) y precacheada por el service
  worker, así que funciona sin conexión.
- **`display`:** la misma familia con `font-stretch: 78%` y peso 750, condensada, para títulos y
  cifras (estilo marcador).
- **`eyebrow`:** 12 px, mayúsculas y espaciado de 0,08 em, para los títulos de sección.
  Discretos: lo que destaca es el dato.
- **`num`:** cifras tabulares en todas las columnas numéricas.

## Tokens de color

| Token                                         | Claro                       | Oscuro                                 | Uso                                     |
| --------------------------------------------- | --------------------------- | -------------------------------------- | --------------------------------------- |
| `canvas`                                      | #f6f5f1                     | #131311                                | Fondo de la app                         |
| `surface`                                     | #ffffff                     | #1c1b19                                | Tarjetas, barras                        |
| `sunken`                                      | #efede7                     | #252420                                | Hover, pistas, avatares                 |
| `line`                                        | #e3e0d8                     | #33312c                                | Separadores                             |
| `line-strong`                                 | #8f8a80                     | #7d786e                                | Bordes de campos (≥3:1)                 |
| `ink` / `ink-2` / `ink-3`                     | #1b1a17 / #57534b / #6b665d | #f3f1ec / #c4bfb4 / #a29d92            | Texto principal, secundario y terciario |
| `brand`                                       | #c8231b                     | #ff6a5c                                | Marca (acento)                          |
| `ok` · `warn` · `danger` · `info` (+ `-soft`) | verde · ámbar · rojo · azul | versiones claras sobre fondos tintados | Estados                                 |

Contraste medido (WCAG):

- **Tema claro:** `ink-3` sobre blanco 5,7:1, `danger` sobre `danger-soft` 5,6:1 y `line-strong`
  3,4:1.
- **Tema oscuro:** `ink-3` sobre `surface` 6,4:1, `danger` sobre `danger-soft` 6,1:1 y
  `line-strong` 3,9:1.
- Todos los pares de texto superan 4,5:1.

**Compatibilidad:** la escala `slate-*`, `white` y los tonos de estado que usan las pantallas
antiguas (red, emerald, amber, sky, violet) se redirigen a esta paleta. Las pantallas que aún no
se han rediseñado heredan la identidad y el tema oscuro sin reescribirse. El código nuevo usa los
tokens semánticos.

## Tema

- Sigue al sistema, salvo que la persona elija Auto, Claro u Oscuro en el panel de cuenta (avatar
  en móvil, pie de la barra lateral en escritorio).
- `public/theme-init.js` resuelve el tema antes del primer pintado. Es un archivo y no un script
  en línea porque la CSP solo permite `'self'`.
- `src/lib/theme.ts` lo mantiene sincronizado.

## Componentes base

| Componente                     | Dónde                  | Notas                                                                        |
| ------------------------------ | ---------------------- | ---------------------------------------------------------------------------- |
| `PageHeader`                   | ui.tsx                 | Línea superior opcional (fecha), título `display` y acciones                 |
| `Kpi`                          | ui.tsx                 | Etiqueta discreta, cifra grande y contexto; enlaza a la lista que hay detrás |
| `StatusPill` / `PayStatusPill` | ui.tsx / PayStatus.tsx | Color, icono y palabra; nunca solo color                                     |
| `Avatar`                       | ui.tsx                 | Iniciales con un anillo del color del cinturón                               |
| `BeltBadge`                    | BeltBadge.tsx          | Cinturón real en tres tamaños (sm, md, lg) y colores fijos                   |
| `FilterChips`                  | ui.tsx                 | Filtros con contador, `aria-pressed` y desplazamiento lateral en móvil       |
| `SearchField`                  | ui.tsx                 | Buscador con icono                                                           |
| `EmptyState`                   | ui.tsx                 | Icono, título, pista y acción                                                |
| `Loading`                      | ui.tsx                 | Esqueletos de fila o de KPIs                                                 |
| `ErrorMessage`                 | ErrorMessage.tsx       | Qué falló y, si se puede, «Reintentar»                                       |
| Utilidades CSS                 | index.css              | `card`, `chip`, `btn-*`, `field`, `eyebrow`, `display`, `num`, `sticky-bar`  |
| Iconos                         | icons.tsx              | Un glifo por sección                                                         |

## Espaciado y tamaños

- Escala de Tailwind (múltiplos de 4 px).
- Radio de tarjeta: 14 px.
- Controles de 44 px como mínimo. Las filas del pase de lista miden 72 px.
- Contenido con un ancho máximo de 672 px en móvil y tableta, y de 1152 px en escritorio.
