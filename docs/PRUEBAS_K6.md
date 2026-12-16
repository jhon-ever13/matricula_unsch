# Pruebas de carga con k6 del sistema de matrícula UNSCH

**Ejecuciones del 15 de diciembre de 2026 · Hora de Lima (UTC−5)**
**Revisión documental del 16 de diciembre de 2026**

## Hallazgo y alcance de la verificación

Se recuperaron del directorio de trabajo el [escenario HTTP](../tests/load/matricula-k6.js), el [lanzador de Node.js](../scripts/run-load-test.mjs) y la [configuración de concurrencia](../tests/load/concurrencia-k6.json). Los dos primeros tenían cambios pendientes respecto de `117fa66`. El tercero aún no tenía seguimiento en Git. El archivo [package.json](../package.json) ya asociaba `test:load` con el lanzador.

Los dos paneles archivados contienen el valor `file:///D:/matricula_unsch/tests/load/matricula-k6.js` en `scriptPath`, el escenario `cupos`, los niveles de lectura y sus umbrales. Los perfiles registrados en ambos archivos de integridad coinciden con la configuración recuperada. Las **13 filas** del capítulo 13 coinciden con los resultados de integridad y con los percentiles de los resúmenes de k6, redondeados a dos decimales.

La correspondencia se apoya en las rutas, las fechas, los parámetros, los nombres de las métricas y los resultados. Los reportes carecen de una huella del código calculada durante las ejecuciones. Por ello, la revisión acredita la correspondencia funcional y documental hasta donde permiten los archivos. Las huellas consignadas al final se calcularon durante la recuperación.

**Diferencia de la copia pública.** El escenario local incluía una contraseña de demostración literal. Para publicarlo se sustituyó ese valor por `__ENV.UNSCH_K6_PASSWORD`. Se preservó el original íntegro en un respaldo privado. La sustitución deja iguales los niveles, las operaciones, los tiempos, la selección de cursos y las métricas. Git puede normalizar los saltos de línea del código. Se conservaron intactos los seis reportes originales. Los resúmenes privados contienen 25 tokens de sesión cada uno en el campo `setup_data`. Solo se publican los dos paneles, los dos archivos de integridad y dos extractos nuevos de las métricas.

## 1. Diferencias frente a la versión publicada anteriormente

