# Sistema de Matrícula UNSCH — Casos de uso y diagramas


Fuente: [Documento compartido de Matrícula UNSCH](https://docs.google.com/document/d/1LKoOy3Lav1crkBhYmL1bY0tvOjl1SCge5-SQhuA2TvI), secciones 2.5 a 2.7.


Las figuras 2.2 y 2.3 se representan en Mermaid para editar su flujo junto con la documentación.


## 2.5. Especificación de casos de uso


Las fichas detallan las acciones, respuestas y excepciones que se deben implementar y probar. El flujo del estudiante va de la oferta (CU-02) a la selección (CU-04), el pago o verificación de la orden (CU-03), la confirmación (CU-05) y la constancia (CU-06). Las metas de tiempo y frecuencia quedan pendientes de medición.


| ID | Caso y actor | Precondición → resultado esperado | Requisitos |
| --- | --- | --- | --- |
| CU-01 | Iniciar y cerrar sesión institucional de prueba · Estudiante y Admin OTI | Cuenta activa en usuarios → JWT con rol y sesión revocable. | RF-01 |
| CU-02 | Consultar oferta · Estudiante |Sesión → ficha y estado del turno. Con apertura habilitada, oferta filtrada por malla, paridad o cohorte. | RF-02, RF-04 |
| CU-03 | Pagar y verificar con Izipay · Estudiante, Admin OTI e Izipay | Sesión y orden → resultado verificado y habilitación si se aprueba. | RF-11, RF-12 |
| CU-04 | Seleccionar secciones y validar · Estudiante | Oferta habilitada → cursos seleccionados, horario, créditos y motivos de bloqueo. | RF-04 a RF-07 |
| CU-05 | Confirmar matrícula · Estudiante | Turno abierto y selección válida → confirmación única o rechazo controlado. Recuperación de éxitos previos por clave. | RF-05 a RF-11 |
| CU-06 | Visualizar e imprimir constancia · Estudiante | Matrícula confirmada → ficha de demostración con código e impresión PDF. | RF-14 |
| CU-07 | Gestionar periodos, oferta, vacantes y auditoría · Admin OTI | OTI autorizado → programa y habilita el turno por grupo o cohorte y gestiona la oferta. | RF-03, RF-12, RF-13, RF-15 |
| CU-08 | Gestionar secciones y capacidad · Administrador | Periodo en gestión → oferta o capacidad actualizada con auditoría. | RF-13, RF-15 |
| CU-09 | Consultar ocupación y auditoría · Administrador | Sesión de ADMIN → ocupación por sección y eventos paginados. | RF-15 |
| CU-10 | Consultar turno · Estudiante | Sesión → ficha del alumno, estado del turno y fechas asignadas. Oferta vacía fuera de la ventana.| RF-16 |
| CU-11 | Consultar estado · Estudiante | Sesión y periodo → estado persistido y constancia si está confirmada. | RF-17 |
| CU-12 | Guardar o recuperar borrador · Estudiante | Selección iniciada → borrador recuperable, sujeto a revalidación. | RF-18 |
| CU-13 | Revisar secciones alternativas · Estudiante | Sección agotada → alternativas del mismo curso compatibles con la selección. | RF-19 |
| CU-14 | Gestionar política académica · Administrador | Regla por periodo y condición → política identificada por versión. | RF-20 |
| CU-15 | Rectificar matrícula · Administrador | Matrícula y ventana autorizada → cambio íntegro o reversión completa. | RF-21 |


### CU-01. Iniciar y cerrar sesión institucional de prueba


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El usuario abre una sesión para acceder al panel de su rol. Puede cerrar la sesión actual al terminar. |
| Actores | Principal: estudiante o administrador académico. Interno: Identidad. |
| Precondiciones | El usuario dispone de una cuenta ficticia activa y accede al sitio por HTTPS. Para cerrar sesión debe tener una sesión vigente. |
| Postcondiciones | El inicio crea una sesión revocable para el rol de la cuenta. El cierre revoca la sesión actual y elimina su cookie. Un rechazo no crea una sesión. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre la página de ingreso. | Presenta el formulario de autenticación. |
| 2 | Envía identificador y contraseña. | Consulta la cuenta activa en usuarios. Verifica la contraseña contra el hash PBKDF2 y devuelve un mensaje de error genérico si falla. |
| 3 | Continúa hacia el sistema. | Emite el JWT firmado con rol, lo entrega en una cookie protegida y registra una sesión revocable por identificador. |
| 4 | Elige Cerrar sesión. | Revoca la sesión, elimina la cookie y redirige al ingreso. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.A | Abre el panel con una sesión vigente. | Recupera la identidad del servidor y muestra solo las funciones de su rol. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | Envía credenciales incorrectas o de una cuenta inactiva. | Rechaza el inicio con 401 y conserva el formulario. |
| 3.E | Usa una sesión caducada o intenta abrir una ruta de otro rol. | Devuelve 401 por sesión inválida o 403 por falta de permiso. No entrega datos protegidos. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 2–3 y 4: p95 ≤ 2 s por operación en pruebas remotas, como meta propuesta. |
| Frecuencia | 1 inicio y 1 cierre por sesión de uso; pueden repetirse por vencimiento. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-01, RNF-04. Probar revocación con una solicitud posterior que reutilice la cookie anterior. |


### CU-02. Consultar oferta académica


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante revisa la oferta de un periodo y sus secciones para preparar la matrícula. |
| Actores | Principal: estudiante. Interno: Académico. |
| Precondiciones | Sesión vigente, plan y periodo consultable. 2027-I es un ejemplo configurable. La oferta pública, si se habilita, contiene solo datos generales. |
| Postcondiciones | El titular ve secciones, horarios, cupos informativos y el estado de sus prerrequisitos. La consulta deja intactos los cupos y la selección. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre la oferta y selecciona el periodo. | Carga la ficha del titular y consulta la habilitación OTI y el turno. Si la ventana no está abierta, muestra la zona de cursos vacía. |
| 2 | Filtra por escuela, plan o curso. | Durante el turno lista únicamente los cursos de su malla y de la paridad aplicable. Para ingresantes muestra exclusivamente el bloque publicado de seis cursos. |
| 3 | Abre una sección. | Presenta grupo, docente, aula, cupos informativos y bloques de teoría, laboratorio o taller. Consulta el Kardex del titular y muestra el motivo si falta un prerrequisito. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | Quita todos los filtros o el periodo carece de oferta. | Muestra la oferta general o un estado vacío con el periodo seleccionado. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | Solicita un periodo inválido. | Devuelve un error de validación y conserva los periodos disponibles. |
| 3.E | La consulta falla temporalmente. | Indica que no pudo actualizar la vista. Una falla de lectura no se interpreta como agotamiento. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 2: p95 ≤ 500 ms cuando la lectura pública tiene acierto de caché, según RNF-01. |
| Frecuencia | 2–6 consultas por estudiante durante una sesión de matrícula, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-02, RF-04, RNF-01 y RNF-05. Los cupos definitivos se comprueban en CU-05. |


### CU-03. Pagar con Izipay y verificar la habilitación


| Campo | Especificación |
| --- | --- |
| Alcance | Base · integración requerida |
| Descripción | El estudiante paga una orden de prueba con Izipay Checkout y obtiene la habilitación solo cuando el Worker valida el resultado y lo persiste. |
| Actores | Principal: estudiante. Secundario: administrador OTI para consultar o solicitar conciliación. Externo: Izipay Sandbox. Interno: Pagos. |
| Precondiciones | Sesión vigente, periodo activo y selección validada. El entorno remoto tiene comercio Sandbox, secretos y SDK de prueba configurados. El monto y la moneda salen de la configuración del servidor. |
| Postcondiciones | Si el resultado autenticado coincide con la orden, Pagos guarda APROBADO, RECHAZADO o PENDIENTE según corresponda. Solo APROBADO habilita CU-05. Ningún paso reserva vacantes ni confirma una matrícula. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Elige Pagar con Izipay. | Revalida identidad y periodo. Crea o recupera la orden activa del estudiante y periodo, con referencia única, monto y moneda fijados en el servidor. Una aprobación previa se reutiliza. |
| 2 | Abre el formulario del proveedor. | El Worker solicita el token de sesión a Izipay desde el backend y entrega a React solo el token y los parámetros autorizados del checkout Sandbox. |
| 3 | Ingresa datos de prueba y confirma en el checkout de Izipay. | El SDK procesa la prueba. React muestra que el resultado está por verificar y remite al Worker los campos firmados previstos por el proveedor. |
| 4 | Espera la verificación del resultado. | Pagos verifica la firma del payload original en el backend, interpreta los campos autenticados y coteja orden, comercio, identificador de transacción, monto, moneda y ambiente con la orden guardada. |
| 5 | Consulta el estado de su orden. | El Worker actualiza D1 una sola vez por resultado y responde desde el estado persistido. Si está APROBADO habilita continuar a CU-05. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.A | Reabre una orden pendiente o ya aprobada. | Recupera la orden aplicable. Mientras el resultado previo sea incierto, indica consultar el estado y evita iniciar otro intento de cobro. |
| 3.A | Cierra el checkout o pierde la conexión tras enviarlo. | Mantiene el resultado pendiente. Si se habilitó IPN para el comercio, recibe la notificación autenticada; también admite el mecanismo de consulta autorizado para conciliar resultados. |
| 5.A | Vuelve a consultar o llega un aviso duplicado. | Devuelve el estado persistido. Un evento repetido no crea una orden ni modifica una aprobación ya aplicada. |
| 5.B | El administrador OTI solicita verificar una orden pendiente. | Valida el rol y la referencia de la orden. Consulta a Izipay si el servicio está habilitado. Audita y persiste únicamente un resultado comprobado para esa orden. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | El Sandbox no entrega el token o excede el tiempo de espera. | Conserva la orden para reintento controlado y muestra indisponibilidad. No habilita matrícula. |
| 4.E | Llega una firma inválida o una orden, importe o moneda distinta. | Rechaza esa actualización, conserva el estado anterior y registra una incidencia sin datos de tarjeta. |
| 4.F | Izipay devuelve 021, COMMUNICATION_ERROR o un desenlace indeterminado. | Mantiene PENDIENTE y solicita verificación posterior. Distingue el error de comunicación de un rechazo de pago confirmado. |
| 5.E | Izipay confirma un rechazo de la orden. | Registra RECHAZADO, informa el resultado y permite un nuevo intento solo cuando el anterior haya quedado resuelto. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 1, 4 y 5: p95 ≤ 2 s para el trabajo propio del Worker y D1, meta propuesta. Medir aparte la latencia de Izipay. |
| Frecuencia | 1 orden aplicable por estudiante y periodo. Solo se permiten nuevos intentos tras resolver el anterior. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-11, RF-12 y RNF-04. El simulador se usa en pruebas locales. En pruebas remotas se usa Izipay Sandbox. El rol ADMIN permite consultar y conciliar; la aprobación exige un resultado autenticado del proveedor. |


### CU-04. Seleccionar secciones y validar la matrícula


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante arma su selección en el espacio de trabajo y revisa su horario, los tipos de sesión, los créditos y los motivos que impiden avanzar. |
| Actores | Principal: estudiante. Internos: Académico y Matrícula. |
| Precondiciones | Sesión vigente, plan asignado y oferta cargada. El backend proporciona el Kardex y el límite de créditos aplicable al titular. |
| Postcondiciones | La selección queda lista para la habilitación económica o vuelve a edición con motivos de bloqueo. La validación no consume cupos. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre Selección para el periodo. | Carga los cursos del plan e identifica los aprobados y los bloqueados. Para cada prerrequisito pendiente muestra el código y el motivo. |
| 2 | Agrega o retira secciones. | Agrega o retira la sección en Cursos seleccionados y en la grilla. Muestra código, sección, horario y créditos. Recalcula el total y advierte cruces o exceso de créditos.|
| 3 | Elige Validar selección. | El Worker usa las reglas de @unsch/shared y revalida plan, periodo, Kardex, prerrequisitos, duplicados, horarios y tope de créditos con los datos vigentes. |
| 4 | Continúa con la selección válida. | Muestra el resumen de los cursos seleccionados para revisión. Continúa a CU-03 si falta aprobar la orden o a CU-05 si la orden ya está aprobada y el turno sigue abierto. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.A | Corrige un cruce o un exceso de créditos. | Devuelve la regla, cursos y secciones afectados; mantiene los demás cursos y permite volver a validar. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | La cuenta carece de plan habilitado. | Explica el bloqueo y evita iniciar la selección. |
| 3.E | Una sección ya no pertenece a la oferta válida. | Señala la sección, conserva las demás selecciones y exige elegir o validar de nuevo. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 3: p95 ≤ 1 s en pruebas remotas con datos de demostración, meta propuesta. |
| Frecuencia | 1–5 validaciones por estudiante y periodo, según correcciones. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-04 a RF-07, RNF-08 y HU-01 a HU-03. Probar 26 y 27 créditos con la regla de Tercio Superior habilitada, horarios contiguos y etiquetas de la grilla. |


### CU-05. Confirmar matrícula


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante registra de forma atómica la selección vigente y obtiene una matrícula única con cupos asignados. |
| Actores | Principal: estudiante. Internos: Identidad, Académico, Matrícula, Vacantes, Pagos y Auditoría. |
| Precondiciones | Sesión vigente, periodo activo para intentos nuevos, selección válida y orden aplicable APROBADO. El cliente genera una clave de idempotencia para la selección. |
| Postcondiciones | El éxito deja cabecera, detalles, cupos, resultado de idempotencia y auditoría de éxito en una sola transacción. Un rechazo deja intactos matrícula y cupos. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Revisa el resumen y selecciona Confirmar. | Recibe POST /api/enrollments/confirm con periodo, secciones e idempotencyKey. Obtiene el titular desde la sesión. |
| 2 | Envía el intento. | Busca primero el resultado previo por clave. Para un intento nuevo verifica pago aprobado, periodo, cruces, créditos, prerrequisitos y vacantes vigentes. |
| 3 | Espera el resultado de la operación. | D1 ejecuta batch() para cabecera, detalles, consumo de cupos, idempotencia y auditoría de éxito. Una escritura obligatoria fallida revierte el lote completo. |
| 4 | Abre el resultado de confirmación. | La API devuelve 201 con identificador de matrícula y habilita CU-06. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | Reenvía la misma clave y selección, incluso tras el cierre. | Devuelve 200 con la matrícula registrada. No consume otro cupo. |
| 3.A | Pierde la respuesta después del envío. | Reintenta con la misma clave y selección o consulta CU-11 si está habilitado. Un cambio de selección usa una clave nueva. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | La orden está pendiente, rechazada o pertenece a otro periodo. | Devuelve un rechazo de negocio. Para orden pendiente se usa 422 PAGO_PENDIENTE. |
| 3.E | Otra matrícula toma la última vacante o falla una escritura obligatoria. | Revierte todo el lote. Informa 409 VACANTES_AGOTADAS si esa causa se conoce; un fallo técnico se comunica con correlación. |
| 3.F | Envía la misma clave con otra selección o repite la matrícula con otra clave. | Representa el conflicto con 409 y conserva la matrícula original, si existe. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 3: p95 ≤ 2 s en confirmaciones exitosas bajo el perfil RNF-01. |
| Frecuencia | 1 confirmación exitosa por estudiante y periodo, más reintentos eventuales. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-03, RF-05 a RF-11 y RF-15. Probar última vacante, doble confirmación, idempotencia y reversión completa. |


### CU-06. Visualizar e imprimir constancia


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El estudiante recupera la constancia de demostración asociada a su matrícula confirmada. |
| Actores | Principal: estudiante. Internos: Constancias y Matrícula. R2 participa si el binding está habilitado. |
| Precondiciones | Sesión vigente y matrícula confirmada perteneciente al usuario. |
| Postcondiciones | Se obtiene la misma constancia del periodo y la versión aplicable. La descarga no consume cupos ni repite la confirmación. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Selecciona Ver constancia. | GET /api/enrollments/my-receipt comprueba sesión, titularidad y matrícula confirmada. |
| 2 | Revisa la ficha de matrícula. | Presenta el código de verificación estable, cursos, secciones, horarios y créditos según los datos confirmados. Identifica la ficha como constancia de demostración. |
| 3 | Elige Imprimir o Guardar como PDF. | Abre la ficha imprimible o entrega el PDF disponible. La respuesta es privada y conserva la versión confirmada. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.A | Solicita el archivo nuevamente o el objeto de R2 no existe. | Conserva el código y versión. Regenera desde los datos confirmados si se habilitó la generación. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | Solicita una matrícula de otra cuenta o una aún no confirmada. | Deniega el acceso o informa que no hay constancia, sin revelar datos de otro titular. |
| 3.E | El almacenamiento o la generación temporalmente falla. | Mantiene la matrícula confirmada y permite reintentar la obtención del archivo. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 2: p95 ≤ 2 s, meta propuesta. Medir generación del archivo por separado. |
| Frecuencia | 1–3 consultas o descargas por estudiante que confirma en el periodo. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-14, RNF-04. Comparar dos descargas y verificar acceso con una segunda cuenta. |


### CU-07. Gestionar periodos, oferta, vacantes y auditoría


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador OTI opera periodos, oferta, vacantes y auditoría y puede solicitar la conciliación de una orden de pago. |
| Actores | Principal: administrador académico. Internos: Identidad, Académico y Auditoría. |
| Precondiciones | Sesión ADMIN vigente. Los datos del periodo y fechas requeridas están disponibles. |
| Postcondiciones | Se conservan los cambios autorizados y su auditoría. El panel muestra la ocupación vigente. La conciliación aplica resultados comprobados con Izipay. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre Periodos y crea o selecciona uno. | Valida el identificador y datos del periodo. Un periodo nuevo queda en CONFIGURACION. |
| 2 | Configura el cronograma por periodo y grupo o cohorte y elige Habilitar. | Valida las fechas, la oferta y el rol autorizado de OTI. Publica el periodo y los turnos. Si una cohorte ingresante abre en periodo par, exige publicar expresamente su bloque de primer ciclo. |
| 3 | Elige Cerrar al terminar el periodo. | Persiste CERRADO y registra actor, fecha y estado anterior y posterior. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.A | Desde el panel, gestiona la oferta, revisa auditoría o consulta un pago. | Deriva la edición a CU-08, la consulta de ocupación a CU-09 y la verificación de una orden a CU-03. Cada operación valida rol y alcance. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | Usa un código de periodo duplicado o fechas inválidas. | Indica los campos en conflicto y evita cambios. |
| 2.E | Intenta una transición inválida o la sesión carece de rol. | Devuelve el conflicto o 403. Conserva el estado registrado. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 1–3: p95 ≤ 2 s por operación administrativa, meta propuesta. |
| Frecuencia | 1 creación, 1 activación y 1 cierre por periodo, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-03, RF-12, RF-13 y RF-15. CU-08 detalla oferta y cupos. CU-09 detalla ocupación y auditoría. CU-03 cubre la conciliación de pagos. |


### CU-08. Gestionar secciones, horarios y capacidad


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador publica o corrige la oferta y cambia el número de vacantes sin permitir ocupación sobre la capacidad. |
| Actores | Principal: administrador académico. Internos: Académico, Vacantes y Auditoría. |
| Precondiciones | Sesión ADMIN vigente. Existen periodo, curso y datos de referencia del docente y aula. |
| Postcondiciones | El cambio aceptado se persiste con auditoría. Una modificación de capacidad mantiene ocupación ≤ capacidad. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Elige un periodo y un curso y abre la sección. | Carga grupo, docente, bloques, capacidad y ocupación vigentes. |
| 2 | Crea o edita un curso, una sección o su horario. | Académico valida referencias, unicidad de código o grupo y rangos horarios antes de guardar. |
| 3 | Especifica la capacidad y guarda. | Vacantes valida contra la ocupación en la operación de escritura. El sistema guarda el cambio aplicable y su auditoría. |
| 4 | Consulta la oferta actualizada. | Muestra al administrador la nueva capacidad guardada. Invalida la caché pública afectada según RNF-05. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | Edita únicamente un aula o bloque horario. | Actualiza la oferta académica conservando la capacidad y ocupación. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | Envía un grupo duplicado o un bloque con fin anterior al inicio. | Vincula el error al campo y conserva la versión anterior. |
| 3.E | Reduce la capacidad por debajo de la ocupación vigente. | Rechaza el cambio incluso si coincide con una confirmación. Mantiene el dato anterior. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 3: p95 ≤ 2 s, meta propuesta. Catálogo público: frescura objetivo ≤ 60 s según RNF-05. |
| Frecuencia | 1–3 cambios por sección durante la preparación del periodo, estimación inicial. |
| Importancia | Vital |
| Urgencia | Inmediata |
| Comentarios | RF-13, RF-15, RNF-05. Verificar edición con una matrícula simultánea. |


### CU-09. Consultar ocupación y auditoría


| Campo | Especificación |
| --- | --- |
| Alcance | Base |
| Descripción | El administrador supervisa demanda, cupos y eventos para investigar cambios e incidencias. |
| Actores | Principal: administrador académico. Internos: Vacantes y Auditoría. |
| Precondiciones | Sesión ADMIN vigente y periodo existente. Pueden existir secciones o eventos registrados. |
| Postcondiciones | Se devuelve una consulta paginada de ocupación y eventos. El reporte no modifica datos. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Selecciona periodo y abre Ocupación. | Presenta capacidad, ocupación y cupos disponibles por sección. |
| 2 | Filtra auditoría por sección, fecha o identificador de correlación. | Devuelve eventos autorizados con actor, acción, resultado y marca de tiempo. |
| 3 | Solicita la página siguiente. | Usa el cursor del listado y conserva los filtros activos. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | El filtro no tiene coincidencias. | Muestra un estado vacío y permite cambiar el filtro. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | Una cuenta de estudiante intenta acceder al reporte. | Responde 403 sin entregar datos de administración. |
| 3.E | Usa un cursor inválido o de otra consulta. | Rechaza el cursor y permite reiniciar el listado. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 1–3: p95 ≤ 2 s por consulta paginada, meta propuesta. |
| Frecuencia | 2–10 consultas por administrador y jornada de matrícula, estimación inicial. |
| Importancia | Importante |
| Urgencia | Inmediata |
| Comentarios | RF-15, RNF-07 y RNF-10. Verificar consistencia de cupos con los detalles confirmados. |


### CU-10. Consultar turno de matrícula


| Campo | Especificación |
| --- | --- |
| Alcance | Propuesto |
| Descripción | El estudiante identifica cuándo empieza y termina su ventana de confirmación y qué acción tiene disponible. |
| Actores | Principal: estudiante. Interno: Académico. |
| Precondiciones | Sesión vigente, periodo activo y reglas de ventanas por grupo habilitadas. |
| Postcondiciones | El panel indica la ventana o explica su ausencia. La consulta no cambia turno ni cupos. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre el panel del periodo. | Obtiene la ficha académica del titular y comprueba si existe un turno asignado para el periodo.|
| 2 | Consulta su turno. | Muestra ficha, inicio y cierre en hora peruana, cuando estén asignados. Si el turno está cerrado o no existe habilitación, deja la oferta de matrícula vacía. |
| 3 | Intenta avanzar a confirmación dentro del turno. | Permite continuar si las condiciones se cumplen; CU-05 vuelve a validar la ventana al escribir. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | Consulta antes de la apertura o al finalizar el turno. | Informa la hora aplicable y bloquea el inicio de una confirmación nueva fuera de la ventana. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | El estudiante no tiene grupo o ventana asignada. | Explica que no hay turno y evita confirmar hasta que se regularice la configuración. |
| 3.E | La ventana termina antes de persistir el intento. | Rechaza la nueva confirmación. Conserva disponibles los resultados de éxitos previos. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 2: p95 ≤ 1 s en prueba, meta propuesta. |
| Frecuencia | 1–3 consultas por estudiante antes o durante su turno, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-16. Usar zona America/Lima para mostrar horarios y límites de inicio inclusivo y cierre exclusivo. |


### CU-11. Consultar estado de matrícula


| Campo | Especificación |
| --- | --- |
| Alcance | Propuesto |
| Descripción | El estudiante verifica si su matrícula se confirmó y recupera el acceso a la constancia después de una interrupción. |
| Actores | Principal: estudiante. Internos: Matrícula y Constancias. |
| Precondiciones | Sesión vigente. Existe un periodo consultable, incluso si ya cerró. |
| Postcondiciones | La vista refleja el estado persistido del titular. Si existe confirmación, permite acceder a la misma constancia. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Abre Estado de matrícula y elige su periodo. | Consulta el estado del titular directamente en los datos transaccionales. |
| 2 | Revisa el resultado. | Muestra CONFIRMADA con identificador o indica que no figura una confirmación en ese periodo. |
| 3 | Abre la constancia si está confirmada. | Conduce a CU-06 sin repetir la confirmación. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | La respuesta del envío anterior se perdió. | Contempla recuperar el resultado por la misma clave en CU-05. La consulta sigue disponible tras el cierre. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | El servicio de consulta no responde. | Muestra estado temporal por verificar y permite reintentar; no interpreta la falla como ausencia de matrícula. |
| 2.E | Intenta consultar el estado de otra cuenta. | Deniega el acceso sin revelar el resultado del otro titular. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 2: p95 ≤ 1 s en prueba, meta propuesta. |
| Frecuencia | 1–3 consultas por estudiante que revisa o recupera su resultado, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-17, RF-10 y RF-14. Simular la pérdida de respuesta tras persistir la confirmación. |


### CU-12. Guardar y recuperar borrador


| Campo | Especificación |
| --- | --- |
| Alcance | Propuesto |
| Descripción | El estudiante conserva la selección del periodo para retomarla en otra sesión. |
| Actores | Principal: estudiante. Interno: Matrícula. |
| Precondiciones | Sesión vigente y periodo que admite edición de selección. El estudiante tiene una selección iniciada. |
| Postcondiciones | El borrador se asocia al titular y al periodo. Guardarlo no reserva cupos ni autoriza el pago o la matrícula. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Selecciona cursos y pulsa Guardar borrador. | Valida las referencias básicas y guarda la selección con fecha y versión. |
| 2 | Vuelve a iniciar sesión y elige Retomar. | Carga el último borrador del mismo titular y periodo. |
| 3 | Revisa el borrador recuperado. | Señala secciones retiradas o agotadas y revalida al continuar a CU-04. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.A | Encuentra una sección agotada. | Conserva las demás elecciones y ofrece pasar a CU-13 si está habilitado. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | Otra sesión actualizó el mismo borrador. | Rechaza la actualización obsoleta y ofrece recargar la versión más reciente. |
| 2.E | El periodo cerró o el borrador dejó de estar disponible. | Indica la causa y evita usarlo en una nueva confirmación. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 1 y 2: p95 ≤ 1 s en prueba, meta propuesta. |
| Frecuencia | 1–5 guardados y hasta 2 recuperaciones por estudiante y periodo, estimación inicial. |
| Importancia | Importante |
| Urgencia | Media, después de la base |
| Comentarios | RF-18. Probar reapertura tras modificar oferta y comprobar que los cupos se mantienen. |


### CU-13. Revisar secciones alternativas


| Campo | Especificación |
| --- | --- |
| Alcance | Propuesto |
| Descripción | El estudiante busca otra sección del mismo curso cuando su primera elección pierde la vacante. |
| Actores | Principal: estudiante. Internos: Académico, Vacantes y Matrícula. |
| Precondiciones | Sesión vigente, selección en edición y sección agotada detectada al validar o confirmar. |
| Postcondiciones | La selección conserva los demás cursos. Una alternativa elegida vuelve a validarse y utiliza una clave nueva si se confirma. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Pulsa Ver alternativas en el curso afectado. | Recupera secciones activas del mismo curso y periodo. |
| 2 | Revisa opciones compatibles disponibles. | Filtra según horarios de las demás selecciones y disponibilidad consultada. |
| 3 | Elige una alternativa. | Sustituye solo la sección afectada y vuelve a CU-04 para validar el conjunto. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | No hay alternativa compatible con cupo. | Informa el resultado y permite volver al catálogo o revisar la selección. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.E | La alternativa también se agota antes de la confirmación. | CU-05 rechaza el intento sin cambios de cupos y permite volver a consultar. |
| 2.E | La consulta de cupos falla. | Indica que la disponibilidad no pudo verificarse y permite reintentar. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 2: p95 ≤ 2 s en prueba, meta propuesta. |
| Frecuencia | 1–3 consultas por incidencia de cupo agotado, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-19. Probar que no se pierdan los otros cursos y que se excluyan secciones con cruces. |


### CU-14. Gestionar política académica


| Campo | Especificación |
| --- | --- |
| Alcance | Propuesto |
| Descripción | El administrador establece los topes de créditos que aplican a una condición y periodo, con versión rastreable. |
| Actores | Principal: administrador académico. Internos: Académico, Matrícula y Auditoría. |
| Precondiciones | Sesión ADMIN vigente. Existe un periodo objetivo y una condición académica reconocida; si la regla se limita a un plan, este debe existir. |
| Postcondiciones | Se guarda una versión identificable. Una matrícula confirmada conserva la política que se le aplicó. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Selecciona periodo, condición y plan si corresponde. | Muestra las versiones vigentes y el ámbito de cada regla. |
| 2 | Indica nuevo tope y fecha de aplicación. | Valida tope, plan, condición y vigencia. Una regla de Tercio Superior solo aplica a estudiantes con clasificación acreditada para el periodo. |
| 3 | Confirma la publicación de la regla. | Guarda una versión nueva y un evento de auditoría. Validación y confirmación aplican la versión vigente. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 3.A | Configura el tope para un periodo futuro. | Conserva los topes vigentes y las matrículas confirmadas de otros periodos. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.E | El tope es inválido o la regla se solapa con una del mismo ámbito. | Muestra el conflicto y conserva la política anterior. |
| 3.E | Otro administrador publicó una versión mientras editaba. | Rechaza una edición obsoleta y solicita revisar las versiones actuales. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Pasos 2–3: p95 ≤ 2 s por operación, meta propuesta. |
| Frecuencia | 1–3 ajustes por periodo y condición, estimación inicial. |
| Importancia | Importante |
| Urgencia | Alta, después de la base |
| Comentarios | RF-20 y RF-07. La precedencia entre regla general y por plan se definirá con la política aprobada. |


### CU-15. Rectificar matrícula autorizada


| Campo | Especificación |
| --- | --- |
| Alcance | Fase posterior |
| Descripción | El administrador modifica una matrícula confirmada dentro de una ventana autorizada, con motivo y trazabilidad. |
| Actores | Principal: administrador académico autorizado. Interesado: estudiante titular. Internos: Matrícula, Vacantes, Constancias y Auditoría. |
| Precondiciones | Política institucional revisada, ventana de rectificación abierta, matrícula confirmada, motivo obligatorio y permisos vigentes. |
| Postcondiciones | El éxito deja nuevas secciones, cupos consistentes, una nueva versión de constancia y auditoría. Un rechazo conserva matrícula, cupos y constancia previos. |


#### Secuencia normal


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1 | Localiza la matrícula y solicita rectificación. | Comprueba rol, titular de la matrícula y ventana aplicable. |
| 2 | Indica cambio de sección y motivo. | Recalcula elegibilidad, créditos, horarios y cupos del conjunto actualizado. |
| 3 | Confirma la rectificación. | Persiste los cambios, libera o asigna cupos y registra la nueva versión y el evento en una transacción. |
| 4 | Consulta el resultado. | Muestra el historial y habilita al titular la constancia de la versión confirmada. |


#### Alternativas


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 2.A | Corrige una selección que presenta cruce o exceso de créditos. | Conserva la matrícula publicada y devuelve observaciones antes de guardar. |


#### Excepciones


| Paso | Acción del actor | Respuesta del sistema |
| --- | --- | --- |
| 1.E | La ventana está cerrada o la cuenta carece de permiso. | Deniega la operación y mantiene el expediente vigente. |
| 3.E | La nueva sección pierde su último cupo o cambió la versión de la matrícula. | Revierte la operación completa y solicita revisar el estado actual. |


| Campo | Especificación |
| --- | --- |
| Rendimiento | Paso 3: p95 ≤ 2 s en un perfil de rectificación por definir, meta propuesta. |
| Frecuencia | Solo en ventana aprobada. Volumen y límites pendientes de datos y validación institucional. |
| Importancia | Importante |
| Urgencia | Puede esperar, fase posterior |
| Comentarios | RF-21, RNF-02 y RNF-03. Probar cambio exitoso y reversión por pérdida de la última vacante. |


### Historias de usuario prioritarias


Las historias vinculadas a las fichas priorizan las necesidades del estudiante y del administrador. Cada criterio indica qué observar en una prueba con datos de demostración.


| Historia | Necesidad del usuario | Criterio de aceptación verificable | Trazabilidad |
| --- | --- | --- | --- |
| HU-01 | Como estudiante regular, quiero identificar los prerrequisitos pendientes antes de elegir cursos. | Si mi Kardex muestra un prerrequisito pendiente, la oferta indica el código y el motivo de bloqueo. La validación y la confirmación rechazan la misma selección y devuelven el motivo. | CU-02, CU-04 · RF-05 |
| HU-02 | Como estudiante de Tercio Superior, quiero que se reconozca el tope de créditos habilitado para mi plan y periodo. | Con clasificación acreditada y política vigente de 26 créditos, se muestra el tope, se aceptan 26 si las demás reglas se cumplen y se rechazan 27 con 422 EXCESO_CREDITOS. Si la política no aplica, se usa el límite de la condición correspondiente. | CU-04, CU-05, CU-14 · RF-07, RF-20 |
| HU-03 | Como estudiante, quiero distinguir teoría, laboratorio y taller y detectar cruces en mi grilla semanal. | Cada bloque muestra su tipo con color y texto. Dos bloques del mismo día de 08:00 a 10:00 y de 09:00 a 11:00 muestran el cruce y ambas secciones. Uno que empieza a las 10:00 puede seguir al que termina a esa hora. | CU-04 · RF-04, RF-06, RNF-08 |
| HU-04 | Como estudiante, quiero reintentar después de un corte sin duplicar la matrícula ni consumir parte de los cupos si falla mi selección. | Si se pierde la respuesta tras el commit, la misma clave y selección recuperan la matrícula con 200. Si una sección de un intento nuevo se agota, se devuelve 409 VACANTES_AGOTADAS y se revierte el lote completo, incluidos los cupos de las otras secciones. | CU-05 · RF-08 a RF-10, RNF-03 |
| HU-05 | Como administrador OTI, quiero ampliar cupos y que el cambio sea visible en la oferta pública. | Una ampliación válida se muestra en el panel al guardar. El sistema registra auditoría e invalida la caché afectada. La oferta pública se actualiza dentro de la meta de 60 s de RNF-05. Una reducción por debajo de la ocupación se rechaza. | CU-07 a CU-09 · RF-13, RF-15, RNF-05 |


## 2.6. Diagrama de actividades del proceso de matrícula


El flujo recorre la selección, la validación y el pago de prueba con Izipay Sandbox. La habilitación exige que el backend verifique y persista la aprobación. La confirmación distingue un rechazo de negocio de una respuesta interrumpida. Una selección corregida inicia un intento nuevo.


```mermaid
flowchart TD
    START([Inicio]) --> LOGIN["Iniciar sesión y consultar la oferta"]
    LOGIN --> SELECT["Seleccionar cursos y secciones"]
    SELECT --> VALID{"¿Selección válida?"}
    VALID -- No --> FIX["Mostrar la causa y permitir corregir"]
    FIX --> SELECT
    VALID -- Sí --> PAID{"¿Pago de prueba verificado y aprobado?"}
    PAID -- No --> PAY["Pagar en Izipay Sandbox o verificar la orden"]
    PAY -->|Consultar estado| PAID
    PAID -- Sí --> CONFIRM["Enviar la confirmación con la clave de idempotencia"]
    CONFIRM --> RESULT{"Resultado de la confirmación"}
    RESULT -->|Confirmada| SLIP["Mostrar la matrícula y habilitar la constancia"]
    RESULT -->|Vacantes agotadas| FULL["Identificar la sección agotada y mantener las demás selecciones"]
    FULL --> SELECT
    RESULT -->|Otro rechazo| ERROR["Mostrar la causa y la acción disponible"]
    ERROR --> SELECT
    RESULT -->|Sin respuesta| RETRY["Consultar el resultado o reintentar con la misma clave y selección"]
    RETRY --> RESULT
    SLIP --> END([Fin])
```


Figura 2.2. Actividades y decisiones del proceso de matrícula.


## 2.7. Diagrama de secuencia de confirmación de matrícula


La Matrícula invoca contratos internos de Identidad, Académico, Pagos, Vacantes y Auditoría dentro del mismo Worker. Los módulos aportan validaciones y operaciones del ámbito que administran. La interfaz consulta la constancia después de recibir o recuperar el resultado.


```mermaid
sequenceDiagram
    actor E as Estudiante
    participant UI as Interfaz React
    participant M as Matrícula en el Worker
    participant MOD as Módulos internos del mismo Worker
    participant DB as Cloudflare D1


    E->>UI: Confirma la selección
    UI->>M: POST /api/enrollments/confirm con periodo, secciones e idempotencyKey
    M->>MOD: Resolver la identidad y autorizar al titular
    MOD-->>M: Titular autenticado
    M->>DB: Buscar resultado por titular, periodo y clave
    DB-->>M: Resultado previo o intento nuevo


    alt Misma clave y misma selección
        M-->>UI: 200, devuelve la matrícula persistida
    else Misma clave con otra selección
        M-->>UI: 409, conflicto de idempotencia
    else Intento nuevo
        M->>MOD: Verificar reglas académicas, pago y estado de cupos
        MOD-->>M: Validación y operaciones de los módulos responsables
        alt Validación rechazada antes de escribir
            M-->>UI: 409 o 422 según la causa, sin consumo de cupos
        else Validación previa aprobada
            M->>DB: Ejecutar batch con guardas de matrícula y cupos
            Note over M,DB: Cabecera, detalles, cupos, idempotencia y auditoría de éxito
            alt Lote confirmado
                DB-->>M: Commit y registro persistido
                M-->>UI: 201, devuelve el identificador de matrícula
            else Conflicto de negocio
                DB-->>M: Rollback completo
                M-->>UI: 409 o 422 según la causa
            else Error técnico
                DB-->>M: Error de ejecución
                M-->>UI: Resultado técnico con identificador de correlación
            end
        end
    end


    Note over UI,M: Si se pierde la respuesta, conservar clave y selección para reintentar
    Note over UI,M: Consultar la constancia después de confirmar o recuperar el éxito
```


Figura 2.3. Secuencia de una confirmación y sus resultados alternativos.


Los controles que pueden cambiar durante el flujo, como el estado del periodo y la capacidad de la sección, se verifican en las operaciones que autorizan la escritura. Una guarda incumplida provoca el rechazo del lote completo. Si dos solicitudes compiten por la misma clave de idempotencia, la restricción de unicidad protege el resultado y el segundo intento recupera la resolución existente cuando coincide la selección.


Una respuesta 201 corresponde a una confirmación nueva. Una respuesta 200 recupera la misma matrícula para la misma clave y selección. Los errores 409 o 422 se devuelven cuando la causa de negocio se conoce. Si el cliente desconoce el resultado por una interrupción, debe consultar o reintentar con la misma clave. [API de base de datos de Cloudflare D1](https://developers.cloudflare.com/d1/worker-api/d1-database/)