import { isTeamAccessDenied, type ApiFailure } from './errors';
import type { AuthApi, BrowserTokensDto } from './modules/auth/authApi';
import type { ApiRequest, ApiResult, ApiTransport } from './transport';

/**
 * The real **Admin** browser session for the SHAHM API (`admin_web`). Every authorized module goes
 * through `request`, so the session rules live in one place
 * (docs/backend/AUTHORIZATION_AND_SESSIONS.md §6–§7):
 *
 * - the access token lives **in memory only** — never localStorage, sessionStorage, URLs or logs;
 *   a page reload restores it with one cookie refresh (`restore`);
 * - simultaneous refreshes share one request (each refresh credential is single-use);
 * - an authorized call answered `401` refreshes once and retries once with the **same** request,
 *   so an `Idempotency-Key` and payload are preserved; a refused refresh (`400`/`401`, or
 *   `403 csrf_failed`) ends the session;
 * - `403 team_access_denied` (a Staging gate), network failures, timeouts and `5xx` never end it.
 *
 * It is separate from the prototype's demo session (localStorage): the demo never reaches the API.
 */

/** The signed-in backend Admin. Never holds a credential. */
export interface BackendAdmin {
  userId: string;
  username: string;
  fullName: string;
}

export type SignInFailure = 'invalid_credentials' | 'rate_limited' | 'unavailable' | 'network' | 'forbidden_origin' | 'team_access' | 'unexpected';
export type SignInOutcome = { ok: true; admin: BackendAdmin } | { ok: false; failure: SignInFailure };

export interface BackendAdminSession {
  signIn(username: string, password: string): Promise<SignInOutcome>;
  /** Restores a session from the refresh cookie (page reload). `null` = no usable session. */
  restore(): Promise<BackendAdmin | null>;
  /** Clears locally first, then revokes on the server (best effort). */
  signOut(): Promise<void>;
  /** An authorized call. A `401` after the single refresh + retry ends the session. */
  request(operationPath: string, request?: ApiRequest): Promise<ApiResult>;
  currentAdmin(): BackendAdmin | null;
  /** Called with the new admin (or `null`) whenever the session starts or ends. */
  onChange(listener: (admin: BackendAdmin | null) => void): () => void;
}

const isProblem = (f: ApiFailure, status: number) => f.kind === 'problem' && f.status === status;

/** Login failures → the sign-in card's typed reasons. */
export function signInFailureOf(failure: ApiFailure): SignInFailure {
  if (failure.kind === 'network' || failure.kind === 'aborted') return 'network';
  if (failure.kind === 'timeout') return 'unavailable';
  if (failure.kind === 'malformed') return 'unexpected';
  if (isTeamAccessDenied(failure)) return 'team_access';
  if (failure.status === 401 || failure.status === 400) return 'invalid_credentials';
  if (failure.status === 403) return 'forbidden_origin';
  if (failure.status === 429) return 'rate_limited';
  if (failure.status >= 500) return 'unavailable';
  return 'unexpected';
}

/**
 * A refusal of the refresh credential itself (`400`/`401`, `403 csrf_failed`) or an unreadable
 * token answer — not an outage or the Staging environment gate.
 */
const endsSession = (f: ApiFailure) =>
  f.kind === 'malformed' || (f.kind === 'problem' && !isTeamAccessDenied(f) && (f.status === 400 || f.status === 401 || f.status === 403));

export function createBackendAdminSession(transport: ApiTransport, auth: AuthApi): BackendAdminSession {
  let accessToken: string | null = null;
  let admin: BackendAdmin | null = null;
  /** The in-flight refresh: resolves to `null` on success, else the failure. */
  let refreshing: Promise<ApiFailure | null> | null = null;
  const listeners = new Set<(a: BackendAdmin | null) => void>();

  const setSession = (token: string | null, next: BackendAdmin | null) => {
    accessToken = token;
    admin = next;
    listeners.forEach((l) => l(next));
  };

  /** Accepts a token answer only for an Admin account (the server already binds `admin_web` to Admin). */
  const adopt = (tokens: BrowserTokensDto): BackendAdmin | null => {
    if (tokens.user.role.toLowerCase() !== 'admin') return null;
    const next = { userId: tokens.user.userId, username: tokens.user.username, fullName: tokens.user.fullName ?? tokens.user.username };
    setSession(tokens.accessToken, next);
    return next;
  };

  const refresh = () =>
    (refreshing ??= (async (): Promise<ApiFailure | null> => {
      try {
        const result = await auth.refresh();
        if (result.ok) {
          if (adopt(result.body)) return null;
          // A token for another role is never kept by this client.
          setSession(null, null);
          return { kind: 'problem', status: 401, code: 'invalid_session', fieldErrors: {}, traceId: null, retryAfterSeconds: null };
        }
        if (endsSession(result.failure)) setSession(null, null);
        return result.failure;
      } finally {
        refreshing = null;
      }
    })());

  const withToken = (request: ApiRequest): ApiRequest => ({
    ...request,
    headers: { ...request.headers, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
  });

  return {
    async signIn(username, password) {
      const result = await auth.login(username, password, 'admin_web');
      if (!result.ok) return { ok: false, failure: signInFailureOf(result.failure) };
      const next = adopt(result.body);
      return next ? { ok: true, admin: next } : { ok: false, failure: 'invalid_credentials' };
    },

    async restore() {
      if (admin) return admin;
      return (await refresh()) === null ? admin : null;
    },

    async signOut() {
      const token = accessToken;
      setSession(null, null);
      if (token) await auth.logout(token); // the result is ignored: local sign-out already happened
    },

    async request(operationPath, request = {}) {
      const first = await transport.send(operationPath, withToken(request));
      if (first.ok || !isProblem(first.failure, 401)) return first;
      const refreshFailure = await refresh();
      if (refreshFailure) {
        // A refused credential has ended the session: report the original 401. An outage
        // (network, timeout, 5xx, the team gate) keeps it: report that instead, so the screen
        // offers a retry rather than a sign-in.
        return endsSession(refreshFailure) ? first : { ok: false, failure: refreshFailure };
      }
      const retry = await transport.send(operationPath, withToken(request));
      if (!retry.ok && isProblem(retry.failure, 401)) setSession(null, null);
      return retry;
    },

    currentAdmin: () => admin,

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
