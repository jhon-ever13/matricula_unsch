# Plan de desarrollo, implementación y validación del Sistema de Matrícula UNSCH

**Proyecto:** Prototipo funcional de mejora del proceso de matrícula académica de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH)  
**Curso:** Arquitectura de Software  
**Estado:** Plan de trabajo y documentación inicial (no es un sistema ya implementado)  
**Fecha:** 17 de noviembre de 2026  
**Modalidad:** Proyecto académico con aplicación funcional y despliegue público de demostración.

> **Aclaración:** Este sistema será un **prototipo académico independiente**, con datos de ejemplo o autorizados. No se conectará a los sistemas institucionales reales ni procesará pagos reales sin permisos y credenciales oficiales. El nombre UNSCH indica el caso de estudio, no un servicio oficial de la universidad.

---

## Decisiones iniciales de arquitectura

### Objetivo

Implementar una aplicación web de matrícula que permita consultar la oferta académica, validar restricciones, registrar una matrícula, controlar las vacantes bajo concurrencia y administrar información básica. La aplicación deberá publicarse en un dominio o subdominio, disponer de código versionado y demostrar las pruebas solicitadas en el curso.

### Arquitectura elegida

**Monolito modular desplegado en Cloudflare**, con componentes separados por responsabilidad. Elegimos este enfoque en vez de microservicios para reducir la complejidad de despliegue, las comunicaciones distribuidas y los costos de una demostración académica. Se preservará la separación de módulos para poder evolucionar después.

| Capa o componente | Propuesta | Responsabilidad |
|---|---|---|
| Frontend | React + TypeScript + Vite | Pantallas de estudiante y administrador |
| Backend | Cloudflare Workers + Hono + TypeScript | API HTTP y reglas de negocio |
| Base de datos | Cloudflare D1 (SQLite) | Datos académicos, matrículas, vacantes y auditoría |
| Archivos | Cloudflare R2, solo si resulta necesario | Archivos de prueba, documentos o fichas generadas |
| Autenticación | Autenticación propia del prototipo, con roles y contraseñas hasheadas | Inicio de sesión y protección de operaciones |
| Pago | Simulador de estados; adaptador para Izipay Sandbox como extensión | Comprobación del requisito económico sin cobros reales |
| Caché | CDN de Cloudflare y caché selectiva en endpoints públicos | Acelerar recursos estáticos y consultas no sensibles |
| Control de vacantes | Operaciones condicionales y transacciones en D1 | Evitar sobreasignación y duplicidad |
| Gestión de despliegue | Wrangler | Desarrollo local, configuración y publicación |
| CI/CD | GitHub Actions o integración Git nativa de Cloudflare | Pruebas y despliegue automatizado |
| Pruebas | Vitest; pruebas API; Playwright; k6 | Unitarias, integración, E2E y carga |
| Repositorio | GitHub | Código, migraciones SQL, pruebas y documentación |
| Observabilidad | Logs y métricas disponibles en Cloudflare | Supervisión del prototipo y análisis de fallas |

**Nota:** No es obligatorio instalar Ubuntu Server, Nginx, PostgreSQL, Redis ni Docker para esta variante. Esas tecnologías pertenecían a la alternativa anterior basada en servidores. No se mezclan ambas infraestructuras sin una justificación.

### Vista de alto nivel

```mermaid
flowchart TB
    A[Estudiante / Administrador] --> B[Frontend React]
    B --> C[API Hono en Cloudflare Workers]
    C --> M1[Autenticación y roles]
    C --> M2[Oferta y validación académica]
    C --> M3[Matrícula y control de vacantes]
    C --> M4[Pagos y auditoría]
    M1 --> D[(Cloudflare D1)]
    M2 --> D
    M3 --> D
    M4 --> D
    C -.-> R[(R2 opcional)]
    M4 -. Sandbox, si hay acceso .-> P[Izipay]
    B --> E[Cloudflare CDN / HTTPS]
```

**Principio crítico:** D1 será la fuente de verdad para matrículas y vacantes; ninguna respuesta en caché tendrá autoridad para confirmar un cupo. El flujo de confirmación deberá verificar el resultado de las escrituras condicionales y de la transacción. Las garantías de concurrencia se comprobarán mediante pruebas, no solo con un diagrama.

