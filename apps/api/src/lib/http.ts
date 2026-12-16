export interface ErrorBody {
  error: string;
  code?: string;
  details?: unknown;
}

/**
 * Code + message for the "the database is behind the code" case.
 *
 * A stale D1 database (a migration that was written but never applied) used to
 * surface as a bare `Internal server error`, which reads like a server bug and
 * sends the reader looking in the wrong place. It is an environment fault, so it
 * gets 503 + a message that names the fix (spec `payments-shell-reverification`
 * D6).
 */
export const SCHEMA_STALE_CODE = 'database_schema_stale';
export const SCHEMA_STALE_MESSAGE =
  'The database is missing the latest migration. Apply it with ' +
  '`pnpm --filter @haven-space/api db:migrate`, then try again.';

const SCHEMA_STALE_CODES = new Set(['42P01', '42703']);
const SCHEMA_STALE_PATTERNS = [
  /relation .* does not exist/i,
  /column .* does not exist/i,
  /no such column/i,
  /no such table/i,
  /has no column named/i,
];

function matchesSchemaStale(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && SCHEMA_STALE_CODES.has(code)) {
    return true;
  }

  const message = (error as { message?: unknown }).message;
  if (typeof message === 'string' && SCHEMA_STALE_PATTERNS.some(p => p.test(message))) {
    return true;
  }

  return false;
}

/** True when Postgres (or Drizzle wrapping a PG error) reports a missing table or column. */
export function isSchemaStaleError(error: unknown): boolean {
  if (matchesSchemaStale(error)) {
    return true;
  }

  if (error && typeof error === 'object' && 'cause' in error) {
    return matchesSchemaStale((error as { cause?: unknown }).cause);
  }

  return false;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(status: number, message: string, options: { code?: string; details?: unknown } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = options.code;
    this.details = options.details;
  }
}

export function jsonResponse(body: unknown, init: ResponseInit | number = 200): Response {
  const responseInit = typeof init === 'number' ? { status: init } : init;
  const headers = new Headers(responseInit.headers);

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
  }

  return new Response(JSON.stringify(body), {
    ...responseInit,
    headers,
  });
}

export function errorResponse(
  status: number,
  message: string,
  options: Omit<ErrorBody, 'error'> = {}
): Response {
  return jsonResponse(
    {
      error: message,
      ...options,
    },
    status
  );
}

export function responseFromError(error: unknown): Response {
  if (error instanceof HttpError) {
    return errorResponse(error.status, error.message, {
      code: error.code,
      details: error.details,
    });
  }

  if (isSchemaStaleError(error)) {
    return errorResponse(503, SCHEMA_STALE_MESSAGE, { code: SCHEMA_STALE_CODE });
  }

  return errorResponse(500, 'Internal server error');
}
