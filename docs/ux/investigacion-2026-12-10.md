# Investigación de UX/UI (2026-12-10)

Base del rediseño del frontend (rama `feat/ux-redesign`). Qué se consultó, qué se aprendió y qué
principios se aplican. La auditoría de las pantallas está en [auditoria-2026-12-10.md](auditoria-2026-12-10.md)
y el sistema visual en [sistema-visual.md](sistema-visual.md).

## 1. Skill «frontend-design» de Anthropic

Repositorio [anthropics/skills](https://github.com/anthropics/skills), ruta
`skills/frontend-design/SKILL.md`. La skill no estaba instalada en la sesión. Se leyó la copia
publicada en [mcpservers.org](https://mcpservers.org/agent-skills/anthropic/frontend-design)
([ficha en tessl](https://tessl.io/registry/skills/github/anthropics/skills/frontend-design/review)).

- Antes de programar, decidir para quién es la interfaz, qué tono tiene y qué restricciones hay.
  Después, comprometerse con una dirección estética clara y ejecutarla con precisión.
- Tipografía con carácter: evitar las fuentes genéricas (Arial, Inter, Space Grotesk).
- Una paleta coherente en variables CSS: un color dominante con acentos marcados. No repartir
  muchos colores con timidez.
- Movimiento escaso y en los momentos clave. La densidad tiene que ser deliberada.
- Evitar la «estética genérica de IA»: degradados morados, maquetaciones y componentes de
  plantilla.

## 2. Jerarquía y presentación de datos (Refactoring UI y afines)

- **Las etiquetas son el último recurso:** integrar la etiqueta en el valor y dar al dato más
  peso que a su etiqueta. El patrón «Etiqueta: valor» pone todo al mismo nivel.
  [refactoringui.com](https://www.refactoringui.com/previews/labels-are-a-last-resort)
- **Enfatizar restando énfasis:** apagar lo secundario en vez de agrandar lo principal.
  [dev.to](https://dev.to/karsvaniersel/ui-ux-design-tips-emphasize-by-de-emphasizing-13b4)
- **Escalas fijas:** espaciado y tipografía con valores fijos, escala de grises propia y colores
  semánticos. Resúmenes del libro:
  [rjseymour66](https://rjseymour66.github.io/webdev/refactoring-ui/),
  [updivision](https://dev.to/updivision/book-review-refactoring-ui-by-adam-wathan-steve-schoger-2f7m)

## 3. Tablas en móvil, accesibilidad y estados

- **Tablas en móvil (NN/g):**
  - Replantear qué columnas importan de verdad.
  - Fijar la columna del nombre y los encabezados.
  - Filtrar antes de mostrar la tabla.
  - Si hay scroll horizontal, que se vea que hay más contenido.
  - [nngroup.com/articles/mobile-tables](https://www.nngroup.com/articles/mobile-tables/)
- **Patrones de tarjeta y fila apilada:**
  [ramotion](https://www.ramotion.com/blog/mobile-tables-design/),
  [UXmatters](https://www.uxmatters.com/mt/archives/2020/07/designing-mobile-tables.php)
- **Tamaños táctiles:**
  - WCAG 2.5.8 (nivel AA) pide 24 px como mínimo y 2.5.5 (nivel AAA) pide 44 px.
  - Apple fija 44 pt y Material 48 dp.
  - [W3C](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum),
    [guía NZ](https://govtnz.github.io/web-a11y-guidance/ka/accessible-ux-best-practices/mobile-apps/mobile-app-a11y-by-feature-type/touch-and-pointer-target-sizing.html)
- **Contraste:**
  - El texto necesita 4,5:1 (1.4.3).
  - Bordes, iconos y foco necesitan 3:1 (1.4.11).
  - El color nunca puede ser la única señal (1.4.1).
  - [1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html),
    [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast)
- **Estados vacíos:** dan confianza, enseñan a usar la pantalla y lanzan la tarea clave.
  [NN/g (vídeo)](https://www.nngroup.com/videos/empty-states-in-application-design-guidelines/),
  [SAP Fiori](https://www.sap.com/design-system/fiori-design-web/v1-136/foundations/best-practices/global-patterns/designing-for-empty-states),
  [Canva](https://www.canva.dev/docs/apps/design-guidelines/empty-states)

## 4. Apps de referencia para gimnasios de artes marciales

| App                  | Qué tomamos                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gymdesk**          | Cinturones en la ficha con su historial. Requisitos de promoción por cinturón (clases, horas, días en el cinturón) e informe «listos para promoción» con aviso en el panel. Check-in en dos pasos: primero la clase y luego los alumnos; también en tablet o por QR. [Rangos](https://docs.gymdesk.com/help/member-ranks?hsLang=en) · [Promociones](https://gymdesk.com/blog/managing-belt-promotions-at-scale) · [Asistencia](https://docs.gymdesk.com/help/attendance-tracking) |
| **Kicksite**         | Panel de actividad (asistencia, pagos, membresías) con alertas por clases faltadas. Progreso de cinturón por asistencias y lista de aptos para examen. [Capterra](https://www.capterra.com/p/131168/Kicksite/) · [Soporte](https://support.kicksite.net/dashboard)                                                                                                                                                                                                                |
| **Spark Membership** | Historial de cinturón por disciplina en la ficha. Facturación, ingresos y crecimiento en una sola vista. [Producto](https://sparkmembership.com/mma-software/)                                                                                                                                                                                                                                                                                                                    |
| **Glofox**           | Kiosko con las clases y plazas libres, y check-in por QR. Para impagos, enlace de pago que se comparte desde la ficha. [Check-in](https://www.glofox.com/gym-check-in-software-lp) · [Impagos](https://www.glofox.com/blog/payment-links-recover-overdue-funds/)                                                                                                                                                                                                                  |
| **Zen Planner**      | Asistencia, cinturones e informes. Sus páginas públicas no detallan la interfaz. [Promoción por asistencia](https://zenplanner.com/?p=31985) · [Check-in](https://zenplanner.com/?p=13523)                                                                                                                                                                                                                                                                                        |

Patrón común: **la asistencia es la métrica central y alimenta las promociones**. Los pagos se
presentan por estado (vencido > pendiente > al día) con una acción directa.

## 5. Principios que aplicamos

1. **Móvil primero, pensado para el tatami.** La primera pantalla del profesor destaca la clase
   en curso (o la siguiente) con una sola acción: «Pasar lista». En el pase de lista, cada fila
   mide 72 px o más, se marca con un toque, el contador «presentes / total» va fijo arriba y la
   confirmación es animada (respeta `prefers-reduced-motion`).
2. **Panel con 4 cifras accionables:** alumnos activos, asistencias de la semana con su variación,
   pagos por cobrar y próximas promociones. Cada una enlaza a la lista que hay detrás (por
   ejemplo, `/payments?filter=overdue`).
3. **Cifras al estilo Refactoring UI:** número grande en la fuente condensada, etiqueta pequeña y
   en gris, contexto integrado («+8 vs. semana anterior»).
4. **El estado nunca se comunica solo con color:** las píldoras combinan color, icono y palabra
   (sustituyen a los puntos de color).
5. **Mostrar el estado solo cuando pide atención:** en la lista móvil de alumnos, «al día» no se
   muestra; solo pendiente, atrasado, inactivo o sin plan.
6. **Tablas en escritorio y listas en móvil:** en móvil, nombre primero, cinturón (anillo del
   avatar e insignia) y un dato secundario. En escritorio, encabezado fijo y columnas que no se
   parten en dos líneas.
7. **El cinturón se dibuja como el real:** color fijo en ambos temas, barra negra (roja en el
   cinturón negro) y los grados como rayas blancas. Contorno de 3:1 para que el blanco y el negro
   se vean en los dos temas.
8. **Pagos agrupados por estado,** con un encabezado por grupo, el importe a la vista y «Cobrar»
   al alcance del pulgar. Filtros con contador que se pueden enlazar por URL.
9. **Estados vacíos, de carga y de error útiles:** el vacío explica y ofrece la acción, la carga
   usa esqueletos con la forma real del contenido y el error dice qué falló y ofrece «Reintentar».
10. **Tokens semánticos y tema oscuro:** una sola fuente de verdad en CSS. La escala antigua
    (slate) se redirige a la paleta nueva, así que el tema oscuro llega también a las pantallas no
    rediseñadas.
11. **Identidad sobria y propia:** neutros cálidos «papel», tinta casi negra y un único acento, el
    rojo de la punta del cinturón negro. Los botones principales son de tinta, de modo que el rojo
    no compite con «atrasado». Archivo (variable, con eje de anchura) da la cara condensada tipo
    marcador. Nada de Inter ni de degradados.
12. **Accesibilidad verificada:** todos los pares de texto superan 4,5:1 en los dos temas (tabla
    en [sistema-visual.md](sistema-visual.md)), el foco es visible en toda la app y los controles
    miden 44 px como mínimo.
13. **Honestidad con los datos:** «Próximas promociones» es, por ahora, la lista de quienes más han
    entrenado en los últimos 30 días, y la interfaz lo dice. Los requisitos de grado quedan para otra
    iteración (no hay historial de cinturón en el modelo).