---

# Actividades y entregables exigidos por el profesor

## 1. Identificación del problema y requerimientos

**Qué haremos**

- Describir el proceso actual de matrícula, sus actores y sus limitaciones conocidas, diferenciando hechos documentados de hipótesis de mejora.
- Identificar el problema central: alta demanda en periodos de matrícula, tiempos de respuesta y riesgo de errores al asignar vacantes.
- Definir objetivos y delimitar el prototipo: estudiantes, administración, oferta académica, pagos de prueba y control de vacantes.
- Redactar requerimientos funcionales (RF) y no funcionales (RNF), con prioridad y criterios de aceptación.
- Utilizar estructura académica configurable: facultad → escuela → programa → plan de estudios → cursos. Los planes y reglas reales deberán verificarse con documentos oficiales antes de cargarlos.

**RF mínimos:** autenticación; consulta de cursos y secciones; revisión de prerrequisitos, horarios, créditos y vacantes; confirmación; constancia; panel administrador; consulta del estado de pago.  
**RNF mínimos:** seguridad, rendimiento, consistencia, trazabilidad, accesibilidad, disponibilidad y escalabilidad.

**Entregables:** planteamiento del problema, alcance, matriz RF/RNF, actores y criterios de aceptación.

**Criterio de cumplimiento:** cada funcionalidad implementada tendrá al menos un RF asociado y una forma concreta de comprobarla.

## 2. Análisis y diseño del sistema

**Qué haremos**

- Describir los flujos del estudiante y del administrador.
- Diseñar casos de uso, historias de usuario y reglas de negocio.
- Elaborar prototipos de pantallas antes de programar.
- Crear el modelo entidad-relación (ER) y un diccionario de datos.
- Definir contratos de API: rutas, métodos, respuestas, errores y roles autorizados.

**Flujo principal del estudiante:** ingresar → consultar oferta académica → seleccionar secciones → validar restricciones → comprobar requisito de pago → confirmar matrícula → visualizar constancia.

**Entregables:** diagramas de casos de uso, flujos, wireframes, modelo ER, diccionario de datos y especificación inicial de API.

**Criterio de cumplimiento:** las pantallas, endpoints y tablas corresponden a casos de uso identificados; no se programan funciones sin definición básica.

## 3. Arquitectura de bajo y alto nivel

### Alto nivel (HLD)

- Elaborar **C4 Nivel 1: Contexto** (usuarios, sistema de matrícula y servicios externos simulados o autorizados).
- Elaborar **C4 Nivel 2: Contenedores** (frontend, Worker/API, D1, R2 opcional, pago de prueba, CDN).
- Mostrar el despliegue Cloudflare, dominio, HTTPS, dependencias y límites de confianza.

### Bajo nivel (LLD)

- Elaborar **C4 Nivel 3: Componentes** dentro del backend (autenticación, oferta, validaciones, pagos, matrícula, vacantes, auditoría).
- Diagramar la secuencia de confirmación de matrícula y la actualización de vacantes.
- Especificar transacciones SQL, restricciones UNIQUE, autorización, validación de entradas e invalidación de caché.
- Documentar decisiones arquitectónicas (ADR): por qué monolito modular, D1, Workers y caché selectiva.

**Entregables:** tres diagramas C4 actualizados, diagrama de secuencia, esquema de despliegue y ADR.

**Criterio de cumplimiento:** diagramas, código y despliegue describen **la misma** arquitectura.

## 4. Desarrollo basado en SDD

> En este plan se interpreta **SDD** como *Software Design Document / Software Design Description* (Documento de Diseño de Software). Si el profesor usa SDD con otro significado, se ajustará esta sección a su definición.

**Qué haremos**

1. Redactar el SDD con módulos, responsabilidades, interfaces, datos y reglas.
2. Definir historias y tareas a partir de dicho documento.
3. Desarrollar por incrementos verificables, conservando trazabilidad RF → diseño → código → pruebas.
4. Mantener actualizados el SDD y las decisiones arquitectónicas cuando se realicen cambios.

