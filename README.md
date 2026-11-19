# Sistema de Matrícula Académica UNSCH (Prototipo SDD + Local-First)

Prototipo funcional del proceso de matrícula universitaria en línea para el curso de **Arquitectura de Software** (caso de estudio: Universidad Nacional de San Cristóbal de Huamanga), diseñado bajo enfoque **SDD (*Spec-Driven Development* + *Software Design Document*)** y arquitectura **monolito modular preparado para Cloudflare Workers + D1 + Static Assets**.

> **Nota:** Proyecto académico independiente con datos sintéticos reproducibles y simulador de pagos. No conecta con sistemas oficiales institucionales ni procesa cobros reales.

---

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
| `202100452` | Estudiante Regular (máx. 22 cr.) | `APROBADO` | Flujo estándar, bloqueo `IS-405` por prerrequisito, detección de cruce `IS-402 A` + `IS-404 A` |
| `202001108` | Estudiante **Tercio Superior** (máx. 26 cr.) | `APROBADO` | Límite ampliado a 26 créditos y `IS-405` desbloqueado (`IS-403` en Kardex) |
| `202200890` | Estudiante Regular | `PENDIENTE` | Bloqueo por pago pendiente y habilitación mediante simulador en `/pagos` |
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
# Instalar dependencias del monorepo
npm install

# Verificar tipos TypeScript y compilar Frontend React + API
npm run build

# Ejecutar pruebas End-to-End con Playwright (Chrome local, 8 escenarios)
npm run test:e2e

# Ejecutar prueba de carga y carrera de última vacante con k6 (25 VUs vs 5 cupos)
npm run test:load
```

---

## Conexión Final a Cloudflare (Workers + D1 + Static Assets)

Cuando decidas conectar tu cuenta de Cloudflare:

```bash
npx wrangler login
npx wrangler d1 create matricula-unsch-db
# Copia el database_id generado en apps/api/wrangler.jsonc

npx wrangler d1 migrations apply matricula-unsch-db --remote
npx wrangler d1 execute matricula-unsch-db --remote --file=database/seed/0001_seed_unsch.sql

cd apps/api
npx wrangler secret put JWT_SECRET
cd ../..
npm run build
npm run deploy:cf -w @unsch/api
```
