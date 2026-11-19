import { createApiApp } from './app.ts';
import type { Env } from './db/d1-types.ts';

const apiApp = createApiApp();

export function createWorkerHandler() {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        const clientIp =
          request.headers.get('CF-Connecting-IP') ??
          request.headers.get('X-Forwarded-For') ??
          '127.0.0.1';
        return apiApp.handleRequest(request, env, clientIp);
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return new Response('Not Found', { status: 404 });
    },
    cache: apiApp.cache,
  };
}

const worker = createWorkerHandler();
export default worker;
