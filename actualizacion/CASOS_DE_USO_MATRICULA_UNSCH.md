# Especificación general de casos de uso del Sistema de Matrícula UNSCH

Sistema de Matrícula de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH)

Especificación para el informe y el proyecto en Antigravity. Conservamos el monolito modular y la numeración del informe. Los cambios de apertura en bloque y ampliación manual se deben verificar en el repositorio y en el ambiente de pruebas.


## 2.5. Catálogo general

Se incluyen los quince casos del informe, con su alcance. Las metas de tiempo y frecuencia quedan sujetas a medición. El pago remoto se verifica con Izipay Sandbox. La rectificación forma parte de una fase posterior.

| ID | Caso y actor | Precondición → resultado esperado | Requisitos |
| --- | --- | --- | --- |
| CU-01 | Iniciar y cerrar sesión institucional de prueba · Estudiante y Admin OTI | Cuenta activa en usuarios → JWT con rol y sesión revocable. | RF-01 |
| CU-02 | Consultar oferta · Estudiante | Sesión → ficha y estado del turno. Con apertura habilitada, oferta filtrada por malla, paridad o cohorte. | RF-02, RF-04, RF-16, RF-22 |
| CU-03 | Pagar y verificar con Izipay · Estudiante, Admin OTI e Izipay | Sesión y orden → resultado verificado y habilitación si se aprueba. | RF-11, RF-12 |
| CU-04 | Seleccionar secciones y validar · Estudiante | Oferta habilitada → cursos seleccionados, horario, créditos y motivos de bloqueo. | RF-04 a RF-07 |
| CU-05 | Confirmar matrícula · Estudiante | Turno abierto y selección válida → confirmación única o rechazo controlado. Recuperación de éxitos previos por clave. | RF-05 a RF-11 |
| CU-06 | Visualizar e imprimir constancia · Estudiante | Matrícula confirmada → ficha de demostración con código e impresión PDF. | RF-14 |
| CU-07 | Gestionar periodos, oferta, vacantes y auditoría · Admin OTI | OTI autorizado → habilita en bloque la oferta y cupos de las series seleccionadas según cronograma. | RF-03, RF-04, RF-13, RF-15, RF-16 |
| CU-08 | Gestionar secciones y capacidad · Administrador | OTI autorizado → prepara grupos A y B o amplía manualmente la capacidad de una sección llena. | RF-13, RF-15, RNF-02, RNF-05 |
| CU-09 | Consultar ocupación y auditoría · Administrador | Sesión de ADMIN → ocupación por sección y eventos paginados. | RF-15 |
| CU-10 | Consultar turno · Estudiante | Sesión → ficha del alumno, estado del turno y fechas asignadas. Oferta vacía fuera de la ventana. | RF-16, RF-22 |
| CU-11 | Consultar estado · Estudiante | Sesión y periodo → estado persistido y constancia si está confirmada. | RF-17 |
| CU-12 | Guardar o recuperar borrador · Estudiante | Selección iniciada → borrador recuperable, sujeto a revalidación. | RF-18 |
| CU-13 | Revisar secciones alternativas · Estudiante | Sección agotada → alternativas del mismo curso compatibles con la selección. | RF-19 |
| CU-14 | Gestionar política académica · Administrador | Regla por periodo y condición → política identificada por versión. | RF-20 |
| CU-15 | Rectificar matrícula · Administrador | Matrícula y ventana autorizada → cambio íntegro o reversión completa. | RF-21 |

## Especificación detallada

### CU-01. Iniciar y cerrar sesión institucional de prueba

La cuenta activa puede identificarse por usuario o por código estudiantil de ocho dígitos. Identidad conserva los ceros y presenta las incidencias de afiliación al titular.

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El usuario abre una sesión para acceder al panel de su rol. Puede cerrar la sesión actual al terminar. |
| Actores | Principal: estudiante o administrador académico. Interno: Identidad. |
| Precondiciones | El usuario dispone de una cuenta ficticia activa y accede al sitio por HTTPS. Para cerrar sesión debe tener una sesión vigente. |
| Postcondiciones | El inicio crea una sesión revocable para el rol de la cuenta. El cierre revoca la sesión actual y elimina su cookie. Un rechazo no crea una sesión. |
| Rendimiento | Pasos 2–3 y 4: p95 ≤ 2 s por operación en pruebas remotas, como meta de evaluación. |
| Frecuencia | 1 inicio y 1 cierre por sesión de uso; pueden repetirse por vencimiento. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-01, RNF-04. Probar revocación con una solicitud posterior que reutilice la cookie anterior. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Abre la página de ingreso. | Presenta el formulario de autenticación. |
| 2 | Envía identificador y contraseña. | Consulta la cuenta activa en usuarios. Verifica la contraseña contra el hash PBKDF2 y devuelve un mensaje de error genérico si falla. |
| 3 | Continúa hacia el sistema. | Emite el JWT firmado con rol, lo entrega en una cookie protegida y registra una sesión revocable por identificador. |
| 4 | Elige Cerrar sesión. | Revoca la sesión, elimina la cookie y redirige al ingreso. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.A | Abre el panel con una sesión vigente. | Recupera la identidad del servidor y muestra solo las funciones de su rol. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | Envía credenciales incorrectas o de una cuenta inactiva. | Rechaza el inicio con 401 y conserva el formulario. |
| 3.E | Usa una sesión caducada o intenta abrir una ruta de otro rol. | Devuelve 401 por sesión inválida o 403 por falta de permiso. No entrega datos protegidos. |

