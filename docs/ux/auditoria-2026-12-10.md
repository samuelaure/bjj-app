# Auditoría de las pantallas (2026-12-10)

PWA levantada en local con `seed-demo` (20 alumnos, 308 asistencias, 45 pagos) y capturada con
Playwright a 390 px y a 1440 px (`scripts/ux-captures.mjs`). Las capturas de antes y después están
en [capturas/](capturas/).

> Nota sobre las capturas de página completa: la barra inferior (móvil) y la lateral (escritorio)
> son `fixed`, así que en una captura de página entera aparecen a mitad de página o cortadas a la
> altura de la ventana. No es un fallo de la app.

## Problemas encontrados

### Global

- **Sin identidad visual:** slate de Tailwind por defecto y fuente del sistema. No se distingue
  de una plantilla.
- **Sin tema oscuro,** a pesar de que se usa de noche en el tatami.
- **Iconos repetidos en la navegación:** Resumen y Finanzas comparten icono, igual que Horario y
  Asistencia, y Buzón y Ajustes. La navegación no se escanea.
- **Cabecera móvil desbordada:** «Ver como alumno» y «Cerrar sesión» se parten en dos líneas a
  390 px y compiten con el nombre del gimnasio, que aparece truncado («Academia Dem…»).
- **El estado de pago se comunica solo con un punto de color** en las listas de alumnos y pagos.
  Falla WCAG 1.4.1: un profesor daltónico no distingue «pendiente» de «al día».
- **Errores sin contexto:** dicen qué falló, pero no ofrecen reintentar.
- **Estados de carga desiguales:** algunas pantallas no muestran nada mientras cargan.

### Asistencia (inicio del profesor)

- Todas las clases pesan igual: no se ve cuál está en curso ni cuál es la siguiente.
- «Buzón» y «Horario semanal» son enlaces subrayados de 14 px pegados al título, por debajo del
  tamaño táctil recomendado.
- El estado vacío es solo una línea de texto, sin una acción para salir de él.

### Pase de lista

- No hay indicador de progreso: «0 presentes» sin el total de la clase.
- El botón «Volver» es de texto y la cabecera fija ocupa más que la información que aporta.
- La lista no muestra quién es cada alumno más allá del nombre: ni avatar ni forma de leerla
  por cinturón.

### Alumnos

- **Desbordamiento horizontal a 390 px:** el selector de orden empuja la página hasta unos 458 px
  y la vista se puede arrastrar de lado.
- La fila móvil solo muestra el estado de pago con un punto de color.
- En escritorio, la tabla tiene encabezados en mayúsculas pesadas, una columna «Tipo» que repite
  información y el cinturón sin nombre.

### Ficha de alumno

- No hay jerarquía: el nombre, el estado, el cinturón y cuatro botones del mismo peso
  («Pausar», «Cambiar plan», «Dar de baja»…) están en una sola tarjeta. «Dar de baja» se ve igual
  que las acciones seguras.
- No hay contacto rápido (llamar o WhatsApp al alumno o al tutor), justo lo que se busca desde
  recepción.
- El próximo pago está escondido en una lista «etiqueta: valor».

### Pagos

- El resumen «2 atrasados · 2 pendientes · 15 al día · 0 inactivos» repite los filtros que hay
  debajo.
- Hay dos controles para lo mismo (un selector «Estado de pago» y unas pastillas), y el selector
  no ocupa todo el ancho.
- No se ve cuánto hay que cobrar a cada alumno.
- La lista mezcla todos los estados sin separadores.

### Panel (Resumen)

- Las cifras se apilan en tarjetas de ancho completo, también en escritorio (1440 px), con mucho
  espacio vacío.
- No hay asistencias de la semana con comparación ni promociones de cinturón.
- El gráfico de barras es de un solo color, sin destacar la semana actual.
- La media por clase se muestra como texto plano sin escala.

## Qué se corrigió en esta iteración

Lo detallan la descripción del PR y [investigacion-2026-12-10.md](investigacion-2026-12-10.md).
Están rediseñados el layout, el panel, las clases de hoy, el pase de lista, la lista y la ficha de
alumno, y pagos. Las demás pantallas heredan la identidad y el tema oscuro a través de los tokens.
