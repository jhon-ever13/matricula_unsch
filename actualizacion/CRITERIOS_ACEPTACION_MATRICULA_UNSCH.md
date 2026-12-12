# Criterios de aceptación del Sistema de Matrícula UNSCH

Sistema de Matrícula de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH)

Especificación para el informe y el proyecto en Antigravity. Conservamos el monolito modular y la numeración del informe. Los cambios de apertura en bloque y ampliación manual se deben verificar en el repositorio y en el ambiente de pruebas.


## 1.10.1. Escenarios prioritarios

Registraremos el resultado observado, versión, ambiente, datos de prueba y evidencia por escenario. Los resultados descritos son criterios de aceptación. En los casos de apertura y ajuste se verificará también el estado final de D1 y la auditoría.

### CA-01. Prerrequisito desaprobado

**Trazabilidad** · RF-05 · CU-02, CU-04, CU-05

Dado que EST-01 desaprobó IS-301 con nota 09

Y el curso IS-401 exige haber aprobado IS-301

Cuando EST-01 consulta los cursos elegibles e intenta validar una sección de IS-401

Entonces IS-401 no se habilita para selección

Y la validación identifica IS-301 como prerrequisito pendiente

### CA-02. Validación de horarios el mismo día

**Trazabilidad** · RF-06 · CU-04, CU-05

Dado que una sección seleccionada se dicta el lunes de 08:00 a 10:00

Cuando se valida una sección de otro curso que empieza el lunes a `<inicio>` y termina a las 11:00

Entonces el resultado por horario es `<resultado>`

Ejemplos

| inicio | resultado |
| --- | --- |
| 09:00 | rechazo CRUCE_HORARIO |
| 10:00 | horario compatible |

### CA-03. Validación del tope de créditos

**Trazabilidad** · RF-07, RF-20 · CU-04, CU-05, CU-14

Dado un estudiante con condición `<condición>` y selección válida en las demás reglas

Cuando valida una carga de `<créditos>` créditos

Entonces el resultado es `<resultado>`

Ejemplos

| condición | créditos | resultado |
| --- | --- | --- |
| GENERAL | 22 | carga permitida |
| GENERAL | 23 | rechazo EXCESO_CREDITOS |
| INVICTO acreditado | 26 | carga permitida |
| INVICTO acreditado | 27 | rechazo EXCESO_CREDITOS |

### CA-04. Disputa por la última vacante

**Trazabilidad** · RF-08, RF-09, RNF-02 · CU-05

Dado que una sección de un periodo activo tiene una vacante

Y 30 estudiantes distintos cumplen las demás condiciones de matrícula

Cuando envían sus confirmaciones de forma concurrente

Entonces se obtiene un HTTP 201 y 29 HTTP 409 con VACANTES_AGOTADAS

Y se registra exactamente un nuevo detalle para la sección y quedan cero vacantes

### CA-05. Reintento idempotente de una confirmación exitosa

**Trazabilidad** · RF-10 · CU-05

Dado que EST-01 confirmó una selección con la clave de intento K-01

Cuando reenvía la misma selección y clave después de perder la respuesta

Entonces el sistema devuelve la matrícula original

Y los detalles y el descuento de cupos permanecen iguales tras el reintento

### CA-06. Orden de pago pendiente

**Trazabilidad** · RF-11, RF-12 · CU-03, CU-05

Dado que EST-02 tiene una orden PENDIENTE para el periodo activo

Cuando intenta confirmar una selección académicamente válida y con vacantes

Entonces la confirmación se rechaza con PAGO_PENDIENTE

Y la matrícula, sus detalles y los cupos no cambian

### CA-07. Reversión ante un fallo de una sección

**Trazabilidad** · RF-08, RF-09, RNF-03 · CU-05

Dado un intento elegible con dos secciones que pasan la validación previa

Cuando la segunda sección falla durante el lote de confirmación

Entonces se revierten la cabecera, los detalles, el consumo de cupos, el resultado de idempotencia y el evento de éxito de ese intento.

### CA-08. Recuperación del resultado desde otra sesión

**Trazabilidad** · RF-10, RF-14, RF-17 · CU-05, CU-06, CU-11

Dado que EST-01 perdió la respuesta después de que su matrícula quedó confirmada

Cuando vuelve a iniciar sesión y consulta el estado del periodo

Entonces ve el estado CONFIRMADA y puede obtener la constancia original

### CA-09. Cierre de una ventana de confirmación

**Trazabilidad** · RF-03, RF-10, RF-16 · CU-05, CU-10

Dado un periodo activo y una ventana asignada de 08:00 a 10:00 en America/Lima

Cuando el estudiante envía un intento nuevo a las 10:00

Entonces el sistema rechaza la confirmación por ventana cerrada

Y mantiene disponibles la consulta de estado y la recuperación de una confirmación previa