| Aspecto | [Versión 117fa66](https://github.com/jhon-ever13/matricula_unsch/blob/117fa663132608a74accc4d556f4cee0e461e0a9/tests/load/matricula-k6.js) | Escenarios recuperados |
| --- | --- | --- |
| Lectores | Rampa desde 2 hasta 10 VU y retorno a 0 | Escenarios de concurrencia constante por nivel. Cinco niveles graduales y ocho de estrés, hasta 480 lectores. |
| Competencia | 25 VU sobre la sección 12. Admitía cualquier respuesta 409. | 25 alumnos con sesiones preparadas sobre las secciones 4 y 9. Solo se admite como rechazo esperado el código `VACANTES_AGOTADAS`. |
| Entorno | Puerto 8788, archivo `database/load-test.sqlite` y ejecución síncrona del subproceso | Puerto local asignado por el sistema, base temporal por ejecución y subproceso asíncrono que permite a Node atender la API. |
| Evidencias | Duración HTTP global y resumen general | p95 por ruta y nivel con acierto de caché, métricas de fallos, confirmaciones y rechazos, panel HTML y verificación SQL por perfil. |

## 2. Entorno y procedimiento histórico

El historial local de PowerShell conserva, en este orden, los comandos siguientes. Se transcriben para documentar las ejecuciones. La recuperación se hizo mediante lectura de archivos y comparación estática.

```powershell
npm run test:load
npm run test:load -- --estres
```

Las pruebas se ejecutaron en Windows. El lanzador utiliza Node.js para iniciar la API del proyecto y k6 para enviar las solicitudes. La ruta local de los paneles y el historial de consola respaldan la identificación del entorno. Los reportes revisados no fijan las versiones exactas de los ejecutables ni el número de puerto histórico.

- **Destino.** El lanzador inicia el servidor en el puerto 0, obtiene el puerto asignado y construye `BASE_URL` con el formato `http://127.0.0.1:<puerto>`. El escenario exige esa dirección de bucle local.
- **Persistencia.** El archivo `ensayo.sqlite` se crea en un directorio temporal dentro de `docs/test-results/`. Se cargan migraciones y semillas de demostración. El lanzador elimina el directorio temporal al finalizar. Las verificaciones disponibles provienen de los JSON de integridad. Se usó el adaptador local de SQLite y el modo de pago `SIMULATOR`.
- **Volumen.** Cada perfil informa 9 facultades, 31 escuelas, 39 programas, 39 planes, 1 768 cursos, 2 561 relaciones entre planes y cursos, 197 secciones, 32 usuarios y 31 estudiantes. Los 12 000 estudiantes son la base de cálculo de los porcentajes de concurrencia.
- **Lecturas.** Cada iteración consulta `GET /api/public/portal` y `GET /api/catalog/public-offerings?planId=1`. El primer acceso se distribuye en una ventana de hasta medio segundo. Se exige respuesta 200, indicador de éxito y cabecera `X-Cache-Status` con valor `HIT` o `MISS`.
- **Caché.** La [caché local](../apps/api/src/modules/cache/cache.service.ts) utiliza memoria con vigencia de 30 segundos. Las métricas separan aciertos y fallos de caché. Los p95 por nivel se calculan sobre aciertos. Un `MISS` válido cuenta como consulta correcta. Estas cifras describen el entorno local y no permiten estimar directamente el rendimiento de Cloudflare D1 o de la CDN.

### Cómo se obtuvieron 480 lectores

El lanzador selecciona el perfil normal o combina sus parámetros con los del bloque `estres`. Envía el resultado mediante `PERFIL_K6`. El escenario aplica `Math.round(poblacionReferencia * porcentaje / 100)`. El último nivel de ambos perfiles corresponde a **12 000 × 4 / 100 = 480 lectores**.

| Parámetro | Carga gradual | Estrés |
| --- | --- | --- |
| Porcentajes de referencia | 0,1 · 0,5 · 1 · 2 · 4 % | 0,01 · 0,025 · 0,05 · 0,1 · 0,5 · 1 · 2 · 4 % |
| VU de lectura | 12, 60, 120, 240, 480 | 1, 3, 6, 12, 60, 120, 240, 480 |
| Duración y separación | 10 s por nivel y hasta 2 s para terminar iteraciones | 10 s por nivel y hasta 2 s para terminar iteraciones |
| Pausa tras cada par de consultas | 1 s | 0 s |
| Inicio de los niveles desde el comienzo de los escenarios | 0, 12, 24, 36 y 48 s | 0, 12, 24, 36, 48, 60, 72 y 84 s |
| Inicio de la competencia por cupos | Segundo 53 | Segundo 89 |
| Intervalo registrado en el panel | 22:54:48 a 22:55:47 | 22:56:29 a 22:58:03 |

Cada nivel usa `constant-vus`. A mitad del último nivel se programan 25 VU adicionales con `per-vu-iterations`, una iteración por alumno y duración máxima de 15 s. El resumen registra `vus_max` de 505 y un máximo muestreado de `vus` de 480. La reserva de 505 VU no demuestra 505 solicitudes simultáneas.

### Confirmación y control de capacidad

La fase inicial prepara 25 sesiones mediante `POST /api/auth/login`. Los alumnos sintéticos tienen pago aprobado y el lanzador acredita los prerrequisitos en la base temporal. Cada competidor utiliza una sesión distinta y una clave de idempotencia propia para solicitar conjuntamente `IS-483 A` y `DE-481 U` en `POST /api/enrollments/confirm`.

Se esperan cinco respuestas 201 con identificador de matrícula y veinte respuestas 409 por falta de cupo. El perfil exige p95 de hasta 500 ms para cada ruta con acierto de caché y hasta 2 000 ms para las confirmaciones exitosas. El límite de errores técnicos globales y de fallos de lectura por nivel es inferior al 1 %. Los rechazos esperados por cupos se contabilizan por separado.

## 3. Resultados históricos

La tasa por nivel es el número de llamadas a las dos rutas de lectura dividido entre los diez segundos programados. La columna p95 expresa en milisegundos el percentil 95 de la duración HTTP para los aciertos de caché. Cada fila registró cero fallos de lectura.

### Carga gradual

| Lectores | Consultas | Lecturas/s | p95 portal HIT (ms) | p95 oferta HIT (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 240 | 24 | 2,70 | 2,71 |
| 60 | 1200 | 120 | 1,37 | 1,58 |
| 120 | 2400 | 240 | 0,85 | 1,25 |
| 240 | 4800 | 480 | 0,68 | 1,09 |
| 480 | 9600 | 960 | 7,16 | 7,14 |

### Estrés

| Lectores | Consultas | Lecturas/s | p95 portal HIT (ms) | p95 oferta HIT (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 23562 | 2356,2 | 0,52 | 1,08 |
| 3 | 38522 | 3852,2 | 1,14 | 1,57 |
| 6 | 40488 | 4048,8 | 2,14 | 2,53 |
| 12 | 39694 | 3969,4 | 4,54 | 4,96 |
| 60 | 43998 | 4399,8 | 18,50 | 18,75 |
| 120 | 42686 | 4268,6 | 38,90 | 39,29 |
| 240 | 44282 | 4428,2 | 72,40 | 72,43 |
| 480 | 45780 | 4578 | 127,88 | 127,97 |

### Confirmaciones y latencia por operación

| Métrica | Gradual | Estrés |
| --- | ---: | ---: |
| Consultas públicas | 18 240 | 319 012 |
| Total HTTP con 25 accesos y 25 intentos de matrícula | 18 290 | 319 062 |
| p95 de portal HIT / MISS | 2,59 / 66,13 ms | 109,99 / 158,12 ms |
| p95 de oferta HIT / MISS | 3,06 / 69,69 ms | 110,30 / 159,34 ms |
| p95 de confirmación exitosa | 35,07 ms | **271,17 ms** |
| p95 de rechazo por falta de cupo | 99,17 ms | 328,58 ms |
| Matrículas confirmadas / rechazos por cupo | 5 / 20 | 5 / 20 |
| Errores técnicos | 0 % | 0 % |
| Matrículas duplicadas / secciones fuera de capacidad | 0 / 0 | 0 / 0 |

Los **271 ms** del informe corresponden al redondeo del p95 de estrés (271,17292 ms). En cada ejecución hubo cinco confirmaciones exitosas, por lo que el percentil describe una muestra pequeña. En el perfil gradual hubo cuatro lecturas de portal y tres de oferta sin acierto de caché. En el de estrés hubo cuatro por ruta.

### Comprobación SQL registrada en ambos perfiles

| Sección | Capacidad | Ocupadas | Disponibles | Detalles confirmados | Alumnos distintos |
| --- | ---: | ---: | ---: | ---: | ---: |
| IS-483 A | 5 | 5 | 0 | 5 | 5 |
| DE-481 U | 35 | 5 | 30 | 5 | 5 |

Los cinco alumnos confirmados ocuparon una vacante en cada sección. La sección con mayor capacidad mantuvo 30 plazas libres, de modo que los 20 rechazos no consumieron plazas adicionales. Los dos archivos de integridad registran `sql.valid = true` y código de salida 0.

Al duplicar la carga de estrés de 240 a 480 lectores, la tasa aumentó de 4 428,2 a 4 578 consultas/s, aproximadamente un 3,4 %. El p95 de la oferta pasó de 72,43 a 127,97 ms. El crecimiento de la latencia y el menor aumento de la tasa sugieren una aproximación al límite de procesamiento local. Ningún nivel superó los umbrales de latencia. Los datos no permiten determinar un punto exacto de saturación ni la capacidad de escritura sostenida.

## 4. Archivo de evidencias y reproducción futura

Las copias de [evidencias del 15 de diciembre](evidencias-k6/2026-12-15/) se mantienen separadas de la salida regenerable en `docs/test-results/`, que Git ignora. Los paneles HTML pueden descargarse y abrirse localmente. Su bloque de datos se conserva comprimido en gzip y codificado en base64.

| Perfil | Panel de k6 | Extracto de métricas | Perfil y verificación SQL |
| --- | --- | --- | --- |
| Gradual | [HTML](evidencias-k6/2026-12-15/k6-dashboard.html) | [JSON](evidencias-k6/2026-12-15/k6-metricas.json) | [JSON](evidencias-k6/2026-12-15/k6-integridad.json) |
| Estrés | [HTML](evidencias-k6/2026-12-15/k6-estres-dashboard.html) | [JSON](evidencias-k6/2026-12-15/k6-estres-metricas.json) | [JSON](evidencias-k6/2026-12-15/k6-estres-integridad.json) |

Los archivos `*-metricas.json` son extractos derivados que conservan exclusivamente el objeto `metrics` de cada resumen original. Se comprobó su igualdad campo por campo. Los resúmenes completos se conservan solo en local. Los paneles y los JSON de integridad son copias exactas de los cuatro originales publicables.

Para una futura reproducción se requieren las dependencias del proyecto, Node.js compatible con `node:sqlite`, k6 disponible en el PATH y la variable de sesión `UNSCH_K6_PASSWORD` con la clave de las cuentas sintéticas. Se conservan los dos comandos históricos. Cualquier ejecución futura generará mediciones nuevas. Para comprobar este archivo histórico basta comparar los SHA-256 de las copias, revisar los perfiles de los JSON y localizar los umbrales y los escenarios en los paneles.

### Huellas SHA-256 de los archivos recuperados

Las tres primeras huellas identifican los archivos locales antes de prepararlos para Git. En particular, la primera corresponde a la copia privada previa a la sustitución de la contraseña. Las seis restantes identifican los originales locales, incluidos los dos resúmenes privados. Los extractos de métricas tienen su propia huella en Git.

```text
1bb7675fad19affc3a33e7863706668cfda1f51fa0ebf8a674fa2751c96acf7f  tests/load/matricula-k6.js
ece527974c0c7025d0ca0763d558b59163f89324c57990b6ddb1910b52d538d2  scripts/run-load-test.mjs
8bed23898b75b35b549b7c30167597a2eba24ad289ba7b66c524718368d4501a  tests/load/concurrencia-k6.json
7f3350585dd2d943477d4d6f523adff467e3d3a2d5030d401fce45132d4f45c9  docs/test-results/k6-dashboard.html
f7231e287ca3b7bb951c24570309b7d4a7b37cd98efcbaf1833f12ff0e627f60  docs/test-results/k6-estres-dashboard.html
0029ba14bdc2a10e29255240390faf5bb693a4a3b1945501cc33f8cfc3b31b7d  docs/test-results/k6-estres-integridad.json
bbab461cf726c4d8d0bdd2d267040beb38c3094d2e725703cf69287c1f1ef8d9  docs/test-results/k6-estres-summary.json
40d1df30804abe4025602fdec947ae5f18bc12e604ce1ef81562282f895891f1  docs/test-results/k6-integridad.json
8367201c54845ff0826d43d4ab86dbf19dfb85cff1ca53046f9d0df70cae8565  docs/test-results/k6-summary.json
```
