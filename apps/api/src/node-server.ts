import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateSqliteDatabase, resetSqliteDatabase } from '../../../scripts/db-reset.mjs';
import { DatabaseSync } from 'node:sqlite';
import { D1SqliteAdapter } from './db/d1-sqlite-adapter.ts';
import type { Env } from './db/d1-types.ts';
import { createWorkerHandler } from './worker.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../../..');
const defaultDbPath = resolve(rootDir, 'database/local.sqlite');
const webDistDir = resolve(rootDir, process.env.WEB_DIST_PATH || 'apps/web/dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStaticAsset(pathname: string): Response {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const candidate = resolve(webDistDir, safePath.replace(/^\/+/, ''));

  const isInsideDist = candidate.startsWith(webDistDir);
  if (isInsideDist && existsSync(candidate) && statSync(candidate).isFile()) {
    const ext = extname(candidate).toLowerCase();
    const content = readFileSync(candidate);
    const cacheControl =
      ext === '.html' ? 'no-cache' : 'public, max-age=3600';
    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': cacheControl,
      },
    });
  }

  const indexHtml = resolve(webDistDir, 'index.html');
  if (existsSync(indexHtml)) {
    return new Response(readFileSync(indexHtml), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    });
  }

  return new Response('Frontend no compilado en apps/web/dist', { status: 404 });
}

export function createLocalEnv(dbPath = process.env.DATABASE_PATH || defaultDbPath): {
  env: Env;
  adapter: D1SqliteAdapter;
} {
  const resolvedDb = resolve(rootDir, dbPath);
  if (!existsSync(resolvedDb)) {
    resetSqliteDatabase(resolvedDb);
  } else {
    const db = new DatabaseSync(resolvedDb);
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      migrateSqliteDatabase(db, true);
    } finally {
      db.close();
    }
  }
  const adapter = new D1SqliteAdapter(resolvedDb);
  const env: Env = {
    DB: adapter,
    JWT_SECRET: process.env.JWT_SECRET || 'unsch-dev-secret-change-in-prod-2025',
    IZIPAY_MODE: process.env.IZIPAY_MODE || 'SIMULATOR',
    IZIPAY_MERCHANT_CODE: process.env.IZIPAY_MERCHANT_CODE,
    IZIPAY_API_KEY: process.env.IZIPAY_API_KEY,
    IZIPAY_PUBLIC_KEY: process.env.IZIPAY_PUBLIC_KEY,
    IZIPAY_HASH_KEY: process.env.IZIPAY_HASH_KEY,
    ASSETS: {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        return serveStaticAsset(url.pathname);
      },
    },
  };
  return { env, adapter };
}

export function startNodeServer(options: { port?: number; dbPath?: string } = {}) {
  const port = options.port ?? Number(process.env.PORT || 8787);
  const { env, adapter } = createLocalEnv(options.dbPath);
  const worker = createWorkerHandler();

  const server = createServer(async (req, res) => {
    try {
      const origin = `http://${req.headers.host || `127.0.0.1:${port}`}`;
      const url = new URL(req.url || '/', origin);
      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (typeof val === 'string') headers.set(key, val);
        else if (Array.isArray(val)) headers.set(key, val.join(', '));
      }

      let body: Uint8Array | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        if (chunks.length > 0) {
          body = Buffer.concat(chunks);
        }
      }

      const webReq = new Request(url.toString(), {
        method: req.method,
        headers,
        body: body ? (body as unknown as BodyInit) : undefined,
      });

      const webRes = await worker.fetch(webReq, env);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          code: 'SERVER_ERROR',
          message: err instanceof Error ? err.message : 'Error interno',
        }),
      );
    }
  });

  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address !== 'string') {
      console.log(`UNSCH Matricula API/Web escuchando en http://127.0.0.1:${address.port}`);
    }
  });

  return {
    server,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => {
          adapter.close();
          resolveClose();
        });
      }),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startNodeServer();
}
