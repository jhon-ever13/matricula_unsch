# Guía de Despliegue en Cloudflare (Workers + Static Assets + D1)

Matrícula UNSCH utiliza un Worker por entorno, Cloudflare Static Assets para el frontend y D1 para las escrituras transaccionales. La verificación local cubre la carga de las semillas, el inicio de sesión, la oferta, la confirmación y el reintento idempotente.

## Demostración publicada en [edu.unsch.site](https://edu.unsch.site)

El entorno **site** usa el Worker y la base D1 `matricula-unsch-site`, con un dominio personalizado `edu.unsch.site` y una redirección desde `unsch.site/*`. Mantén el registro DNS raíz con proxy activo. El entorno tiene sus propias colas, bucket R2 privado y secreto `JWT_SECRET`. Los pagos son simulados. Las cuentas privadas del sitio tienen contraseñas distintas de las del README. El archivo de acceso local `unsch.site.local.md` está excluido de Git y no se distribuye con los recursos web.

Para actualizar este sitio desde la raíz del repositorio, comprueba la cuenta activa, revisa las migraciones pendientes y publica el entorno **site**.

```powershell
npx.cmd wrangler whoami
npx.cmd wrangler d1 migrations list DB --remote --config apps/api/wrangler.jsonc --env site
npx.cmd wrangler d1 migrations apply DB --remote --config apps/api/wrangler.jsonc --env site
npm.cmd run cf:deploy:site
Invoke-RestMethod https://edu.unsch.site/api/health
```

El comando de publicación compila React en `.wrangler/site-web` y conserva los archivos de desarrollo rápido. No cargues las semillas locales con claves conocidas en el sitio público. Los comandos de producción y de staging trabajan en entornos separados.

Usa **staging** para probar Izipay Sandbox. La operación institucional requiere datos autorizados, la integración de pagos reales y una validación del piloto.

---

## 1. Comprobaciones locales

Para comprobar el repositorio y compilar el frontend, ejecuta los siguientes comandos.

```bash
npm ci
npm test
npm run build
npm run test:e2e
npm run cf:dry-run
```

- `npm run check:boundaries` garantiza **0 dependencias cíclicas** (RNF-09) y **0 importaciones `node:*`** dentro del grafo del Worker (`apps/api/src/worker.ts`).
- `npm run build` genera los recursos que Wrangler empaqueta para el despliegue. La carpeta `apps/web/dist/` también incluye una versión de demostración para el arranque rápido desde un checkout.
- `npm run test:e2e` usa Chrome local. `npm run cf:dry-run` comprueba el paquete del Worker y sus recursos estáticos sin publicarlo. [Comando deploy de Wrangler](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)

---

## 2. Iniciar sesión en Cloudflare con Wrangler

```bash
npx wrangler login
npx wrangler whoami
```

---

## 3. Crear la base de datos D1 remota

```bash
npx wrangler d1 create matricula-unsch-db-staging --config apps/api/wrangler.jsonc
```

Copia el `database_id` que imprime Wrangler al binding `DB` de `env.staging`. El valor de ceros en el repositorio es un marcador para el arranque local. Para una instalación institucional se usa otra base, `matricula-unsch-db`, en `env.production`. [Configuración de Wrangler](../apps/api/wrangler.jsonc)

---

## 4. Aplicar migraciones y cargar datos sintéticos en D1

### D1 local con Wrangler

Configura una clave de sesión local en `apps/api/.dev.vars` mediante la variable `JWT_SECRET`.
```bash
npm run cf:d1:migrate:local
npm run cf:d1:seed:local
npm run cf:dev
```

### D1 remoto

La migración `0002_perfil_y_apertura.sql` conserva matrículas, ocupación e historial de actas de una base que ya aplicó `0001`. Carga el catálogo de prefijos, la afiliación, el ingreso y la progresión institucional del periodo antes de abrir el turno. El prototipo mantiene consultables las constancias históricas mientras OTI completa los datos.

