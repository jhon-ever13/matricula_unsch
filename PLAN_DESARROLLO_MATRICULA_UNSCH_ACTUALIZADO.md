# Plan de desarrollo y validación de Matrícula UNSCH

**Curso** Arquitectura de Software  
**Tipo de proyecto** Prototipo académico independiente, con datos sintéticos  
**Actualización** 30 de noviembre de 2026  
**Documento complementario** [SDD_MATRICULA_UNSCH.md](SDD_MATRICULA_UNSCH.md)

## Cómo usar este plan en Antigravity

1. Coloca ambos Markdown juntos, por ejemplo en `docs/`, y abre el proyecto de matrícula como workspace. Usa este archivo para elegir la tarea y el SDD para consultar reglas, contratos y pruebas.
2. Antes de editar, contrasta el punto elegido con el `package.json`, las rutas Hono, la configuración de Wrangler, las migraciones y las pruebas actuales. Usa los nombres vigentes del repositorio y apunta la discrepancia cuando el código difiera del informe.
3. Ejecuta los comandos de verificación existentes para la tarea y conserva el resultado con commit, entorno y datos de prueba. La evidencia local, la ejecución remota en Cloudflare y la ejecución con Izipay Sandbox se registran por separado.

### Prompt inicial para pegar con los archivos adjuntos

> Lee `PLAN_DESARROLLO_MATRICULA_UNSCH_ACTUALIZADO.md` y `SDD_MATRICULA_UNSCH_ACTUALIZADO.md`. Inspecciona primero el repositorio actual. Para cada cambio, identifica RF, CU, archivos afectados y pruebas existentes. Compara rutas, configuración Wrangler y reglas académicas con el SDD y señala las divergencias con ruta y línea. Mantén el frontend y el Worker como un monolito modular con siete módulos de negocio y un Worker por entorno. Aplica únicamente la tarea que te indique. Al concluir, informa qué cambió, qué comandos ejecutaste, sus resultados observados y qué quedó pendiente. Usa datos sintéticos y recursos locales o del entorno de prueba acordado.

## Alcance y estado de la entrega

El caso de estudio mejora el proceso de matrícula mediante consulta de oferta, selección y validación académica, verificación de pago de prueba, confirmación atómica y constancia del prototipo. El dominio propio es una opción de demostración. La integración requerida de pagos es Izipay Sandbox en el ambiente remoto de pruebas. El simulador cubre desarrollo y pruebas locales. La rectificación y otras extensiones conservan el alcance indicado en los RF del informe.

El SDD adjunto aporta resultados locales reportados con Node 24.11.1 y `node:sqlite`. Estos resultados orientan la verificación del punto de partida. E2E, k6, el despliegue de Workers y la verificación de Izipay se registran como pendientes de evidencia específica. El código, los archivos de configuración y las evidencias originales se deben contrastar en el workspace de la aplicación.

## 16 puntos del trabajo y criterio de cierre

| Punto | Trabajo y alcance | Entregable verificable |
| --- | --- | --- |
| 1. Problema y requisitos | Documentar el flujo público del SIIGE y diferenciar las hipótesis sobre simultaneidad, cupos y demoras. Usar RF-01 a RF-21 y RNF-01 a RNF-13 del informe compartido. | Matriz con actores, alcance, prioridades y criterios de aceptación. |
| 2. Análisis y diseño | Mantener AS-IS y TO-BE, 15 casos de uso, cinco historias, diagramas y modelo lógico. Relacionar pantallas, reglas y API con los casos. | Fichas CU y HU, ER y diccionario cotejado con las migraciones. |
| 3. Arquitectura | Documentar C4 de contexto, contenedores y componentes, y el despliegue de un Worker por entorno. Mantener los límites internos y el lote de confirmación. | Diagramas y ADR coherentes con la configuración y el grafo de módulos. |
| 4. SDD e implementación | Incorporar contratos y reglas verificables para React, Hono, D1, Izipay Sandbox y R2 opcional. Trabajar por incrementos vinculados a RF y CU. | SDD, cambios de código acotados, migraciones y contratos HTTP versionados. |
| 5. Unitarias e integración | Validar reglas, autenticación, autorización, pagos, cupos e idempotencia. Diferenciar Node/SQLite del runtime de Workers y de D1 remota. | Reporte Vitest por entorno, consultas antes y después, registro de fallos y correcciones. |
| 6. E2E | Ejecutar los ocho escenarios de Playwright definidos abajo con datos reproducibles. | HTML o trazas de ejecución, capturas pertinentes y versión evaluada. |
| 7. UI/UX | Verificar acceso, panel, grilla, pago, constancia y administración a 360 px y en escritorio. Conservar identidad visual del proyecto, etiquetas semánticas y mensaje de demostración. | Wireframes, pantallas y pruebas de teclado, foco, contraste y estados de error. |
| 8. Escalabilidad web y API | Medir el paquete inicial y los recursos estáticos. El Worker obtiene el estado transaccional desde D1, reduce llamadas repetidas y conserva sesiones revocables. | Métricas del bundle y tiempos por ruta y perfil de carga. |
| 9. Escalabilidad D1 | Revisar restricciones, índices, planes de consulta, migraciones y contención sobre una sección. Probar la capacidad con escrituras reales del entorno de ensayo. | ER, esquema SQL, `EXPLAIN QUERY PLAN` cuando aplique y evidencia de integridad concurrente. |
| 10. DNS, HTTPS y CDN | Configurar la URL pública de demostración cuando el entorno esté autorizado. Usar subdominio propio o `workers.dev` según disponibilidad. Comprobar `/api/health` y recursos estáticos por HTTPS. | URL, versión, configuración de rutas y verificación externa de acceso. |
| 11. Caché | Cachear recursos versionados y lecturas públicas seleccionadas. Usar TTL de 30 s como parámetro reportado, comprobar frescura pública ≤ 60 s e invalidar las entradas afectadas tras cambios confirmados. | Evidencia de `MISS → HIT`, invalidación, expiración y privacidad, separada por entorno. |
| 12. CI/CD | Configurar validación reproducible de dependencias, tipos, límites de módulos, pruebas y build. Preparar despliegue por entorno y documentar reversión compatible con migraciones. | Workflow, ejecución verificable y registro de versión publicada. |
| 13. k6 | Ejecutar perfiles separados de catálogo frío/caliente, lectura autenticada, confirmaciones en secciones independientes y contención deliberada. | Scripts, parámetros, métricas y conciliación final de D1. |
| 14. GitHub | Publicar código, SQL, semillas ficticias, documentación y resultados depurados. Revisar archivos de entorno y permisos antes de publicar. | Repositorio, commit o etiqueta de demostración y README reproducible. |
| 15. Informe final | Integrar problema, arquitectura, SDD, implementación, pruebas, resultados y limitaciones con referencias. | Informe y anexos que distingan resultados de metas y propuestas. |
| 16. Exposición | Demostrar ingreso, selección, verificación de pago de prueba, confirmación, constancia y administración. Explicar la última vacante, el rollback, cada nivel de pruebas y las cuotas. | Diapositivas, guion de exposición, demo y evidencia de respaldo. |

