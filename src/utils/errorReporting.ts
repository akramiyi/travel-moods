const MAX_EVENTS_PER_SESSION = 10;
const MAX_TEXT_LEN = 800;

export interface ParsedSentryDsn {
  publicKey: string;
  endpoint: string;
  host: string;
  projectId: string;
}

export interface ErrorReportContext {
  stage?: string;
  componentStack?: string;
  level?: 'error' | 'fatal' | 'warning';
  tags?: Record<string, string>;
}

const sentFingerprints = new Set<string>();
let sentCount = 0;
let listenersInstalled = false;

export function parseSentryDsn(rawDsn?: string | null): ParsedSentryDsn | null {
  const trimmed = (rawDsn || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
      return null;
    }
    const publicKey = parsed.username.trim();
    const parts = parsed.pathname.split('/').filter(Boolean);
    const projectId = parts.pop() || '';
    if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
    const prefix = parts.length > 0 ? `/${parts.join('/')}` : '';
    const base = `${parsed.protocol}//${parsed.host}${prefix}`;
    return {
      publicKey,
      host: parsed.host,
      projectId,
      endpoint: `${base}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7`,
    };
  } catch {
    return null;
  }
}

export function scrubSensitiveText(input?: string | null): string {
  if (!input) return '';
  let out = String(input);
  // Strip JWTs and Bearer tokens
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]{10,}\.[A-Za-z0-9._-]{5,}\b/g, '[JWT_REDACTED]');
  // Strip query strings / hashes on embedded URLs (protects OAuth codes & signed URLs)
  out = out.replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>)]*/gi, '$1');
  // Redact obvious sensitive key=value pairs
  out = out.replace(
    /\b(access_token|refresh_token|id_token|api[_-]?key|apikey|authorization|password|secret|token|email)=([^&\s"']+)/gi,
    '$1=[REDACTED]'
  );
  // Redact standalone email addresses
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_REDACTED]');
  if (out.length > MAX_TEXT_LEN) {
    out = out.slice(0, MAX_TEXT_LEN);
  }
  return out;
}

function randomHex32(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getConfiguredDsn(): ParsedSentryDsn | null {
  try {
    const env = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    return parseSentryDsn(env?.VITE_SENTRY_DSN);
  } catch {
    return null;
  }
}

function getEnvironment(): string {
  try {
    const env = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    return env?.MODE || 'production';
  } catch {
    return 'production';
  }
}

function isIgnoredErrorMessage(message: string): boolean {
  if (!message) return true;
  if (message === 'Script error.') return true;
  if (/ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i.test(message)) {
    return true;
  }
  return false;
}

export function reportClientError(err: unknown, context?: ErrorReportContext): void {
  const parsed = getConfiguredDsn();
  if (!parsed) return;
  if (sentCount >= MAX_EVENTS_PER_SESSION) return;

  const rawMsg =
    err instanceof Error
      ? err.message || err.name
      : typeof err === 'string'
      ? err
      : String(err || 'Unknown error');
  const message = scrubSensitiveText(rawMsg);
  if (isIgnoredErrorMessage(message)) return;

  const stage = scrubSensitiveText(context?.stage || 'global');
  const fingerprint = `${stage}:${message}`;
  if (sentFingerprints.has(fingerprint)) return;
  sentFingerprints.add(fingerprint);
  sentCount += 1;

  const rawType = err instanceof Error ? err.name || 'Error' : 'ClientError';
  const rawStack = err instanceof Error ? err.stack : undefined;
  const pageUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  const eventPayload = {
    event_id: randomHex32(),
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: context?.level || 'error',
    environment: getEnvironment(),
    exception: {
      values: [
        {
          type: scrubSensitiveText(rawType) || 'Error',
          value: message,
        },
      ],
    },
    tags: {
      stage,
      ...(context?.tags || {}),
    },
    extra: {
      ...(rawStack ? { stack: scrubSensitiveText(rawStack) } : {}),
      ...(context?.componentStack ? { componentStack: scrubSensitiveText(context.componentStack) } : {}),
    },
    ...(pageUrl ? { request: { url: pageUrl } } : {}),
  };

  const envelopeHeader = {
    sent_at: new Date().toISOString(),
    sdk: { name: 'tm-lite', version: '1.0.0' },
  };
  const itemHeader = { type: 'event' };
  const envelopeBody = `${JSON.stringify(envelopeHeader)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(eventPayload)}`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([envelopeBody], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(parsed.endpoint, blob)) return;
    }
    if (typeof fetch === 'function') {
      void fetch(parsed.endpoint, {
        method: 'POST',
        body: envelopeBody,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        keepalive: true,
        mode: 'cors',
      }).catch(() => {});
    }
  } catch {
    // Never let telemetry throw inside an error handler
  }
}

export function installGlobalErrorReporting(): () => void {
  if (listenersInstalled || typeof window === 'undefined') return () => {};
  if (!getConfiguredDsn()) return () => {};
  listenersInstalled = true;

  const onError = (event: ErrorEvent) => {
    reportClientError(event.error || event.message, {
      stage: 'window.onerror',
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    reportClientError(event.reason, {
      stage: 'unhandledrejection',
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    listenersInstalled = false;
  };
}
