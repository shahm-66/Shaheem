import type {
  CaptainRegistrationReviewPort,
  CaptainRegistrationRow,
  CaptainRegistrationStatus,
  RegistrationDecisionResult,
  ReviewFailure,
  ReviewOutcome,
} from '@/application/captainRegistrations';

/**
 * The smallest real Admin session for the SHAHM ASP.NET Core API (D-A103), used only by the
 * Captain registration review. The rest of the web portal is still the localStorage prototype.
 *
 * Transport rules (docs/backend/AUTHORIZATION_AND_SESSIONS.md §6, browser clients):
 * - sign-in sends `clientType: "admin_web"`; the server sets the `__Host-shahm_refresh` HttpOnly
 *   cookie, so every call uses `credentials: 'include'` and no refresh value is ever readable here;
 * - the access token lives **in memory only** (never localStorage, URLs or logs) — a page reload
 *   tries one cookie refresh to restore it;
 * - refresh and logout send `X-Shahm-Csrf: 1`;
 * - one `401` on an API call → one refresh → one retry; a refused refresh ends the session.
 *
 * No Staging team token is read or sent: a team-gated host must be reached through a proxy that
 * adds it server-side, never from this bundle.
 */

/** The signed-in backend Admin, as `/auth/login` reports it. Never holds a credential. */
export interface BackendAdmin {
  userId: string;
  username: string;
  fullName: string;
}

export type SignInFailure = 'invalid_credentials' | 'rate_limited' | 'unavailable' | 'network' | 'forbidden_origin' | 'unexpected';
export type SignInOutcome = { ok: true; admin: BackendAdmin } | { ok: false; failure: SignInFailure };

export interface BackendAdminClient {
  signIn(username: string, password: string): Promise<SignInOutcome>;
  /** Restores a session from the refresh cookie (page reload). `null` = no usable session. */
  restore(): Promise<BackendAdmin | null>;
  signOut(): Promise<void>;
  /** An authorized request. `401` after the single refresh retry ends the session. */
  request(path: string, init?: { method?: string; headers?: Record<string, string> }): Promise<Response>;
  /** The signed-in Admin now, or `null`. */
  currentAdmin(): BackendAdmin | null;
  /** Called with the new admin (or `null`) whenever the session starts or ends. */
  onChange(listener: (admin: BackendAdmin | null) => void): () => void;
}

type Fetch = typeof fetch;
const CSRF_HEADER = { 'X-Shahm-Csrf': '1' };

