import { createApiApp } from './app.ts';
import type { Env } from './db/d1-types.ts';

const apiApp = createApiApp();

const PUBLIC_CACHEABLE_PATHS = new Set([
  '/api/public/portal',
  '/api/public/structure',
  '/api/public/schedules',
  '/api/public/school-codes',
  '/api/catalog/estructura',
  '/api/catalog/public-offerings',
]);

function isPublicCacheableGet(request: Request, pathname: string): boolean {
  if (request.method !== 'GET') return false;
  if (request.headers.has('Authorization') || request.headers.has('Cookie')) return false;
  return PUBLIC_CACHEABLE_PATHS.has(pathname);
}

function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

interface CfExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export function createWorkerHandler() {
  return {
    async fetch(request: Request, env: Env, ctx?: CfExecutionContext): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        const clientIp =
          request.headers.get('CF-Connecting-IP') ??
          request.headers.get('X-Forwarded-For') ??
          '127.0.0.1';

        // Integración nativa con Cloudflare Cache API (caches.default) solo en lecturas públicas anónimas (RNF-05)
        const cfCache =
          typeof caches !== 'undefined' && 'default' in caches
            ? (caches as unknown as { default: Cache }).default
            : null;

        if (cfCache && isPublicCacheableGet(request, url.pathname)) {
          const cacheKey = new Request(url.toString(), { method: 'GET' });
          const edgeHit = await cfCache.match(cacheKey);
          if (edgeHit) {
            const headers = new Headers(edgeHit.headers);
            headers.set('X-Cache-Status', 'HIT');
            return applySecurityHeaders(
              new Response(edgeHit.body, {
                status: edgeHit.status,
                statusText: edgeHit.statusText,
                headers,
              }),
            );
          }

          const originRes = await apiApp.handleRequest(request, env, clientIp);
          if (originRes.ok && originRes.headers.get('Cache-Control')?.includes('public')) {
            const toCache = originRes.clone();
            const putPromise = cfCache.put(cacheKey, toCache);
            if (ctx) {
              ctx.waitUntil(putPromise);
            } else {
              await putPromise;
            }
          }
          return applySecurityHeaders(originRes);
        }

        const apiRes = await apiApp.handleRequest(request, env, clientIp);
        return applySecurityHeaders(apiRes);
      }

      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        return applySecurityHeaders(assetRes);
      }

      return applySecurityHeaders(new Response('Not Found', { status: 404 }));
    },
    cache: apiApp.cache,
  };
}

const worker = createWorkerHandler();
export default worker;