La migración `0003_depurar_malla_epis_2018r.sql` retira las siglas de demostración de la malla de Ingeniería de Sistemas y conserva su historial. Las migraciones 0004 y 0005 agregan la cola de constancias y el límite de electivos por plan. La semilla `0003_seed_demo_epis.sql` carga secciones y actas sintéticas con siglas del plan 2018-R. [Migraciones D1](https://developers.cloudflare.com/d1/reference/migrations/)

La migración `0007_corregir_siglas_y_paridad_curricular.sql` corrige ubicaciones por programa, plan y sigla y conserva el historial. En **Panel Administrador → Plan de Estudios → Sin confirmar**, OTI puede consultar las asignaturas cuya ubicación requiere revisión antes de publicarse. [Índice de planes de la UNSCH](https://enlinea.unsch.edu.pe/index.php/planes-estudio/)

Conserva las semillas del repositorio para local y staging. El comando `cf:d1:seed:remote` carga cuentas sintéticas en staging.

```bash
npx wrangler d1 migrations apply DB --env staging --remote --config apps/api/wrangler.jsonc
npm run cf:d1:seed:remote
```

---

## 5. Configurar secretos en Cloudflare (nunca en el repositorio)

```bash
npx wrangler secret put JWT_SECRET --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_MERCHANT_CODE --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_API_KEY --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_HASH_KEY --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_PUBLIC_KEY --config apps/api/wrangler.jsonc --env staging
```

`IZIPAY_API_KEY` es la clave API del botón de pagos que usa el Worker para obtener el token. `IZIPAY_PUBLIC_KEY` es la clave RSA pública que el formulario usa como `keyRSA`. `IZIPAY_HASH_KEY` verifica las notificaciones de ese comercio. Introduce los valores cuando Wrangler los solicite. [Credenciales de Izipay](https://developers.izipay.pe/credentials/) · [Secretos de Workers](https://developers.cloudflare.com/workers/configuration/secrets/)

Aplica la migración `0006_checkout_izipay.sql` antes del despliegue. En **Pagos → Pagar con Izipay**, el Worker toma el importe de la orden en D1, solicita el token de sesión y abre Checkout Web. En HTTPS envía como `urlIPN` la ruta `/api/payments/izipay/result` del mismo dominio. Usa el comercio y las tarjetas de prueba de Izipay. El formulario envía datos sintéticos de facturación. [Inicio rápido de Checkout Web](https://developers.izipay.pe/web-core/quickstart/) · [Notificaciones de Izipay](https://developers.izipay.pe/web-core/notifications/)

Comprueba un pago aprobado, uno rechazado y un reenvío de la notificación en Sandbox. Una orden iniciada permanece pendiente hasta recibir un resultado válido. En caso de duda, consulta la operación en el Panel de Comercio de Izipay. La conciliación remota automática y los cobros reales quedan pendientes.

---

## 6. Desplegar el Worker + Static Assets

### Crear la cola y el almacén de constancias

El Worker sigue confirmando la matrícula y descontando vacantes en D1. La misma transacción deja un trabajo pendiente en `cola_constancias`. Al terminar la solicitud, el Worker envía identificadores a Cloudflare Queues. El consumidor escribe una copia JSON de la constancia en R2 con una clave determinista y marca el trabajo como completado. El bucket permanece privado y el alumno sigue consultando la constancia desde D1. [Cloudflare Queues](https://developers.cloudflare.com/queues/configuration/configure-queues/)

```mermaid
flowchart LR
    A[Confirmación] --> B[D1 · matrícula, cupos y trabajo pendiente]
    B --> C[Respuesta con constancia]
    B --> D[Cloudflare Queues]
    D --> E[Consumidor del Worker]
    E --> F[R2 privado]
    E --> G[Cola de fallos tras agotar reintentos]
```

En staging, crea estos recursos antes del primer despliegue. Para producción, usa el sufijo `prod` en los tres nombres.

```powershell
npx.cmd wrangler queues create matricula-unsch-constancias-staging --config apps/api/wrangler.jsonc
npx.cmd wrangler queues create matricula-unsch-constancias-staging-dlq --config apps/api/wrangler.jsonc
npx.cmd wrangler r2 bucket create matricula-unsch-constancias-staging --config apps/api/wrangler.jsonc
npx.cmd wrangler d1 migrations apply DB --env staging --remote --config apps/api/wrangler.jsonc
```

El cron de un minuto recoge los trabajos que todavía no se han enviado. El consumidor reintenta cada mensaje fallido y la cola de fallos (DLQ) conserva los que agotan sus reintentos según la retención de Cloudflare. Para reintentar un archivo tras resolver la causa, restablece `enviado_at` a `NULL` y `siguiente_envio` a `0` en `cola_constancias` para la matrícula afectada con `archivado_at IS NULL`. El objeto se escribe con una condición que evita sobrescribirlo si ya existe. [Reintentos de Queues](https://developers.cloudflare.com/queues/configuration/batching-retries/) · [API de R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)

### Caché de lecturas públicas

El portal, la estructura, las siglas de escuela y los horarios públicos para un plan usan una caché en memoria del Worker y Cloudflare Cache API. Ambas capas comparten un vencimiento máximo de 30 segundos desde la lectura original. El Worker omite la caché cuando la solicitud incluye cookies o un encabezado de autorización. Las vacantes que se muestran en el catálogo público son informativas. D1 comprueba la disponibilidad al confirmar.

`X-Cache-Status` informa `HIT`, `MISS` o `BYPASS`. `X-Cache-Layer` identifica la capa que respondió. Cache API actúa por centro de datos. Usa un dominio o una ruta de Cloudflare para medir los aciertos en `EDGE`. [Cloudflare Cache API](https://developers.cloudflare.com/workers/reference/how-the-cache-works/)

### Publicar

Desde la raíz del repositorio, aplica primero las migraciones de staging, compila y despliega la demostración.

```bash
npx wrangler d1 migrations apply DB --env staging --remote --config apps/api/wrangler.jsonc
npm run build
npm run cf:dry-run
npx wrangler deploy --config apps/api/wrangler.jsonc --env staging
```

Para el entorno de producción, `npm run cf:deploy` ejecuta las pruebas, compila, aplica las migraciones de D1 y despliega el Worker. Antes de habilitar ese entorno para matrículas reales, siguen pendientes la incorporación de datos autorizados y la integración de pagos productivos.

---

## 7. Verificación post-despliegue (RNF-05, RNF-10, RNF-11)

Reemplaza `<URL>` por tu subdominio `*.workers.dev` o dominio propio HTTPS:

1. **Salud y correlación (`X-Request-Id`, `Server-Timing`)**:
   ```bash
   curl -i https://<URL>/api/health
   ```
2. **Caché pública**. Comprueba `X-Cache-Status` y `X-Cache-Layer` con dos lecturas seguidas. `s-maxage` muestra los segundos restantes, hasta 30.
   ```bash
   curl -sS -D - -o /dev/null https://<URL>/api/public/structure
   curl -sS -D - -o /dev/null https://<URL>/api/public/structure
   ```
3. **Privacidad en rutas autenticadas (`Cache-Control: private, no-store`, cookie `HttpOnly; Secure`)**:
   ```bash
   curl -I https://<URL>/api/auth/me
   ```
4. **TLS 1.3**:
   ```bash
   curl -v --tlsv1.3 https://<URL>/api/health
   ```

---

## 8. CI/CD automático en GitHub Actions

En **GitHub → Settings → Secrets and variables → Actions**:
- **Secrets**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- **Variables**: `ENABLE_CLOUDFLARE_DEPLOY = true`

El flujo instala las dependencias del archivo de bloqueo, prepara SQLite, ejecuta las pruebas unitarias y de integración, compila y valida los flujos en Chrome. Finalmente ejecuta el empaquetado de Wrangler sin publicación. Con la variable de despliegue habilitada, los cambios en `main` aplican las migraciones de producción y después publican el Worker. El flujo mantiene un único despliegue de producción en ejecución. [Workflow](../.github/workflows/ci-cd.yml) · [Concurrencia en GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