### Escenarios de aceptación E2E

| Caso | Escenario | Resultado comprobable |
| --- | --- | --- |
| E2E-01 | Iniciar sesión y consultar oferta | Se muestra el periodo permitido, las secciones y el estado de prerrequisitos del titular. |
| E2E-02 | Seleccionar cursos válidos y confirmar | Con pago de prueba aprobado se obtiene una sola matrícula. Un reintento con la misma clave recupera el resultado. |
| E2E-03 | Seleccionar curso con prerrequisito pendiente | El cliente y la API muestran el motivo y conservan el resto de la selección. |
| E2E-04 | Seleccionar secciones con cruce | La grilla identifica bloques y cursos. Las sesiones consecutivas son compatibles. |
| E2E-05 | Una sección se agota al confirmar | El flujo recibe el conflicto y conserva los cupos de todas las secciones del intento fallido. |
| E2E-06 | Editar oferta como administrador | Nueva capacidad visible en el panel, auditoría asociada y actualización pública según la meta de frescura. |
| E2E-07 | Consultar el estado de pago | Una orden pendiente bloquea y la aprobación verificada habilita la confirmación. Registrar ejecución local simulada y remota con Sandbox de forma independiente. |
| E2E-08 | Consultar e imprimir constancia | El titular obtiene la ficha con código estable. Otra cuenta queda sin acceso al documento privado. |

### Escenarios de concurrencia y metas

- **Evidencia local reportada.** 25 solicitudes contra cinco cupos. El adjunto informa cinco respuestas `201` y 20 respuestas `409`.
- **Escenarios por ejecutar.** 30 solicitudes de titulares distintos por un cupo (IT-D1-03) y 25 VUs por cinco cupos con k6. El conteo esperado depende de los cupos preparados. Conciliar cabeceras, detalles, ocupación y auditoría final.
- **Rendimiento.** Mantener la meta del informe de `p95 ≤ 500 ms` para lecturas públicas con acierto de caché y `p95 ≤ 2 000 ms` para confirmaciones exitosas bajo el perfil acordado. El umbral anterior de 2 s para lecturas frecuentes era de otro plan. Registrar caché fría y caliente, errores técnicos y rechazos de negocio por separado. La disponibilidad a largo plazo requiere observación sostenida.

## Orden de trabajo y entregas

| Orden | Prioridad | Evidencia de cierre |
| --- | --- | --- |
| 1 | Conciliar el código con el SDD, en especial el tope de OBSERVADO, las rutas, las claves de intento y el adaptador de pagos. | Inventario ruta → código → prueba y discrepancias referidas al commit real. |
| 2 | Reproducir la línea base local y completar los casos críticos de integración. | Salidas de pruebas y datos de cierre de cada escenario. |
| 3 | Ejecutar build, E2E y carga local con semilla ficticia y limpieza conocida. | Artefactos de compilación, reportes y resultados por suite. |
| 4 | Preparar la demostración remota con Wrangler, D1, caché y Sandbox habilitado. | Configuración, permisos y recursos de prueba comprobados. Izipay con aprobación y rechazo verificables. |
| 5 | Medir perfiles k6 en el entorno autorizado y cerrar informe y exposición. | Métricas reproducibles, límites, decisiones de mejora y demo verificable. |

**Criterio de cierre.** Una tarea se considera verificada cuando está vinculada a un requisito, se ejecutó en el entorno indicado y tiene evidencia del comportamiento esperado. Registrar por separado lo aprobado, lo fallido, lo pendiente y lo bloqueado por una dependencia. Los scripts de reset o semillas destructivas se limitan a bases de prueba desechables. Los resultados informados en los textos adjuntos se conservan como registros reportados hasta que se adjunte su salida o se reproduzcan.

## Referencias técnicas

- [Cloudflare Workers: Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Cloudflare Workers: dominios personalizados](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Cloudflare Workers: CI/CD](https://developers.cloudflare.com/workers/ci-cd/)
- [Cloudflare Workers: Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Playwright](https://playwright.dev/docs/intro) · [Vitest](https://vitest.dev/guide/) · [Grafana k6](https://grafana.com/docs/k6/latest/)
