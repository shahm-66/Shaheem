import { apiUrl } from './config';
import { problemOf, type ApiFailure } from './errors';

/**
 * The one HTTP transport of the web portal for the real SHAHM API.
 *
 * - JSON in and out; `credentials: 'include'` so the browser sends the HttpOnly refresh cookie
 *   (the page and the API must share the hostname, see docs/backend/LOCAL_DEVELOPMENT.md);
 * - one time limit per request (an `AbortController`), plus the caller's own `signal`;
 * - every outcome is a value: `{ ok: true, status, headers, body }` or `{ ok: false, failure }`.
 *
 * It never retries on its own (a retry is a per-operation decision, only with the same
 * idempotency key and payload), never logs, and never reads or sends a Staging team token.
 */

export type ApiResult<T = unknown> = { ok: true; status: number; headers: Headers; body: T } | { ok: false; failure: ApiFailure };

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  /**
   * True on every operation whose body carries a password (D-A118). The browser then refuses any
   * redirect, same origin included, so the body never reaches a second address. A 307 or 308 would
   * otherwise repeat it there. The refusal is an ordinary `network` failure.
   */
  carriesPassword?: boolean;
  query?: Record<string, string>;
  /** Cancels the request (→ `{ kind: 'aborted' }`). */
  signal?: AbortSignal;
}

export interface ApiTransport {
  readonly origin: string;
  send(operationPath: string, request?: ApiRequest): Promise<ApiResult>;
}

type Fetch = typeof fetch;

/** Safety net for a new operation that forgets `carriesPassword`: its body still names the field. */
const namesPassword = (body: unknown) => !!body && typeof body === 'object' && Object.keys(body).some((key) => /password/i.test(key));

export function createApiTransport(origin: string, options: { fetchImpl?: Fetch; timeoutMs?: number } = {}): ApiTransport {
  const fetchImpl: Fetch = options.fetchImpl ?? ((...args) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 15_000;

  return {
    origin,
    async send(operationPath, request = {}) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onCallerAbort = () => controller.abort();
      if (request.signal?.aborted) controller.abort();
      request.signal?.addEventListener('abort', onCallerAbort, { once: true });

      const headers: Record<string, string> = { Accept: 'application/json', ...request.headers };
      if (request.body !== undefined) headers['Content-Type'] = 'application/json';
      try {
        let response: Response;
        try {
          response = await fetchImpl(apiUrl(origin, operationPath, request.query), {
            method: request.method ?? 'GET',
            credentials: 'include',
            headers,
            body: request.body === undefined ? undefined : JSON.stringify(request.body),
            signal: controller.signal,
            ...(request.carriesPassword || namesPassword(request.body) ? { redirect: 'error' as const } : {}),
          });
        } catch {
          if (timedOut) return { ok: false, failure: { kind: 'timeout' } };
          if (request.signal?.aborted) return { ok: false, failure: { kind: 'aborted' } };
          return { ok: false, failure: { kind: 'network' } };
        }
        if (!response.ok) return { ok: false, failure: await problemOf(response) };
        // An empty 2xx body (e.g. 204) is `null`; an unreadable non-empty body is malformed.
        const text = await response.text().catch(() => null);
        if (text === null) return { ok: false, failure: { kind: 'malformed', status: response.status } };
        if (!text) return { ok: true, status: response.status, headers: response.headers, body: null };
        try {
          return { ok: true, status: response.status, headers: response.headers, body: JSON.parse(text) as unknown };
        } catch {
          return { ok: false, failure: { kind: 'malformed', status: response.status } };
        }
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}
