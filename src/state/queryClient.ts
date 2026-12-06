/**
 * Lightweight, typed Server State Manager with MMKV Device Persistence
 * Provides synchronous cold-start cache hydration, in-flight deduplication,
 * background stale-while-revalidate, and prefix-based query invalidation.
 */

type QueryKey = readonly unknown[];

function serializeKey(key: QueryKey): string {
  return JSON.stringify(key);
}

const MAX_DISK_CACHE_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const DISK_REVALIDATE_AFTER_MS = 60 * 1000; // 60 seconds

let mmkvInstance: any = null;
let mmkvChecked = false;
function getQueryStorage(): any {
  if (mmkvChecked) return mmkvInstance;
  mmkvChecked = true;
  try {
    const { createMMKV } = require('react-native-mmkv');
    mmkvInstance = createMMKV({ id: 'artha_query_cache' });
  } catch {
    mmkvInstance = null;
  }
  return mmkvInstance;
}

function persistToDisk(sKey: string, data: unknown, updatedAt: number): void {
  const storage = getQueryStorage();
  if (!storage) return;
  const write = () => {
    try {
      storage.set(sKey, JSON.stringify({ data, updatedAt }));
    } catch {
      // Ignore quota / serialization errors
    }
  };
  Promise.resolve().then(write);
}

function readFromDisk<T>(sKey: string): { data: T; updatedAt: number } | null {
  const storage = getQueryStorage();
  if (!storage) return null;
  try {
    const raw = storage.getString(sKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; updatedAt: number };
    if (
      !parsed ||
      typeof parsed.updatedAt !== 'number' ||
      Date.now() - parsed.updatedAt > MAX_DISK_CACHE_AGE_MS
    ) {
      storage.delete(sKey);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface CacheEntry<T> {
  data: T | undefined;
  error: Error | null;
  status: 'idle' | 'loading' | 'success' | 'error';
  updatedAt: number;
  isStale: boolean;
  promise?: Promise<T>;
}

type Listener = () => void;

class ServerStateQueryClient {
  private cache = new Map<string, CacheEntry<unknown>>();
  private listeners = new Map<string, Set<Listener>>();
  private activeQueries = new Set<string>();

  getQueryData<T>(key: QueryKey): T | undefined {
    const sKey = serializeKey(key);
    const entry = this.cache.get(sKey);
    return entry?.data as T | undefined;
  }

  setQueryData<T>(key: QueryKey, dataOrUpdater: T | ((prev: T | undefined) => T)): void {
    const sKey = serializeKey(key);
    const existing = this.cache.get(sKey);
    const newData =
      typeof dataOrUpdater === 'function'
        ? (dataOrUpdater as (prev: T | undefined) => T)(existing?.data as T | undefined)
        : dataOrUpdater;

    const now = Date.now();
    this.cache.set(sKey, {
      data: newData,
      error: null,
      status: 'success',
      updatedAt: now,
      isStale: false,
    });
    persistToDisk(sKey, newData, now);
    this.notify(sKey);
  }

  getEntry<T>(key: QueryKey): CacheEntry<T> {
    const sKey = serializeKey(key);
    let entry = this.cache.get(sKey);
    if (!entry) {
      const disk = readFromDisk<T>(sKey);
      if (disk) {
        entry = {
          data: disk.data,
          error: null,
          status: 'success',
          updatedAt: disk.updatedAt,
          isStale: Date.now() - disk.updatedAt > DISK_REVALIDATE_AFTER_MS,
        };
      } else {
        entry = {
          data: undefined,
          error: null,
          status: 'idle',
          updatedAt: 0,
          isStale: true,
        };
      }
      this.cache.set(sKey, entry);
    }
    return entry as CacheEntry<T>;
  }

  subscribe(key: QueryKey, listener: Listener): () => void {
    const sKey = serializeKey(key);
    if (!this.listeners.has(sKey)) {
      this.listeners.set(sKey, new Set());
    }
    this.listeners.get(sKey)!.add(listener);
    this.activeQueries.add(sKey);

    return () => {
      const set = this.listeners.get(sKey);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          this.listeners.delete(sKey);
          this.activeQueries.delete(sKey);
        }
      }
    };
  }

  private notify(sKey: string): void {
    const set = this.listeners.get(sKey);
    if (set) {
      set.forEach((listener) => {
        try {
          listener();
        } catch {}
      });
    }
  }

  async fetchQuery<T>(
    key: QueryKey,
    fetcher: () => Promise<T>,
    options: { staleTime?: number; force?: boolean } = {},
  ): Promise<T> {
    const sKey = serializeKey(key);
    const entry = this.getEntry<T>(key);
    const staleTime = options.staleTime ?? 60_000;
    const isStillFresh =
      !options.force &&
      !entry.isStale &&
      entry.status === 'success' &&
      Date.now() - entry.updatedAt < staleTime;

    if (isStillFresh && entry.data !== undefined) {
      return entry.data;
    }

    // In-flight deduplication
    if (entry.promise) {
      return entry.promise;
    }

    entry.status = 'loading';
    this.notify(sKey);

    const promise = (async () => {
      try {
        const data = await fetcher();
        const now = Date.now();
        entry.data = data;
        entry.error = null;
        entry.status = 'success';
        entry.updatedAt = now;
        entry.isStale = false;
        persistToDisk(sKey, data, now);
        return data;
      } catch (err: any) {
        entry.error = err instanceof Error ? err : new Error(String(err));
        entry.status = 'error';
        // The error is the latest result. Leaving the entry "stale" made every
        // subscriber refetch on the error notification, which failed again and
        // looped forever while offline. It is retried on refetch, invalidation
        // or the next mount instead.
        entry.isStale = false;
        throw entry.error;
      } finally {
        entry.promise = undefined;
        this.notify(sKey);
      }
    })();

    entry.promise = promise;
    return promise;
  }

  invalidateQueries(prefix: QueryKey): void {
    const prefixStr = JSON.stringify(prefix).slice(0, -1); // e.g. ["transactions"
    const notified = new Set<string>();
    for (const [sKey, entry] of this.cache.entries()) {
      if (sKey.startsWith(prefixStr)) {
        entry.isStale = true;
        notified.add(sKey);
        this.notify(sKey);
      }
    }

    // Immediately trigger background refetch for actively subscribed queries not yet in cache
    for (const sKey of this.activeQueries) {
      if (sKey.startsWith(prefixStr) && !notified.has(sKey)) {
        this.notify(sKey);
      }
    }
  }

  clear(): void {
    this.cache.clear();
    try {
      getQueryStorage()?.clearAll?.();
    } catch {
      // Ignore storage clear errors
    }
    for (const sKey of this.listeners.keys()) {
      this.notify(sKey);
    }
  }
}

export const queryClient = new ServerStateQueryClient();
