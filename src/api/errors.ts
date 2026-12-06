/**
 * Every failure the client can produce is an ApiError, so callers only ever
 * need one `instanceof` check and can branch on `kind`:
 *
 *   http     — the server answered with a non-2xx status (see `status`/`body`)
 *   network  — no response at all: server down, DNS, CORS rejection, offline
 *   timeout  — the client gave up after `timeoutMs`
 *   aborted  — the caller cancelled (AbortSignal), e.g. a component unmounted
 *   parse    — a 2xx response whose body could not be decoded
 */
export type ApiErrorKind = 'http' | 'network' | 'timeout' | 'aborted' | 'parse';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** HTTP status; 0 when no response was received. */
  readonly status: number;
  /** Decoded response body (JSON or text), when there was one. */
  readonly body: unknown;
  readonly method: string;
  readonly url: string;

  constructor(init: {
    kind: ApiErrorKind;
    message: string;
    method: string;
    url: string;
    status?: number;
    body?: unknown;
    cause?: unknown;
  }) {
    super(init.message, { cause: init.cause });
    this.name = 'ApiError';
    this.kind = init.kind;
    this.status = init.status ?? 0;
    this.body = init.body;
    this.method = init.method;
    this.url = init.url;
  }

  get isUnauthorized() {
    return this.kind === 'http' && this.status === 401;
  }

  get isForbidden() {
    return this.kind === 'http' && this.status === 403;
  }

  get isNotFound() {
    return this.kind === 'http' && this.status === 404;
  }

  get isServerError() {
    return this.kind === 'http' && this.status >= 500;
  }

  /** Worth retrying automatically: the request may succeed on a second try. */
  get isTransient() {
    return this.kind === 'network' || this.kind === 'timeout' || this.isServerError || this.status === 429;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/**
 * Best-effort human message from an error body. Understands ASP.NET Core
 * ProblemDetails (`title`/`detail`/`errors`) and the common `{ message }` shape.
 */
export function messageFromBody(body: unknown): string | undefined {
  if (!body) return undefined;
  if (typeof body === 'string') return body.length <= 300 ? body : undefined;
  if (typeof body !== 'object') return undefined;

  const b = body as Record<string, unknown>;
  if (b.errors && typeof b.errors === 'object') {
    const first = Object.values(b.errors as Record<string, unknown>).flat()[0];
    if (typeof first === 'string') return first;
  }
  for (const key of ['detail', 'message', 'title', 'error']) {
    if (typeof b[key] === 'string' && b[key]) return b[key] as string;
  }
  return undefined;
}