/** Builds the client over a base URL such as `http://localhost:5147` (no trailing `/api/v1`). */
export function createBackendAdminClient(baseUrl: string, fetchImpl: Fetch = (...a) => fetch(...a)): BackendAdminClient {
  const api = (path: string) => `${baseUrl.replace(/\/+$/, '')}/api/v1${path}`;
  let accessToken: string | null = null;
  let admin: BackendAdmin | null = null;
  let refreshing: Promise<boolean> | null = null;
  const listeners = new Set<(a: BackendAdmin | null) => void>();

  const setSession = (token: string | null, next: BackendAdmin | null) => {
    accessToken = token;
    admin = next;
    listeners.forEach((l) => l(next));
  };

  /** Reads a login/refresh body. Only an Admin account is accepted for this client. */
  const sessionFrom = async (response: Response): Promise<BackendAdmin | null> => {
    const body = (await response.json().catch(() => null)) as { accessToken?: unknown; user?: { userId?: unknown; username?: unknown; fullName?: unknown; role?: unknown } } | null;
    const user = body?.user;
    if (typeof body?.accessToken !== 'string' || !user || typeof user.userId !== 'string' || typeof user.username !== 'string') return null;
    // The server already binds `admin_web` to the Admin role; this is a second, client-side check.
    if (typeof user.role !== 'string' || user.role.toLowerCase() !== 'admin') return null;
    const next: BackendAdmin = { userId: user.userId, username: user.username, fullName: typeof user.fullName === 'string' ? user.fullName : user.username };
    setSession(body.accessToken, next);
    return next;
  };

  /** One cookie refresh at a time; concurrent callers share it. */
  const refresh = () =>
    (refreshing ??= (async () => {
      try {
        const response = await fetchImpl(api('/auth/refresh'), { method: 'POST', credentials: 'include', headers: CSRF_HEADER });
        if (response.ok) return (await sessionFrom(response)) !== null;
        // A refused refresh (invalid token, CSRF) ends the session; 5xx keeps the cookie for later.
        if (response.status === 400 || response.status === 401 || response.status === 403) setSession(null, null);
        return false;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })());

  return {
    async signIn(username, password) {
      let response: Response;
      try {
        response = await fetchImpl(api('/auth/login'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, clientType: 'admin_web' }),
        });
      } catch {
        return { ok: false, failure: 'network' };
      }
      if (response.ok) {
        const next = await sessionFrom(response);
        return next ? { ok: true, admin: next } : { ok: false, failure: 'invalid_credentials' };
      }
      if (response.status === 401 || response.status === 400) return { ok: false, failure: 'invalid_credentials' };
      if (response.status === 403) return { ok: false, failure: 'forbidden_origin' };
      if (response.status === 429) return { ok: false, failure: 'rate_limited' };
      if (response.status >= 500) return { ok: false, failure: 'unavailable' };
      return { ok: false, failure: 'unexpected' };
    },

    async restore() {
      if (admin) return admin;
      return (await refresh()) ? admin : null;
    },

    async signOut() {
      const token = accessToken;
      setSession(null, null);
      if (!token) return;
      try {
        await fetchImpl(api('/auth/logout'), { method: 'POST', credentials: 'include', headers: { ...CSRF_HEADER, Authorization: `Bearer ${token}` } });
      } catch {
        // Local sign-out already happened; the server session expires on its own.
      }
    },

    async request(path, init = {}) {
      const send = () =>
        fetchImpl(api(path), {
          method: init.method ?? 'GET',
          credentials: 'include',
          headers: { ...init.headers, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        });
      const first = await send();
      if (first.status !== 401) return first;
      if (!(await refresh())) {
        setSession(null, null);
        return first;
      }
      const retry = await send();
      if (retry.status === 401) setSession(null, null);
      return retry;
    },

    currentAdmin: () => admin,

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const STATUSES: readonly CaptainRegistrationStatus[] = ['pending', 'approved', 'rejected'];
const asStatus = (v: unknown): CaptainRegistrationStatus | null => (STATUSES.includes(v as CaptainRegistrationStatus) ? (v as CaptainRegistrationStatus) : null);
const str = (v: unknown): v is string => typeof v === 'string';

/** Maps a non-2xx answer to a typed review failure (RFC 9457 `code` first, then the status). */
async function failureOf(response: Response): Promise<ReviewFailure> {
  const problem = (await response.json().catch(() => null)) as { code?: unknown; errors?: Record<string, unknown> } | null;
  const code = problem?.code;
  if (code === 'registration_already_decided') {
    const reported = problem?.errors?.status;
    return { kind: 'already_decided', status: asStatus(Array.isArray(reported) ? reported[0] : reported) };
  }
  if (response.status === 404) return { kind: 'not_found' };
  if (response.status === 401) return { kind: 'session' };
  if (response.status === 403) return { kind: 'forbidden' };
  if (response.status === 409) return { kind: 'busy' };
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'));
    return { kind: 'rate_limited', retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null };
  }
  if (response.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

function rowOf(v: unknown): CaptainRegistrationRow | null {
  const r = v as Record<string, unknown> | null;
  const status = asStatus(r?.status);
  if (!r || !status || !str(r.requestId) || !str(r.fullName) || !str(r.phoneNumber) || !str(r.username) || !str(r.submittedAt)) return null;
  return {
    requestId: r.requestId,
    fullName: r.fullName,
    phoneNumber: r.phoneNumber,
    username: r.username,
    status,
    submittedAt: r.submittedAt,
    decidedAt: str(r.decidedAt) ? r.decidedAt : null,
  };
}

/** The review port over the backend client: `GET` the queue, `POST` approve/reject. */
export function createCaptainRegistrationReviewApi(client: Pick<BackendAdminClient, 'request'>): CaptainRegistrationReviewPort {
  const call = async <T>(run: () => Promise<Response>, parse: (body: unknown) => T | null): Promise<ReviewOutcome<T>> => {
    let response: Response;
    try {
      response = await run();
    } catch {
      return { ok: false, failure: { kind: 'network' } };
    }
    if (!response.ok) return { ok: false, failure: await failureOf(response) };
    const value = parse(await response.json().catch(() => null));
    return value === null ? { ok: false, failure: { kind: 'unexpected' } } : { ok: true, value };
  };

  return {
    listPending: () =>
      call(
        () => client.request('/admin/captain-registration-requests?status=pending'),
        (body) => {
          if (!Array.isArray(body)) return null;
          const rows = body.map(rowOf);
          return rows.every((r): r is CaptainRegistrationRow => r !== null) ? rows : null;
        },
      ),
    decide: (requestId, decision, idempotencyKey) =>
      call(
        () =>
          client.request(`/admin/captain-registration-requests/${encodeURIComponent(requestId)}/${decision}`, {
            method: 'POST',
            headers: { 'Idempotency-Key': idempotencyKey },
          }),
        (body): RegistrationDecisionResult | null => {
          const r = body as Record<string, unknown> | null;
          const status = asStatus(r?.status);
          if (!r || !status || !str(r.requestId) || typeof r.changed !== 'boolean') return null;
          return {
            requestId: r.requestId,
            status,
            changed: r.changed,
            decidedAt: str(r.decidedAt) ? r.decidedAt : null,
            captainUserId: str(r.captainUserId) ? r.captainUserId : null,
          };
        },
      ),
  };
}
