interface CacheEntry {
  value: unknown;
  createdAt: number;
  expiresAt: number;
}

export const PUBLIC_CACHE_TTL_MS = 30_000;
const MAX_PUBLIC_CACHE_ENTRIES = 128;

const PUBLIC_ROUTES = new Map([
  ['/api/public/portal', '/api/public/portal'],
  ['/api/public/structure', '/api/public/structure'],
  ['/api/catalog/estructura', '/api/public/structure'],
  ['/api/public/school-codes', '/api/public/school-codes'],
  ['/api/public/schedules', '/api/public/schedules'],
  ['/api/catalog/public-offerings', '/api/public/schedules'],
]);

export function publicOfferingPlan(url: URL): number {
  const plan = Number(url.searchParams.get('planId'));
  return Number.isSafeInteger(plan) && plan > 0 ? plan : 1;
}

export function publicCacheUrl(request: Request): URL | null {
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Cookie')) {
    return null;
  }
  const url = new URL(request.url);
  const path = PUBLIC_ROUTES.get(url.pathname);
  if (!path) return null;
  const plan = publicOfferingPlan(url);
  url.pathname = path;
  url.search = '';
  if (path === '/api/public/schedules') url.searchParams.set('planId', String(plan));
  return url;
}

export function publicCacheControl(expiresAt: number): string {
  return `public, max-age=0, s-maxage=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}`;
}

export class SelectiveCacheService {
  private store = new Map<string, CacheEntry>();
  private invalidatedAt = 0;
  private generation = 0;

  get revision(): number {
    return this.generation;
  }

  get<T>(key: string): { hit: true; data: T; createdAt: number; expiresAt: number } | { hit: false } {
    const entry = this.store.get(key);
    if (!entry) return { hit: false };
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return { hit: false };
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return { hit: true, data: entry.value as T, createdAt: entry.createdAt, expiresAt: entry.expiresAt };
  }

  set(key: string, value: unknown, createdAt: number): void {
    this.store.set(key, { value, createdAt, expiresAt: createdAt + PUBLIC_CACHE_TTL_MS });
    if (this.store.size > MAX_PUBLIC_CACHE_ENTRIES) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
  }

  isCurrent(createdAt: number): boolean {
    return Number.isFinite(createdAt) && createdAt > this.invalidatedAt &&
      Date.now() < createdAt + PUBLIC_CACHE_TTL_MS;
  }

  invalidateOfferingsCache(): void {
    this.clearAll();
  }

  clearAll(): void {
    this.invalidatedAt = Date.now();
    this.generation += 1;
    this.store.clear();
  }
}