### CU-02. Consultar oferta académica

Académico obtiene la malla, serie y ciclo del periodo. Aplica la publicación, la paridad y el Kardex definitivo. Una incidencia del perfil mantiene visible la ficha y deja la oferta vacía.

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante revisa la oferta de un periodo y sus secciones para preparar la matrícula. |
| Actores | Principal: estudiante. Interno: Académico. |
| Precondiciones | Sesión vigente, plan y periodo consultable. 2027-I es un ejemplo configurable. La oferta pública, si se habilita, contiene solo datos generales. |
| Postcondiciones | El titular ve secciones, horarios, cupos informativos y el estado de sus prerrequisitos. La consulta deja intactos los cupos y la selección. |
| Rendimiento | Paso 2: p95 ≤ 500 ms cuando la lectura pública tiene acierto de caché, según RNF-01. |
| Frecuencia | 2–6 consultas por estudiante durante una sesión de matrícula, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-02, RF-04, RF-16, RF-22, RNF-01 y RNF-05. Verificar apertura, paridad, bloque de ingresantes y oferta vacía fuera del turno. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Abre la oferta y selecciona el periodo. | Carga la ficha del titular y comprueba el bloque OTI y el turno. Si falta la publicación del bloque o la ventana vigente, la zona de cursos queda vacía. |
| 2 | Filtra por escuela, plan o curso. | Lista los cursos publicados para su malla y paridad. Para el ingresante muestra los obligatorios de primer ciclo de su plan. En series superiores incluye hasta dos electivos configurados por serie y malla. |
| 3 | Abre una sección. | Muestra los grupos publicados A y B, docentes, aulas, horarios y cupos por sección. Indica el código y motivo si el Kardex muestra un prerrequisito pendiente. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | Quita todos los filtros o el periodo carece de oferta. | Muestra la oferta general o un estado vacío con el periodo seleccionado. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | Solicita un periodo inválido. | Devuelve un error de validación y conserva los periodos disponibles. |
| 3.E | La consulta falla temporalmente. | Indica que no pudo actualizar la vista. Una falla de lectura no se interpreta como agotamiento. |

### CU-03. Pagar con Izipay y verificar la habilitación