**Orden sugerido de implementación:**

1. Configuración del proyecto y conexión a D1.
2. Autenticación y roles.
3. Catálogo académico y panel administrador.
4. Oferta de cursos, secciones y horarios.
5. Validaciones académicas y matrícula.
6. Transacciones de control de vacantes y auditoría.
7. Pago simulado; Izipay Sandbox solo si se habilita.
8. Constancia, caché, observabilidad y mejoras finales.

**Estructura inicial del repositorio:**

```text
matricula-unsch/
├── apps/
│   ├── web/                  # React + TypeScript
│   └── api/                  # Worker + Hono
├── database/
│   ├── migrations/           # SQL versionado
│   └── seed/                 # Datos sintéticos
├── tests/
│   ├── integration/
│   ├── e2e/
│   └── load/
├── docs/
│   ├── SDD.md
│   ├── requirements.md
│   ├── architecture/
│   └── test-results/
├── .github/workflows/
├── README.md
└── .gitignore
```

**Entregables:** SDD versionado, código por módulos, documentación de endpoints y registro de cambios.

**Criterio de cumplimiento:** cada módulo entregado se puede ejecutar y probar; el documento de diseño refleja el sistema real.

## 5. Pruebas unitarias e integración

**Pruebas unitarias (Vitest):**

- Cálculo de créditos permitidos.
- Validación de prerrequisitos.
- Detección de cruces de horarios.
- Reglas de elegibilidad y pagos.
- Verificación de roles y permisos.

**Pruebas de integración:**

- API + D1 local de pruebas.
- Alta y consulta de cursos, secciones y matrículas.
- Confirmación y rollback ante fallos.
- No duplicar matrícula ni sobreasignar vacantes.
- Rechazo de solicitudes sin autorización.

**Entregables:** archivos de prueba, informe de ejecuciones, resultados aprobados/fallidos y defectos corregidos.

**Criterio de cumplimiento:** las pruebas se ejecutan automáticamente en CI y los casos críticos pasan.

## 6. Pruebas End to End (E2E)

**Herramienta:** Playwright.

**Escenarios:**

1. Estudiante inicia sesión y consulta cursos.
2. Selecciona secciones compatibles y confirma matrícula.
3. El sistema bloquea un curso por prerrequisito no aprobado.
4. El sistema rechaza un cruce de horarios.
5. Rechaza matrícula sin vacantes y no altera los registros.
6. Administrador crea o modifica la oferta autorizada.
7. Estado de pago simulado pendiente impide confirmar; aprobado habilita el siguiente paso.
8. Estudiante visualiza su constancia.

**Entregables:** scripts E2E, capturas o video de ejecución, reporte HTML y evidencias de fallos corregidos.

**Criterio de cumplimiento:** al menos los flujos principales completos pasan en un entorno de pruebas aislado.

## 7. Interfaz y experiencia de usuario (UI/UX)

**Pantallas mínimas:**

- Inicio de sesión.
- Inicio del estudiante con periodo académico.
- Cursos disponibles y filtros.
- Detalle de curso/sección: docente, horario, créditos y vacantes.
- Resumen previo y confirmación de matrícula.
- Estado de pago de prueba.
- Constancia o ficha de matrícula.
- Panel de administrador: cursos, secciones, vacantes y reportes básicos.

**Criterios de diseño:** interfaz responsiva, navegación consistente, formularios accesibles, mensajes de error entendibles, estados de carga y confirmación visual de operaciones.

**Entregables:** wireframes/prototipo visual, pantallas implementadas y evidencia en escritorio y móvil.

**Criterio de cumplimiento:** un usuario de prueba completa el proceso sin asistencia del desarrollador.

## 8. Escalabilidad del frontend y backend

**Frontend:**

- Compilar archivos estáticos optimizados, con rutas y carga diferida donde convenga.
- Servir recursos estáticos a través de la red de Cloudflare.
- Evitar llamadas innecesarias, comprimir recursos y controlar el tamaño del bundle.

**Backend:**

