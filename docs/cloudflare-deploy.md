# Guía de Despliegue en Cloudflare (Workers + Static Assets + D1)

Esta guía resume los pasos verificados para publicar el monolito modular de **Matrícula UNSCH** como **un único Cloudflare Worker por entorno** (con frontend estático servido por Cloudflare Static Assets + CDN y base de datos transaccional en **Cloudflare D1**), cumpliendo **RNF-04, RNF-05, RNF-06, RNF-10, RNF-11 y RNF-12** (costo objetivo USD 0 en capa gratuita).

---

## 1. Pre-chequeo local obligatorio

Antes de conectar con Cloudflare, ejecuta:

```bash
npm run check:boundaries
npm run db:reset
npm test
```

- `npm run check:boundaries` garantiza **0 dependencias cíclicas** (RNF-09) y **0 importaciones `node:*`** dentro del grafo del Worker (`apps/api/src/worker.ts`).
- `apps/web/dist/` ya contiene los recursos estáticos listos (`index.html`, `app.js`, `styles.css`, `logo-unsch.png`).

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

Copia el `database_id` que imprime Wrangler y reemplaza `"00000000-0000-0000-0000-000000000000"` en [apps/api/wrangler.jsonc](../apps/api/wrangler.jsonc).

---

## 4. Aplicar migraciones y cargar datos sintéticos en D1

### En D1 local (emulación de Cloudflare Workers con Wrangler):
```bash
npm run cf:d1:migrate:local
npm run cf:d1:seed:local
npm run cf:dev
```

### En D1 remota (entorno de demostración):
```bash
npm run cf:d1:migrate:remote
npm run cf:d1:seed:remote
```

> **Nota D1:** Todos los archivos en `database/migrations/` y `database/seed/` están libres de `BEGIN TRANSACTION` / `COMMIT` explícitos para ser 100% compatibles con `wrangler d1 migrations apply` y `wrangler d1 execute`.

---

## 5. Configurar secretos en Cloudflare (nunca en el repositorio)

```bash
npx wrangler secret put JWT_SECRET --config apps/api/wrangler.jsonc
npx wrangler secret put IZIPAY_HASH_KEY --config apps/api/wrangler.jsonc
npx wrangler secret put IZIPAY_PUBLIC_KEY --config apps/api/wrangler.jsonc
```

Si vas a usar el entorno de pruebas con Izipay Sandbox, verifica que `IZIPAY_MODE` en `wrangler.jsonc` esté en `"IZIPAY_SANDBOX"` para `--env staging` o `--env production`.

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
2. **Caché pública Edge (`MISS → HIT`, `Cache-Control: public, max-age=30, s-maxage=30`)**:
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