### CA-10. Alternativas ante cupo agotado

**Trazabilidad** · RF-19 · CU-13

Dado que el estudiante seleccionó dos cursos y una de las secciones se agota al confirmar

Cuando el sistema procesa el rechazo por cupo

Entonces conserva la selección del otro curso

Y muestra las secciones del curso afectado que tienen disponibilidad consultada y no causan un cruce

### CA-11. Apertura conjunta según cronograma

**Dado** OTI preparó dos series de una escuela para un periodo y el estudiante tiene el turno asignado.

**Cuando** OTI selecciona ambas y confirma Habilitar matrícula una vez.

**Entonces** Se publica toda la oferta de las dos series en una operación. Cada titular ve su oferta solo desde el inicio inclusivo de su turno. Antes del inicio, al cierre o en una serie no publicada, ve su ficha y la lista vacía. La API bloquea las operaciones nuevas fuera de la ventana.

**Trazabilidad** · RF-03, RF-04, RF-16, RF-22 · CU-02, CU-07, CU-10

### CA-12. Rechazo y reversión de una apertura

**Dado** Un bloque preparado contiene un dato obligatorio inválido o se fuerza un fallo en una sentencia de la publicación.

**Cuando** OTI solicita la publicación de todo el bloque.

**Entonces** La operación falla y cada serie conserva su estado anterior. No aparecen cursos ni cupos nuevos por una publicación parcial y no queda un evento de éxito.

**Trazabilidad** · RF-03, RF-15, RNF-03 · CU-07

### CA-13. Composición de la oferta por serie y malla

**Dado** Se configuraron cursos de ambas paridades, una cohorte ingresante y electivos de series superiores pertenecientes a distintas mallas.

**Cuando** Se publica el bloque y los titulares consultan durante su turno.

**Entonces** El ingresante ve los obligatorios de primer ciclo de su plan. Ingeniería de Sistemas 2018-R tiene seis y Psicología 2026 tiene cinco. En series superiores se muestran los obligatorios y hasta dos electivos configurados para cada serie y malla, filtrados por paridad. Una cohorte ingresante de semestre par requiere publicación expresa. El máximo de dos acota la oferta publicada.

**Trazabilidad** · RF-03, RF-04, RF-05 · CU-02, CU-07

### CA-14. Grupos A y B con cupos independientes

**Dado** OTI prepara los cursos de un bloque con horarios y capacidades por sección.

**Cuando** Se generan los grupos por defecto y se valida nuevamente la preparación.

**Entonces** Cada curso tiene un A y un B sin duplicados. Sus cupos y horarios se guardan por sección. Un grupo obligatorio incompleto impide publicar el bloque.

**Trazabilidad** · RF-03, RF-13 · CU-07, CU-08

### CA-15. Ampliación de la capacidad de una sección llena

**Dado** El grupo A tiene capacidad 30 y ocupación 30. El grupo B tiene capacidad y ocupación propias.

**Cuando** OTI añade cinco plazas a A y consigna el motivo.

**Entonces** A queda con capacidad 35, ocupación 30 y cinco vacantes. B y las matrículas existentes se conservan. El evento registra actor, fecha, sección, motivo, capacidad anterior y nueva. Se invalida la caché pública afectada cuando corresponde.

**Trazabilidad** · RF-09, RF-13, RF-15, RNF-05 · CU-08, CU-09

### CA-16. Ampliación y confirmación concurrentes

**Dado** A tiene 30 asignaciones sobre 30 plazas y hay solicitudes simultáneas de estudiantes elegibles.

**Cuando** OTI amplía A a 35 mientras se ejecutan las confirmaciones. Se reenvía también el mismo ajuste con su capacidad anterior.

**Entonces** Las operaciones aplican la capacidad vigente dentro de su escritura. Se asignan como máximo cinco plazas nuevas y la ocupación no supera 35. El mismo ajuste con dato anterior se rechaza o recupera el ajuste registrado, y no incrementa la capacidad otra vez.

**Trazabilidad** · RF-08, RF-09, RF-13, RNF-02 · CU-05, CU-08

### CA-17. Autorización y datos inválidos

**Dado** Hay un bloque pendiente y una sección con las plazas ocupadas.

**Cuando** Un estudiante intenta abrir o ampliar. OTI intenta ampliar con un incremento no positivo o reducir la capacidad debajo de la ocupación.

**Entonces** El backend devuelve 403 a la cuenta autenticada sin permiso. Rechaza el valor inválido y conserva los estados, la capacidad y los cupos.

**Trazabilidad** · RF-03, RF-13, RF-15, RNF-04 · CU-07, CU-08

### CA-18. Código estudiantil de ocho dígitos

Un código como `01220001` se conserva íntegro en la ficha. Se rechazan formatos inválidos y duplicados. RF-23 · CU-01.

