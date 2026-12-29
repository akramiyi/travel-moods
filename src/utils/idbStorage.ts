// src/utils/idbStorage.ts
// Async IndexedDB persistence backing Travel Moods L3+ cache (500MB+ quota, non-blocking UI thread).

const IDB_NAME = 'travel-moods-cache-v1';
const IDB_VERSION = 1;
const STORE_NAME = 'cache';
const MAX_IDB_SOFT_BYTES = 500 * 1024 * 1024; // 500 MB soft cap

export interface IdbCacheRecord<T = unknown> {
  key: string;
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  tags: string[];
  endpoint: string;
  audioExpiresAt?: number;
  size: number;
  lastAccessedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbDisabled = false;
let lastPruneAt = 0;

export function isIndexedDbAvailable(): boolean {
  if (idbDisabled || typeof window === 'undefined') return false;
  try {
    return typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

export function estimateUtf8Bytes(value: unknown): number {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    if (!str) return 0;
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length * 2;
  } catch {
    return 0;
  }
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('expiresAt', 'expiresAt', { unique: false });
          store.createIndex('endpoint', 'endpoint', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      idbDisabled = true;
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T = unknown>(key: string): Promise<IdbCacheRecord<T> | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise<IdbCacheRecord<T> | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as IdbCacheRecord<T> | undefined;
        resolve(res && typeof res === 'object' && 'value' in res ? res : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneExpiredAndBudgetIfNeeded(db: IDBDatabase, now = Date.now()): Promise<void> {
  if (now - lastPruneAt < 5 * 60 * 1000) return;
  lastPruneAt = now;

  try {
    const all = await new Promise<IdbCacheRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as IdbCacheRecord[]) : []);
      req.onerror = () => resolve([]);
    });

    if (all.length === 0) return;

    const toDelete = new Set<string>();
    let keptBytes = 0;
    const active: IdbCacheRecord[] = [];

    for (const rec of all) {
      if (!rec || typeof rec.key !== 'string') continue;
      // Keep valid items; keep slightly older items until 7 days offline fallback unless space needed
      if (rec.staleUntil && now > rec.staleUntil + 7 * 24 * 60 * 60 * 1000) {
        toDelete.add(rec.key);
      } else {
        keptBytes += Number(rec.size || 0);
        active.push(rec);
      }
    }

    if (keptBytes > MAX_IDB_SOFT_BYTES) {
      active.sort((a, b) => (a.lastAccessedAt || 0) - (b.lastAccessedAt || 0));
      for (const rec of active) {
        if (keptBytes <= MAX_IDB_SOFT_BYTES * 0.85) break;
        toDelete.add(rec.key);
        keptBytes -= Number(rec.size || 0);
      }
    }

    if (toDelete.size > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const k of toDelete) store.delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Non-fatal cleanup
  }
}

export async function idbSet<T = unknown>(record: IdbCacheRecord<T>): Promise<boolean> {
  const db = await openCacheDb();
  if (!db) return false;
  const saved = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (saved) {
    void pruneExpiredAndBudgetIfNeeded(db);
  }
  return saved;
}

export async function idbTouch(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => {
      const rec = req.result as IdbCacheRecord | undefined;
      if (rec) {
        rec.lastAccessedAt = Date.now();
        store.put(rec);
      }
    };
  } catch {
    // Ignore non-critical touch failure
  }
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbDeleteWhere(
  predicate: (rec: IdbCacheRecord) => boolean
): Promise<number> {
  const db = await openCacheDb();
  if (!db) return 0;
  return new Promise<number>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      let deleted = 0;
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as IdbCacheRecord[]) : [];
        for (const rec of list) {
          if (rec && typeof rec.key === 'string' && predicate(rec)) {
            store.delete(rec.key);
            deleted++;
          }
        }
      };
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => resolve(deleted);
    } catch {
      resolve(0);
    }
  });
}

export async function idbGetAllRecent<T = unknown>(limit = 60): Promise<Array<IdbCacheRecord<T>>> {
  const db = await openCacheDb();
  if (!db) return [];
  return new Promise<Array<IdbCacheRecord<T>>>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as Array<IdbCacheRecord<T>>) : [];
        list.sort((a, b) => (b.lastAccessedAt || 0) - (a.lastAccessedAt || 0));
        resolve(list.slice(0, limit));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbGetStats(): Promise<{
  available: boolean;
  count: number;
  totalBytes: number;
}> {
  const db = await openCacheDb();
  if (!db) return { available: false, count: 0, totalBytes: 0 };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as IdbCacheRecord[]) : [];
        let totalBytes = 0;
        for (const rec of list) {
          totalBytes += Number(rec?.size || 0);
        }
        resolve({ available: true, count: list.length, totalBytes });
      };
      req.onerror = () => resolve({ available: true, count: 0, totalBytes: 0 });
    } catch {
      resolve({ available: false, count: 0, totalBytes: 0 });
    }
  });
}
