# Cambios en el informe de Matrícula UNSCH

Registro de la actualización sobre el código estudiantil, la progresión académica por periodo y la oferta personalizada con Kardex. [Informe compartido de Matrícula UNSCH](https://docs.google.com/document/d/1LKoOy3Lav1crkBhYmL1bY0tvOjl1SCge5-SQhuA2TvI)

## Secciones actualizadas

| Sección del informe | Cambio incorporado |
| --- | --- |
| **1.8. Requerimientos funcionales** | Añadimos **RF-23** para validar el código de ocho dígitos y vincularlo con la afiliación registrada, y **RF-24** para consultar plan, serie y ciclo por periodo. Actualizamos **RF-05** para usar el Kardex definitivo al resolver prerrequisitos y **RF-22** para incorporar el ingreso, la serie y el ciclo a la ficha. |
| **1.10. Criterios de aceptación y matriz de trazabilidad** | Añadimos **CA-18 a CA-23** y los vinculamos con requisitos, casos de uso y componentes de Identidad, Académico y Matrícula. |
| **2.2. Funcionamiento del sistema (TO-BE)** | Al abrir el turno, la oferta se filtra con la escuela y el programa confirmados, la malla, la progresión del periodo y el historial del titular. Si faltan datos académicos requeridos, se informa al alumno y se bloquean las selecciones nuevas. |
| **2.5. Especificación de casos de uso** | Actualizamos **CU-01** (inicio de sesión), **CU-02** (consulta de oferta), **CU-04** (selección y validación), **CU-05** (confirmación) y **CU-10** (consulta de turno). |
| **2.8. Reglas de negocio** | Actualizamos **RN-02** y añadimos **RN-15 a RN-19** para formato del código, resolución de escuela y programa, progresión por periodo, notas definitivas y elegibilidad individual. |
| **2.9. Modelo entidad-relación** | Incorporamos el catálogo de prefijos vinculados a escuelas o programas, el perfil académico por estudiante y periodo, y los datos del Kardex requeridos para evaluar cada intento. |
| **4.5. Facultades, escuelas y programas** | Documentamos la carga del código como texto, la conservación de ceros iniciales y el tratamiento del prefijo `11` compartido en el catálogo. El `25` queda sin asignar en la referencia recibida. |
| **4.6. Planes de estudio, cursos y prerrequisitos** | Definimos que el plan, la serie y el ciclo se obtienen del registro del periodo. Para acreditar un prerrequisito se usa una aprobación definitiva previa y aplicable al plan. |
| **4.8. Matrícula y validaciones académicas** | El Worker revalida el perfil y el historial del titular antes de confirmar. Si faltan datos obligatorios, bloquea las operaciones nuevas. Las confirmaciones previas siguen siendo recuperables mediante su clave. |
| **5.3. Pruebas unitarias de reglas académicas** | Añadimos escenarios de ceros iniciales, prefijo compartido, alumnos de la misma cohorte con ciclos distintos e intentos desaprobados seguidos de una aprobación. |
| **6.4. Prueba E2E de consulta de cursos y secciones** | Preparamos el escenario de Ingeniería de Sistemas, ingreso 2022, periodo 2026-2, serie 400 y ciclo 8, y su comparación con otro alumno de la misma cohorte. |
| **6.6. Prueba E2E de prerrequisitos incumplidos** | Incorporamos históricos con intentos desaprobados, notas definitivas aprobatorias y evaluaciones sin cierre. Verificaremos el bloqueo y la conservación de cupos ante una confirmación rechazada. |
| **14.7. Datos ficticios para la base de pruebas** | Documentamos el orden de carga del catálogo, las cuentas, la afiliación, el perfil por periodo, el Kardex y la oferta de prueba en D1. |

## Trazabilidad para Antigravity

| Criterio | Resultado esperado |
| --- | --- |
| **CA-18** | Conservar los ocho dígitos y sus ceros. Rechazar códigos inválidos o duplicados. |
| **CA-19** | Resolver el prefijo `11` con una afiliación confirmada. Informar la incidencia si falta esa referencia o si el prefijo está ausente del catálogo. |
| **CA-20** | Mostrar serie y ciclo según el registro del periodo. Dos alumnos con el mismo año de ingreso pueden tener ciclos distintos. |
| **CA-21** | Acreditar un prerrequisito con una aprobación definitiva y aplicable de un periodo anterior. |
| **CA-22** | Aplicar malla, turno, paridad y Kardex a la selección. Rechazar cursos bloqueados sin consumir cupos. |
| **CA-23** | Informar que el perfil está incompleto y bloquear operaciones nuevas. Mantener disponible la recuperación de confirmaciones previas. |

**Cohorte** es el grupo de alumnos que ingresaron a la misma carrera en un mismo periodo. El código contiene dos dígitos del año de ingreso. El periodo exacto de ingreso y el ciclo que cursa el alumno se obtienen de su registro académico.

## Archivos de trabajo

- [codigo_escuelas.md](../codigo_escuelas.md) · Catálogo de prefijos y ejemplos ficticios para la semilla.
- [REQUERIMIENTOS_MATRICULA_UNSCH.md](REQUERIMIENTOS_MATRICULA_UNSCH.md) · Requerimientos funcionales y no funcionales.
- [CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md](CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md) · Criterios y matriz de trazabilidad.
- [CASOS_DE_USO_MATRICULA_UNSCH.md](CASOS_DE_USO_MATRICULA_UNSCH.md) · Especificaciones de los casos de uso.
- [REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md](REGLAS_DE_NEGOCIO_MATRICULA_UNSCH.md) · Reglas de código, progresión y oferta elegible.

La revisión del repositorio verificó **CA-18 a CA-23** mediante pruebas de integración y cargó las dos semillas en D1 local con Wrangler. Queda pendiente repetir las verificaciones en el entorno remoto de Antigravity. [Evidencia de aceptación](CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md#evidencia-de-la-revisión-local)
