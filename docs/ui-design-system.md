# Sistema de Diseño UI/UX Institucional UNSCH

Basado en la **Plantilla HTML Institucional (Stitch)** y en [paleta_colores.md](file:///d:/matricula_unsch/paleta_colores.md).

## 1. Tipografía e Iconografía
- **Fuente principal:** `Inter` (`400`, `500`, `600`, `700`), con soporte `tabular-nums` para códigos, créditos, horarios y vacantes.
- **Iconos:** `Material Symbols Outlined` para barra de navegación, tarjetas de servicios, formularios y estados.

## 2. Tokens Cromáticos Institucionales
- **Granate UNSCH:** `#490009` (`primary`), `#6B1119` (`primary-container`), `#4A0E17` (`granate-deep`), `#560E14` (`granate-hover`).
- **Dorado / Ocre Académico:** `#FECE57` (`secondary-container`), `#D97706` (`tercio` / acento), `#E5B94E` (`gold-light`).
- **Superficies:** `#F7F9FB` (`surface` / fondo), `#FFFFFF` (`surface-container-lowest`), `#F2F4F6` (`surface-container-low`), `#E2E8F0` (`surface-border`).
- **Tipografía:** `#0F172A` (`text-main`), `#191C1E` (`on-surface`), `#64748B` (`text-muted`).
- **Tipología de Clases en Grilla Horaria:**
  - **Teoría:** fondo `#6B1119`, texto `#FFFFFF`.
  - **Práctica / Laboratorio:** fondo `#EFF6FF`, borde/texto `#1E3A8A` y `#2563EB`.
  - **Seminario / Taller:** fondo `#F0FDF4`, borde/texto `#047857`.
- **Estados:** Conforme / 0 Cruces (`#10B981` sobre `#ECFDF5`), Pendiente (`#F59E0B` sobre `#FFFBEB`), Alerta / Sin Vacantes / Cruce (`#EF4444` sobre `#FEF2F2`).

## 3. Pantallas del Sistema
1. `/` — Portal de Servicios UNSCH + Acceso Institucional.
2. `/estudiante` — Resumen Académico y Kardex del Estudiante.
3. `/matricula` — Catálogo Filtrable, Armador de Matrícula, Grilla Semanal y Modal de Confirmación.
4. `/pagos` — Estado Económico y Simulador / Adaptador Izipay.
5. `/constancia` — Ficha Electrónica Oficial e Impresión.
6. `/admin` — Panel OTI (Cursos, Secciones, Vacantes, Pagos y Auditoría).
