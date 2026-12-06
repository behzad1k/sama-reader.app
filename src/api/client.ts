import { ApiError, messageFromBody } from './errors';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';

export type QueryValue = string | number | boolean | Date | null | undefined;
export type Query = Record<string, QueryValue | readonly QueryValue[]>;

export type ResponseType = 'json' | 'text' | 'blob';

export type RequestOptions = {
  /** Appended as ?key=value. null/undefined are skipped; arrays repeat the key (ASP.NET binding style). */
  query?: Query;
  headers?: Record<string, string>;
  /** Cancels the request (e.g. react-query passes one per query). */
  signal?: AbortSignal;
  /** Per-request override of the client timeout. 0 disables it. */
  timeoutMs?: number;
  /** Per-request override of the retry count. Only GET/HEAD are ever retried. */
  retries?: number;
  /** Attach the bearer token. Default true. */
  auth?: boolean;
  /** How to decode a successful body. Default 'json' (falls back to text for non-JSON responses). */
  responseType?: ResponseType;
};

export type BodyRequestOptions = RequestOptions & {
  /** Plain objects/arrays are sent as JSON; FormData, Blob, URLSearchParams and strings go as-is. */
  body?: unknown;
};

export type ApiClientConfig = {
  baseUrl: string;
  /** Default 15s. */
  timeoutMs?: number;
  /** Retries for idempotent reads on transient failures. Default 1. */
  retries?: number;
  headers?: Record<string, string>;
  /** Supplies the bearer token for each request. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** Called once per 401 response, before the error is thrown. */
  onUnauthorized?: (error: ApiError) => void;
  /** Injectable for tests. */
  fetch?: typeof fetch;
};

export type ApiClient = ReturnType<typeof createApiClient>;

const RETRYABLE_METHODS: ReadonlySet<HttpMethod> = new Set(['GET', 'HEAD']);

/**
 * Thin, typed wrapper over fetch. Responsibilities:
 *  - base URL + query-string building
 *  - JSON encoding/decoding
 *  - bearer auth
 *  - timeouts and caller cancellation
 *  - retry with backoff for idempotent reads
 *  - turning every failure into a single ApiError type
 *
 * It deliberately knows nothing about specific endpoints; put those in
 * feature modules (e.g. src/api/meters.ts) that call `api.get<T>(...)`.
 */
