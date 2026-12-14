# Sistema de Matrícula Académica UNSCH (Prototipo SDD + Local-First)

Prototipo funcional del proceso de matrícula universitaria en línea para el curso de **Arquitectura de Software** (caso de estudio: Universidad Nacional de San Cristóbal de Huamanga), diseñado bajo enfoque **SDD (*Spec-Driven Development* + *Software Design Document*)** y arquitectura **monolito modular preparado para Cloudflare Workers + D1 + Static Assets**.

> **Nota:** Proyecto académico independiente con datos sintéticos reproducibles y simulador de pagos. No conecta con sistemas oficiales institucionales ni procesa cobros reales.

---

## Documentos de matrícula

En **Matricularme**, selecciona al menos una sección y pulsa **Descargar proforma de matrícula (PDF)**. La proforma refleja la selección actual, incluso antes de guardar el borrador. No reserva cupos ni acredita matrícula.

Después de confirmar, abre **Constancia** y pulsa **Descargar ficha de matrícula (PDF)**. La ficha incluye el código de verificación y los datos confirmados. Puedes volver a descargarla durante el periodo vigente. Ambos documentos son de demostración académica.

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

## Cuentas de Demostración (Contraseña común: `Unsch2025!`)

| Usuario / Código | Rol / Condición | Estado de Pago | Uso en Demostración |
|---|---|---|---|
| `27220452` | Estudiante regular (máx. 22 cr.) | `APROBADO` | Cruce entre las secciones A de `IS-483` e `IS-481` |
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

# Ejecutar prueba de carga y carrera de última vacante con k6 (25 VUs vs 5 cupos)
npm run test:load
```

---

## Publicación de la demostración en Cloudflare

La demostración usa un Worker y una base D1 de staging, con datos sintéticos y pagos en Izipay Sandbox. La guía de despliegue indica cómo crear los recursos, configurar los secretos, cargar los datos de prueba en staging y verificar la URL publicada. [Guía de Cloudflare](docs/cloudflare-deploy.md)

Para comprobar el paquete de publicación desde el repositorio, ejecuta:

```bash
npm ci
npm run build
npm run cf:dry-run
```