| Campo | Especificación |
| --- | --- |
| Alcance | Base · integración requerida |
| Descripción | El estudiante paga una orden de prueba con Izipay Checkout y obtiene la habilitación solo cuando el Worker valida el resultado y lo persiste. |
| Actores | Principal: estudiante. Secundario: administrador OTI para consultar o solicitar conciliación. Externo: Izipay Sandbox. Interno: Pagos. |
| Precondiciones | Sesión vigente, periodo activo y selección validada. El entorno remoto tiene comercio Sandbox, secretos y SDK de prueba configurados. El monto y la moneda salen de la configuración del servidor. |
| Postcondiciones | Si el resultado autenticado coincide con la orden, Pagos guarda APROBADO, RECHAZADO o PENDIENTE según corresponda. Solo APROBADO habilita CU-05. Ningún paso reserva vacantes ni confirma una matrícula. |
| Rendimiento | Pasos 1, 4 y 5: p95 ≤ 2 s para el trabajo propio del Worker y D1, meta de evaluación. Medir aparte la latencia de Izipay. |
| Frecuencia | 1 orden aplicable por estudiante y periodo. Solo se permiten nuevos intentos tras resolver el anterior. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-11, RF-12 y RNF-04. El simulador se usa en pruebas locales. En pruebas remotas se usa Izipay Sandbox. El rol ADMIN permite consultar y conciliar; la aprobación exige un resultado autenticado del proveedor. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 0 | Selecciona cursos y pulsa Ir a pagar. | Muestra la esquela de primera profesión y guarda el borrador sin reservar vacantes. El servidor calcula el total con las tarifas de la UNSCH, el perfil y las actas definitivas. |
| 1 | Elige Pagar con Izipay. | Revalida identidad y periodo. Crea o recupera la orden activa del estudiante y periodo, con referencia única, monto y moneda fijados en el servidor. Una aprobación previa se reutiliza. |
| 2 | Abre el formulario del proveedor. | El Worker solicita el token de sesión a Izipay desde el backend y entrega a React solo el token y los parámetros autorizados del checkout Sandbox. |
| 3 | Ingresa datos de prueba y confirma en el checkout de Izipay. | El SDK procesa la prueba. React muestra que el resultado está por verificar y remite al Worker los campos firmados previstos por el proveedor. |
| 4 | Espera la verificación del resultado. | Pagos verifica la firma del payload original en el backend, interpreta los campos autenticados y coteja orden, comercio, identificador de transacción, monto, moneda y ambiente con la orden guardada. |
| 5 | Consulta el estado de su orden. | El Worker actualiza D1 una sola vez por resultado y responde desde el estado persistido. Si está APROBADO habilita continuar a CU-05. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.A | Reabre una orden pendiente o ya aprobada. | Recupera la orden aplicable. Mientras el resultado previo sea incierto, indica consultar el estado y evita iniciar otro intento de cobro. |
| 3.A | Cierra el checkout o pierde la conexión tras enviarlo. | Mantiene el resultado pendiente. Si se habilitó IPN para el comercio, recibe la notificación autenticada; también admite el mecanismo de consulta autorizado para conciliar resultados. |
| 5.A | Vuelve a consultar o llega un aviso duplicado. | Devuelve el estado persistido. Un evento repetido no crea una orden ni modifica una aprobación ya aplicada. |
| 5.B | El administrador OTI solicita verificar una orden pendiente. | Valida el rol y la referencia de la orden. Consulta a Izipay si el servicio está habilitado. Audita y persiste únicamente un resultado comprobado para esa orden. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | El Sandbox no entrega el token o excede el tiempo de espera. | Conserva la orden para reintento controlado y muestra indisponibilidad. No habilita matrícula. |
| 4.E | Llega una firma inválida o una orden, importe o moneda distinta. | Rechaza esa actualización, conserva el estado anterior y registra una incidencia sin datos de tarjeta. |
| 4.F | Izipay devuelve 021, COMMUNICATION_ERROR o un desenlace indeterminado. | Mantiene PENDIENTE y solicita verificación posterior. Distingue el error de comunicación de un rechazo de pago confirmado. |
| 5.E | Izipay confirma un rechazo de la orden. | Registra RECHAZADO, informa el resultado y permite un nuevo intento solo cuando el anterior haya quedado resuelto. |

### CU-04. Seleccionar secciones y validar la matrícula

El servidor revalida el mismo alcance de la oferta y muestra el código de cada prerrequisito pendiente según las actas definitivas anteriores del plan.

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante arma su selección en el espacio de trabajo y revisa su horario, los tipos de sesión, los créditos y los motivos que impiden avanzar. |
| Actores | Principal: estudiante. Internos: Académico y Matrícula. |
| Precondiciones | Sesión vigente, plan asignado y oferta cargada. El backend proporciona el Kardex y el límite de créditos aplicable al titular. |
| Postcondiciones | La selección queda lista para la habilitación económica o vuelve a edición con motivos de bloqueo. La validación no consume cupos. |
| Rendimiento | Paso 3: p95 ≤ 1 s en pruebas remotas con datos de demostración, meta de evaluación. |
| Frecuencia | 1–5 validaciones por estudiante y periodo, según correcciones. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-04 a RF-07, RF-16, RNF-08 y HU-01 a HU-03. Probar resumen, horario, 22/23 para el tope general y 26/27 para invictos acreditados. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Abre Selección para el periodo. | Carga los cursos del plan e identifica los aprobados y los bloqueados. Para cada prerrequisito pendiente muestra el código y el motivo. |
| 2 | Agrega o retira secciones. | Agrega o retira la sección en Cursos seleccionados y en la grilla. Muestra código, sección, horario y créditos. Recalcula el total y advierte cruces o exceso de créditos. |
| 3 | Elige Validar selección. | El Worker usa las reglas de @unsch/shared y revalida plan, periodo, Kardex, prerrequisitos, duplicados, horarios y tope de créditos con los datos vigentes. |
| 4 | Continúa con la selección válida. | Muestra el resumen de los cursos seleccionados para revisión. Continúa a CU-03 si falta aprobar la orden o a CU-05 si la orden ya está aprobada y el turno sigue abierto. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.A | Corrige un cruce o un exceso de créditos. | Devuelve la regla, cursos y secciones afectados; mantiene los demás cursos y permite volver a validar. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | La cuenta carece de plan habilitado. | Explica el bloqueo y evita iniciar la selección. |
| 3.E | Una sección ya no pertenece a la oferta válida. | Señala la sección, conserva las demás selecciones y exige elegir o validar de nuevo. |

### CU-05. Confirmar matrícula

