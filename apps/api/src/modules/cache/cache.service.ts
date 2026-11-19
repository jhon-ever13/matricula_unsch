interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

export class SelectiveCacheService {
  private store = new Map<string, CacheEntry>();
  private defaultTtlMs: number;

  constructor(defaultTtlMs = 30_000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  get<T>(key: string): { hit: true; data: T } | { hit: false } {
    const entry = this.store.get(key);
    if (!entry) return { hit: false };
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return { hit: false };
    }
    return { hit: true, data: entry.value as T };
  }

  set(key: string, value: unknown, ttlMs = this.defaultTtlMs): void {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  invalidateOfferingsCache(): void {
    for (const key of this.store.keys()) {
      if (key.startsWith('public:')) {
        this.store.delete(key);
      }
    }
  }

  clearAll(): void {
    this.store.clear();
  }
}
