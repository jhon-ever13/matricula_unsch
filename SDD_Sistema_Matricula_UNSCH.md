# SDD — Sistema de Matrícula Académica UNSCH (Prototipo Funcional)

**Proyecto:** Sistema de Matrícula en Línea y Servicios Académicos — Caso de Estudio UNSCH  
**Curso:** Arquitectura de Software  
**Enfoque SDD:** *Spec-Driven Development* (especificaciones ejecutables y trazables) + *Software Design Document* (diseño modular verificable)  
**Estrategia de Ejecución:** *Local-First → Cloudflare Ready* (validado al 100% en entorno local con compatibilidad nativa hacia Cloudflare Workers + D1)  
**Anexo Evolutivo SDD (9 Facultades, 31 Escuelas y Series 100–700):** [SDD_Mejora_Base_Datos_UNSCH.md](file:///d:/matricula_unsch/SDD_Mejora_Base_Datos_UNSCH.md)  
**Fecha:** 17 de noviembre de 2026

> **Nota académica:** Este sistema es un prototipo académico independiente basado en el caso de estudio de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH). Opera con datos sintéticos reproducibles y un adaptador simulado de pagos.

---

## 0. Enfoque SDD y Estrategia *Local-First → Cloudflare Ready*

El presente documento gobierna la construcción del sistema bajo el principio **SDD**:
1. **Especificación antes que código (*Spec-Driven*):** cada requerimiento funcional (`RF-01`..`RF-12`) y no funcional (`RNF-01`..`RNF-08`) define su contrato de entrada/salida, regla invariante, ruta HTTP, componente visual y prueba automatizada asociada.
2. **Diseño de Software (*Design Document*):** el código se organiza en un **monolito modular** (`apps/api`, `apps/web`, `packages/shared`) donde la lógica pura de negocio es compartida y las escrituras críticas se ejecutan de manera atómica en SQLite / Cloudflare D1.
3. **Estrategia *Local-First*:** todo el desarrollo, pruebas unitarias, integración, E2E y carga (`k6`) corren de forma autónoma en entorno local mediante un adaptador `D1Database` sobre `node:sqlite` (`DatabaseSync` nativo de Node 24) y el servidor Hono, manteniendo idéntico código de dominio y migraciones SQL para el despliegue final en **Cloudflare Workers + D1 + Static Assets**.

---

## 1. Problema, Actores y Matriz de Requerimientos

### 1.1 Planteamiento del Problema
Durante los periodos regulares de matrícula, el sistema tradicional sufre picos de concurrencia en los primeros minutos de apertura de turnos, generando latencia elevada, riesgo de **sobreasignación de vacantes** (condiciones de carrera en los últimos cupos), errores de validación tardía de prerrequisitos o cruces de horario y baja visibilidad del estado real de pagos previos a la confirmación.

### 1.2 Actores
| Actor | Rol en Sistema | Responsabilidades Principales |
|---|---|---|
| **Estudiante** | `ESTUDIANTE` | Iniciar sesión, revisar perfil académico y condición (Regular / Tercio Superior / Observado), consultar oferta, simular/verificar pago, armar horario sin cruces, confirmar matrícula y descargar constancia oficial. |
| **Administrador OTI** | `ADMIN` | Gestionar catálogo de asignaturas, abrir secciones y horarios, ajustar capacidad de vacantes, supervisar/actualizar pagos y auditar operaciones críticas. |
| **Pasarela de Pago** | Externo / Simulado | Notificar estado económico (`PENDIENTE`, `APROBADO`, `RECHAZADO`) mediante puerto `PaymentGatewayPort` (implementado por `SimulatorPaymentAdapter` y preparado para `IzipaySandboxAdapter`). |

### 1.3 Requerimientos Funcionales (RF) y Trazabilidad