- Mantener la API sin estado de sesión en memoria del proceso.
- Usar módulos independientes, validación de entradas e índices adecuados.
- Evitar operaciones lentas o trabajo pesado durante la confirmación.
- Configurar límites por usuario/ruta para reducir abuso, cuando el entorno lo permita.
- Evaluar el comportamiento real de Workers y sus cuotas bajo carga.

**Entregables:** explicación de estrategia de escalabilidad, métricas de tiempo de respuesta y análisis de cuellos de botella.

**Criterio de cumplimiento:** hay evidencia de que el sistema responde bajo cargas definidas y de qué se debe mejorar si se superan.

## 9. Escalabilidad de base de datos

**Diseño D1:**

- Modelar y normalizar las tablas de estudiantes, programas, planes, cursos, prerrequisitos, periodos, secciones, horarios, matrículas, detalle, pagos y auditoría.
- Crear claves foráneas, restricciones UNIQUE, CHECK e índices sobre consultas frecuentes.
- Utilizar migraciones SQL y datos de prueba reproducibles.
- Evitar consultas N+1 y medir consultas frecuentes.
- Documentar límites de tamaño, rendimiento y escritura de D1; no asumir que una sola base de datos escalará indefinidamente.

**Control de concurrencia indispensable:**

- Validar el cupo en el momento de confirmar, no solo cuando se muestra en pantalla.
- Usar una actualización condicional de vacante y registrar matrícula en una operación transaccional coherente.
- Incorporar un identificador idempotente de confirmación y restricciones contra duplicados.
- Probar muchas solicitudes simultáneas sobre las últimas vacantes.
- Evaluar Durable Objects u otra estrategia de coordinación únicamente si las mediciones lo justifican.

**Entregables:** ERD, migraciones y semillas SQL, índices, pruebas de integridad, informe de consultas y concurrencia.

**Criterio de cumplimiento:** jamás se confirma un número de matrículas superior al cupo establecido durante las pruebas.

## 10. Configuración de dominio y/o subdominio, DNS y CDN

**Qué haremos**

- Publicar la versión de demostración en un subdominio propio, si se dispone de uno, por ejemplo `matricula-demo.jhoncode.online`; alternativamente usar el subdominio gratuito `*.workers.dev`.
- Configurar el enlace entre el Worker y el dominio o subdominio desde Cloudflare.
- Verificar resolución DNS, HTTPS y certificado TLS.
- Confirmar que Cloudflare sirve recursos estáticos y aplicar caché según su tipo.
- Identificar el prototipo como **demostración académica no oficial** para evitar confusión con el portal institucional.

**Entregables:** URL pública, capturas de DNS/HTTPS, configuración de rutas y pruebas de acceso.

**Criterio de cumplimiento:** la aplicación es accesible por HTTPS desde otro dispositivo y muestra la versión publicada.

## 11. Implementación de caché

**Estrategia propuesta:**

| Datos | ¿Cachear? | Consideración |
|---|---|---|
| JavaScript, CSS e imágenes versionadas | Sí | TTL largo y nombres con hash |
| Catálogo público de cursos y periodos | Sí, selectivamente | TTL corto e invalidación al editar |
| Horarios y docentes públicos | Sí, selectivamente | Evitar datos privados y actualizar cuando cambien |
| Vacantes visibles | Con mucha precaución | Pueden quedar desactualizadas; revalidar al confirmar |
| Historial personal, tokens y sesiones | No en caché pública | Respuestas privadas, `no-store` |
| Confirmación de matrícula y pagos | No | Siempre procesar en backend y BD |

**Qué haremos:** configurar caché de estáticos, seleccionar una consulta pública y demostrar resultados con/sin caché mediante métricas o encabezados observables. No cachear respuestas autenticadas compartidas.

**Entregables:** política de caché, pruebas de hit/miss cuando aplique y evidencia de invalidación o expiración.

**Criterio de cumplimiento:** la caché acelera consultas seleccionadas sin exponer información personal ni permitir confirmar vacantes inexistentes.

## 12. Integración y entrega continua (CI/CD)

**Qué haremos**

