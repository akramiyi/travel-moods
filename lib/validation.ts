// lib/validation.ts
// Zero-dependency request schema validation, bounded JSON body reader, and structured edge logging.

export function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export class RequestValidationError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'RequestValidationError';
    this.status = status;
  }
}

export function logEdgeError(
  endpoint: string,
  stage: string,
  err: unknown,
  extra?: Record<string, unknown>
): void {
  const message = err instanceof Error ? err.message : String(err || 'Unknown error');
  console.error(
    JSON.stringify({
      level: 'error',
      endpoint,
      stage,
      err: message.slice(0, 240),
      ...(extra || {}),
      ts: new Date().toISOString(),
    })
  );
}

export function validateTextParam(
  raw: unknown,
  opts: { field: string; required?: boolean; maxLen?: number }
): string {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw new RequestValidationError(`Parameter "${opts.field}" must be a string.`);
  }
  const clean = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim();
  const maxLen = opts.maxLen ?? 120;
  if (opts.required && !clean) {
    throw new RequestValidationError(`Missing required "${opts.field}" parameter.`);
  }
  if (clean.length > maxLen) {
    throw new RequestValidationError(
      `Parameter "${opts.field}" must be at most ${maxLen} characters (got ${clean.length}).`
    );
  }
  if (/<\s*\/?\s*script\b|javascript\s*:/i.test(clean)) {
    throw new RequestValidationError(`Parameter "${opts.field}" contains disallowed script content.`);
  }
  return clean;
}

export function validateSafeIdParam(
  raw: unknown,
  opts: { field: string; required?: boolean; maxLen?: number }
): string {
  const clean = validateTextParam(raw, opts);
  if (clean && (/\.\.|[\\/]|%2e|%2f|%5c/i.test(clean) || /\s/.test(clean))) {
    throw new RequestValidationError(`Parameter "${opts.field}" contains invalid path characters.`);
  }
  return clean;
}

export function validateClampedInt(
  raw: unknown,
  opts: { field: string; min: number; max: number; fallback: number; rejectAbove?: number }
): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return opts.fallback;
  }
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    throw new RequestValidationError(`Parameter "${opts.field}" must be a valid integer.`);
  }
  const hardCeiling = opts.rejectAbove ?? opts.max;
  if (num < opts.min || num > hardCeiling) {
    throw new RequestValidationError(
      `Parameter "${opts.field}" must be between ${opts.min} and ${opts.max}.`
    );
  }
  return Math.min(opts.max, Math.max(opts.min, num));
}

export function validateStringArray(
  raw: unknown,
  field: string,
  maxItems = 30,
  itemMaxLen = 120
): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new RequestValidationError(`Field "${field}" must be an array.`);
  }
  if (raw.length > maxItems) {
    throw new RequestValidationError(`Field "${field}" cannot exceed ${maxItems} items.`);
  }
  return raw
    .map((entry) =>
      String(entry ?? '')
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .trim()
        .slice(0, itemMaxLen)
    )
    .filter(Boolean);
}

export async function readBoundedJsonBody(
  req: Request,
  maxBytes = 32_768
): Promise<Record<string, any>> {
  const cl = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new RequestValidationError(`Request payload too large (max ${maxBytes} bytes).`, 413);
  }
  const text = await req.text();
  if (!text.trim()) return {};
  if (text.length > maxBytes) {
    throw new RequestValidationError(`Request payload too large (max ${maxBytes} bytes).`, 413);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RequestValidationError('Invalid JSON request body.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RequestValidationError('Request body must be a JSON object.');
  }
  return parsed as Record<string, any>;
}