Matrícula recupera primero los resultados de idempotencia aplicables. Para intentos nuevos vuelve a comprobar la progresión, afiliación y el Kardex vigente antes de asignar cupos.

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante registra de forma atómica la selección vigente y obtiene una matrícula única con cupos asignados. |
| Actores | Principal: estudiante. Internos: Identidad, Académico, Matrícula, Vacantes, Pagos y Auditoría. |
| Precondiciones | Sesión vigente, una o más secciones válidas, orden aplicable APROBADO, bloque OTI publicado y turno abierto para una matrícula nueva. El reintento idempotente puede recuperar un éxito previo. |
| Postcondiciones | El éxito deja cabecera, detalles, cupos, resultado de idempotencia y auditoría de éxito en una sola transacción. Un rechazo deja intactos matrícula y cupos. |
| Rendimiento | Paso 3: p95 ≤ 2 s en confirmaciones exitosas bajo el perfil RNF-01. |
| Frecuencia | 1 confirmación exitosa por estudiante y periodo, más reintentos eventuales. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-03, RF-05 a RF-11 y RF-15. Probar última vacante, doble confirmación, idempotencia y reversión completa. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Revisa el resumen y selecciona Confirmar. | Recibe POST /api/enrollments/confirm con periodo, secciones e idempotencyKey. Obtiene el titular desde la sesión. |
| 2 | Envía el intento. | Busca primero el resultado previo por clave. Para un intento nuevo verifica bloque publicado, turno, plan, secciones ofertadas, prerrequisitos, créditos, pago, cruces y vacantes vigentes. |
| 3 | Espera el resultado de la operación. | D1 ejecuta batch() para cabecera, detalles, consumo de cupos, idempotencia y auditoría de éxito. Una escritura obligatoria fallida revierte el lote completo. |
| 4 | Abre el resultado de confirmación. | La API devuelve 201 con identificador de matrícula y habilita CU-06. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | Reenvía la misma clave y selección, incluso tras el cierre. | Devuelve 200 con la matrícula registrada. No consume otro cupo. |
| 3.A | Pierde la respuesta después del envío. | Reintenta con la misma clave y selección o consulta CU-11 si está habilitado. Un cambio de selección usa una clave nueva. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | La orden está pendiente, rechazada o pertenece a otro periodo. | Devuelve un rechazo de negocio. Para orden pendiente se usa 422 PAGO_PENDIENTE. |
| 3.E | Otra matrícula toma la última vacante o falla una escritura obligatoria. | Revierte todo el lote. Informa 409 VACANTES_AGOTADAS si esa causa se conoce; un fallo técnico se comunica con correlación. |
| 3.F | Envía la misma clave con otra selección o repite la matrícula con otra clave. | Representa el conflicto con 409 y conserva la matrícula original, si existe. |

### CU-06. Visualizar e imprimir constancia

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante recupera la constancia de demostración asociada a su matrícula confirmada. |
| Actores | Principal: estudiante. Internos: Constancias y Matrícula. R2 participa si el binding está habilitado. |
| Precondiciones | Sesión vigente y matrícula confirmada perteneciente al usuario. |
| Postcondiciones | Se obtiene la misma constancia del periodo y la versión aplicable. La descarga no consume cupos ni repite la confirmación. |
| Rendimiento | Paso 2: p95 ≤ 2 s, meta de evaluación. Medir generación del archivo por separado. |
| Frecuencia | 1–3 consultas o descargas por estudiante que confirma en el periodo. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-14, RNF-04. Comparar dos descargas y verificar acceso con una segunda cuenta. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Confirma su matrícula o selecciona Ver constancia. | La confirmación inicia una descarga de la ficha en PDF. GET /api/enrollments/my-receipt comprueba sesión, titularidad y matrícula confirmada. |
| 2 | Revisa la ficha de matrícula. | Presenta el código de verificación estable, cursos, secciones, horarios y créditos según los datos confirmados. Identifica la ficha como constancia de demostración. |
| 3 | Elige Descargar ficha de matrícula (PDF) o Imprimir. | GET /api/enrollments/ficha.pdf entrega el PDF del titular con la versión confirmada. Imprimir abre el diálogo del navegador. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.A | Solicita el archivo nuevamente o el objeto de R2 no existe. | Conserva el código y versión. Regenera desde los datos confirmados si se habilitó la generación. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | Solicita una matrícula de otra cuenta o una aún no confirmada. | Deniega el acceso o informa que no hay constancia, sin revelar datos de otro titular. |
| 3.E | El almacenamiento o la generación temporalmente falla. | Mantiene la matrícula confirmada y permite reintentar la obtención del archivo. |

