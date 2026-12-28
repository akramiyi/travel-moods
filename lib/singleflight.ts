// lib/singleflight.ts
// Request coalescing (L5): deduplicates concurrent identical upstream/cache operations.

export interface SingleflightResult<T> {
  value: T;
  coalesced: boolean;
}

export class Singleflight {
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private totalCalls = 0;
  private coalescedHits = 0;

  async do<T>(key: string, fn: () => Promise<T>): Promise<SingleflightResult<T>> {
    this.totalCalls++;
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalescedHits++;
      const value = await existing;
      return { value, coalesced: true };
    }

    const promise = Promise.resolve()
      .then(fn)
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, coalesced: false };
  }

  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    return this.do(key, fn).then((res) => res.value);
  }

  getStats() {
    return {
      inFlightCount: this.inFlight.size,
      totalCalls: this.totalCalls,
      coalescedHits: this.coalescedHits,
    };
  }
}

export const sharedSingleflight = new Singleflight();
