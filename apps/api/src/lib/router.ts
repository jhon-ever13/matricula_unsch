export interface RouteContext {
  request: Request;
  params: Record<string, string>;
  clientIp: string;
}

export type RouteHandler = (ctx: RouteContext) => Promise<Response>;

interface RouteEntry {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return jsonResponse({ ok: false, code, message, details }, status);
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export class WebRouter {
  private routes: RouteEntry[] = [];

  on(method: string, path: string, handler: RouteHandler): void {
    const segments = path.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), segments, handler });
  }

  get(path: string, handler: RouteHandler): void {
    this.on('GET', path, handler);
  }

  post(path: string, handler: RouteHandler): void {
    this.on('POST', path, handler);
  }

  patch(path: string, handler: RouteHandler): void {
    this.on('PATCH', path, handler);
  }

  async dispatch(request: Request, clientIp = '127.0.0.1'): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        },
      });
    }

    const url = new URL(request.url);
    const reqSegments = url.pathname.split('/').filter(Boolean);
    const method = request.method.toUpperCase();

    for (const route of this.routes) {
      if (route.method !== method || route.segments.length !== reqSegments.length) {
        continue;
      }

      const params: Record<string, string> = {};
      let matched = true;

      for (let i = 0; i < route.segments.length; i++) {
        const expected = route.segments[i]!;
        const actual = reqSegments[i]!;
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          matched = false;
          break;
        }
      }

      if (matched) {
        try {
          const response = await route.handler({ request, params, clientIp });
          const headers = new Headers(response.headers);
          headers.set('Access-Control-Allow-Origin', '*');
          return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Error interno del servidor.';
          return errorResponse(500, 'INTERNAL_ERROR', message);
        }
      }
    }

    return errorResponse(404, 'NOT_FOUND', `Ruta no encontrada: ${method} ${url.pathname}`);
  }
}
