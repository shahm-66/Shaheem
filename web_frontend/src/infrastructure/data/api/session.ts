import { createCredentialLock, type CredentialLock } from './credentialLock';
import { isTeamAccessDenied, type ApiFailure } from './errors';
import type { AuthApi, BrowserClientType, BrowserTokensDto } from './modules/auth/authApi';
import { createReadCoalescer } from './readCoalescer';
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
 * - simultaneous refreshes share one request (each refresh credential is single-use), and sign-in,
 *   refresh and sign-out run one at a time across tabs (`credentialLock.ts`);
 * - a `401` for a token that has already been replaced is retried with the new one, without a refresh;
 * - an answer belongs to the session that asked for it. After a sign-out or another sign-in, late
 *   answers come back as `aborted`, a late refresh is dropped, and no request is retried as another user;
 * - identical reads in flight at the same moment share one request (`readCoalescer.ts`; nothing is cached);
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

const ABORTED: { ok: false; failure: ApiFailure } = { ok: false, failure: { kind: 'aborted' } };
const INVALID_SESSION: ApiFailure = { kind: 'problem', status: 401, code: 'invalid_session', fieldErrors: {}, traceId: null, retryAfterSeconds: null };

export function createBackendSession(transport: ApiTransport, auth: AuthApi, lock: CredentialLock = createCredentialLock()): BackendSession {
  let accessToken: string | null = null;
  let user: BackendUser | null = null;
  /** Identity of the current session: renewed by a sign-in and by the end of a session, never by a refresh. */
  let epoch = 0;
  /** The in-flight refresh: resolves to `null` on success, else the failure (`aborted` when the session ended meanwhile). */
  let refreshing: Promise<ApiFailure | null> | null = null;
  const reads = createReadCoalescer();
  const listeners = new Set<(u: BackendUser | null) => void>();

  /** Starts or ends a session. Everything still on its way for the previous one is now stale. */
  const replaceSession = (token: string | null, next: BackendUser | null) => {
    epoch += 1;
    refreshing = null;
    reads.forget();
    accessToken = token;
    user = next;
    listeners.forEach((l) => l(next));
  };
  const endSession = () => replaceSession(null, null);

  /** The user of a token answer, or `null` for a role this client never keeps. */
  const userOf = (tokens: BrowserTokensDto): BackendUser | null => {
    const role = roleOf(tokens.user.role);
    return role && { userId: tokens.user.userId, username: tokens.user.username, fullName: tokens.user.fullName ?? tokens.user.username, role };
  };

  const refreshNow = async (started: number): Promise<ApiFailure | null> => {
    if (epoch !== started) return ABORTED.failure; // ended while waiting for another tab
    const result = await auth.refresh();
    if (epoch !== started) return ABORTED.failure; // signed out or signed in again meanwhile: never bring it back
    if (!result.ok) {
      if (endsSession(result.failure)) endSession();
      return result.failure;
    }
    const next = userOf(result.body);
    // Another role is never kept. Another account means another tab signed in: this tab's session is
    // over, and its screens must not continue as that account.
    if (!next || (user && next.userId !== user.userId)) {
      endSession();
      return INVALID_SESSION;
    }
    accessToken = result.body.accessToken;
    const same = user && user.username === next.username && user.fullName === next.fullName && user.role === next.role;
    if (!same) {
      user = next;
      listeners.forEach((l) => l(next));
    }
    return null;
  };

  const refresh = (): Promise<ApiFailure | null> => {
    if (refreshing) return refreshing;
    const started = epoch;
    const run = lock(() => refreshNow(started)).finally(() => {
      if (refreshing === run) refreshing = null;
    });
    refreshing = run;
    return run;
  };

  const sendWith = (token: string | null, operationPath: string, request: ApiRequest) =>
    transport.send(operationPath, { ...request, headers: { ...request.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

  /** One authorized call: at most one refresh and one retry, always as the session that started it. */
  const authorized = async (operationPath: string, request: ApiRequest): Promise<ApiResult> => {
    const started = epoch;
    const used = accessToken;
    const first = await sendWith(used, operationPath, request);
    const refused = !first.ok && isProblem(first.failure, 401);
    // With nobody signed in, a 401 stays a 401 (ask for sign-in). Any other late answer is dropped.
    if (epoch !== started) return refused && !user ? first : ABORTED;
    if (!refused) return first;
    if (accessToken === used) {
      const failure = await refresh();
      if (failure) {
        // A refused credential has ended the session: report the original 401. An outage
        // (network, timeout, 5xx, the team gate) keeps it: report that instead, so the screen
        // offers a retry rather than a sign-in.
        if (endsSession(failure)) return user ? ABORTED : first;
        return { ok: false, failure };
      }
      if (epoch !== started) return ABORTED;
    }
    if (request.signal?.aborted) return ABORTED;
    const renewed = accessToken;
    const retry = await sendWith(renewed, operationPath, request);
    const refusedAgain = !retry.ok && isProblem(retry.failure, 401);
    if (epoch !== started) return refusedAgain && !user ? retry : ABORTED;
    if (refusedAgain && accessToken === renewed) endSession();
    return retry;
  };

  return {
    signIn: (username, password, role = 'admin') =>
      lock(async () => {
        const result = await auth.login(username, password, CLIENT_TYPE[role]);
        if (!result.ok) return { ok: false, failure: signInFailureOf(result.failure) };
        const next = userOf(result.body);
        if (next?.role === role) {
          replaceSession(result.body.accessToken, next);
          return { ok: true, user: next };
        }
        // The server issued a session for another role: revoke it rather than keep or leave it.
        await auth.logout(result.body.accessToken);
        return { ok: false, failure: 'invalid_credentials' };
      }),

    async restore(): Promise<RestoreOutcome> {
      if (user) return { status: 'restored', user };
      const failure = await refresh();
      if (user) return { status: 'restored', user };
      // `refresh` has already cleared the session for a refusal; an outage leaves it untouched.
      return failure === null || failure.kind === 'aborted' || endsSession(failure) ? { status: 'absent' } : { status: 'unavailable' };
    },

    async signOut() {
      const token = accessToken;
      const leaving = user;
      if (!token) return;
      endSession(); // locally first: the server result never keeps the screens open
      await lock(async () => {
        const out = await auth.logout(token);
        if (out.ok || !isProblem(out.failure, 401)) return;
        // The access token had expired, so the server session and its cookie are still there and a
        // reload would sign back in. Renew once, only to revoke; the new token is never kept.
        const renewed = await auth.refresh();
        if (renewed.ok && renewed.body.user.userId === leaving?.userId) await auth.logout(renewed.body.accessToken);
      });
    },

    request(operationPath, request = {}) {
      if ((request.method ?? 'GET') !== 'GET') {
        // A read started before a write may hold the old state, so nothing after the write joins it.
        reads.forget();
        return authorized(operationPath, request).finally(() => reads.forget());
      }
      if (request.headers) return authorized(operationPath, request);
      const query = Object.entries(request.query ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
      return reads.read(JSON.stringify([epoch, operationPath, query]), request.signal, (signal) => authorized(operationPath, { ...request, signal }));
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