### CA-19. Prefijo y afiliación

El prefijo `11` se resuelve con la afiliación confirmada de Arqueología o Historia. La ausencia de esa referencia o el uso del prefijo `25` generan una incidencia. RF-23 · CU-01, CU-02.

### CA-20. Progresión del periodo

Dos titulares de Ingeniería de Sistemas que ingresaron en 2022 pueden tener serie y ciclo diferentes. Una progresión de serie 400 y ciclo 8 del periodo 2026-2 aparece tal como se registró. RF-22, RF-24 · CU-02, CU-10.

### CA-21. Kardex definitivo

Un intento desaprobado seguido de una aprobación definitiva anterior y aplicable acredita el curso. Una nota provisional, anulada, del mismo periodo o de otro plan deja pendiente el requisito. RF-05 · CU-02, CU-04.

### CA-22. Elegibilidad individual

La consulta, la validación y la confirmación aplican el plan, turno, paridad y Kardex del titular. Una selección que incumple esas reglas queda rechazada y conserva los cupos. RF-04, RF-05, RF-16, RF-24 · CU-02, CU-04, CU-05.

### CA-23. Perfil incompleto y recuperación

Cuando faltan datos académicos, se muestra la incidencia y se bloquean selecciones nuevas. El titular conserva la consulta de estado, la constancia y el reintento de una confirmación anterior. RF-10, RF-17, RF-22, RF-24 · CU-02, CU-05, CU-11.

## 1.10.2. Matriz de trazabilidad de requisitos

| Requisitos | Ámbito o módulo | Componente o verificación | Evidencia o estado |
| --- | --- | --- | --- |
| RF-01, RNF-04 | Autenticación, sesiones y autorización | Identidad y autorización | E2E de inicio y cierre de sesión, integración de 401 y 403, y prueba de titularidad de constancia. Revisar configuración de sesión y secretos. |
| RF-02, RF-04 | Estructura, catálogo y horarios | Académico | Contrastar rutas públicas con los datos semilla y revisar en la interfaz las relaciones entre plan, oferta y horarios. |
| RF-03, RF-04, RF-13, RF-15, RF-16 | Apertura en bloque y ampliación de cupos | Académico, Vacantes, Auditoría y D1 | CU-02, CU-07, CU-08 y CU-10. CA-11 a CA-17. Evidencia pendiente en Antigravity. |
| RF-05, RF-06, RF-07 | Reglas académicas | Académico y Matrícula | CA-01 a CA-03 más curso duplicado y curso aprobado. Verificar que validación previa y confirmación apliquen los mismos contratos y reglas. |
| RF-08, RF-09, RNF-02, RNF-03 | Confirmación y vacantes en D1 | Matrícula, Vacantes, Auditoría y D1 | CA-04 y CA-07, confirmaciones con claves distintas del mismo estudiante, y comprobación en D1 de la reversión de detalles, cupos, idempotencia y auditoría de éxito. |
| RF-10 | Idempotencia | Matrícula e idempotencia | CA-05, reintento simultáneo, reutilización con distinta selección y recuperación tras el cierre. Comparar matrícula y cupos. |
| RF-11, RF-12 | Izipay Sandbox y habilitación | Pagos y Matrícula | CA-06 y CU-03 en Izipay Sandbox. Probar aprobación, rechazo, firma inválida, datos no coincidentes y duplicados. Verificar que una conciliación autorizada aplica solo un resultado comprobado. |
| RF-14 | Constancia y almacenamiento | Constancias y adaptador R2 | E2E de constancia, código estable y titularidad. Si se usa R2, comprobar reintento de constancia tras un fallo sin duplicar matrícula ni consumir otro cupo. |
| RF-15, RNF-10 | Auditoría y observabilidad | Auditoría, Vacantes y observabilidad | Cruzar historial y ocupación tras un cambio autorizado o un rechazo. Vincular los pasos de los módulos con un mismo identificador de solicitud. |
| RNF-01, RNF-05, RNF-06, RNF-07 | Workers, caché, frontend y D1 | Reporte de latencia, cabeceras y frescura, tamaño del paquete inicial, plan de consultas y cursor de auditoría. | Reporte k6 por perfil y operación, cabeceras y frescura, tamaño del paquete inicial, plan de consultas y prueba de continuidad entre arranques del Worker. |
| RNF-08, RNF-09, RNF-11, RNF-12 | Interfaz, arquitectura, entrega y operación | Interfaz, módulos del backend y CI/CD | Evaluación manual y Lighthouse. Revisar contratos y propiedad de datos en el SDD, validar cero ciclos e importaciones privadas en CI y comprobar una unidad de despliegue del backend por entorno. Adjuntar evidencia de consumo. |
| RF-16, RF-17, RF-22 | Turnos, ficha y seguimiento | CA-08, CA-09 y OTI-01 a OTI-03. Verificar ficha visible y oferta vacía antes del turno, apertura solo para el grupo habilitado y recuperación de una confirmación previa. | Por verificar |
| RF-23, RF-24 | Identidad, Académico y Matrícula | CA-18 a CA-23, formato de código, afiliación, progresión y recuperación. | Pruebas de integración locales. |
| RF-18, RF-19 | Selección y alternativas | Reabrir un borrador después de que cambie la oferta. CA-10 y variante sin secciones compatibles. | Ampliación |
| RF-20 | Políticas académicas | Verificar topes por condición para dos periodos, versión aplicada y conservación de una matrícula anterior. | Ampliación |
| RNF-13 | Recuperación de datos | Registro de restauración aislada con duración, punto recuperado y comparación de integridad. | Ampliación |
| RF-21 | Rectificación | Pruebas de sustitución exitosa y de reversión con cupo agotado, previa validación de reglas y permisos. | Posterior |

