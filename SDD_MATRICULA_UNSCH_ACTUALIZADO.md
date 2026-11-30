# SDD del Sistema de Matrícula UNSCH

**Software Design Document** · Prototipo académico independiente  
**Revisión** 30 de noviembre de 2026  
**Plan complementario** [PLAN_DESARROLLO_MATRICULA_UNSCH.md](PLAN_DESARROLLO_MATRICULA_UNSCH.md)  
**Informe de referencia** [Documentación de sistema de matrícula](https://docs.google.com/document/d/1LKoOy3Lav1crkBhYmL1bY0tvOjl1SCge5-SQhuA2TvI)

## 1. Estado de esta especificación

Este SDD integra el diseño del informe y el avance local que reporta el texto adjunto. **Reportado** identifica una ruta, archivo o ejecución descrita en dicho texto. **Contrato del informe** indica la referencia funcional con la que se debe contrastar el código. **Pendiente** requiere evidencia del repositorio o del entorno correspondiente. Los ejemplos de periodo, cuentas, planes y pagos son datos sintéticos. La constancia se presenta como constancia de demostración del prototipo.

### Decisiones que deben cotejarse con el código

| Tema | Avance reportado | Especificación y criterio de cierre |
| --- | --- | --- |
| Créditos OBSERVADO | El SDD adjunto indica 14. | El informe tiene 12 como valor de demostración. Verificar configuración, semillas y pruebas, y registrar la regla acordada antes de modificar el tope. |
| Tercio Superior | El SDD adjunto indica 26. | Aplicar 26 solo si la clasificación está acreditada y la política vigente corresponde a plan y periodo. Probar 26, 27 y el caso en que la regla no aplica. |
| Rutas | El texto referencia `/api/public/portal`, `/api/offerings`, `/api/catalog/public-offerings` y `/api/admin/audit`. | Revisar si son las rutas vigentes, rutas complementarias o alias frente a las del informe. Actualizar el contrato al resolverlo. |
| Error por cupos | El rollback local reporta `409 SECCION_SIN_VACANTES`. | El informe describe `409 VACANTES_AGOTADAS`. Inventariar API, frontend y pruebas para documentar un código público coherente. Conservar la compatibilidad si el consumidor ya usa el código actual. |
| Clave de confirmación | El adjunto describe `UNIQUE(idempotency_key)` global. | El ámbito del informe es estudiante y periodo. Verificar el esquema real, las consultas por titular y el contrato de reintento antes de modificar la restricción. |
| Pago | Se reporta simulador con estados en local. | Izipay Sandbox es requerido para validar CU-03 en remoto. El simulador permanece para pruebas locales. La interfaz del simulador no acredita comunicación con el proveedor. |
| Esquema | Se declaran 17 tablas en el adjunto. | Comprobar el número y nombres contra todas las migraciones y documentar su versión. Entidades previstas en el ER pueden compartir tabla o incorporarse después. |
| Plataformas | Node 24.11.1 con `node:sqlite` y servidor Hono. | Cotejar el adaptador local y probar el runtime de Workers con su binding D1. Confirmar compatibilidad remota con evidencia. |

## 2. Arquitectura y estructura del proyecto

**Monolito modular.** Siete módulos de negocio dentro de un solo Worker por entorno. React, TypeScript y Vite forman el frontend. Hono recibe y protege las rutas HTTP del Worker. `@unsch/shared` concentra contratos y lógica pura de horarios, créditos y elegibilidad. En local se conserva Hono y se utiliza el adaptador reportado de `DatabaseSync` sobre `node:sqlite`. En Cloudflare, el binding `DB` utiliza D1 y `CONSTANCIAS`, si se habilita, utiliza R2 privado. [Node.js 24.11.1: SQLite](https://nodejs.org/download/release/v24.11.1/docs/api/sqlite.html)

| Límite lógico | Responsabilidad y datos | Ubicación o nombre a comprobar |
| --- | --- | --- |
| Identidad | Autenticar, gestionar sesión y rol, autorizar en el servidor. | `auth`, `usuarios` y persistencia de sesión. |
| Académico | Facultad, escuela, programa, plan, cursos, prerrequisitos, Kardex, periodos y oferta. | `catalog`, `offerings` y servicios de dominio. |
| Matrícula | Validar la selección y coordinar confirmación, deduplicación y recuperación. | `enrollment` o equivalente. |
| Vacantes | Controlar capacidad, ocupación y asignación. | Puede residir en servicios de oferta o matrícula según el código actual. |
| Pagos | Generar o consultar orden, verificar pago y exponer habilitación. | `payments` y `PaymentGatewayPort`. |
| Constancias | Titularidad, código estable, consulta e impresión de ficha. | Puede residir en `enrollment`, con R2 opcional. |
| Auditoría | Eventos críticos de negocio, actor, resultado y correlación. | `audit` y `auditoria`. |

`admin` y `cache` pueden ser superficies HTTP y servicios transversales. Los límites se comprueban por contratos, responsabilidad y dependencias. La presencia de una carpeta con otro nombre no obliga a renombrarla.

### Ubicaciones reportadas

| Ruta relativa | Contenido |
| --- | --- |
| `apps/web/` | SPA del estudiante y administrador. |
| `apps/api/` | Hono y configuración del Worker. El informe usa `apps/worker/` como nombre propuesto. Priorizar la ruta que exista en el repositorio. |
| `packages/shared/` | Reglas y esquemas comunes sin acceso a D1, R2 ni secretos. |
| `database/migrations/`, `database/seed/` | Migraciones y datos sintéticos, incluido el esquema inicial reportado. |
| `tests/e2e/`, `tests/load/`, `docs/test-results/` | Playwright, k6 y evidencias. Verificar nombres y scripts antes de referenciarlos como existentes. |

### Vista de contenedores e integración

```mermaid
flowchart TB
    E[Estudiante] --> W[SPA React]
    A[Administrador OTI] --> W
    W -->|HTTPS y JSON| API[Hono en un Cloudflare Worker]
    API --> DB[(D1 transaccional)]
    API -->|Pago de prueba| P[Izipay Sandbox]
    W -->|Checkout de prueba| P
    API -.->|Archivos privados opcionales| R[(R2)]
```

Los C4 de contexto, contenedores y componentes se mantienen en el capítulo 3 del informe. La caché pública solo sirve el catálogo, los horarios u otras consultas autorizadas. La confirmación lee el estado transaccional.

## 3. Trazabilidad de la numeración anterior

Los identificadores de las columnas «Informe» son los vigentes. La tabla permite trasladar pruebas y hallazgos del SDD anterior sin duplicar requerimientos.

| RF del texto adjunto | Informe | CU |
| --- | --- | --- |
| RF-01 Autenticación | RF-01 | CU-01 |
| RF-02 Portal y turnos | RF-02, RF-03, RF-16 | CU-02, CU-07, CU-10 |
| RF-03 Oferta | RF-04 | CU-02 |
| RF-04 Prerrequisitos | RF-05 | CU-02, CU-04, CU-05 |
| RF-05 Horarios y duplicidad | RF-06 | CU-04, CU-05 |
| RF-06 Créditos | RF-07, RF-20 | CU-04, CU-05, CU-14 |
| RF-07 Pagos | RF-11, RF-12 | CU-03, CU-05 |
| RF-08 Confirmación e idempotencia | RF-08, RF-09, RF-10 | CU-05 |
| RF-09 Cupos agotados | RF-09, RF-19 | CU-05, CU-13 |
| RF-10 Constancia | RF-14 | CU-06 |
| RF-11 Administración | RF-03, RF-12, RF-13, RF-15 | CU-07 a CU-09 |
| RF-12 Auditoría | RF-15, RNF-10 | CU-07 a CU-09 |

RF-17, RF-18 y RF-21 se mantienen según el informe. Para RNF del texto adjunto, la correspondencia es `01 → 04` (seguridad), `02 → 02, 03` (concurrencia y consistencia), `03 → 01` (rendimiento), `04 → 05` (caché y privacidad), `05 → 08` (usabilidad), `06 → 10, 11` (auditoría y migraciones), `07 → 06, 09, 11` (ejecución y separación modular) y `08 → 11` (automatización). Mantener el catálogo completo de RNF del informe.

## 4. Datos y confirmación de matrícula

### Diccionario de datos reportado

| Dominio | Tablas reportadas | Restricciones a probar |
| --- | --- | --- |
| Organización | `facultades`, `escuelas`, `programas`, `planes_estudio` | Referencia al padre, código único en su ámbito y registros activos distinguibles. |
| Plan y Kardex | `cursos`, `plan_cursos`, `prerrequisitos`, `estudiantes`, `kardex_aprobados` | Vínculos válidos al plan, prerrequisitos por plan y fuente acreditada de condición académica. |
| Oferta | `periodos_academicos`, `secciones`, `horarios` | Sección por periodo, curso y grupo. Horario con fin posterior al inicio. Ocupación entre cero y capacidad. |
| Matrícula | `matriculas`, `detalle_matricula` | Matrícula única por estudiante y periodo. Detalle único por sección y validación de unicidad de curso. Correlacionar clave y huella de selección. |
| Pago | `pagos` | Titular, periodo, estado y referencias mínimas del proveedor. Una orden aplicable por titular y periodo. |
| Identidad y eventos | `usuarios`, `auditoria` | Usuario activo y rol válido. Auditoría de acción, resultado, fecha y correlación. |

El ER del informe incorpora conceptos como intentos de pago, sesiones, constancia y resultado de idempotencia. Inspeccionar las migraciones para identificar cómo se materializa cada concepto. Confirmar si el contador de cupos vive en `secciones` o en una relación aparte y mantener una fuente transaccional única.

### Contrato de confirmación (RF-05 a RF-10, CU-05)

1. `POST /api/enrollments/confirm` resuelve al estudiante autenticado. Normaliza el conjunto de secciones, determina el periodo desde la entrada o el contexto del servidor y asocia `idempotencyKey` a la huella de la selección. Verificar el formato exacto y si el proyecto admite también la cabecera `Idempotency-Key`.
2. Consultar el resultado persistido para dicha clave y titular. Misma clave y huella devuelve `200` con la matrícula existente. Otra huella con la misma clave devuelve conflicto. Para un intento nuevo, revalidar periodo, historial, pago, horarios, créditos y secciones.
3. Ejecutar `env.DB.batch()` para guardar cabecera, detalles, cupos, resultado idempotente y auditoría de éxito. Una condición crítica incumplida debe producir un error de sentencia; un `UPDATE` que afecta cero filas requiere una guarda SQL que provoque el fallo del lote. La ausencia de error por sí sola no acredita la asignación. El binding D1 controla la transacción; el adaptador SQLite local debe aportar semántica equivalente de commit y rollback.
4. Tras el commit devolver `201`. Un rechazo de cupos revierte todas las escrituras del intento; registrar el rechazo fuera del lote cuando corresponda. Invalidar la caché de oferta afectada después del commit, si la vista incorpora ocupación. Una falla de caché se trata por separado del éxito persistido de matrícula.

```mermaid
sequenceDiagram
    participant UI as SPA React
    participant API as Matrícula en Hono
    participant DB as D1 o SQLite local
    UI->>API: Selección y clave de intento
    API->>DB: Consultar resultado del titular y la clave
    alt Reintento con huella coincidente
        DB-->>API: Matrícula registrada
        API-->>UI: 200 y resultado persistido
    else Solicitud nueva
        API->>DB: Validar y ejecutar lote protegido
        alt Operación confirmada
            DB-->>API: Commit
            API-->>UI: 201 y matrícula
        else Conflicto de cupos
            DB-->>API: Rollback total
            API-->>UI: 409 y motivo
        end
    end
```

## 5. API, autenticación, pagos y caché

| Operación | Ruta o variante reportada | Contrato y autorización |
| --- | --- | --- |
| Salud | `GET /api/health` | Estado básico sin datos sensibles. |
| Portal y estructura | `GET /api/public/portal`, `GET /api/public/structure` | Público. Periodo de demostración y datos académicos generales según contrato. |
| Oferta | `GET /api/catalog/public-offerings`, `GET /api/public/schedules`, `GET /api/offerings` | Oferta general pública; consulta personalizada con sesión y titularidad. Cupos informativos. |
| Cuenta | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` | Sesión con rol, verificación y revocación según la operación. |
| Elegibilidad y selección | `GET /api/academic/eligible-courses`, `POST /api/enrollments/validate` | Estudiante titular. Reglas comunes de servidor y grilla. |
| Pago | `GET /api/payments/my-status`, `POST /api/payments/simulate` | Consulta del titular. Simulación aislada para desarrollo local. |
| Izipay | `POST /api/payments/orders`, `POST /api/payments/izipay/result`, `GET /api/payments/orders/{id}` | Contratos propuestos en 3.9 y 4.14. Crear orden, verificar resultado original firmado y consultar estado persistido. |
| Confirmación y constancia | `POST /api/enrollments/confirm`, `GET /api/enrollments/my-receipt` | Titular autenticado. Resultado idempotente, ficha privada e impresión. |
| Gestión | `GET /api/admin/overview`, `POST /api/admin/courses`, `POST /api/admin/sections`, `PATCH /api/admin/sections/{id}/capacity` | Rol `ADMIN`, acceso por operación y auditoría de cambios. |
| Auditoría y conciliación | `GET /api/admin/audit`, `GET /api/admin/audit-logs`, `PATCH /api/admin/payments/{id}` | `ADMIN`. Confirmar ruta y significado existente. En Sandbox, una aprobación solo procede de un resultado autenticado del proveedor; documentar conciliación y trazabilidad. |

La autenticación reportada usa PBKDF2-SHA256 y JWT firmado. El adjunto menciona 100 000 iteraciones como parámetro local, que debe cotejarse con el código y revisarse según la política de seguridad y el costo del Worker. Identidad valida firma, algoritmo permitido, emisor, audiencia, vencimiento y estado revocable de la sesión. Las rutas privadas derivan el titular del servidor. `ADMIN` accede a funciones de gestión, con autorización explícita para cada recurso administrado. Los secretos se gestionan por entorno.

**Pagos.** `PaymentGatewayPort` separa el simulador local del adaptador Sandbox. En remoto, el servidor crea la referencia y fija importe, moneda y ambiente. El SDK recibe los parámetros de checkout. El Worker verifica el resultado firmado, orden, transacción, comercio e importe antes de actualizar D1. Un resultado incierto permanece `PENDIENTE` hasta verificación. Un resultado duplicado conserva el estado válido. Datos de tarjeta y credenciales del comercio se mantienen fuera de D1 y de los logs del prototipo. [Izipay: Checkout Web](https://developers.izipay.pe/web-core/quickstart/) · [Izipay: verificación de firma](https://developers.izipay.pe/web-core/modalidades/firma-validation/)

**Caché.** Los assets con hash admiten caché larga. El catálogo anónimo usa TTL de 30 s según lo reportado y su frescura se verifica frente a RNF-05. Confirmar qué rutas emiten `X-Cache-Status`. Excluir sesiones, perfil, pagos, constancia, auditoría y escrituras mediante `Cache-Control: private, no-store`. El comportamiento del adaptador local se comprueba por separado del edge. La invalidación local de Cache API requiere expiración o estrategia de purga para comprobar frescura en distintos centros de datos. [Cloudflare Workers: Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)

## 6. Experiencia de usuario

| Pantalla reportada | Ruta | Criterio de revisión |
| --- | --- | --- |
| Portal y acceso | `/` | Periodo configurable, turnos generales, servicios de demostración y acceso con cuentas sintéticas. Identificar el sitio como prototipo. |
| Panel estudiante | `/estudiante` | Perfil, plan, condición, Kardex y estado de pago limitados al titular. |
| Oferta, grilla y confirmación | `/matricula` | Filtros, razones de inelegibilidad, cupos informativos, total y tope de créditos. Grilla y selección recuperable tras conflictos. |
| Estado de pago | `/pagos` | Simulador en local y checkout Sandbox en la prueba remota. Indicar si el resultado está pendiente de verificación. |
| Constancia | `/constancia` | Código estable y ficha imprimible de demostración, con opción de guardar PDF desde el navegador. |
| Panel OTI | `/admin` | Catálogo, secciones, vacantes, pagos y auditoría según rol. |

La plantilla de partida reporta Inter, Material Symbols Outlined, Tailwind y `paleta_colores.md`. Conservar los recursos a los que el proyecto tiene acceso. Tokens reportados: granate `#490009` / `#6B1119`, dorado `#FECE57` / `#D97706`, superficies `#F7F9FB`, `#FFFFFF` y `#F2F4F6`. Grilla: teoría `#6B1119`, laboratorio/práctica `#2563EB` y taller `#047857`, todos con etiqueta visible. Validar contraste, navegación por teclado y estado del foco con la combinación real de fondo, borde y texto.

## 7. Ejecución y evidencias

### Línea base local reportada

**Fuente:** texto SDD adjunto. **Entorno indicado:** Node.js v24.11.1 con `node:sqlite`. Resultados pendientes de cotejar con el log original y el commit del repositorio.

| Verificación | Resultado local informado |
| --- | --- |
| `npm run db:reset` | Salida 0. 2 facultades, 14 cursos, 14 secciones, 30 usuarios y 29 estudiantes. Ejecutar solo sobre una base local descartable. |
| `npm test` | 10 de 10 aprobadas, 0 fallos, 1 072 ms. La duración corresponde a esa suite local. |
| Carrera local, 25 solicitudes por 5 cupos de IS-408 K | 5 respuestas `201`, 20 respuestas `409` y 0 sobreasignaciones informadas. |
| Rollback multisección | `[IS-341 A, IS-401 B agotada]`: `409 SECCION_SIN_VACANTES` reportado. La ocupación de IS-341 A se mantuvo. |
| Caché local | `MISS → HIT`, luego `MISS` tras mutación administrativa. Rutas privadas `private, no-store`. |
| Prueba en proceso | `worker.fetch` devolvió `200` para `/`, `/styles.css`, `/app.js` y `/api/health` en el entorno descrito. |

El informe tiene 26 casos de diseño de pruebas. El log de 10 pruebas locales necesita un mapeo caso por caso para saber cuáles de esos 26 se cubrieron. Registrar `commit`, fecha, entorno, comando, revisión de migraciones, semilla y salida. Medir cobertura con un reporte generado por la herramienta.

### Secuencia para cerrar la verificación

1. Inspeccionar `package.json`, el lockfile, rutas registradas, configuración de Wrangler y migraciones. Si corresponde a npm con lockfile vigente, ejecutar `npm ci` en el workspace. Verificar los scripts `db:reset`, `test`, `build`, `test:e2e` y `test:load` antes de ejecutarlos. `db:reset` solo se usa en base local descartable.
2. Reproducir Vitest local, build y E2E con los datos de prueba. Buscar `playwright.config.ts`, `tests/e2e/matricula.spec.ts`, `tests/load/matricula-k6.js` y `scripts/run-load-test.mjs` como rutas reportadas. Registrar los archivos vigentes y enlazarlos de forma relativa desde el repositorio.
3. Validar con Wrangler y D1 de pruebas, usando los bindings propios del entorno y migraciones revisadas. La configuración remota debe contar con recursos y secretos de prueba autorizados. Aplicar migraciones a la base identificada, cargar únicamente semillas sintéticas verificadas y registrar la versión. Probar rutas y assets desde la URL real que se haya publicado.
4. Ejecutar la integración con Izipay Sandbox y reproducir aprobación, rechazo, duplicado y resultado incierto. Registrar el resultado de R2 privado si se habilita. Ejecutar k6 solo sobre el entorno de ensayo acordado, sin enviar carga al proveedor de pago. Contrastar el escenario faltante de 30 solicitudes por una vacante con el caso local de 25 por cinco.
5. Adjuntar el registro de los resultados y errores, incluida la distinción entre salida local de `worker.fetch`, prueba del runtime de Workers, integración remota y carga. Mantener las metas p95, integridad y frescura del informe como criterios de verificación hasta que existan métricas.

## Referencias técnicas

- [Cloudflare D1: API y batch transaccional](https://developers.cloudflare.com/d1/worker-api/d1-database/)
- [Cloudflare Workers: configuración de Wrangler](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Cloudflare Workers: Vitest](https://developers.cloudflare.com/workers/testing/vitest-integration/)
- [Cloudflare R2: API para Workers](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
