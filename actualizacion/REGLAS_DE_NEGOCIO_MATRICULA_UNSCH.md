# Reglas de negocio del Sistema de Matrícula UNSCH

Sistema de Matrícula de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH)

Especificación para el informe y el proyecto en Antigravity. Conservamos el monolito modular y la numeración del informe. Los cambios de apertura en bloque y ampliación manual se deben verificar en el repositorio y en el ambiente de pruebas.


## 2.8. Reglas del prototipo

Aplicamos las reglas académicas en el servidor para consultar, validar y confirmar, según corresponda. Las notas, los topes y la composición de la oferta documentados corresponden al proyecto y quedan sujetos a validación institucional.

| Regla | Condición y resultado | Caso de verificación | Requisitos |
| --- | --- | --- | --- |
| RN-01 · Plan | El curso pertenece al plan asignado y el estudiante aún no lo aprobó. | Un curso de otro plan o ya aprobado queda fuera de la selección. | RF-05 |
| RN-02 · Prerrequisitos | Cada prerrequisito obligatorio cuenta con una nota definitiva de un periodo anterior, aplicable al plan. El umbral de aprobación es 11 y se respeta la nota mínima configurada para el requisito. | Un prerrequisito exigido con nota 09 bloquea el curso e identifica la causa. | RF-05 |
| RN-03 · Unicidad de curso | Una selección admite como máximo una sección por curso. | Dos secciones del mismo curso se rechazan. | RF-06 |
| RN-04 · Horarios | Se comparan todos los bloques del mismo día. Hay cruce si inicio A < fin B e inicio B < fin A. | 08:00–10:00 y 09:00–11:00 se cruzan. 08:00–10:00 y 10:00–11:00 son compatibles. | RF-06 |
| RN-05 · Créditos | Sumar créditos de cursos distintos. Límite general de 22 o 26 para invictos acreditados cuando la política del periodo y plan lo permita. | Probar 22 y 23 para el tope general y 26 y 27 para invictos acreditados. | RF-07, RF-20 |
| RN-06 · Periodo y turno | La oferta de matrícula y las confirmaciones nuevas exigen un periodo activo, un bloque publicado para el titular y un turno vigente, con inicio inclusivo y cierre exclusivo en America/Lima. | Un envío exactamente en la hora de cierre se rechaza. Un éxito anterior sigue siendo consultable. | RF-03, RF-04, RF-10, RF-16, RF-22 |
| RN-07 · Pago | La orden aplicable pertenece al estudiante y periodo. CU-05 exige estado APROBADO persistido por Pagos a partir de un resultado verificado de Izipay Sandbox. | Orden pendiente, rechazada, sin verificación o de otro periodo bloquea confirmar. | RF-11, RF-12 |
| RN-08 · Vacantes | La ocupación se mantiene entre cero y capacidad. El disponible equivale a capacidad menos ocupación. El consumo definitivo se valida en la confirmación con datos transaccionales. | Por la última vacante se espera una única confirmación. El administrador tampoco puede reducir la capacidad por debajo de la ocupación. | RF-08, RF-09, RF-13 |
| RN-09 · Confirmación única | Existe como máximo una matrícula por estudiante y periodo. La clave de idempotencia conserva el resultado de su selección. | Misma clave y selección devuelve el éxito original. Una selección diferente con esa clave se rechaza. | RF-08, RF-10 |
| RN-10 · Publicación por bloque | OTI habilita en una operación todas las series seleccionadas de una escuela y periodo. Se publican los cursos y secciones del alcance preparado y la auditoría de éxito, como una unidad. | Si un elemento obligatorio falla, se conserva íntegro el estado anterior. CA-11 y CA-12. | RF-03, RF-15, RF-16 |
| RN-11 · Composición por serie | Para ingresantes de serie 100 se publican los cursos obligatorios de primer ciclo de su plan. Para series superiores se preparan los obligatorios y hasta dos electivos por serie y malla, respetando la paridad. Una cohorte ingresante en semestre par requiere publicación expresa. | Probar una oferta regular, una cohorte ingresante en planes con distinta cantidad de cursos y un bloque de serie superior con tres electivos. Rechazar el bloque inválido para que OTI corrija la oferta. CA-13. | RF-03, RF-04, RF-05 |
| RN-12 · Grupos de sección | Crear por defecto A y B para cada curso del bloque. Cada grupo tiene horario y capacidad inicial propios. Repetir la preparación conserva una sola sección por grupo y alcance del curso. | Verificar A y B, sus cupos independientes y el bloqueo de publicación ante datos obligatorios faltantes. CA-14. | RF-03, RF-13 |
| RN-13 · Ampliación manual | OTI puede aumentar la capacidad de una sección llena con un incremento entero positivo y un motivo. El ajuste se aplica sobre la capacidad revisada y conserva ocupación, matrículas y otros grupos. | Probar 30 a 35 con 30 matrículas, un reenvío y confirmaciones concurrentes. CA-15 a CA-17. | RF-09, RF-13, RF-15 |
| RN-14 · Auditoría y caché | La publicación y el ajuste guardan su evento de éxito junto con la escritura. Cuando hay información pública afectada, se invalida su caché después de confirmar. El estado definitivo de cupos se consulta en D1. | Comprobar el historial y que una respuesta pública anterior no autorice cupos adicionales. CA-12 y CA-15. | RF-08, RF-09, RF-13, RF-15 |
| RN-15 · Código | Almacenar ocho dígitos como texto y conservar los ceros iniciales. Validar formato y unicidad. | El código 01220001 conserva sus ocho dígitos. | RF-23 |
| RN-16 · Afiliación | Resolver la escuela y el programa con el prefijo y la afiliación confirmada. El código 11 requiere esa afiliación y el 25 queda sin asignar. | Un prefijo compartido sin afiliación genera una incidencia. | RF-23 |
| RN-17 · Progresión | El registro del periodo determina plan, serie y ciclo. El código identifica el año de ingreso dentro del rango del catálogo. | Dos titulares que ingresaron en 2022 pueden cursar ciclos diferentes. | RF-22, RF-24 |
| RN-18 · Actas | Aplicar aprobaciones definitivas de periodos anteriores del plan correspondiente. Los intentos desaprobados, provisionales y anulados permanecen en el historial. | Una aprobación definitiva posterior a una desaprobación acredita el curso. | RF-05 |
| RN-19 · Oferta individual | Exigir perfil válido, turno asignado y publicación de la serie del titular. Un regular puede llevar cursos pendientes de series anteriores publicadas de su malla y paridad. Mantener la recuperación de confirmaciones previas ante datos faltantes. | Una sección ajena a la oferta, un perfil incompleto o un turno sin habilitación bloquea nuevos intentos. | RF-03, RF-04, RF-05, RF-10, RF-16, RF-24 |

