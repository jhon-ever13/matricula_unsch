# Guía de Despliegue en Cloudflare (Workers + Static Assets + D1)

Matrícula UNSCH utiliza un Worker por entorno, Cloudflare Static Assets para el frontend y D1 para las escrituras transaccionales. La verificación local cubre la carga de ambas semillas, el inicio de sesión, la oferta, la confirmación y el reintento idempotente.

---

## 1. Comprobaciones locales

Para comprobar el repositorio y compilar el frontend, ejecuta los siguientes comandos.

```bash
npm run check:boundaries
npm test
npm run build
```

- `npm run check:boundaries` garantiza **0 dependencias cíclicas** (RNF-09) y **0 importaciones `node:*`** dentro del grafo del Worker (`apps/api/src/worker.ts`).
- `npm run build` genera los recursos que Wrangler empaqueta para el despliegue. La carpeta `apps/web/dist/` también incluye una versión de demostración para el arranque rápido desde un checkout.

---

## 2. Iniciar sesión en Cloudflare con Wrangler

```bash
npx wrangler login
npx wrangler whoami
```

---

## 3. Crear la base de datos D1 remota

```bash
npx wrangler d1 create matricula-unsch-db
```

Copia el `database_id` que imprime Wrangler al binding `DB` del entorno correspondiente. La base de staging se identifica como `matricula-unsch-db-staging`. [Configuración de Wrangler](../apps/api/wrangler.jsonc)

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
```bash
npm run cf:d1:migrate:remote
```

La migración `0002_perfil_y_apertura.sql` conserva matrículas, ocupación e historial de actas de una base que ya aplicó `0001`. Carga el catálogo de prefijos, la afiliación, el ingreso y la progresión institucional del periodo antes de abrir el turno. El prototipo mantiene consultables las constancias históricas mientras OTI completa los datos.

El comando `cf:d1:seed:remote` carga cuentas y credenciales sintéticas en staging.

```bash
npx wrangler d1 migrations apply DB --env staging --remote --config apps/api/wrangler.jsonc
npm run cf:d1:seed:remote
```

---

## 5. Configurar secretos en Cloudflare (nunca en el repositorio)

```bash
npx wrangler secret put JWT_SECRET --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_HASH_KEY --config apps/api/wrangler.jsonc --env staging
npx wrangler secret put IZIPAY_PUBLIC_KEY --config apps/api/wrangler.jsonc --env staging
```

Staging y producción usan el modo `IZIPAY_SANDBOX`. La recepción firmada se comprueba con datos sintéticos. La generación del token de sesión, el Checkout Web y la conciliación con Izipay quedan pendientes de integración y validación con un comercio de pruebas. [Notificaciones de Izipay](https://developers.izipay.pe/web-core/notifications/)

---

## 6. Desplegar el Worker + Static Assets

```bash
npm run cf:deploy
```

O para un entorno específico:
```bash
npx wrangler deploy --config apps/api/wrangler.jsonc --env staging
```

---

## 7. Verificación post-despliegue (RNF-05, RNF-10, RNF-11)

Reemplaza `<URL>` por tu subdominio `*.workers.dev` o dominio propio HTTPS:

1. **Salud y correlación (`X-Request-Id`, `Server-Timing`)**:
   ```bash
   curl -i https://<URL>/api/health
   ```
2. **Caché pública Edge (`MISS → HIT`, `Cache-Control: public, max-age=0, s-maxage=30`)**:
   ```bash
   curl -I https://<URL>/api/public/structure
   curl -I https://<URL>/api/public/structure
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

El workflow [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml) ejecutará `check:boundaries → db:reset → test → build` y bloqueará el despliegue si cualquier verificación falla.
