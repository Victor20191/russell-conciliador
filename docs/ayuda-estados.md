# Ayuda: estados visibles por usuario

En `/reportes`, **Estados visibles** permite elegir qué estados se ocultan habitualmente en Tabla y Kanban. Sin una preferencia previa se ocultan **Resuelto** y **Cerrado**.

1. Abrir **Estados** junto a los filtros. El control muestra cuántos estados están visibles (p. ej., **5/7**). Sus siete opciones aparecen en un desplegable: **Abierto**, **Reabierto**, **En evaluación**, **En proceso**, **Validación del usuario**, **Resuelto** y **Cerrado**. Quien ya guardó su selección ve los estados que no ocultó, así que **Reabierto** y **Validación del usuario** le aparecen visibles.
2. Marcar un estado lo muestra; desmarcarlo lo oculta. Cada cambio se guarda automáticamente para el usuario autenticado, también en otros dispositivos.
3. Usar **Mostrar todos temporalmente** para consultar todos sin modificar la preferencia guardada.
4. Pulsar **Volver a mi vista** para recuperar la selección guardada. Si se cambia una casilla durante la consulta temporal, esa selección pasa a ser la nueva preferencia habitual.

El desplegable permanece cerrado al entrar y se cierra al pulsar fuera, usar Escape o salir con Tab. Las opciones usan los mismos colores del Kanban.

Mientras se guarda, las casillas quedan deshabilitadas para evitar escrituras simultáneas. Si falla, se restaura la vista anterior y se muestra un aviso. La preferencia se carga desde la base de datos al abrir o recargar Ayuda. También se permite ocultar todos los estados o no ocultar ninguno.

Los tickets conservan su estado, permisos e historial. El selector **Mover a** mantiene todos los destinos. Para arrastrar hacia una columna oculta, usar primero **Mostrar todos**. Si falla la conexión al mover una tarjeta, vuelve a su estado anterior.

## Implementación y alcance

- `preferencias_soporte_usuario`: una fila por `usuario_id`; `estados_ocultos` contiene estados válidos. La ausencia de fila y un arreglo vacío tienen significados distintos.
- La acción `guardarEstadosOcultosTickets` exige `soporte:ver`, obtiene el usuario de la sesión y no acepta un identificador de usuario del cliente.
- El filtro por estado convive con búsqueda y origen del reportante, que siguen siendo temporales. El aviso de estados ocultos y la salida **Mostrar todos** permanecen visibles.
- Kanban recibe los tickets coincidentes antes del filtro de estado y oculta solo las columnas elegidas: cambiar la consulta temporal no reinicia una operación optimista pendiente.
- Se conserva el alcance actual del listado: hasta 200 tickets internos recientes. Esta configuración no amplía ese histórico ni cambia los permisos de la bandeja de Xentria.
- Migración aditiva: `20260915210000_preferencias_soporte_usuario`; debe aplicarse antes de desplegar el código que consulta la preferencia.

## Validación del usuario y Reabierto

Cuando Xentria entrega la solución pasa la novedad a **Validación del usuario** (`validacion_usuario`). Ese paso exige la respuesta oficial si la novedad aún no la tiene y deja un aviso en la campana de quien la reportó (`entidad_tipo = "soporte"`; solo lo lee el creador del ticket con `soporte:ver`).

- Quien la reportó responde desde el detalle (modal de `/reportes` o `/reportes/[id]`) con `responderValidacionTicket`: **Sí, funciona** → **Resuelto** (comentario opcional); **No, sigue fallando** → **Reabierto** (`reabierto`, comentario obligatorio). El comentario entra al hilo de su lado y el hito queda a su nombre.
- Xentria puede pasarla a **Resuelto** en nombre de quien la reportó; si no escribe nada, el hilo dice «Confirmado por Xentria…».
- Una novedad pública (sin creador) no puede ir a **Validación del usuario**.
- A los 7 días (`DIAS_VALIDACION_USUARIO`, contados desde el último paso a validación) pasa sola a **Resuelto** con una nota de la plataforma en el hilo. Lo aplica `resolverValidacionesVencidas` (`src/lib/soporte-validacion-servidor.ts`), que llaman el cron de `/api/tareas/notificaciones` y la carga de `/reportes` y `/config/soporte`.
- **Reabierto** cuenta como pendiente de Xentria («En gestión»); **Validación del usuario** no.
- En el reporte para gerencia, entrar a **Validación del usuario** desde un estado sin solución es una atención; confirmarla después no lo es. Las reaperturas del período se cuentan aparte.
- La BD limita los estados con restricciones `CHECK` en `tickets_soporte`: la migración `20261209140000_ticket_estados_validacion_reabierto` agrega los dos nuevos y exige respuesta oficial (`solucion` y `resuelto_en`) en **Validación del usuario** igual que en **Resuelto**. Debe aplicarse (`npm run db:migrate`) antes de desplegar el código.
