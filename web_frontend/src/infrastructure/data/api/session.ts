import { isTeamAccessDenied, type ApiFailure } from './errors';
import type { AuthApi, BrowserClientType, BrowserTokensDto } from './modules/auth/authApi';
import type { ApiRequest, ApiResult, ApiTransport } from './transport';

/**
 * The real browser session for the SHAHM API: **one per browser**, signed in either as an Admin
 * (`admin_web`) or as a Merchant (`merchant_web`). Both client types share the same HttpOnly refresh
 * cookie name on this origin, so there must never be two sessions (two refresh coordinators would
 * race for one single-use credential). Signing in as the other role replaces the session. Every authorized module goes
 * through `request`, so the session rules live in one place
 * (docs/backend/AUTHORIZATION_AND_SESSIONS.md §6–§7):
 *
 * - the access token lives **in memory only** — never localStorage, sessionStorage, URLs or logs;
 *   a page reload restores it with one cookie refresh (`restore`), whose outcome is typed: restored,
 *   absent (no usable session) or unavailable (the server could not answer: try again);
 * - simultaneous refreshes share one request (each refresh credential is single-use);
 * - an authorized call answered `401` refreshes once and retries once with the **same** request,
 *   so an `Idempotency-Key` and payload are preserved; a refused refresh (`400`/`401`, or
 *   `403 csrf_failed`) ends the session;
 * - `403 team_access_denied` (a Staging gate), network failures, timeouts and `5xx` never end it.
 *
 * It is separate from the prototype's demo session (localStorage): the demo never reaches the API.
 */

/** The browser roles this session serves. Captains use the native app, never this client. */
export type BackendRole = 'admin' | 'merchant';

/** The signed-in backend user. Never holds a credential. */
export interface BackendUser {
  userId: string;
  username: string;
  fullName: string;
  role: BackendRole;
}
/** A signed-in backend Admin (the same shape; kept for the Admin screens). */
export type BackendAdmin = BackendUser;

export type SignInFailure = 'invalid_credentials' | 'rate_limited' | 'unavailable' | 'network' | 'forbidden_origin' | 'team_access' | 'unexpected';
export type SignInOutcome = { ok: true; user: BackendUser } | { ok: false; failure: SignInFailure };

/**
 * The result of restoring a session from the refresh cookie (2026-12-07):
 * - `restored`: the server confirmed the session.
 * - `absent`: there is no usable session. The cookie is missing, expired or revoked, the refresh was
 *   refused (`400`/`401`, `403 csrf_failed`), or the answer was unreadable or for a role this client
 *   never keeps. Go to sign-in.
 * - `unavailable`: the server could not answer (network, timeout, `5xx`, `429`, the Staging team
 *   gate). The session may still exist. Keep protected screens closed and offer a retry; never
 *   grant access and never treat this as signed out.
 */
export type RestoreOutcome = { status: 'restored'; user: BackendUser } | { status: 'absent' } | { status: 'unavailable' };

export interface BackendSession {
  /** Signs in as `role` (default Admin). A token for any other role is refused and never kept. */
  signIn(username: string, password: string, role?: BackendRole): Promise<SignInOutcome>;
  /** Restores a session from the refresh cookie (page reload), sharing the one in-flight refresh. */
  restore(): Promise<RestoreOutcome>;
  /** Clears locally first, then revokes on the server (best effort). */
  signOut(): Promise<void>;
  /** An authorized call. A `401` after the single refresh + retry ends the session. */
  request(operationPath: string, request?: ApiRequest): Promise<ApiResult>;
  currentUser(): BackendUser | null;
  /** The current user when it is an Admin, else `null`. */
  currentAdmin(): BackendUser | null;
  /** The current user when it is a Merchant, else `null`. */
  currentMerchant(): BackendUser | null;
  /** Called with the new user (or `null`) whenever the session starts, changes role or ends. */
  onChange(listener: (user: BackendUser | null) => void): () => void;
}
/** Kept for the Admin screens and their tests: the same session. */
export type BackendAdminSession = BackendSession;

const CLIENT_TYPE: Record<BackendRole, BrowserClientType> = { admin: 'admin_web', merchant: 'merchant_web' };
const roleOf = (raw: string): BackendRole | null => {
  const r = raw.toLowerCase();
  return r === 'admin' || r === 'merchant' ? r : null;
};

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

export function createBackendSession(transport: ApiTransport, auth: AuthApi): BackendSession {
  let accessToken: string | null = null;
  let user: BackendUser | null = null;
  /** The in-flight refresh: resolves to `null` on success, else the failure. */
  let refreshing: Promise<ApiFailure | null> | null = null;
  const listeners = new Set<(u: BackendUser | null) => void>();

  const setSession = (token: string | null, next: BackendUser | null) => {
    accessToken = token;
    user = next;
    listeners.forEach((l) => l(next));
  };

  /**
   * Accepts a token answer for a browser role (`expected` when signing in; any browser role on a
   * cookie refresh, whose client type the server binds to the session). Anything else is not kept.
   */
  const adopt = (tokens: BrowserTokensDto, expected?: BackendRole): BackendUser | null => {
    const role = roleOf(tokens.user.role);
    if (!role || (expected && role !== expected)) return null;
    const next = { userId: tokens.user.userId, username: tokens.user.username, fullName: tokens.user.fullName ?? tokens.user.username, role };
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
    async signIn(username, password, role = 'admin') {
      const result = await auth.login(username, password, CLIENT_TYPE[role]);
      if (!result.ok) return { ok: false, failure: signInFailureOf(result.failure) };
      const next = adopt(result.body, role);
      if (next) return { ok: true, user: next };
      // The server issued a session for another role: revoke it rather than keep or leave it.
      await auth.logout(result.body.accessToken);
      return { ok: false, failure: 'invalid_credentials' };
    },

    async restore(): Promise<RestoreOutcome> {
      if (user) return { status: 'restored', user };
      const failure = await refresh();
      if (failure === null) return user ? { status: 'restored', user } : { status: 'absent' };
      // `refresh` has already cleared the session for a refusal; an outage leaves it untouched.
      return endsSession(failure) ? { status: 'absent' } : { status: 'unavailable' };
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

    currentUser: () => user,
    currentAdmin: () => (user?.role === 'admin' ? user : null),
    currentMerchant: () => (user?.role === 'merchant' ? user : null),

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Kept for existing callers and tests: the same role-aware session. */
export const createBackendAdminSession = createBackendSession;
