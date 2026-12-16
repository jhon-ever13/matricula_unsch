# Sistema de Matrícula Académica UNSCH (Prototipo SDD + Local-First)

Prototipo funcional del proceso de matrícula universitaria en línea para el curso de **Arquitectura de Software** (caso de estudio: Universidad Nacional de San Cristóbal de Huamanga), diseñado bajo enfoque **SDD (*Spec-Driven Development* + *Software Design Document*)** y arquitectura **monolito modular preparado para Cloudflare Workers + D1 + Static Assets**.

> **Nota:** Proyecto académico independiente con datos sintéticos reproducibles y simulador de pagos. No conecta con sistemas oficiales institucionales ni procesa cobros reales.

La entrega del prototipo admite asignaturas con horarios superpuestos y conserva la grilla como referencia. La validación de cruces descrita en los requisitos queda para una siguiente versión.

---

## Esquela de pago de pregrado

En **Matricularme**, elige los cursos y revisa la esquela. **Ir a pagar** guarda el borrador sin reservar vacantes. Después de la aprobación, pulsa **Revisar y confirmar matrícula**. El sistema vuelve a comprobar importe, turno, requisitos y cupos. Si el total cambió tras el pago, revisa tu selección o consulta a OTI antes de intentar otro pago.

La demostración de primera profesión utiliza las tarifas del [TUPA UNSCH 2026, RCU 020-2026](https://enlinea2.unsch.edu.pe/new_transparencia/wp-content/uploads/2026/02/RCU-N%C2%B0-020-2026-UNSCH-CU-Aprueba-TUPA-UNSCH-2026.pdf#page=47), incluso para el periodo de prueba 2025-I.

| Concepto | Importe | Aplicación |
| --- | ---: | --- |
| Matrícula regular | S/ 30.00 | Primera profesión |
| Autoseguro | S/ 15.00 | Obligatorio |
| FEDUP | S/ 2.00 | Obligatorio |
| Examen médico | S/ 30.00 | Ciclo I en el periodo de ingreso |
| Matrícula extemporánea | S/ 20.00 | Fase extemporánea del periodo |
| Asignatura repetida | S/ 25.00 | Por cada curso elegido con nota definitiva menor de 11 en el semestre regular anterior del mismo plan, página 51 del PDF |
| Carné universitario | S/ 17.70 | Página 57 del PDF. Requiere [autorización SIIGE](https://enlinea2.unsch.edu.pe/new_transparencia/carnes-universitarios-unsch/) registrada en `perfil_academico_periodo.carne_autorizado` |

La autorización del carné se registra en la base de datos. El prototipo no consulta el SIIGE. No se aplica recargo por índice bajo al faltar una tarifa verificada. Esta versión no liquida segunda profesión ni otras pensiones especiales. Aplicar la migración 0008 antes de desplegar. No reiniciar una base con matrículas existentes.

## Simulación de pago con tarjeta y Yape

En Pagos, elige Tarjeta o Yape y revisa el monto. El simulador local usa la migración 0009 y sesiones de dos minutos. Cada código de prueba admite una sola operación y tres intentos fallidos. Puedes cancelar e iniciar otra sesión. El importe se verifica en el servidor.

| Método | Datos de prueba |
| --- | --- |
| Tarjeta aprobada | 4111 1111 1111 1111 |
| Tarjeta rechazada | 4000 0000 0000 0002 |
| Titular, vencimiento y CVV | ALUMNO PRUEBA, 12/30, 123 |
| Celular Yape aprobado | 900000001 |
| Celular Yape rechazado | 900000002 |
| Código Yape | Se genera con Mostrar código de prueba dentro del panel Aprobar compras |

El formulario acepta exclusivamente estos datos sintéticos. No ingreses tarjetas, celulares ni códigos reales. No hay SMS ni conexión con la aplicación Yape. El historial de pagos y la auditoría solo conservan método, importe, resultado y referencia de operación.

La experiencia de código de aprobación sigue la [ayuda oficial de Yape](https://www.yape.com.pe/preguntas-frecuentes/compras-por-internet/como-compro-por-internet-con-yape). El código real se obtiene desde Aprobar compras y cambia cada dos minutos. La integración Izipay Sandbox existente se mantiene separada del simulador. Esta mejora se ha aplicado únicamente en el entorno local.

## Documentos de matrícula

En **Matricularme**, selecciona al menos una sección y pulsa **Descargar proforma de matrícula (PDF)**. La proforma refleja la selección actual, incluso antes de guardar el borrador. No reserva cupos ni acredita matrícula.

Al confirmar, el navegador inicia la descarga de la ficha. Si la bloquea, abre **Constancia** y pulsa **Descargar ficha de matrícula (PDF)**. La ficha incluye el código de verificación y los datos confirmados. Puedes volver a descargarla durante el periodo vigente. Ambos documentos son de demostración académica.

## Confirmar ciclos pendientes

En **Panel Administrador → Plan de Estudios**, selecciona la escuela y el plan. Filtra por **Sin confirmar** y verifica la asignatura en el plan oficial. Si tiene un ciclo asignado, elígelo y revisa la serie y el semestre antes de pulsar **Confirmar ciclo**. Deja pendientes los requisitos sin ciclo definido.

Solo OTI puede confirmar el ciclo. La acción queda registrada en auditoría y se permite una vez por asignatura y plan. El curso queda disponible para la oferta sin crear secciones nuevas. Volver a cargar la semilla curricular conserva la decisión. El comando `db:reset` recrea la base y elimina los cambios locales.

## Arquitectura y Documentación SDD
- Documento maestro SDD: [SDD_Sistema_Matricula_UNSCH.md](file:///d:/matricula_unsch/SDD_Sistema_Matricula_UNSCH.md)
- SDD de Mejora Base de Datos (9 Facultades, 31 Escuelas, Series 100–700): [SDD_Mejora_Base_Datos_UNSCH.md](file:///d:/matricula_unsch/SDD_Mejora_Base_Datos_UNSCH.md)
- Requerimientos y casos de uso: [docs/requirements.md](file:///d:/matricula_unsch/docs/requirements.md)
- Referencia modular: [docs/SDD.md](file:///d:/matricula_unsch/docs/SDD.md)
- Sistema de diseño visual UNSCH: [docs/ui-design-system.md](file:///d:/matricula_unsch/docs/ui-design-system.md)
- Decisiones de arquitectura (ADRs): [docs/architecture/adr.md](file:///d:/matricula_unsch/docs/architecture/adr.md)
- Evidencia de pruebas: [docs/test-results/evidencia-pruebas-locales.md](file:///d:/matricula_unsch/docs/test-results/evidencia-pruebas-locales.md)

---

## Acceso al sitio publicado

En el panel local, **Turnos de matrícula** permite editar fechas, desactivar y activar cada turno desde la tabla. Desactivar bloquea nuevas matrículas del grupo y conserva las ya confirmadas. Activar mantiene las fechas, por lo que un turno futuro queda programado. Un turno vencido requiere reprogramar su horario antes de activarlo. Las acciones quedan en auditoría. Esta mejora local todavía no se ha publicado.

El entorno SQLite de este equipo tiene activo **2027-I**. Las fechas académicas provisionales van del 15 de marzo al 16 de julio de 2027. El turno local de demostración está abierto desde el 15 de diciembre de 2026. El historial de 2025-I se conserva y los pagos del nuevo periodo comienzan pendientes.

Para volver a preparar este periodo después de reiniciar las semillas locales, ejecuta `node scripts/set-local-period-2027.mjs`. Este comando solo modifica `database/local.sqlite` y `database/demo-local.sqlite`, con copia previa en `.wrangler/local-backups`. El dominio publicado conserva su periodo.

En [edu.unsch.site](https://edu.unsch.site), usa las contraseñas individuales guardadas en [unsch.site.local.md](unsch.site.local.md). El administrador es `admin.oti`. Copia únicamente la contraseña, sin espacios ni las barras de la tabla.

La contraseña `Unsch2025!` de la siguiente tabla sirve para la base local de desarrollo. Las cuentas del dominio publicado tienen claves diferentes.

## Cuentas de demostración local (contraseña común `Unsch2025!`)

| Usuario / Código | Rol / Condición | Estado de Pago | Uso en Demostración |
|---|---|---|---|
| `27220452` | Estudiante regular (máx. 22 cr.) | `APROBADO` | Matrícula con horarios superpuestos entre `IS-483` e `IS-481` |
| `27200108` | Estudiante invicto acreditado (máx. 26 cr.) | `APROBADO` | Límite de créditos ampliado por la política del periodo |
| `27220890` | Estudiante regular | `PENDIENTE` | Bloqueo por pago pendiente y habilitación mediante simulador en `/pagos` |
| `admin.oti` | Administrador OTI | N/A | Gestión de cursos/secciones, aumento de vacantes, pagos y auditoría |

---

## Ejecución Rápida Local (Cero dependencias previas)

Con **Node.js 24+** instalado, el proyecto ya incluye la base SQLite local, pruebas y el bundle web precompilado en `apps/web/dist/`:

```bash
# 1. Reiniciar y sembrar la base de datos SQLite local (compatible D1)
npm run db:reset

# 2. Ejecutar suite completa de pruebas unitarias e integración (concurrencia y rollback)
npm test

# 3. Levantar API + Frontend UNSCH en http://127.0.0.1:8787
npm run dev:quick
```

---

## Flujo Completo con Vite, TypeScript, Playwright E2E y k6

Cuando estés en tu terminal local con acceso a npm:

```bash
# Instalar las versiones registradas en package-lock.json
npm ci

# Verificar tipos TypeScript y compilar Frontend React + API
npm run build

# Ejecutar los flujos de navegador con Playwright (Chrome local)
npm run test:e2e

# Ejecutar la prueba local de k6 con lecturas por niveles y 25 alumnos por 5 cupos
npm run test:load
```

### Evidencias históricas de k6

Los [resultados del 15 de diciembre de 2026](docs/PRUEBAS_K6.md) incluyen las tablas de ambos perfiles, los controles SQL y las [cuatro evidencias originales y dos extractos de métricas](docs/evidencias-k6/2026-12-15/). Para consultarlas basta abrir las copias HTML descargadas o leer los archivos JSON.

Para una ejecución futura, configura en la sesión local la variable `UNSCH_K6_PASSWORD` con la contraseña de las cuentas sintéticas de la semilla. El escenario publicado lee ese valor del entorno. Mantén la variable fuera del repositorio. Los comandos originales son `npm run test:load` y `npm run test:load -- --estres`.

La prueba requiere el ejecutable `k6` en el PATH. Se inicia un servidor local en un puerto libre y una base SQLite temporal con datos sintéticos. Los [perfiles de concurrencia](tests/load/concurrencia-k6.json) definen cinco niveles de 12 a 480 lectores. En el último se añaden 25 intentos de matrícula. El [escenario de k6](tests/load/matricula-k6.js) mide la latencia por operación y el [lanzador](scripts/run-load-test.mjs) comprueba los cupos y los detalles en SQL. Al terminar, abre `docs/test-results/k6-dashboard.html` en el navegador.

Para explorar la saturación local, ejecuta `npm run test:load -- --estres`. Este perfil añade niveles de 1, 3 y 6 lectores y elimina la pausa entre recorridos. Consume más recursos del equipo durante unos 95 segundos. Su panel queda en `docs/test-results/k6-estres-dashboard.html`. Cada ejecución reemplaza solo los resultados de su perfil.

---

## Publicación de la demostración en Cloudflare

La demostración usa un Worker y una base D1 de staging, con datos sintéticos y pagos en Izipay Sandbox. La guía de despliegue indica cómo crear los recursos, configurar los secretos, cargar los datos de prueba en staging y verificar la URL publicada. [Guía de Cloudflare](docs/cloudflare-deploy.md)

Para comprobar el paquete de publicación desde el repositorio, ejecuta:

```bash
npm ci
npm run build
npm run cf:dry-run
```
