/**
 * Typed failures of the shared transport. Transport failures (no answer) stay distinct from API
 * answers (`problem`) and from answers the client could not read (`malformed`). None carries a
 * request body, a credential or a token; `fieldErrors` holds stable field codes, never values.
 */
export type ApiFailure =
  /** The request never got an answer (offline, DNS, CORS refusal, connection reset). */
  | { kind: 'network' }
  /** No answer within the client's time limit; the server may still have processed it. */
  | { kind: 'timeout' }
  /** The caller cancelled the request (its `AbortSignal` fired). */
  | { kind: 'aborted' }
  /** A success status with a body that is not the expected contract. */
  | { kind: 'malformed'; status: number }
  /** A non-2xx answer, parsed from RFC 9457 problem details when possible. */
  | ApiProblem;

export interface ApiProblem {
  kind: 'problem';
  status: number;
  /** Stable machine code (`invalid_credentials`…) — the only thing clients decide on. `null` for a non-JSON error page. */
  code: string | null;
  /** Field → stable field codes (`username` → `['username_unavailable']`). */
  fieldErrors: Record<string, string[]>;
  /** Correlation id for support, when supplied. */
  traceId: string | null;
  /** From `Retry-After` (seconds or an HTTP date). */
  retryAfterSeconds: number | null;
}

/** `403 team_access_denied`: a Staging environment gate, never a session problem — do not refresh or sign out. */
export const isTeamAccessDenied = (f: ApiFailure): boolean => f.kind === 'problem' && f.status === 403 && f.code === 'team_access_denied';

/** Reads `Retry-After` as delta seconds or an HTTP date. */
export function parseRetryAfter(header: string | null, now: number = Date.now()): number | null {
  if (!header?.trim()) return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** Parses a non-2xx response into an `ApiProblem`. Never throws. */
export async function problemOf(response: Response): Promise<ApiProblem> {
  const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'));
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const fieldErrors: Record<string, string[]> = {};
  const raw = body && typeof body === 'object' ? body.errors : null;
  if (raw && typeof raw === 'object') {
    for (const [field, codes] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(codes)) fieldErrors[field] = codes.filter((c): c is string => typeof c === 'string');
      else if (typeof codes === 'string') fieldErrors[field] = [codes];
    }
  }
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    kind: 'problem',
    status: response.status,
    code: text(body?.code),
    fieldErrors,
    traceId: text(body?.traceId),
    retryAfterSeconds,
  };
}