## Evidencia de la revisión local

| Alcance | Evidencia |
| --- | --- |
| CA-01 a CA-10 | Pruebas unitarias e integración con datos sintéticos. El caso de 30 solicitudes por una plaza obtuvo un 201 y 29 respuestas 409. Un fallo forzado al insertar el segundo detalle conservó la ocupación y revirtió la matrícula y la auditoría de éxito. |
| CA-11 a CA-17 | Integración local con preparación de A y B, publicación conjunta, fallo forzado de publicación y ampliación con motivo. Wrangler local publicó una serie de prueba y confirmó la recuperación de una constancia ante reenvíos simultáneos. |
| CA-18 a CA-23 | Integración local con códigos de ocho dígitos, afiliaciones, progresión por periodo, actas definitivas y recuperación de una constancia previa con perfil incompleto. |
| RNF-06, RNF-08, RNF-09 y RNF-11 | Compilación y control de módulos. Playwright recorrió selección, confirmación y constancia a 360 px, además de pago simulado y ampliación OTI. Wrangler aplicó ambas migraciones y cargó las semillas en D1 local. |
| Pendiente en el entorno de pruebas remoto | Token de sesión, Checkout Web y conciliación con el comercio Izipay Sandbox. Evaluación de latencia, TLS, caché entre regiones, Lighthouse, consumo y restauración de D1. RF-21 queda en la fase posterior descrita en los requisitos. |

## Verificaciones de apertura ya documentadas

Conservamos OTI-01 a OTI-09 como referencia para las verificaciones del flujo del alumno. CA-11 a CA-17 detallan la apertura por bloque y la gestión de cupos.

| ID | Escenario | Resultado esperado |
| --- | --- | --- |
| OTI-01 | Alumno autenticado con turno aún cerrado o periodo sin habilitar | Cursos vacíos en pantalla y API. Una confirmación directa nueva se rechaza. |
| OTI-02 | OTI habilita el periodo y se alcanza exactamente la hora de inicio | Oferta visible únicamente para el grupo habilitado. A la hora exacta de cierre se bloquean intentos nuevos. |
| OTI-03 | La malla contiene cursos de ciclos pares e impares | En `2026-2` aparecen los pares que corresponden a la oferta. En un periodo impar aparecen los impares. |
| OTI-04 | Ingresante con su bloque configurado y publicado | Se muestran únicamente los obligatorios de primer ciclo de su plan. Sin publicación de la cohorte, la lista permanece vacía. |
| OTI-05 | Curso con prerrequisito pendiente y otro sin prerrequisito | Se identifica el motivo del bloqueo. El otro se puede seleccionar si cumple las demás reglas. La API rechaza el curso bloqueado incluso si recibe su sección directamente. |
| OTI-06 | Selección del alumno general o invicto acreditado | General acepta 22 y rechaza más de 22. Invicto con política vigente acepta 26 y rechaza más de 26. |
| OTI-07 | Se agregan y retiran dos secciones | El resumen y la grilla reflejan exactamente la selección actual. Con cero cursos no se puede confirmar. |
| OTI-08 | Se confirma una selección válida o se pierde la última vacante | El éxito muestra matrícula y constancia. Si se pierde una vacante, el intento completo se revierte y la selección permanece editable. |
| OTI-09 | Se pierde la respuesta después de confirmar y se repite la misma clave | Se recupera el resultado ya registrado, incluso tras el cierre, sin volver a consumir vacantes. |


## Documentos relacionados

- [REQUERIMIENTOS_MATRICULA_UNSCH.md](REQUERIMIENTOS_MATRICULA_UNSCH.md)
- [CASOS_DE_USO_MATRICULA_UNSCH.md](CASOS_DE_USO_MATRICULA_UNSCH.md)
- [REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md](REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md)
