// lib/circuitBreaker.ts
// Lightweight per-isolate Circuit Breaker (CLOSED -> OPEN -> HALF_OPEN) for upstream resilience.

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  name: string;
  failureThreshold?: number;
  openDurationMs?: number;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  consecutiveFailures: number;
  failureThreshold: number;
  openDurationMs: number;
  openRemainingMs: number;
  totalSuccesses: number;
  totalFailures: number;
  totalShortCircuits: number;
  lastError: string;
  lastFailureAt: number;
}

export class CircuitBreaker {
  readonly name: string;
  readonly failureThreshold: number;
  readonly openDurationMs: number;

  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenProbeInFlight = false;
  private totalSuccesses = 0;
  private totalFailures = 0;
  private totalShortCircuits = 0;
  private lastError = '';
  private lastFailureAt = 0;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 5);
    this.openDurationMs = Math.max(1000, options.openDurationMs ?? 45_000);
  }

  getState(now = Date.now()): CircuitState {
    if (this.state === 'OPEN' && now - this.openedAt >= this.openDurationMs) {
      return 'HALF_OPEN';
    }
    return this.state;
  }

  canExecute(now = Date.now()): boolean {
    if (this.state === 'CLOSED') {
      return true;
    }

    if (this.state === 'OPEN') {
      if (now - this.openedAt >= this.openDurationMs) {
        this.state = 'HALF_OPEN';
        this.halfOpenProbeInFlight = true;
        console.warn(
          JSON.stringify({
            level: 'warn',
            endpoint: this.name,
            stage: 'circuit_breaker',
            event: 'half_open_probe_started',
            ts: new Date(now).toISOString(),
          })
        );
        return true;
      }
      this.totalShortCircuits++;
      return false;
    }

    // HALF_OPEN allows strictly one in-flight test request
    if (this.halfOpenProbeInFlight) {
      this.totalShortCircuits++;
      return false;
    }
    this.halfOpenProbeInFlight = true;
    return true;
  }

  recordSuccess(now = Date.now()): void {
    const prevState = this.state;
    this.totalSuccesses++;
    this.consecutiveFailures = 0;
    this.halfOpenProbeInFlight = false;
    if (prevState !== 'CLOSED') {
      this.state = 'CLOSED';
      this.openedAt = 0;
      console.info(
        JSON.stringify({
          level: 'info',
          endpoint: this.name,
          stage: 'circuit_breaker',
          event: 'closed',
          previousState: prevState,
          ts: new Date(now).toISOString(),
        })
      );
    }
  }

  recordFailure(reason = 'upstream_error', now = Date.now()): void {
    this.totalFailures++;
    this.lastError = String(reason || 'upstream_error').slice(0, 160);
    this.lastFailureAt = now;
    this.halfOpenProbeInFlight = false;

    if (this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      this.openedAt = now;
      console.error(
        JSON.stringify({
          level: 'error',
          endpoint: this.name,
          stage: 'circuit_breaker',
          event: 'reopened',
          reason: this.lastError,
          ts: new Date(now).toISOString(),
        })
      );
      return;
    }

    this.consecutiveFailures++;
    if (this.consecutiveFailures >= this.failureThreshold && this.state !== 'OPEN') {
      this.state = 'OPEN';
      this.openedAt = now;
      console.error(
        JSON.stringify({
          level: 'error',
          endpoint: this.name,
          stage: 'circuit_breaker',
          event: 'opened',
          consecutiveFailures: this.consecutiveFailures,
          reason: this.lastError,
          openDurationMs: this.openDurationMs,
          ts: new Date(now).toISOString(),
        })
      );
    }
  }

  reset(): void {
    this.state = 'CLOSED';
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenProbeInFlight = false;
    this.lastError = '';
  }

  getStats(now = Date.now()): CircuitBreakerSnapshot {
    const effectiveState = this.getState(now);
    const openRemainingMs =
      this.state === 'OPEN'
        ? Math.max(0, this.openDurationMs - (now - this.openedAt))
        : 0;
    return {
      name: this.name,
      state: effectiveState,
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      openDurationMs: this.openDurationMs,
      openRemainingMs,
      totalSuccesses: this.totalSuccesses,
      totalFailures: this.totalFailures,
      totalShortCircuits: this.totalShortCircuits,
      lastError: this.lastError,
      lastFailureAt: this.lastFailureAt,
    };
  }
}

export const jiosaavnCircuitBreaker = new CircuitBreaker({
  name: 'jiosaavn',
  failureThreshold: 5,
  openDurationMs: 45_000,
});
