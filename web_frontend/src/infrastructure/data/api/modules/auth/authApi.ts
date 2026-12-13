import type { ApiResult, ApiTransport } from '../../transport';

/**
 * Session routes as a **browser** client (docs/backend/AUTHORIZATION_AND_SESSIONS.md §6):
 * the refresh credential is the HttpOnly `__Host-shahm_refresh` cookie (never readable here), the
 * browser sends the allow-listed `Origin` itself, and refresh/logout add `X-Shahm-Csrf: 1`.
 * Raw calls and DTO parsing only — session state and the refresh rule live in `session.ts`.
 */

/** `MeDto` (the parts the portal reads). Never holds a credential. */
export interface SessionUserDto {
  userId: string;
  username: string;
  role: string;
  fullName: string | null;
}

/** `TokenResponse` for a browser client: the access token (kept in memory) and the user. */
export interface BrowserTokensDto {
  accessToken: string;
  user: SessionUserDto;
}

export type BrowserClientType = 'admin_web' | 'merchant_web';

export const CSRF_HEADER = { 'X-Shahm-Csrf': '1' } as const;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Strict `MeDto` read; `null` = off-contract. */
export function parseSessionUser(v: unknown): SessionUserDto | null {
  const u = v as Record<string, unknown> | null;
  if (!u || typeof u !== 'object' || !str(u.userId) || !str(u.username) || !str(u.role)) return null;
  return { userId: u.userId, username: u.username, role: u.role, fullName: str(u.fullName) ? u.fullName : null };
}

/** Strict `TokenResponse` read; `null` = off-contract. */
export function parseBrowserTokens(v: unknown): BrowserTokensDto | null {
  const b = v as Record<string, unknown> | null;
  const user = parseSessionUser(b?.user);
  return b && str(b.accessToken) && user ? { accessToken: b.accessToken, user } : null;
}

/** Turns an off-contract success into a `malformed` failure. */
function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createAuthApi(transport: ApiTransport) {
  return {
    /** `POST /auth/login`. The password is sent exactly as typed and never kept. */
    async login(username: string, password: string, clientType: BrowserClientType): Promise<ApiResult<BrowserTokensDto>> {
      return typed(await transport.send('/auth/login', { method: 'POST', body: { username, password, clientType }, carriesPassword: true }), parseBrowserTokens);
    },
    /** `POST /auth/refresh` with the cookie and the CSRF header; no body. */
    async refresh(): Promise<ApiResult<BrowserTokensDto>> {
      return typed(await transport.send('/auth/refresh', { method: 'POST', headers: { ...CSRF_HEADER } }), parseBrowserTokens);
    },
    /** `POST /auth/logout` (Bearer + CSRF); the server clears the cookie. */
    logout(accessToken: string): Promise<ApiResult> {
      return transport.send('/auth/logout', { method: 'POST', headers: { ...CSRF_HEADER, ...bearer(accessToken) } });
    },
    /** `GET /auth/me`. */
    async me(accessToken: string): Promise<ApiResult<SessionUserDto>> {
      return typed(await transport.send('/auth/me', { headers: bearer(accessToken) }), parseSessionUser);
    },
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
