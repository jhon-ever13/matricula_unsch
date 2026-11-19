# Especificación de Requerimientos y Casos de Uso — Matrícula UNSCH

## 1. Casos de Uso Principales

| ID | Caso de Uso | Actor | Precondición | Flujo Principal |
|---|---|---|---|---|
| **CU-01** | Iniciar Sesión Institucional | Estudiante / Admin | Cuenta activa en `usuarios` | Ingresa código/usuario y contraseña; el backend verifica hash PBKDF2 y emite JWT con rol. |
| **CU-02** | Consultar Oferta Académica | Estudiante | Sesión iniciada | Consulta asignaturas del periodo `2025-I`, secciones, horarios, vacantes disponibles y estado de prerrequisitos según su Kardex. |
| **CU-03** | Simular / Validar Pago | Estudiante / Admin | Sesión iniciada | Consulta obligación del periodo y cambia/valida estado económico (`PENDIENTE`, `APROBADO`, `RECHAZADO`). |
| **CU-04** | Seleccionar Secciones y Detectar Cruces | Estudiante | Oferta cargada | Selecciona secciones en el workspace; el motor `@unsch/shared` actualiza créditos, detecta choques en la grilla y valida prerrequisitos. |
| **CU-05** | Confirmar Matrícula Atómica | Estudiante | Pago `APROBADO`, 0 cruces, cupos > 0 | Envía `POST /api/enrollments/confirm` con `idempotencyKey`; D1 ejecuta `batch()` atómico o revierte con `409`. |
| **CU-06** | Visualizar e Imprimir Constancia | Estudiante | Matrícula `CONFIRMADA` | Consulta `GET /api/enrollments/my-receipt` y genera ficha oficial con código de verificación e impresión PDF. |
| **CU-07** | Gestionar Oferta, Vacantes y Auditoría | Admin OTI | Rol `ADMIN` | Crea cursos/secciones, ajusta cupos, invalida caché pública, actualiza pagos y revisa logs en `auditoria`. |

## 2. Historias de Usuario Prioritarias
- **HU-01:** Como estudiante regular, quiero ver qué cursos tienen prerrequisitos pendientes antes de intentar matricularme para evitar rechazos inesperados.
- **HU-02:** Como estudiante de Tercio Superior, quiero que el sistema reconozca automáticamente mi límite ampliado de 26 créditos para inscribir un curso adicional.
- **HU-03:** Como estudiante, quiero ver mis sesiones de Teoría, Laboratorio y Taller diferenciadas por color en una grilla semanal para confirmar que no tengo cruces de horario.
- **HU-04:** Como estudiante, quiero que mi clic en "Confirmar Matrícula" no me registre dos veces si la red falla y reintenta (idempotencia), ni me cobre un cupo parcial si otra sección de mi lista se agotó al mismo instante.
- **HU-05:** Como administrador OTI, quiero ampliar vacantes de una sección saturada y que el cambio se refleje de inmediato invalidando la caché pública.