- Configurar ramas `main` y ramas de desarrollo/funcionalidad.
- Automatizar instalación de dependencias, lint, compilación, pruebas unitarias e integración.
- Publicar en un entorno de vista previa o pruebas, cuando la plataforma lo permita.
- Desplegar a producción de demostración únicamente si las verificaciones pasan.
- Almacenar tokens de Cloudflare y otras credenciales como secretos, nunca en el repositorio.
- Agregar un procedimiento de reversión a una versión anterior.

**Ejemplo del pipeline:**

```text
Push / Pull Request
        ↓
Lint + Typecheck
        ↓
Pruebas unitarias e integración
        ↓
Build frontend + backend
        ↓
Preview / validación
        ↓
Deploy (rama principal)
```

**Entregables:** workflow versionado en `.github/workflows/`, historial de ejecuciones y evidencia de despliegue exitoso.

**Criterio de cumplimiento:** un cambio aprobado y fusionado a `main` dispara la validación y despliegue configurados, sin pasos manuales de copia de archivos.

## 13. Pruebas de carga con k6

**Objetivo:** medir la capacidad del prototipo bajo condiciones controladas y verificar especialmente la consistencia de las vacantes.

**Escenarios a medir:**

- Consulta de cursos y horarios, con carga progresiva.
- Inicio de sesión y consultas autenticadas con usuarios de prueba.
- Confirmación de matrícula de varias personas sobre secciones con cupos limitados.
- Escenario de la **última vacante**, para comprobar que no existe sobreventa ni duplicación.

**Métricas:** solicitudes por segundo, latencia media, `p95`, porcentaje de errores, disponibilidad, registros confirmados y vacantes restantes.

**Metas iniciales de evaluación (a validar, no garantías):** `p95` de lecturas frecuentes ≤ 2 s bajo la carga de prueba acordada; 0 matrículas duplicadas; 0 vacantes sobreasignadas. El objetivo de disponibilidad del 99,9 % de la propuesta se evaluará documentalmente, porque no se demuestra con una prueba breve.

**Procedimiento:** comenzar con cargas pequeñas, incrementar de forma escalonada y registrar resultados; utilizar una base de datos y cuentas de prueba; respetar cuotas y políticas del proveedor. No ejecutar pruebas de estrés intensivas sobre servicios institucionales ni terceros.

**Entregables:** scripts `.js` de k6, parámetros de ejecución, resultados, gráficos, conclusiones y acciones de mejora.

**Criterio de cumplimiento:** entregar resultados medidos y reproducibles; si no se alcanza una meta, documentar el cuello de botella y el plan de corrección sin modificar las cifras.

## 14. Código fuente y base de datos en GitHub

**Qué publicaremos**

- Código frontend y backend.
- Migraciones SQL, esquema y semillas sintéticas de D1.
- Tests automatizados y scripts de k6.
- Diagramas de arquitectura y SDD.
- Archivo de ejemplo de variables de entorno, sin claves reales.
- README con instrucciones para ejecutar localmente y desplegar en Cloudflare.

**Qué no publicaremos:** contraseñas, tokens, claves de Izipay, secretos de sesión, datos personales reales, archivos `.env` privados o volcados reales de bases de datos.

**Entregables:** URL del repositorio GitHub, historial de commits, estructura de carpetas y README verificable.

**Criterio de cumplimiento:** otra persona puede clonar el repositorio, configurar credenciales propias, ejecutar las migraciones y levantar el prototipo siguiendo el README.

## 15. Informe final

**Estructura sugerida:**

1. Portada, resumen e introducción.
2. Identificación del problema y justificación.
3. Objetivos, alcance y limitaciones.
4. Requerimientos funcionales y no funcionales.
5. Análisis y diseño: procesos, casos de uso y modelo de datos.
6. SDD y decisiones de arquitectura.
7. Arquitectura C4 de alto y bajo nivel.
8. Implementación por módulos y tecnologías.
9. Seguridad, pagos de prueba, DNS/CDN y caché.
10. CI/CD y despliegue público.
11. Pruebas unitarias, integración y E2E.
12. Pruebas de carga k6 y análisis de resultados.
13. Evidencias: capturas, enlaces y código fuente.
14. Conclusiones, limitaciones y mejoras futuras.
15. Referencias y anexos.