## Aplicación al proceso de matrícula

1. **Preparación.** OTI elige escuela y periodo, configura las series, revisa las mallas y asigna grupos A y B y su capacidad inicial por sección. Los grupos de sección determinan horarios y cupos. El grupo o cohorte de turno determina cuándo accede el alumno.

2. **Publicación.** OTI confirma una sola acción para el alcance seleccionado. Durante el turno vigente, cada estudiante ve solo su malla, paridad y bloque habilitado. Si el periodo, la publicación o el turno faltan, la ficha sigue disponible y la lista de cursos queda vacía.

3. **Selección.** El alumno ve los cursos seleccionados y las reglas de prerrequisitos, duplicados, horarios y créditos. Guardar una selección o borrador deja intactos los cupos. La aprobación de Izipay Sandbox habilita la confirmación para la orden aplicable.

4. **Confirmación.** Se obtiene el cupo definitivo en D1. El lote conserva matrícula y detalles, cupos, idempotencia y auditoría de éxito como unidad. El reintento de un éxito ya registrado puede recuperarlo después del cierre.

5. **Ampliación.** OTI elige la sección llena, consigna el motivo y revisa la nueva capacidad. Si otro administrador ya cambió ese valor, el sistema solicita revisar el dato actualizado antes de aplicar otro incremento. Cada sección conserva sus propias asignaciones.


## Documentos relacionados

- [REQUERIMIENTOS_MATRICULA_UNSCH.md](REQUERIMIENTOS_MATRICULA_UNSCH.md)
- [CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md](CRITERIOS_ACEPTACION_MATRICULA_UNSCH.md)
- [CASOS_DE_USO_MATRICULA_UNSCH.md](CASOS_DE_USO_MATRICULA_UNSCH.md)
