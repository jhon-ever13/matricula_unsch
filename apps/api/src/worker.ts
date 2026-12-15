import { createApiApp } from './app.ts';
import type { Env, ReceiptArchiveMessage } from './db/d1-types.ts';
import { publicCacheControl, publicCacheUrl, PUBLIC_CACHE_TTL_MS } from './modules/cache/cache.service.ts';
import { archiveReceipt, retryPendingReceiptArchives } from './modules/receipts/receipt-archive.service.ts';

function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.delete('X-Unsch-Cache-At');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  return copyResponse(response, headers);
}

function copyResponse(response: Response, headers: Headers): Response {
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

interface CfExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface ArchiveBatch {
  readonly messages: readonly { body: unknown; ack(): void; retry(): void }[];
}

function isArchiveMessage(body: unknown): body is ReceiptArchiveMessage {
  return body !== null && typeof body === 'object' && 'version' in body && body.version === 1 &&
    'matriculaId' in body && typeof body.matriculaId === 'number' &&
    Number.isSafeInteger(body.matriculaId) && body.matriculaId > 0;
}

function cloudflareCache(): Pick<Cache, 'match' | 'put'> | undefined {
  return typeof caches !== 'undefined'
    ? (caches as CacheStorage & { default?: Cache }).default
    : undefined;
}

export function createWorkerHandler(getEdgeCache = cloudflareCache) {
  const apiApp = createApiApp();

  return {
    async fetch(request: Request, env: Env, ctx?: CfExecutionContext): Promise<Response> {
      const url = new URL(request.url);
      if (url.hostname === 'unsch.site' || (url.hostname === 'edu.unsch.site' && url.protocol === 'http:')) {
        url.hostname = 'edu.unsch.site';
        url.protocol = 'https:';
        return Response.redirect(url.href, 308);
      }
      if (url.pathname.startsWith('/api/')) {
        const clientIp = request.headers.get('CF-Connecting-IP') ?? request.headers.get('X-Forwarded-For') ?? '127.0.0.1';
        const defer = ctx ? (work: Promise<unknown>) => ctx.waitUntil(work) : undefined;
        const publicUrl = publicCacheUrl(request);
        const edgeCache = publicUrl ? getEdgeCache() : undefined;

        if (publicUrl && edgeCache) {
          publicUrl.searchParams.set('__unsch_edge', 'v4');
          const cacheKey = new Request(publicUrl);
          const hit = await edgeCache.match(cacheKey).catch(() => undefined);
          if (hit) {
            const createdAt = Number(hit.headers.get('X-Unsch-Cache-At'));
            if (apiApp.cache.isCurrent(createdAt)) {
              const headers = new Headers(hit.headers);
              headers.set('Cache-Control', publicCacheControl(createdAt + PUBLIC_CACHE_TTL_MS));
              headers.set('Vary', 'Authorization, Cookie');
              headers.set('X-Cache-Status', 'HIT');
              headers.set('X-Cache-Layer', 'EDGE');
              headers.set('X-Request-Id', request.headers.get('X-Request-Id')?.trim() || crypto.randomUUID());
              headers.set('Server-Timing', 'cache;desc="EDGE"');
              return applySecurityHeaders(copyResponse(hit, headers));
            }
          }

          const origin = await apiApp.handleRequest(request, env, clientIp, defer);
          const createdAt = origin.headers.get('X-Unsch-Cache-At');
          if (origin.ok && createdAt && apiApp.cache.isCurrent(Number(createdAt)) && !origin.headers.has('Set-Cookie')) {
            const headers = new Headers(origin.headers);
            headers.delete('Vary');
            headers.delete('X-Request-Id');
            headers.delete('Server-Timing');
            const write = edgeCache.put(cacheKey, copyResponse(origin.clone(), headers)).catch(() => {});
            if (defer) defer(write);
            else await write;
          }
          return applySecurityHeaders(origin);
        }

        return applySecurityHeaders(await apiApp.handleRequest(request, env, clientIp, defer));
      }

      if (env.ASSETS) return applySecurityHeaders(await env.ASSETS.fetch(request));

      return applySecurityHeaders(new Response('Not Found', { status: 404 }));
    },

    async queue(batch: ArchiveBatch, env: Env): Promise<void> {
      for (const message of batch.messages) {
        if (!isArchiveMessage(message.body)) {
          console.warn(JSON.stringify({ event: 'receipt_archive_invalid_message' }));
          message.retry();
          continue;
        }
        try {
          await archiveReceipt(env, message.body.matriculaId);
          message.ack();
        } catch {
          console.warn(JSON.stringify({ event: 'receipt_archive_failed', enrollmentId: message.body.matriculaId }));
          message.retry();
        }
      }
    },

    async scheduled(_controller: unknown, env: Env): Promise<void> {
      await retryPendingReceiptArchives(env);
    },
    cache: apiApp.cache,
  };
}

export default createWorkerHandler();