**Entregables:** informe final (Word/PDF si el profesor lo exige), anexos de evidencias y enlaces al prototipo y repositorio.

**Criterio de cumplimiento:** cada afirmación de funcionamiento o rendimiento tiene evidencia; los valores propuestos y los resultados reales se distinguen claramente.

## 16. Presentación y dominio del tema

**Guion sugerido de demostración:**

1. **Problema (1 min):** concurrencia, vacantes y experiencia de matrícula.
2. **Solución (2 min):** arquitectura monolítica modular con Cloudflare y C4.
3. **Demo (4–6 min):** ingreso, oferta, validación, confirmación y panel administrador.
4. **Calidad (2 min):** pruebas unitarias, integración, E2E y CI/CD.
5. **Escalabilidad (2 min):** caché, D1, control de vacantes y resultados k6.
6. **Cierre (1 min):** beneficios, limitaciones y evolución futura.

**Preguntas para preparar:**

- ¿Por qué monolito modular y no microservicios?
- ¿Por qué Workers y D1 en vez de Ubuntu/Nginx/PostgreSQL?
- ¿Cómo se evita que dos alumnos ocupen la última vacante?
- ¿Qué datos se pueden cachear y cuáles no?
- ¿Qué ocurre si falla el pago o una transacción?
- ¿Cuál es la diferencia entre pruebas de integración, E2E y carga?
- ¿Qué limitaciones tiene la arquitectura escogida?
- ¿Qué demuestran realmente los resultados de k6?

**Entregables:** diapositivas, presentación del sistema en vivo, plan alternativo con capturas/video y dominio de las decisiones técnicas.

**Criterio de cumplimiento:** explicar el flujo completo, justificar las elecciones y reproducir una demostración sin depender de datos o sistemas reales de la universidad.

---

# Modelo de datos mínimo propuesto

| Tabla | Propósito |
|---|---|
| `usuarios` | Credenciales y roles del prototipo |
| `estudiantes` | Datos académicos básicos de estudiantes ficticios |
| `facultades` | Organización institucional configurable |
| `escuelas` | Escuelas profesionales |
| `programas` | Programas o especialidades |
| `planes_estudio` | Versiones de plan por programa |
| `cursos` | Catálogo de asignaturas |
| `plan_cursos` | Relación de cursos por plan, ciclo y créditos |
| `prerrequisitos` | Dependencias entre asignaturas |
| `periodos_academicos` | Semestre de matrícula |
| `secciones` | Oferta de curso por periodo, capacidad y docente |
| `horarios` | Días y horas de cada sección |
| `matriculas` | Cabecera de matrícula por estudiante y periodo |
| `detalle_matricula` | Secciones elegidas y confirmadas |
| `pagos` | Obligaciones y estados de prueba o Sandbox |
| `auditoria` | Registro de acciones críticas |

**Reglas fundamentales:** unicidad de matrícula por estudiante/periodo según el estado permitido; prohibición de secciones duplicadas; límites de créditos; prerrequisitos aprobados; ausencia de cruces; cupos no negativos; confirmación idempotente. La estructura precisa se definirá y validará en el diseño ER.

---

# Prioridades y fases de ejecución

| Fase | Puntos del profesor | Resultado verificable |
|---|---|---|
| **Fase 1 – Definición** | 1, 2 | Requerimientos, casos de uso, prototipo de interfaz y ER inicial |
| **Fase 2 – Diseño arquitectónico** | 3, 4 | C4, SDD, ADR y estructura del repositorio |
| **Fase 3 – MVP funcional** | 7, 14 y desarrollo de 4 | Login, catálogo, matrícula, vacantes y administración con D1 |
| **Fase 4 – Calidad** | 5, 6 | Pruebas unitarias, integración y E2E con evidencias |
| **Fase 5 – Plataforma** | 8, 9, 10, 11, 12 | Despliegue Cloudflare, DNS/HTTPS, caché y CI/CD |
| **Fase 6 – Rendimiento** | 13 | Resultados k6 y corrección de cuellos de botella |
| **Fase 7 – Cierre** | 15, 16 | Informe final, repositorio y exposición funcional |