### CU-07. Gestionar periodos, oferta, vacantes y auditoría

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador OTI publica conjuntamente la oferta y los cupos de las series seleccionadas de una escuela y periodo para habilitar la matrícula de acuerdo con el cronograma. |
| Actores | Principal: administrador OTI autorizado con rol ADMIN. Internos: Identidad, Académico, Vacantes y Auditoría. |
| Precondiciones | Sesión ADMIN vigente con permiso sobre el ámbito. Existen escuela, periodo, mallas y datos del cronograma. La preparación de secciones y cupos se gestiona en CU-08. |
| Postcondiciones | El bloque queda publicado como unidad y se registra la auditoría. Los alumnos lo ven al iniciar su turno. Si falla la escritura, todo el bloque conserva su estado anterior. |
| Rendimiento | Una apertura por bloque programado y los cierres correspondientes, estimación inicial. |
| Frecuencia | 1 creación, 1 activación y 1 cierre por periodo, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-03, RF-04, RF-13, RF-15 y RF-16. CA-11 a CA-14 y CA-17. CU-08 prepara y amplía cupos, CU-09 consulta auditoría y CU-03 concilia pagos. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Selecciona escuela, periodo y una o todas las series configuradas. | Carga el cronograma y un resumen del alcance, con los cursos, grupos, horarios y cupos por serie. |
| 2 | Revisa el resumen y elige Habilitar matrícula una sola vez. | Valida autorización, fechas, los obligatorios de primer ciclo de la malla del ingresante, hasta dos electivos por serie superior y grupos A/B con cupos. Publica el bloque y su auditoría en una transacción. |
| 3 | Elige Cerrar al terminar el periodo. | Persiste el cierre para intentos nuevos y registra actor, fecha y estados. Conserva las matrículas confirmadas. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.A | Desde el panel, gestiona la oferta, revisa auditoría o consulta un pago. | Deriva la edición a CU-08, la consulta de ocupación a CU-09 y la verificación de una orden a CU-03. Cada operación valida rol y alcance. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | Faltan datos, cambia el bloque durante la revisión, falla una escritura o el actor carece de permiso. | Informa la causa o devuelve 403 si falta permiso. Pide recargar ante una edición concurrente. Conserva íntegro el estado anterior y evita una publicación parcial. |
| 2.E | Intenta una transición inválida o la sesión carece de rol. | Devuelve el conflicto o 403. Conserva el estado registrado. |

### CU-08. Gestionar secciones, horarios y capacidad

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador OTI prepara secciones, horarios y capacidades iniciales, y amplía manualmente el cupo de una sección cuando se llena. |
| Actores | Principal: administrador académico. Internos: Académico, Vacantes y Auditoría. |
| Precondiciones | Sesión ADMIN con permiso sobre el ámbito. Para preparar existen periodo, curso y datos académicos. Para ampliar existe una sección publicada y su capacidad vigente puede consultarse. |
| Postcondiciones | Se guarda el cambio autorizado con auditoría. Una ampliación afecta únicamente la capacidad de la sección elegida, conserva ocupación y matrículas, y actualiza el disponible. |
| Rendimiento | Paso 3: p95 ≤ 2 s, meta de evaluación. Catálogo público: frescura objetivo ≤ 60 s según RNF-05. |
| Frecuencia | 1–3 cambios por sección durante la preparación del periodo, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-13, RF-15, RNF-02 y RNF-05. CA-14 a CA-17. Verificar que ampliar A conserve la capacidad de B y las matrículas existentes. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Selecciona periodo, curso y sección. Si está llena elige Ampliar cupos. | Muestra grupo, capacidad, ocupación y disponibilidad. Presenta la capacidad actual y permite ingresar el incremento. |
| 2 | Ingresa cupos adicionales y el motivo del ajuste. | Valida un entero positivo y muestra la capacidad resultante. Durante la preparación propone grupos A y B sin duplicarlos y permite configurar sus horarios y capacidades. |
| 3 | Confirma la nueva capacidad de la sección seleccionada. | Verifica dentro de la escritura que la capacidad revisada siga vigente y que el nuevo total admita la ocupación. Guarda el cambio y la auditoría de éxito en una transacción. |
| 4 | Consulta la oferta actualizada. | Muestra el cupo disponible calculado con los datos vigentes. Tras guardar, invalida la caché pública afectada, cuando corresponda. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | Prepara o edita un horario, un aula o la capacidad inicial de A y B. | Valida referencias, unicidad, horarios y capacidad. El bloque queda en preparación hasta que OTI ejecute CU-07. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | Ingresa cupos inválidos, un grupo duplicado o un horario inválido. | Marca el dato inválido y conserva la configuración vigente. |
| 3.E | Otro administrador cambió la capacidad o una edición la dejaría bajo la ocupación. | Rechaza el ajuste, informa el valor vigente y solicita confirmación sobre los valores actualizados. |

### CU-09. Consultar ocupación y auditoría

| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador supervisa demanda, cupos y eventos para investigar cambios e incidencias. |
| Actores | Principal: administrador académico. Internos: Vacantes y Auditoría. |
| Precondiciones | Sesión ADMIN vigente y periodo existente. Pueden existir secciones o eventos registrados. |
| Postcondiciones | Se devuelve una consulta paginada de ocupación y eventos. El reporte no modifica datos. |
| Rendimiento | Pasos 1–3: p95 ≤ 2 s por consulta paginada, meta de evaluación. |
| Frecuencia | 2–10 consultas por administrador y jornada de matrícula, estimación inicial. |
| Importancia | Importante |
| Urgencia | Inmediata |
| Comentarios | RF-15, RNF-07 y RNF-10. Verificar consistencia de cupos con los detalles confirmados. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Selecciona periodo y abre Ocupación. | Presenta capacidad, ocupación y cupos disponibles por sección. |
| 2 | Filtra auditoría por sección, fecha o identificador de correlación. | Devuelve eventos autorizados con actor, acción, resultado y marca de tiempo. |
| 3 | Solicita la página siguiente. | Usa el cursor del listado y conserva los filtros activos. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | El filtro no tiene coincidencias. | Muestra un estado vacío y permite cambiar el filtro. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | Una cuenta de estudiante intenta acceder al reporte. | Responde 403 sin entregar datos de administración. |
| 3.E | Usa un cursor inválido o de otra consulta. | Rechaza el cursor y permite reiniciar el listado. |

### CU-10. Consultar turno de matrícula

El grupo se obtiene de la condición académica del periodo y de la cohorte de ingreso registrada. El turno habilitado y la publicación de la serie permiten consultar la oferta.

| Campo | Especificación |
| --- | --- |
| Alcance | Requerido en el nuevo flujo. Pendiente de verificación. |
| Descripción | El estudiante identifica cuándo empieza y termina su ventana de confirmación y qué acción tiene disponible. |
| Actores | Principal: estudiante. Interno: Académico. |
| Precondiciones | Sesión vigente. El sistema admite consultar la ficha antes de la habilitación o sin turno asignado. |
| Postcondiciones | El panel indica la ventana o explica su ausencia. La consulta no cambia turno ni cupos. |
| Rendimiento | Paso 2: p95 ≤ 1 s en prueba, meta de evaluación. |
| Frecuencia | 1–3 consultas por estudiante antes o durante su turno, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-16 y RF-22. Verificar ficha visible, ausencia de oferta antes de la apertura y límites inclusivo al inicio y exclusivo al cierre. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Abre el panel del periodo. | Obtiene la ficha académica del titular y comprueba si existe un turno asignado para el periodo. |
| 2 | Consulta su turno. | Muestra ficha, inicio y cierre en hora peruana. Si el bloque sigue cerrado, la ventana no está vigente o no hay turno asignado, la oferta queda vacía. |
| 3 | Intenta avanzar a confirmación dentro del turno. | Permite continuar si las condiciones se cumplen; CU-05 vuelve a validar la ventana al escribir. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | Consulta antes de la apertura o al finalizar el turno. | Informa la hora aplicable y bloquea el inicio de una confirmación nueva fuera de la ventana. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | El estudiante no tiene grupo o ventana asignada. | Explica que no hay turno y evita confirmar hasta que se regularice la configuración. |
| 3.E | La ventana termina antes de persistir el intento. | Rechaza la nueva confirmación. Conserva disponibles los resultados de éxitos previos. |

### CU-11. Consultar estado de matrícula

| Campo | Especificación |
| --- | --- |
| Alcance | Ampliación |
| Descripción | El estudiante verifica si su matrícula se confirmó y recupera el acceso a la constancia después de una interrupción. |
| Actores | Principal: estudiante. Internos: Matrícula y Constancias. |
| Precondiciones | Sesión vigente. Existe un periodo consultable, incluso si ya cerró. |
| Postcondiciones | La vista refleja el estado persistido del titular. Si existe confirmación, permite acceder a la misma constancia. |
| Rendimiento | Paso 2: p95 ≤ 1 s en prueba, meta de evaluación. |
| Frecuencia | 1–3 consultas por estudiante que revisa o recupera su resultado, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-17, RF-10 y RF-14. Simular la pérdida de respuesta tras persistir la confirmación. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Abre Estado de matrícula y elige su periodo. | Consulta el estado del titular directamente en los datos transaccionales. |
| 2 | Revisa el resultado. | Muestra CONFIRMADA con identificador o indica que no figura una confirmación en ese periodo. |
| 3 | Abre la constancia si está confirmada. | Conduce a CU-06 sin repetir la confirmación. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | La respuesta del envío anterior se perdió. | Contempla recuperar el resultado por la misma clave en CU-05. La consulta sigue disponible tras el cierre. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | El servicio de consulta no responde. | Muestra estado temporal por verificar y permite reintentar; no interpreta la falla como ausencia de matrícula. |
| 2.E | Intenta consultar el estado de otra cuenta. | Deniega el acceso sin revelar el resultado del otro titular. |

### CU-12. Guardar y recuperar borrador

