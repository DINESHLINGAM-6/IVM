import { AsyncLocalStorage } from 'async_hooks';

export type CacheStatus = 'HIT' | 'MISS' | 'BYPASS' | 'NONE';

export interface CacheTraceInfo {
  status: CacheStatus;
  source: 'redis' | 'postgresql';
  key?: string;
  ttlRemainingSeconds?: number | null;
  bypassReason?: string;
}

const storage = new AsyncLocalStorage<CacheTraceInfo>();

/**
 * Request-scoped AsyncLocalStorage for propagating cache hit/miss telemetry
 * from services up to RequestTraceInterceptor HTTP headers without polluting
 * service method signatures or response payloads.
 */
export const CacheTraceContext = {
  run<T>(fn: () => T): T {
    return storage.run({ status: 'NONE', source: 'postgresql' }, fn);
  },

  record(info: CacheTraceInfo): void {
    const store = storage.getStore();
    if (!store) return;
    store.status = info.status;
    store.source = info.source;
    store.key = info.key;
    store.ttlRemainingSeconds = info.ttlRemainingSeconds;
    store.bypassReason = info.bypassReason;
  },

  current(): CacheTraceInfo | undefined {
    return storage.getStore();
  },
};
