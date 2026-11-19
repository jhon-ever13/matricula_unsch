# SDD — Mejora de Base de Datos y Estructura Institucional UNSCH (9 Facultades, 31 Escuelas, 39 Planes y Series 100–700)

**Documento anexo al SDD principal:** [SDD_Sistema_Matricula_UNSCH.md](file:///d:/matricula_unsch/SDD_Sistema_Matricula_UNSCH.md)  
**Fuente curricular oficial:** [planes_estudio_unsch_por_series.md](file:///d:/matricula_unsch/planes_estudio_unsch_por_series.md)  
**Esquema base:** [0001_initial_schema.sql](file:///d:/matricula_unsch/database/migrations/0001_initial_schema.sql)  
**Generador y semilla institucional:** [generate-curriculos-seed.mjs](file:///d:/matricula_unsch/scripts/generate-curriculos-seed.mjs) → [0002_seed_estructura_unsch.sql](file:///d:/matricula_unsch/database/seed/0002_seed_estructura_unsch.sql)  
**Fecha:** 17 de noviembre de 2026

---

## 1. Propósito y Motivación SDD

La versión inicial del prototipo modelaba 2 facultades, 2 escuelas y un rango genérico de ciclos (`1..12`), mostrando una lista plana de asignaturas en el Panel Administrador. En la realidad académica de la **Universidad Nacional de San Cristóbal de Huamanga (UNSCH)** ([planes_estudio_unsch_por_series.md](file:///d:/matricula_unsch/planes_estudio_unsch_por_series.md)):

1. La universidad se organiza en **9 Facultades** y **31 Escuelas Profesionales**, las cuales agrupan **39 Planes de Estudio / Especialidades oficiales** (incluyendo especialidades diferenciadas en *Arqueología e Historia* [2], *Ciencias Físico-Matemáticas* [3], *Biología* [3] y *Educación Secundaria* [4]).
2. Las asignaturas y matrícula se estructuran por **Series (`100` a `700`)** divididas en **Semestre Impar** y **Semestre Par**:
   - **Carreras de 5 años (26 escuelas):** Series **`100` a `500`** (Ciclos I–X — incluye Currículos 2026 de *Ingeniería Ambiental*, *Arquitectura* y *Psicología*).
   - **Carreras de 6 años (4 escuelas):** Series **`100` a `600`** (Ciclos I–XII — *Medicina Veterinaria*, *Derecho*, *Obstetricia* y *Farmacia y Bioquímica*).
   - **Carrera de 7 años (1 escuela):** Series **`100` a `700`** (Ciclos I–XIV — *Medicina Humana*, con Internado Médico I y II de `20` créditos en Serie `700`).
3. Las siglas compartidas entre carreras (Estudios Generales como `LE-181`, `MA-181` y `201` siglas departamentales con nombres propios por escuela) se resuelven sin duplicar códigos ni perder el nombre oficial mediante `plan_cursos.nombre_asignatura` y el aislamiento de `secciones` por `(curso_id, periodo_id, escuela_id, codigo_seccion)`.

---

## 2. Matriz Oficial de las 9 Facultades, 31 Escuelas y 39 Planes UNSCH

| ID | Facultad | Sigla | Escuelas Profesionales (ID) | Planes/Esp. | Prefijo | Años | Serie Máxima |
|---|---|---|---|---|---|---|---|
| 1 | **Facultad de Ingeniería de Minas, Geología y Civil** | `FIMGC` | Ing. Sistemas (`1`), Ing. Minas (`3`), Ing. Civil (`4`), Ciencias Físico-Matemáticas (`5`), Arquitectura (`6`) | 7 planes | `IS`, `MI`, `IC`, `FM`, `AR` | 5 | `500` |
| 2 | **Facultad de Ciencias Económicas, Administrativas y Contables** | `FCEAC` | Administración de Empresas (`2`), Contabilidad y Auditoría (`7`), Economía (`8`) | 3 planes | `AD`, `CO`, `EC` | 5 | `500` |
| 3 | **Facultad de Ciencias Agrarias** | `FCA` | Agronomía (`9`), Ing. Agrícola (`10`), Medicina Veterinaria (`11`), Ing. Agroforestal (`12`) | 4 planes | `AG`, `IA`, `MV`, `AF` | 5 / **6** (Vet.) | `500` / **`600`** |
| 4 | **Facultad de Ciencias Biológicas** | `FCB` | Biología (`13` — *Microbiología*, *Biotecnología*, *Ecología y RR. NN.*) | 3 planes | `BI` | 5 | `500` |
| 5 | **Facultad de Ciencias de la Educación** | `FCE` | Educación Inicial (`14`), Primaria (`15`), Secundaria (`16` — 4 esp.), Física (`17`) | 7 planes | `EI`, `EP`, `ES`, `EF` | 5 | `500` |
| 6 | **Facultad de Ciencias de la Salud** | `FCS` | Obstetricia (`18`), Enfermería (`19`), Farmacia y Bioquímica (`20`), Medicina Humana (`21`), Psicología (`22`) | 5 planes | `OB`, `EN`, `FB`, `MH`, `PS` | 5 / **6** / **7** | `500` / **`600`** / **`700`** |
| 7 | **Facultad de Ciencias Sociales** | `FCSOC` | Antropología Social (`23`), Arqueología e Historia (`24` — 2 esp.), Trabajo Social (`25`), Ciencias de la Comunicación (`26`) | 5 planes | `AS`, `AH`, `TS`, `CC` | 5 | `500` |
| 8 | **Facultad de Derecho y Ciencias Políticas** | `FDCP` | Derecho (`27`) | 1 plan | `DE` | **6** | **`600`** |
| 9 | **Facultad de Ingeniería Química y Metalurgia** | `FIQM` | Ing. Química (`28`), Ing. Industrias Alimentarias (`29`), Ing. Agroindustrial (`30`), Ing. Ambiental (`31`) | 4 planes | `IQ`, `II`, `AI`, `AM` | 5 | `500` |

**Totales oficiales cargados:** **`9` Facultades • `31` Escuelas Profesionales • `39` Programas • `39` Planes de Estudio activos • `1,778` cursos únicos (`2,576` asignaturas por plan, incluyendo `2,562` asignaturas concretas del documento oficial más `14` base de demostración/pruebas) • `197` secciones activas en `2025-I`**.

---

## 3. Modelo Curricular de Series (`100`–`700`) y Paridad Semestral

Cada asignatura dentro de un `plan_cursos` queda clasificada de forma determinística por `(serie, paridad_semestre)` y su ciclo equivalente:

| Serie UNSCH | Semestre `IMPAR` | Semestre `PAR` | Regla de Validación por Escuela |
|---|---|---|---|
| **Serie `100`** | Ciclo `1` (ej. `IS-141`) | Ciclo `2` (ej. `IS-142`) | Permitida en las 31 escuelas |
| **Serie `200`** | Ciclo `3` (ej. `IS-241`) | Ciclo `4` (ej. `AD-202`) | Permitida en las 31 escuelas |
| **Serie `300`** | Ciclo `5` (ej. `IS-301`) | Ciclo `6` (ej. `IS-341`) | Permitida en las 31 escuelas |
| **Serie `400`** | Ciclo `7` (ej. `IS-401`) | Ciclo `8` (ej. `IS-405`) | Permitida en las 31 escuelas |
| **Serie `500`** | Ciclo `9` (ej. `IS-501`) | Ciclo `10` (ej. `IS-502`) | Permitida en las 31 escuelas |
| **Serie `600`** | Ciclo `11` (ej. `DE-601`, `AR-601`) | Ciclo `12` (ej. `DE-602`) | Solo escuelas con `serie_maxima >= 600` |
| **Serie `700`** | Ciclo `13` (ej. `MH-701`) | Ciclo `14` (ej. `MH-702`) | Solo escuelas con `serie_maxima = 700` (*Medicina Humana*) |

### Fórmulas Puras Implementadas en `@unsch/shared`
- `seriesToCycle(serie, paridad)` = `(serie / 100 - 1) * 2 + (paridad === 'IMPAR' ? 1 : 2)`
- `cycleToSeries(ciclo)` = `{ serie: Math.ceil(ciclo / 2) * 100, paridad: ciclo % 2 === 1 ? 'IMPAR' : 'PAR' }`
- **Invariante de negocio:** Al registrar una asignatura vía `POST /api/admin/courses`, el backend verifica `plan_cursos.serie <= escuelas.serie_maxima`. Si se intenta registrar Serie `600` o `700` en una escuela de 5 años (`serie_maxima = 500`), responde `400 Bad Request` (`code: 'SERIE_FUERA_DE_RANGO'`).

---

## 4. Evolución del Modelo Entidad-Relación (ER) y DDL SQLite/D1

```mermaid
erDiagram
    facultades ||--o{ escuelas : agrupa
    escuelas {
        int id PK
        int facultad_id FK
        text codigo UK
        text nombre
        text prefijo_curso
        int duracion_anios "CHECK 5..7"
        int serie_maxima "CHECK IN (500,600,700)"
    }
    escuelas ||--o{ programas : ofrece
    programas ||--o{ planes_estudio : versiona
    planes_estudio ||--o{ plan_cursos : organiza
    cursos ||--o{ plan_cursos : pertenece
    plan_cursos {
        int id PK
        int plan_id FK
        int curso_id FK
        text nombre_asignatura
        int ciclo "CHECK 1..14"
        int serie "CHECK IN (100..700)"
        text paridad_semestre "CHECK IN (IMPAR,PAR)"
        int creditos "CHECK 0..24"
        text tipo
    }
    escuelas ||--o{ secciones : aisla_vacantes
    secciones {
        int id PK
        int curso_id FK
        int periodo_id FK
        int escuela_id FK
        text codigo_seccion "UNIQUE(curso,periodo,escuela,sec)"
        int capacidad_maxima
        int vacantes_ocupadas
    }
    estudiantes {
        int id PK
        int usuario_id FK
        int ciclo_actual "CHECK 1..14"
        int serie_actual "CHECK IN (100..700)"
    }
```

### Índices para Consultas Jerárquicas y Aislamiento en D1
- `idx_escuelas_facultad ON escuelas(facultad_id)`
- `idx_plan_cursos_plan_serie ON plan_cursos(plan_id, serie)`
- `idx_secciones_periodo_escuela ON secciones(periodo_id, escuela_id)`

---

## 5. Contratos API y Exploración Jerárquica en Panel Administrador (`/admin`)

1. **`GET /api/catalog/estructura`** (Público, caché selectiva `30s` con `X-Cache-Status: HIT | MISS`):
   Retorna el árbol institucional completo de las **9 Facultades** con sus **31 Escuelas**, `prefijoCurso`, `duracionAnios`, `serieMaxima`, `planActivoId`, métricas y el arreglo `planes: SchoolPlanSummary[]` con los **39 planes/especialidades oficiales**.
2. **`GET /api/admin/overview?facultadId=&escuelaId=&planId=&serie=`** (Rol `ADMIN` obligatorio):
   Retorna siempre `facultades` (árbol completo) + `filtrosAplicados` + `cursos` (`COALESCE(pc.nombre_asignatura, c.nombre)`) y `secciones` aisladas por `escuela_id`. Sin parámetros, muestra por defecto la escuela principal `EPIS` (`planId = 1`).
3. **`POST /api/admin/courses`** (Rol `ADMIN` obligatorio):
   Acepta `{ codigo, nombre, creditos (0..24), tipo, planId, serie, paridadSemestre }` (o `ciclo`), valida `serie <= escuela.serie_maxima`, reutiliza el registro base en `cursos` si la sigla ya existía en otra escuela guardando `nombre_asignatura` propio en `plan_cursos`, y registra en `auditoria`.
4. **Flujo Visual en Cascada (`/admin` y `/matricula`):**
   - En `/admin`: selector en cascada **Facultad (9) → Escuela Profesional (31) → Especialidad/Plan (39 cuando aplica) → Píldoras dinámicas de Serie (`100`..`serieMaxima`)**, más tabla buscable **"Plan de Estudios Oficial por Series"** con botón **"Usar en Sección"**.
   - En `/matricula`: cada asignatura muestra el badge **`Serie XXX • IMPAR/PAR`**, el estudiante puede filtrar por Serie UNSCH y los cursos se ordenan priorizando aquellos con secciones abiertas en `2025-I`.

---

## 6. Resultados Reales Verificados de la Mejora de Base de Datos

| Verificación | Comando / Prueba | Resultado Real Observado |
|---|---|---|
| Generador Curricular Oficial | `npm run db:generate-seed` | **OK (`exit 0`)** — `39` planes procesados, `2,650` registros leídos de `planes_estudio_unsch_por_series.md`, `2,562` asignaturas concretas generadas (`88` ranuras genéricas `Electivo`/`Electiva` omitidas), `1,764` cursos únicos nuevos, `183` secciones y `357` horarios |
| Inicialización Completa SQLite/D1 | `npm run db:reset` | **OK (`exit 0`)** — `{"facultades":9,"escuelas":31,"programas":39,"planes":39,"cursos":1778,"planCursos":2576,"secciones":197,"usuarios":30,"estudiantes":29}` |
| Reglas de Series y Suites Unitarias/Integración | `npm test` | **Aprobado (`12 / 12` en `1544.67 ms`)** — valida las `31` escuelas (`>= 50` cursos c/u), los `39` planes, Series `100..700`, `MH-781`/`MH-782` (20 cr.), rechazo `400 SERIE_FUERA_DE_RANGO` en `EPIS`, y aislamiento de secciones en curso compartido (`LE-181`) |
| Rendimiento en Proceso Local | `worker.fetch` sobre `local.sqlite` | `/api/admin/overview`: **`6.31 ms` (`200 OK`)** • `/api/offerings`: **`2.28 ms` (`200 OK`)** • `/api/catalog/estructura`: **`0.92 ms` (`200 OK`)** |
| Sintaxis Bundle Frontend | `node --check apps/web/dist/app.js` | **OK (`exit 0`)** |
