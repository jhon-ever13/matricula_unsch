# Software Design Document (SDD) — Referencia Técnica Modular

Este documento resume la estructura de módulos y contratos implementados en el repositorio `matricula_unsch`, manteniendo trazabilidad directa con [SDD_Sistema_Matricula_UNSCH.md](file:///d:/matricula_unsch/SDD_Sistema_Matricula_UNSCH.md).

## 1. Estructura de Paquetes del Monorepo
- `packages/shared`: Contratos Zod de entrada/salida, tipos DTO y motor determinístico de reglas académicas (`academic-rules.ts`).
- `apps/api`: Worker Hono modular (`auth`, `cache`, `catalog`, `offerings`, `payments`, `enrollment`, `admin`, `audit`) más adaptador `D1Database` sobre `node:sqlite` para desarrollo y pruebas 100% locales.
- `apps/web`: SPA React + TypeScript + Vite con Tailwind configurado con la plantilla institucional UNSCH.
- `database`: Migraciones SQL (`0001_initial_schema.sql`) y semillas sintéticas reproducibles (`0001_seed_unsch.sql`).

## 2. Reglas de Negocio Invariantes
1. **Unicidad de Matrícula:** máximo una matrícula `CONFIRMADA` por `(estudiante_id, periodo_id)`.
2. **Control de Vacantes:** `0 <= vacantes_ocupadas <= capacidad_maxima` garantizado a nivel de constraint `CHECK` en BD y actualización condicional en `batch()`.
3. **Pago Previo:** solo `pagos.estado === 'APROBADO'` habilita `POST /api/enrollments/confirm`.
4. **Cruce Horario:** dos bloques en el mismo `dia_semana` chocan si y solo si `inicioA < finB && inicioB < finA` (minutos desde `00:00`). Los bloques contiguos (`09:00-11:00` y `11:00-13:00`) son válidos.
5. **Idempotencia:** repetir `confirm` con el mismo `idempotency_key` retorna la matrícula ya creada sin consumir vacantes adicionales.
