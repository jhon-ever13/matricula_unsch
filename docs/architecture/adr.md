# Architecture Decision Records (ADR) — Matrícula UNSCH

## ADR-001: Monolito Modular sobre Cloudflare Workers + Hono + D1 (con modo Local-First)
- **Estado:** Aceptado
- **Contexto:** Se requiere desplegar un prototipo académico de alta disponibilidad y bajo costo sin administrar servidores Linux ni bases distribuidas complejas, pero verificando el sistema completo localmente antes de conectarlo a la nube.
- **Decisión:** Adoptar un monolito modular con Hono y React + Vite compilado como Static Assets del mismo Worker, usando una abstracción `D1Database` respaldada por `node:sqlite` en desarrollo/pruebas y por Cloudflare D1 en producción.
- **Consecuencias:** Cero problemas de CORS en despliegue, un solo comando de publicación final y ejecución local 100% offline.

## ADR-002: Control Atómico de Vacantes mediante `batch()` y `CHECK` sin Bloqueos Distribuidos
- **Estado:** Aceptado
- **Contexto:** Durante los picos de matrícula, múltiples estudiantes pueden intentar tomar la última vacante simultáneamente.
- **Decisión:** Combinar `CHECK (vacantes_ocupadas <= capacidad_maxima)`, `UNIQUE (estudiante_id, periodo_id)`, `idempotency_key` único y ejecución transaccional en `env.DB.batch()` (en SQLite local mediante `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`).
- **Consecuencias:** Garantiza `0` sobreasignaciones y rollback completo multi-sección sin requerir Redis ni Durable Objects en la etapa MVP. Si las métricas futuras superan el límite de escritura de D1 en una sola región, se puede migrar solo el módulo `enrollment` a Durable Objects.

## ADR-003: Política de Caché Selectiva y `no-store` para Rutas Privadas
- **Estado:** Aceptado
- **Contexto:** El catálogo público y cronograma tienen alto volumen de lectura, mientras que las vacantes al confirmar y el historial personal son sensibles.
- **Decisión:** Cachear endpoints públicos (`/api/public/portal`, `/api/catalog/public-offerings`) por `30s` exponiendo `X-Cache-Status: HIT|MISS`, invalidar en cada cambio administrativo o matrícula, y forzar `Cache-Control: private, no-store` en todas las rutas autenticadas.

## ADR-004: Patrón Adaptador (`PaymentGatewayPort`) para Pagos
- **Estado:** Aceptado
- **Contexto:** No se cuenta con credenciales productivas institucionales ni llaves comerciales reales de Izipay.
- **Decisión:** Definir un puerto `PaymentGatewayPort` implementado por `SimulatorPaymentAdapter` (para demostración interactiva de estados `PENDIENTE`, `APROBADO`, `RECHAZADO`) dejando encapsulada la interfaz para `IzipaySandboxAdapter`.