| ID | Requerimiento Funcional | Prioridad | Endpoint / Módulo | Verificación |
|---|---|---|---|---|
| **RF-01** | Autenticación por código de estudiante/usuario/DNI con contraseña hasheada (PBKDF2) y sesión JWT con rol. | Alta | `POST /api/auth/login`, `GET /api/auth/me` | Vitest Integración + Playwright #1 |
| **RF-02** | Consulta pública del portal, periodo académico vigente (`2025-I`) y turnos de matrícula. | Alta | `GET /api/public/portal` | Vitest Integración + k6 Lecturas |
| **RF-03** | Consulta de oferta académica filtrable por escuela, ciclo y búsqueda, mostrando docentes, horarios y vacantes en tiempo real. | Alta | `GET /api/offerings`, `GET /api/catalog/public-offerings` | Vitest Integración + Playwright #1 |
| **RF-04** | Validación de prerrequisitos aprobados en el Kardex antes de permitir seleccionar o confirmar un curso. | Alta | `@unsch/shared` + `POST /api/enrollments/validate` | Vitest Unit + Integración + Playwright #3 |
| **RF-05** | Detección en vivo y en backend de cruces de horario y duplicidad de asignaturas en la selección. | Alta | `detectScheduleConflicts` + Grilla Semanal UI | Vitest Unit + Playwright #4 |
| **RF-06** | Validación de límites de créditos según condición (`REGULAR`: 22, `TERCIO_SUPERIOR`: 26, `OBSERVADO`: 14). | Alta | `validateCreditLimits` | Vitest Unit + Integración |
| **RF-07** | Consulta y simulación de estados de pago (`PENDIENTE`, `APROBADO`, `RECHAZADO`) como requisito previo obligatorio. | Alta | `GET /api/payments/my-status`, `POST /api/payments/simulate` | Vitest Unit/Int + Playwright #7 |
| **RF-08** | Confirmación atómica e idempotente de matrícula sin sobreasignación ni doble matrícula por periodo. | Crítica | `POST /api/enrollments/confirm` (`env.DB.batch`) | Vitest Int (Carrera) + k6 Última Vacante |
| **RF-09** | Bloqueo explícito cuando una sección alcanza `0` vacantes sin alterar registros ni descontar otras secciones. | Crítica | `CHECK (vacantes_ocupadas <= capacidad_maxima)` | Vitest Rollback + Playwright #5 |
| **RF-10** | Emisión y visualización imprimible de la Constancia / Ficha Oficial de Matrícula con código único de verificación. | Alta | `GET /api/enrollments/my-receipt` + `/constancia` | Vitest Int + Playwright #2 y #8 |
| **RF-11** | Panel de Administración: alta de cursos/secciones/horarios, ajuste de vacantes, gestión de pagos e invalidación de caché. | Alta | `/api/admin/*` + `/admin` | Vitest RBAC + Playwright #6 |
| **RF-12** | Registro inmutable en tabla `auditoria` de inicios de sesión, pagos, confirmaciones, rechazos concurrentes y cambios administrativos. | Media | Módulo `audit` + `GET /api/admin/audit` | Vitest Int + Panel Admin |

### 1.4 Requerimientos No Funcionales (RNF)

| ID | Categoría | Especificación Verificable | Mecanismo Implementado |
|---|---|---|---|
| **RNF-01** | Seguridad | Contraseñas hasheadas con PBKDF2-SHA256 (100k iteraciones); tokens firmados HMAC-SHA256; RBAC estricto (`401`/`403`). | `apps/api/src/modules/auth/crypto.ts` + `middleware.ts` |
| **RNF-02** | Consistencia | `0` matrículas duplicadas y `0` sobreasignaciones de vacantes bajo solicitudes concurrentes. | `UNIQUE`, `CHECK`, `idempotency_key` y `env.DB.batch()` |
| **RNF-03** | Rendimiento | Lecturas frecuentes `p95 <= 2000 ms` bajo carga de prueba controlada en `k6`. | Consultas indexadas SQL + caché selectiva (`30s` TTL) |
| **RNF-04** | Caché y Privacidad | Respuestas públicas cacheadas con `X-Cache-Status: HIT/MISS`; rutas autenticadas con `Cache-Control: private, no-store`. | `apps/api/src/modules/cache/cache.service.ts` |
| **RNF-05** | Usabilidad y UI | Interfaz responsiva fiel a la paleta granate/dorado UNSCH y diferenciación semántica de sesiones (Teoría/Lab/Taller). | Tailwind CSS v4/v3 + tokens `paleta_colores.md` |
| **RNF-06** | Trazabilidad | Cada cambio de esquema versionado en SQL y cada acción crítica registrada en `auditoria`. | `database/migrations/` + `audit` |
| **RNF-07** | Portabilidad Cloud | Misma base SQL y código Hono ejecutable en local (`node:sqlite`) y Cloudflare (`wrangler deploy`). | Adaptador `D1Database` + `wrangler.jsonc` |
| **RNF-08** | Automatización | Pruebas unitarias, integración, E2E y compilación ejecutables automáticamente en CI. | `.github/workflows/ci-cd.yml` |