export function createApiClient(config: ApiClientConfig) {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const defaultTimeout = config.timeoutMs ?? 15_000;
  const defaultRetries = config.retries ?? 1;
  const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  function buildUrl(path: string, query?: Query): string {
    const url = /^https?:\/\//i.test(path)
      ? path
      : `${baseUrl}${path.startsWith('/') ? '' : '/'}${path}`;
    if (!query) return url;

    const params = new URLSearchParams();
    for (const [key, raw] of Object.entries(query)) {
      const values = Array.isArray(raw) ? raw : [raw];
      for (const v of values as QueryValue[]) {
        if (v === null || v === undefined) continue;
        params.append(key, v instanceof Date ? v.toISOString() : String(v));
      }
    }
    const qs = params.toString();
    if (!qs) return url;
    return `${url}${url.includes('?') ? '&' : '?'}${qs}`;
  }

  function encodeBody(body: unknown, headers: Headers): BodyInit | undefined {
    if (body === undefined || body === null) return undefined;
    if (
      typeof body === 'string' ||
      body instanceof FormData ||
      body instanceof Blob ||
      body instanceof URLSearchParams ||
      body instanceof ArrayBuffer
    ) {
      // fetch sets the right Content-Type (incl. multipart boundary) itself.
      return body as BodyInit;
    }
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    return JSON.stringify(body);
  }

  async function readBody(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async function decodeSuccess(res: Response, type: ResponseType, method: string, url: string) {
    if (res.status === 204 || res.status === 205 || method === 'HEAD') return undefined;
    if (type === 'blob') return res.blob();

    const text = await res.text();
    if (type === 'text') return text;
    if (!text) return undefined;

    const isJson = /[/+]json\b/i.test(res.headers.get('Content-Type') ?? '');
    if (!isJson) return text;
    try {
      return JSON.parse(text);
    } catch (cause) {
      throw new ApiError({
        kind: 'parse',
        message: 'The server sent a response that could not be read.',
        method,
        url,
        status: res.status,
        body: text,
        cause,
      });
    }
  }

  async function attempt<T>(method: HttpMethod, url: string, opts: BodyRequestOptions): Promise<T> {
    const headers = new Headers({ Accept: 'application/json', ...config.headers, ...opts.headers });
    if (opts.auth !== false && config.getToken && !headers.has('Authorization')) {
      const token = await config.getToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    const body = encodeBody(opts.body, headers);

    // One controller merges the caller's signal with our timeout so we can
    // tell the two apart afterwards.
    const controller = new AbortController();
    let timedOut = false;
    const timeoutMs = opts.timeoutMs ?? defaultTimeout;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : undefined;
    const onCallerAbort = () => controller.abort();
    if (opts.signal?.aborted) controller.abort();
    opts.signal?.addEventListener('abort', onCallerAbort);

    try {
      let res: Response;
      try {
        res = await doFetch(url, { method, headers, body, signal: controller.signal });
      } catch (cause) {
        if (timedOut) {
          throw new ApiError({ kind: 'timeout', message: `Request timed out after ${timeoutMs} ms.`, method, url, cause });
        }
        if (opts.signal?.aborted) {
          throw new ApiError({ kind: 'aborted', message: 'Request was cancelled.', method, url, cause });
        }
        throw new ApiError({
          kind: 'network',
          message: 'Could not reach the server. Check your connection and that the API allows this origin (CORS).',
          method,
          url,
          cause,
        });
      }

      if (!res.ok) {
        const errBody = await readBody(res).catch(() => undefined);
        const error = new ApiError({
          kind: 'http',
          message: messageFromBody(errBody) ?? `${res.status} ${res.statusText || 'Request failed'}`,
          method,
          url,
          status: res.status,
          body: errBody,
        });
        if (res.status === 401) config.onUnauthorized?.(error);
        throw error;
      }

      return (await decodeSuccess(res, opts.responseType ?? 'json', method, url)) as T;
    } finally {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onCallerAbort);
    }
  }

  async function request<T = unknown>(method: HttpMethod, path: string, opts: BodyRequestOptions = {}): Promise<T> {
    const url = buildUrl(path, opts.query);
    const maxRetries = RETRYABLE_METHODS.has(method) ? Math.max(0, opts.retries ?? defaultRetries) : 0;

    for (let tryNo = 0; ; tryNo++) {
      try {
        return await attempt<T>(method, url, opts);
      } catch (e) {
        const retry = e instanceof ApiError && e.isTransient && tryNo < maxRetries && !opts.signal?.aborted;
        if (!retry) throw e;
        await sleep(300 * 2 ** tryNo, opts.signal);
      }
    }
  }

  return {
    baseUrl,
    buildUrl,
    request,
    get: <T = unknown>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
    head: (path: string, opts?: RequestOptions) => request<void>('HEAD', path, opts),
    delete: <T = unknown>(path: string, opts?: BodyRequestOptions) => request<T>('DELETE', path, opts),
    post: <T = unknown>(path: string, body?: unknown, opts?: RequestOptions) =>
      request<T>('POST', path, { ...opts, body }),
    put: <T = unknown>(path: string, body?: unknown, opts?: RequestOptions) =>
      request<T>('PUT', path, { ...opts, body }),
    patch: <T = unknown>(path: string, body?: unknown, opts?: RequestOptions) =>
      request<T>('PATCH', path, { ...opts, body }),
  };
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>(resolve => {
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });
}
