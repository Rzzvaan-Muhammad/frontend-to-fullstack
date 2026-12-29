import { Injectable } from '@nestjs/common';

/**
 * L21 (given): a tiny key → value cache with a time-to-live, living in this process's memory.
 * Same idea as Redis GET/SET EX/DEL, minus the network. With 3 app instances each has its OWN copy:
 * that's why real apps share one Redis (and why invalidation then must reach that shared copy).
 */
@Injectable()
export class MemoryCache {
  private store = new Map<string, { value: unknown; expiresAt: number }>();

  get<T>(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) { this.store.delete(key); return undefined; }
    return hit.value as T;
  }

  set(key: string, value: unknown, ttlMs: number) {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  del(key: string) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }
}