---

## 2. Arquitectura C4 y Flujo Transaccional

### 2.1 C4 Nivel 1 — Contexto del Sistema

```mermaid
flowchart LR
    EST[Estudiante UNSCH] -->|Consulta oferta, arma horario, paga y confirma| SYS[Sistema de Matrícula UNSCH]
    ADM[Administrador OTI] -->|Gestiona catálogo, vacantes, pagos y auditoría| SYS
    SYS -->|Verifica / simula estado económico| PAY[Pasarela de Pago\nSimulador / Izipay Sandbox]
```

### 2.2 C4 Nivel 2 — Contenedores

```mermaid
flowchart TB
    USR[Navegador Web / Móvil] -->|HTTPS / Static Assets| WEB[Frontend SPA\nReact + TypeScript + Tailwind]
    WEB -->|JSON REST /api/*| API[Backend Monolito Modular\nHono en Cloudflare Workers / Node Local]
    API -->|SQL + Transacciones Batch| DB[(Base de Datos D1 / SQLite\n17 Tablas + Constraints)]
    API -.->|Cache Selectiva Catálogo| CACHE[(Cache en Edge / Memoria)]
    API -->|Puerto PaymentGatewayPort| PAY[Adaptador de Pago\nSimulador / Izipay]
```

### 2.3 C4 Nivel 3 — Componentes del Backend (`apps/api/src/modules/`)

```mermaid
flowchart TB
    ROUTER[Hono App Router + Error Handler] --> AUTH[auth: PBKDF2, JWT HMAC, RBAC]
    ROUTER --> CACHE[cache: TTL 30s + X-Cache-Status + Invalidation]
    ROUTER --> CATALOG[catalog & offerings: Oferta, Horarios y Prerrequisitos]
    ROUTER --> PAY[payments: PaymentGatewayPort + Simulador]
    ROUTER --> ENR[enrollment: Validación + Confirmación Batch + Constancia]
    ROUTER --> ADMIN[admin: Cursos, Secciones, Vacantes, Pagos]
    CATALOG --> SHARED[@unsch/shared: Reglas Puras + Zod]
    ENR --> SHARED
    ENR --> AUDIT[audit: Registro de Eventos Críticos]
    ADMIN --> AUDIT
    ADMIN --> CACHE
    AUTH --> DB[(D1Database Adapter)]
    CATALOG --> DB
    PAY --> DB
    ENR --> DB
    ADMIN --> DB
    AUDIT --> DB
```

### 2.4 Secuencia de Confirmación Atómica de Matrícula (Última Vacante)