| Campo | Especificación |
| --- | --- |
| Alcance | Ampliación |
| Descripción | El estudiante conserva la selección del periodo para retomarla en otra sesión. |
| Actores | Principal: estudiante. Interno: Matrícula. |
| Precondiciones | Sesión vigente y periodo que admite edición de selección. El estudiante tiene una selección iniciada. |
| Postcondiciones | El borrador se asocia al titular y al periodo. Guardarlo no reserva cupos ni autoriza el pago o la matrícula. |
| Rendimiento | Pasos 1 y 2: p95 ≤ 1 s en prueba, meta de evaluación. |
| Frecuencia | 1–5 guardados y hasta 2 recuperaciones por estudiante y periodo, estimación inicial. |
| Importancia | Importante |
| Urgencia | Media, después de la base |
| Comentarios | RF-18. Probar reapertura tras modificar oferta y comprobar que los cupos se mantienen. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Selecciona cursos y pulsa Guardar borrador. | Valida las referencias básicas y guarda la selección con fecha y versión. |
| 2 | Vuelve a iniciar sesión y elige Retomar. | Carga el último borrador del mismo titular y periodo. |
| 3 | Revisa el borrador recuperado. | Señala secciones retiradas o agotadas y revalida al continuar a CU-04. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.A | Encuentra una sección agotada. | Conserva las demás elecciones y ofrece pasar a CU-13 si está habilitado. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | Otra sesión actualizó el mismo borrador. | Rechaza la actualización obsoleta y ofrece recargar la versión más reciente. |
| 2.E | El periodo cerró o el borrador dejó de estar disponible. | Indica la causa y evita usarlo en una nueva confirmación. |

### CU-13. Revisar secciones alternativas

| Campo | Especificación |
| --- | --- |
| Alcance | Ampliación |
| Descripción | El estudiante busca otra sección del mismo curso cuando su primera elección pierde la vacante. |
| Actores | Principal: estudiante. Internos: Académico, Vacantes y Matrícula. |
| Precondiciones | Sesión vigente, selección en edición y sección agotada detectada al validar o confirmar. |
| Postcondiciones | La selección conserva los demás cursos. Una alternativa elegida vuelve a validarse y utiliza una clave nueva si se confirma. |
| Rendimiento | Paso 2: p95 ≤ 2 s en prueba, meta de evaluación. |
| Frecuencia | 1–3 consultas por incidencia de cupo agotado, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-19. Probar que no se pierdan los otros cursos y que se excluyan secciones con cruces. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Pulsa Ver alternativas en el curso afectado. | Recupera secciones activas del mismo curso y periodo. |
| 2 | Revisa opciones compatibles disponibles. | Filtra según horarios de las demás selecciones y disponibilidad consultada. |
| 3 | Elige una alternativa. | Sustituye solo la sección afectada y vuelve a CU-04 para validar el conjunto. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | No hay alternativa compatible con cupo. | Informa el resultado y permite volver al catálogo o revisar la selección. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.E | La alternativa también se agota antes de la confirmación. | CU-05 rechaza el intento sin cambios de cupos y permite volver a consultar. |
| 2.E | La consulta de cupos falla. | Indica que la disponibilidad no pudo verificarse y permite reintentar. |

### CU-14. Gestionar política académica

| Campo | Especificación |
| --- | --- |
| Alcance | Ampliación |
| Descripción | El administrador establece los topes de créditos que aplican a una condición y periodo, con versión rastreable. |
| Actores | Principal: administrador académico. Internos: Académico, Matrícula y Auditoría. |
| Precondiciones | Sesión ADMIN vigente. Existe un periodo objetivo y una condición académica reconocida; si la regla se limita a un plan, este debe existir. |
| Postcondiciones | Se guarda una versión identificable. Una matrícula confirmada conserva la política que se le aplicó. |
| Rendimiento | Pasos 2–3: p95 ≤ 2 s por operación, meta de evaluación. |
| Frecuencia | 1–3 ajustes por periodo y condición, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-20 y RF-07. La precedencia entre regla general y por plan se definirá con la política aprobada. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Selecciona periodo, condición y plan si corresponde. | Muestra las versiones vigentes y el ámbito de cada regla. |
| 2 | Indica nuevo tope y fecha de aplicación. | Valida tope, plan, condición y vigencia. La ampliación a 26 aplica solo al alumno invicto acreditado para el periodo. |
| 3 | Confirma la publicación de la regla. | Guarda una versión nueva y un evento de auditoría. Validación y confirmación aplican la versión vigente. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 3.A | Configura el tope para un periodo futuro. | Conserva los topes vigentes y las matrículas confirmadas de otros periodos. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.E | El tope es inválido o la regla se solapa con una del mismo ámbito. | Muestra el conflicto y conserva la política anterior. |
| 3.E | Otro administrador publicó una versión mientras editaba. | Rechaza una edición obsoleta y solicita revisar las versiones actuales. |