**Nota sobre secuencia:** la UI/UX se diseña desde la fase 1 aunque se implemente en la fase 3; las pruebas se escriben progresivamente, no todas al final. CI/CD se configura tan pronto exista un repositorio ejecutable.

## Definición de “MVP terminado”

El prototipo está listo para la demostración principal cuando:

- [ ] Estudiante puede iniciar sesión con credenciales de prueba.
- [ ] Puede consultar cursos, secciones, horarios y vacantes.
- [ ] Se aplican las reglas académicas priorizadas.
- [ ] Puede realizar una matrícula válida y consultar la constancia.
- [ ] No se confirma una matrícula duplicada ni se sobreasignan vacantes.
- [ ] Administrador puede gestionar el catálogo/oferta de prueba.
- [ ] Pago de prueba permite estados `PENDIENTE`, `APROBADO` y `RECHAZADO`.
- [ ] Datos persisten en D1 y los esquemas son reproducibles desde migraciones.
- [ ] Existe al menos una prueba unitaria, de integración y E2E por flujo crítico.
- [ ] El sistema tiene una URL pública de demostración y repositorio GitHub.
- [ ] Se ejecuta y documenta al menos una prueba de carga con k6.
- [ ] Hay evidencia de pipeline CI/CD y política básica de caché.

---

# Riesgos y controles

| Riesgo | Prevención o alternativa |
|---|---|
| No disponer de acceso a sistemas institucionales | Usar usuarios y datos sintéticos; adaptadores para integraciones futuras |
| No conseguir credenciales Izipay Sandbox | Mantener simulador de pago y documentar el adaptador |
| Concurrencia en la última vacante | Restricciones, transacción D1, idempotencia y prueba específica de carrera |
| Exceder cuotas del plan gratuito | Pruebas graduales y control de uso; registrar límites encontrados |
| Caché muestra vacantes desactualizadas | TTL corto o no cachear vacantes; siempre revalidar al confirmar |
| Fuga de datos personales/credenciales | Datos ficticios, autorización, secretos en plataforma y no publicar `.env` |
| Diferencia entre propuesta y código real | Actualizar diagramas C4/SDD con cada decisión importante |
| No poder realizar demo en vivo | Capturas, registro de pruebas y video de respaldo |

---

# Primer trabajo que realizaremos

1. **Cerrar los requerimientos del MVP**, separando funciones obligatorias de extensiones.
2. **Diseñar el flujo y las pantallas** del estudiante y del administrador.
3. **Construir el modelo entidad-relación** con datos sintéticos basados en una estructura académica configurable.
4. **Actualizar el C4 y redactar el SDD** para la arquitectura de Cloudflare.
5. **Crear el repositorio y el esqueleto funcional** React + Hono + D1.

**Decisión pendiente de validar con el profesor:** confirmar el significado de “SDD” y si exige utilizar la pasarela Izipay real en modo Sandbox o basta con demostrar la integración mediante un simulador.

---

# Referencias técnicas principales

- Cloudflare Workers – Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Cloudflare D1 con Hono: https://developers.cloudflare.com/d1/examples/d1-and-hono/
- Cloudflare D1 – FAQ y límites: https://developers.cloudflare.com/d1/reference/faq/
- Cloudflare – dominios personalizados: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Cloudflare – Cache API: https://developers.cloudflare.com/workers/runtime-apis/cache/
- Cloudflare – CI/CD: https://developers.cloudflare.com/workers/ci-cd/
- Cloudflare – GitHub Actions: https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
- Hono para Cloudflare Workers: https://hono.dev/docs/getting-started/cloudflare-workers
- k6: https://grafana.com/docs/k6/latest/
- Playwright: https://playwright.dev/docs/intro
- Vitest: https://vitest.dev/guide/

*Este documento es un plan de ejecución. Las métricas, integraciones y funcionalidades descritas como objetivos deberán verificarse durante la implementación y las pruebas.*