```mermaid
sequenceDiagram
    actor E as Estudiante
    participant UI as Frontend React
    participant API as Hono API (/confirm)
    participant DB as D1 / SQLite (Batch)

    E->>UI: Clic en "Confirmar Matrícula" (idempotencyKey UUID)
    UI->>API: POST /api/enrollments/confirm { seccionIds, idempotencyKey }
    API->>DB: SELECT matricula existente por idempotency_key o (estudiante_id, periodo_id)
    alt Ya existe por idempotency_key
        DB-->>API: Matrícula previa CONFIRMADA
        API-->>UI: 200 OK (Retorna constancia idempotente)
    else Nueva solicitud
        API->>DB: Verificar pago APROBADO, kardex, créditos, horarios y cupo preliminar
        API->>DB: env.DB.batch() [BEGIN IMMEDIATE]
        Note over DB: 1. INSERT INTO matriculas (UNIQUE estudiante_id, periodo_id)<br/>2. UPDATE secciones SET vacantes_ocupadas = vacantes_ocupadas + 1 (CHECK <= capacidad)<br/>3. INSERT INTO detalle_matricula<br/>4. INSERT INTO auditoria
        alt Todas las secciones tienen cupo
            DB-->>API: COMMIT exitoso
            API->>API: Invalidar caché pública de oferta
            API-->>UI: 201 Created + Constancia Oficial
        else Alguna sección llegó a capacidad_maxima (CHECK constraint failed)
            DB-->>API: ROLLBACK automático completo
            API->>DB: Registrar RECHAZO en auditoria
            API-->>UI: 409 Conflict (SECCION_SIN_VACANTES)
        end
    end
```

---

## 3. Modelo de Datos ER y Diccionario Resumido (17 Tablas)

```mermaid
erDiagram
    facultades ||--o{ escuelas : contiene
    escuelas ||--o{ programas : ofrece
    programas ||--o{ planes_estudio : versiona
    planes_estudio ||--o{ plan_cursos : estructura
    cursos ||--o{ plan_cursos : pertenece
    plan_cursos ||--o{ prerrequisitos : exige
    cursos ||--o{ prerrequisitos : es_requisito
    usuarios ||--o| estudiantes : perfil
    programas ||--o{ estudiantes : cursa
    planes_estudio ||--o{ estudiantes : sigue
    estudiantes ||--o{ kardex_aprobados : aprueba
    cursos ||--o{ kardex_aprobados : historial
    cursos ||--o{ secciones : oferta
    periodos_academicos ||--o{ secciones : agrupa
    secciones ||--o{ horarios : programa
    estudiantes ||--o{ pagos : realiza
    periodos_academicos ||--o{ pagos : corresponde
    estudiantes ||--o{ matriculas : registra
    periodos_academicos ||--o{ matriculas : periodo
    matriculas ||--o{ detalle_matricula : incluye
    secciones ||--o{ detalle_matricula : ocupa
    usuarios ||--o{ auditoria : genera
```

### Reglas de Integridad en Base de Datos (`0001_initial_schema.sql`)
- `secciones`: `CHECK (capacidad_maxima > 0)` y `CHECK (vacantes_ocupadas >= 0 AND vacantes_ocupadas <= capacidad_maxima)`.
- `matriculas`: `UNIQUE (estudiante_id, periodo_id)` (impide doble matrícula activa en un mismo semestre) y `UNIQUE (idempotency_key)`.
- `detalle_matricula`: `UNIQUE (matricula_id, seccion_id)`.
- `pagos`: `UNIQUE (estudiante_id, periodo_id)` y `estado IN ('PENDIENTE','APROBADO','RECHAZADO')`.
- **Compatibilidad Cloudflare D1:** Las migraciones SQL omiten explícitamente `BEGIN TRANSACTION` y `COMMIT`, delegando la atomicidad al método `batch()` de D1.

---

## 4. Contratos API, Seguridad y Política de Caché

### 4.1 Endpoints Principales
- **Públicos:** `GET /api/health`, `GET /api/public/portal` (`X-Cache-Status`), `GET /api/catalog/public-offerings` (`X-Cache-Status`), `POST /api/auth/login`.
- **Estudiante (`ESTUDIANTE` o `ADMIN`):** `GET /api/auth/me`, `GET /api/offerings`, `GET /api/payments/my-status`, `POST /api/payments/simulate`, `POST /api/enrollments/validate`, `POST /api/enrollments/confirm`, `GET /api/enrollments/my-receipt`.
- **Administrador (`ADMIN`):** `GET /api/admin/overview`, `POST /api/admin/courses`, `POST /api/admin/sections`, `PATCH /api/admin/sections/:id/capacity`, `PATCH /api/admin/payments/:id`, `GET /api/admin/audit`.