### CU-15. Rectificar matrícula autorizada

| Campo | Especificación |
| --- | --- |
| Alcance | Fase posterior |
| Descripción | El administrador modifica una matrícula confirmada dentro de una ventana autorizada, con motivo y trazabilidad. |
| Actores | Principal: administrador académico autorizado. Interesado: estudiante titular. Internos: Matrícula, Vacantes, Constancias y Auditoría. |
| Precondiciones | Política institucional revisada, ventana de rectificación abierta, matrícula confirmada, motivo obligatorio y permisos vigentes. |
| Postcondiciones | El éxito deja nuevas secciones, cupos consistentes, una nueva versión de constancia y auditoría. Un rechazo conserva matrícula, cupos y constancia previos. |
| Rendimiento | Paso 3: p95 ≤ 2 s en un perfil de rectificación por definir, meta de evaluación. |
| Frecuencia | Solo en ventana aprobada. Volumen y límites pendientes de datos y validación institucional. |
| Importancia | Importante |
| Urgencia | Puede esperar, fase posterior |
| Comentarios | RF-21, RNF-02 y RNF-03. Probar cambio exitoso y reversión por pérdida de la última vacante. |

#### Secuencia normal

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1 | Localiza la matrícula y solicita rectificación. | Comprueba rol, titular de la matrícula y ventana aplicable. |
| 2 | Indica cambio de sección y motivo. | Recalcula elegibilidad, créditos, horarios y cupos del conjunto actualizado. |
| 3 | Confirma la rectificación. | Persiste los cambios, libera o asigna cupos y registra la nueva versión y el evento en una transacción. |
| 4 | Consulta el resultado. | Muestra el historial y habilita al titular la constancia de la versión confirmada. |

#### Alternativas

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 2.A | Corrige una selección que presenta cruce o exceso de créditos. | Conserva la matrícula publicada y devuelve observaciones antes de guardar. |

#### Excepciones

| Paso | Acción del actor | Reacción del sistema |
| --- | --- | --- |
| 1.E | La ventana está cerrada o la cuenta carece de permiso. | Deniega la operación y mantiene el expediente vigente. |
| 3.E | La nueva sección pierde su último cupo o cambió la versión de la matrícula. | Revierte la operación completa y solicita revisar el estado actual. |

## Historias de usuario prioritarias

| Historia | Necesidad del usuario | Criterio de aceptación verificable | Trazabilidad |
| --- | --- | --- | --- |
| HU-01 | Como estudiante regular, quiero identificar los prerrequisitos pendientes antes de elegir cursos. | Si mi Kardex muestra un prerrequisito pendiente, la oferta indica el código y el motivo de bloqueo. La validación y la confirmación rechazan la misma selección y devuelven el motivo. | CU-02, CU-04 · RF-05 |
| HU-02 | Como estudiante invicto acreditado, quiero que el sistema reconozca el tope aplicable a mi plan y periodo. | Con condición invicto acreditada y política vigente se muestra un tope de 26 créditos. Se acepta 26 y se rechaza 27 con 422 EXCESO_CREDITOS cuando las demás reglas se cumplen. Si la ampliación no aplica, rige el tope general de 22. | CU-04, CU-05, CU-14 · RF-07, RF-20 |
| HU-03 | Como estudiante, quiero distinguir teoría, laboratorio y taller y detectar cruces en mi grilla semanal. | Cada bloque muestra su tipo con color y texto. Dos bloques del mismo día de 08:00 a 10:00 y de 09:00 a 11:00 muestran el cruce y ambas secciones. Uno que empieza a las 10:00 puede seguir al que termina a esa hora. | CU-04 · RF-04, RF-06, RNF-08 |
| HU-04 | Como estudiante, quiero reintentar después de un corte sin duplicar la matrícula ni consumir parte de los cupos si falla mi selección. | Si se pierde la respuesta tras el commit, la misma clave y selección recuperan la matrícula con 200. Si una sección de un intento nuevo se agota, se devuelve 409 VACANTES_AGOTADAS y se revierte el lote completo, incluidos los cupos de las otras secciones. | CU-05 · RF-08 a RF-10, RNF-03 |
| HU-05 | Como administrador OTI, quiero ampliar cupos y que el cambio sea visible en la oferta pública. | Una ampliación válida se muestra en el panel al guardar. El sistema registra auditoría e invalida la caché afectada. La oferta pública se actualiza dentro de la meta de 60 s de RNF-05. Una reducción por debajo de la ocupación se rechaza. | CU-07 a CU-09 · RF-13, RF-15, RNF-05 |


## Documentos relacionados

- [REQUERIMIENTOS_MATRICULA_UNSCH.md](REQUERIMIENTOS_MATRICULA_UNSCH.md)
- [CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md](CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md)
- [REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md](REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md)