### 4.2 Política de Caché Selectiva
| Tipo de Recurso | Directiva HTTP | Comportamiento |
|---|---|---|
| Assets compilados Vite (`*.js`, `*.css`) | `public, max-age=31536000, immutable` | Caché larga en CDN Cloudflare por hash de contenido |
| Portal público y catálogo de oferta pública | `public, max-age=30` + `X-Cache-Status` | TTL corto de 30 s; invalidación automática al editar vacantes o confirmar matrícula |
| Perfil, pagos, oferta personalizada, constancia y auditoría | `private, no-store` | Nunca se almacenan en caché compartida |

---

## 5. Sistema de Diseño UI/UX Institucional (Plantilla Stitch + `paleta_colores.md`)

El frontend preserva fielmente la estructura, tipografía (`Inter` + `Material Symbols Outlined`) y tokens Tailwind de la plantilla HTML institucional UNSCH y los combina con los colores funcionales de `paleta_colores.md`:

| Categoría | Token | Hex | Uso Exacto |
|---|---|---|---|
| **Identidad Primaria** | `primary` / `primary-container` | `#490009` / `#6B1119` | Header institucional, botón *Ingresar al Sistema*, CTA *Confirmar Matrícula* y bloques de **Teoría** |
| **Hover / Profundo** | `granate-deep` / `granate-hover` | `#4A0E17` / `#560E14` | Hero banner de portada y estados hover interactivos |
| **Acento Dorado** | `secondary-container` / `tercio` | `#FECE57` / `#D97706` | Badges de **Tercio Superior**, alertas *EN CURSO* y distintivos de excelencia |
| **Superficies** | `surface` / `surface-container-lowest` / `surface-container-low` | `#F7F9FB` / `#FFFFFF` / `#F2F4F6` | Lienzo general, tarjetas de cursos/horarios/constancia y contenedores secundarios |
| **Tipología Horaria** | Teoría / Lab-Práctica / Taller | `#6B1119` / `#2563EB` (`#EFF6FF`) / `#047857` (`#F0FDF4`) | Bloques semanales diferenciados visualmente en la grilla Lunes–Sábado |
| **Semántica Estados** | Éxito (`0 cruces`) / Alerta / Error | `#10B981` (`#ECFDF5`) / `#F59E0B` (`#FFFBEB`) / `#EF4444` (`#FEF2F2`) | Validación en tiempo real de horario, pagos y agotamiento de vacantes |

### Mapa de Pantallas Implementadas
1. **Portal Institucional y Acceso (`/`)**: Replica integral de la plantilla Stitch (Hero `2025-I`, Login sticky con selector rápido de cuentas demo, 16 servicios académicos con pestañas segmentadas y buscador, turnos Bento y footer institucional).
2. **Panel del Estudiante (`/estudiante`)**: Perfil curricular, condición académica, promedio, Kardex de cursos aprobados, estado de pago y progreso del proceso.
3. **Catálogo, Armador y Grilla Horaria (`/matricula`)**: Filtros, verificación de prerrequisitos/cupos en tiempo real, grilla semanal interactiva coloreada por tipo de sesión y barra de créditos.
4. **Resumen Previo y Confirmación (Modal en `/matricula`)**: Revisión final de asignaturas, créditos, costo cero de cruces y envío idempotente.
5. **Estado y Simulador de Pago (`/pagos`)**: Simulación interactiva (`APROBADO`, `PENDIENTE`, `RECHAZADO`) con modal estilo Izipay Sandbox.
6. **Constancia / Ficha Oficial de Matrícula (`/constancia`)**: Ficha imprimible (`@media print`) con sello digital y código de verificación único.
7. **Panel Administrador OTI (`/admin`)**: KPIs, alta de cursos/secciones/horarios, ajuste de vacantes con invalidación de caché, control de pagos y auditoría.

---

## 6. Verificación Automatizada y Conexión Final a Cloudflare

### 6.1 Cobertura de Pruebas Planeada
- **Vitest (Unitarias):** cálculo de créditos por condición, prerrequisitos, cruces horarios y elegibilidad por pago.
- **Vitest (Integración API + D1 Local):** login, RBAC (`403` a estudiantes en rutas admin), `HIT`/`MISS` de caché e invalidación, rollback atómico multi-sección, idempotencia y carrera concurrente de 15 peticiones sobre 3 vacantes.
- **Playwright E2E (Chrome local):** los **8 escenarios** completos de estudiante y administrador.
- **k6 (Carga y Concurrencia):** lecturas progresivas del catálogo y carrera de **25 VUs simultáneos por 5 vacantes** verificando `0` sobreasignaciones y `0` duplicados.

### 6.2 Guía Rápida para Conectar Cloudflare (Paso Final del Proyecto)
Cuando se conecte la cuenta real de Cloudflare:
```bash
# 1. Autenticar Wrangler
npx wrangler login

# 2. Crear la base D1 remota y copiar el database_id en apps/api/wrangler.jsonc
npx wrangler d1 create matricula-unsch-db

# 3. Aplicar migraciones y semilla sintética en remoto
npx wrangler d1 migrations apply matricula-unsch-db --remote
npx wrangler d1 execute matricula-unsch-db --remote --file=database/seed/0001_seed_unsch.sql

# 4. Configurar secreto JWT y desplegar (Frontend estático + Worker API)
npx wrangler secret put JWT_SECRET
npm run build
npm run deploy:cf -w @unsch/api
```

### 6.3 Resultados Reales de Ejecución Local

Resultados observados tras ejecutar la verificación en entorno local (`Node.js v24.11.1` + `node:sqlite`):

| Verificación | Comando | Resultado Real Observado |
|---|---|---|
| Esquema D1 y semilla UNSCH | `npm run db:reset` | **OK (`exit 0`)** — `{"facultades":2,"cursos":14,"secciones":14,"usuarios":30,"estudiantes":29}` |
| Suite Unitaria + Integración | `npm test` | **10 / 10 pruebas aprobadas (`0` fallos, `1072 ms`)** |
| Carrera de última vacante (Integración) | `npm test` (25 solicitudes concurrentes sobre 5 cupos de `IS-408 K`) | **`5` confirmados (`201`) / `20` rechazados (`409`) — `0` sobreasignaciones** |
| Rollback atómico multi-sección | `npm test` (`[IS-341 A, IS-401 B agotada]`) | **`409 SECCION_SIN_VACANTES` — `vacantes_ocupadas` de `IS-341 A` sin alterar** |
| Caché selectiva e invalidación | `npm test` y `worker.fetch` | **`X-Cache-Status: MISS → HIT`, invalidación en mutación Admin → `MISS`; rutas privadas `private, no-store`** |
| Worker + Static Assets en proceso | `worker.fetch` sobre `/`, `/styles.css`, `/app.js`, `/api/health` | **`200 OK` en todos los recursos estáticos y API** |

> **Suites implementadas y pendientes de ejecución fuera del sandbox** (requieren instalación de dependencias npm y apertura de puerto TCP local): `npm install && npm run build`, `npm run test:e2e` ([playwright.config.ts](file:///d:/matricula_unsch/playwright.config.ts) + [matricula.spec.ts](file:///d:/matricula_unsch/tests/e2e/matricula.spec.ts)) y `npm run test:load` ([matricula-k6.js](file:///d:/matricula_unsch/tests/load/matricula-k6.js) + [run-load-test.mjs](file:///d:/matricula_unsch/scripts/run-load-test.mjs)). Ver detalle en [evidencia-pruebas-locales.md](file:///d:/matricula_unsch/docs/test-results/evidencia-pruebas-locales.md).
